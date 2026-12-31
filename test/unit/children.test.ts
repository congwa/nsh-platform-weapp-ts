// 子节点的增删和挪动：只发变了的部分，视图层照着数据画出来的和节点树一致。
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import './setup.ts'
import { part } from '../../src/runtime/base/parts.ts'
import { Node } from '../../src/runtime/core/node.ts'
import { cleanup, context, ErrorBoundary, Loading, root as ownerRoot, signal, untracked, type Signal } from '../../src/runtime/core/reactive.ts'
import { bindProp, each, insert, spread } from '../../src/runtime/core/rt.ts'
import { Menu } from '../../src/runtime/base/menu.ts'
import { Popover, Sheet, Tooltip } from '../../src/runtime/base/overlays.ts'
import { adopt, append, commit, detach, grip, islands, LEVELS, mount, onWake, resetTree, setRoot, type Host } from '../../src/runtime/core/tree.ts'
import '../../src/runtime/elements/view.ts'

// 弹出内容要量触发器：这里没有画面，量不到。
const query: any = { in: () => query, select: () => query, boundingClientRect: () => query, exec: (done: any) => setTimeout(done) }
;(globalThis as any).wx = Object.assign(Object.create((globalThis as any).wx), { createSelectorQuery: () => query })
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))
let sent = 0
/**
 * 组件实例：收下数据；子节点到了第 `LEVELS` 层就交给下一个实例。
 * 传给下一个实例的内容经过的路径（含每一层的先后）有变化时，把手上的内容再传一遍。
 */
class Instance implements Host {
  data: any = {}
  inner = new Map<number, Instance>()
  setData(patch: Record<string, any>, done?: () => void) {
    const text = JSON.stringify(patch)
    sent += text.length
    for (const [path, value] of Object.entries(JSON.parse(text))) {
      const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.')
      const last = keys.pop()!
      keys.reduce((at, key) => at[key], this.data)[last] = value
    }
    this.render(Object.keys(patch))
    done?.()
  }
  render(changed: string[]) {
    const next = new Map<number, Instance>()
    const touches = (path: string) => changed.some((p) => p === path || p.startsWith(`${path}.`) || p.startsWith(`${path}[`) || path.startsWith(`${p}.`))
    const visit = (n: any, level: number, path: string, again: boolean) => {
      again ||= touches(`${path}.o`)
      for (const key of n.o || []) {
        const child = n.c[key]
        assert.ok(child, `先后里有 ${key}，内容里没有`)
        if (level < LEVELS) visit(child, level + 1, `${path}.c.${key}`, again)
        else {
          const old = this.inner.get(child.i)
          const own = old || new Instance()
          next.set(child.i, own)
          if (old && !again && !touches(`${path}.c.${key}`)) continue
          own.data.n = structuredClone(child)
          own.render(['n'])
          if (islands.get(child.i) !== own) queueMicrotask(() => adopt(child.i, own))
        }
      }
    }
    if (this.data.n) visit(this.data.n, 1, 'n', false)
    this.inner = next
  }
  /** 画出来的样子。 */
  shape(n = this.data.n, level = 1): any {
    // 手指按着时去掉的，藏着留到抬手。
    return [n.i, n.s, (n.o || []).filter((key: string) => n.c[key].s !== 'display:none').map((key: string) => (level < LEVELS ? this.shape(n.c[key], level + 1) : this.inner.get(n.c[key].i)!.shape()))]
  }
}
const expected = (node: Node): any => [node.id, node.data!.s, node.children.filter((c) => c.tag !== 'raw').map(expected)]

let page: Node
let screen: Instance
onWake(() => queueMicrotask(commit))
beforeEach(async () => {
  await settle()
  resetTree()
  page = new Node('view')
  setRoot(page)
  screen = new Instance()
  screen.data.n = JSON.parse(JSON.stringify(mount(page)))
  islands.set(page.id, screen)
})
const check = () => assert.deepEqual(screen.shape(), expected(page))

type Row = { id: number; width: Signal<number> }
const row = (id: number): Row => ({ id, width: signal(id + 1) })
/** 列表外面套 `depth` 层，每行里面还有两层。 */
function list(rows: Signal<Row[]>, depth: number) {
  let node: any = part({}, each(rows, (item: () => any) => part({ __live: () => ({ width: untracked<Row>(item).width() }) }, part({}, part({ __live: () => ({ height: untracked<Row>(item).width() }) }), () => (untracked<Row>(item).width() % 2 ? untracked(() => part({}, part({}))) : null))), (item: Row) => item.id))
  for (let i = 0; i < depth; i++) node = part({}, node)
  ownerRoot(() => insert(page, node))
}

test('子节点：前面加一行、删一行、倒过来，不重发其余的行', async () => {
  const rows = signal(Array.from({ length: 500 }, (_, i) => row(i)))
  ownerRoot(() => untracked(() => list(rows, 0)))
  await settle()
  check()
  const all = JSON.stringify(screen.data).length
  const cost = async (change: (list: Row[]) => Row[]) => {
    sent = 0
    rows.set(change(untracked(rows)))
    await settle()
    check()
    return sent / all
  }
  assert.ok((await cost((l) => [row(1000), ...l])) < 0.08)
  assert.ok((await cost((l) => l.filter((_, i) => i !== 250))) < 0.08)
  assert.ok((await cost((l) => [...l].reverse())) < 0.08)
  assert.ok((await cost((l) => [...l, row(1001)])) < 0.01)
  // 去掉的不会一直占着。
  await cost((l) => l.slice(0, 20))
  const kept = screen.data.n.c[screen.data.n.o[0]].c
  assert.equal(Object.keys(kept).length, 20)
  await cost(() => [])
  await cost(() => [row(1), row(2)])
})

for (const depth of [0, 5, 6, 7, 8, 9, 10, 17, 18, 19]) {
  test(`子节点：套 ${depth} 层时随意改动，画出来的都对`, async () => {
    let seed = 7 + depth
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    let id = 100
    const rows = signal(Array.from({ length: 12 }, (_, i) => row(i)))
    untracked(() => list(rows, depth))
    await settle()
    await settle()
    check()
    for (let i = 0; i < 40; i++) {
      for (let k = random(3); k >= 0; k--) {
        const now = untracked(rows)
        const at = random(now.length + 1)
        const kind = random(5)
        // 只改内容的，改动只发给画着它的实例。
        if (kind < 2 && now[at]) now[at].width.set(random(1000))
        else if (kind === 2) rows.set([...now.slice(0, at), row(id++), ...now.slice(at)])
        else if (kind === 3) rows.set(now.filter((_, j) => j !== at))
        else rows.set([...now.slice(at), ...now.slice(0, at)])
      }
      await settle()
      check()
    }
  })
}

for (const depth of [0, 7, 8, 9, 10]) {
  test(`子节点：套 ${depth} 层，手指按着的一行去掉后藏到抬手`, async () => {
    let seed = 11 + depth
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const rows = signal(Array.from({ length: 6 }, (_, i) => row(i)))
    untracked(() => list(rows, depth))
    await settle()
    await settle()
    let holder = page
    for (let i = 0; i <= depth; i++) holder = holder.children[0]
    /** 画出来的编号，藏着的也算。 */
    const drawn = () => {
      const out: number[] = []
      const visit = (from: Instance, n: any, level: number) => {
        for (const key of n.o || []) {
          const child = n.c[key]
          const inside = level < LEVELS ? null : from.inner.get(child.i)!
          out.push(child.i)
          inside ? visit(inside, inside.data.n, 1) : visit(from, child, level + 1)
        }
      }
      visit(screen, screen.data.n, 1)
      return out
    }
    for (let id = 100; id < 120; id++) {
      const at = random(6)
      const pressed = holder.children[at]
      const inside = pressed.children[0].children[0]
      const [outer, inner] = [pressed.id, inside.id]
      const letGo = grip(inside)
      rows.set(untracked(rows).filter((_, i) => i !== at))
      await settle()
      check()
      rows.set([row(id), ...untracked(rows)])
      untracked(rows)[random(6)].width.set(random(1000))
      await settle()
      check()
      assert.ok(drawn().includes(outer) && drawn().includes(inner), '还在页面上')
      letGo()
      await settle()
      check()
      assert.ok(!drawn().includes(outer) && !drawn().includes(inner), '抬手后去掉')
    }
  })
}

test('可选中的视图：里面的文字都能选，标了 none 的除外；关掉后恢复', async () => {
  const on = signal(true)
  const text = (props: any) => part({ tag: 'text', ...props })
  const texts = ownerRoot(() => {
    const list = [text({}), text({ __base: { userSelect: 'none' } })]
    insert(page, [part({ selectable: () => on() }, part({}, ...list)), text({})])
    return [...list, page.children[1]]
  })
  const picked = () => texts.map((n: Node) => !!n.data!.z)
  await settle()
  assert.deepEqual(picked(), [true, false, false])
  on.set(false)
  await settle()
  assert.deepEqual(picked(), [false, false, false])
})

test('zIndex 只在同一个上级里排先后', async () => {
  const z = signal<number | undefined>(undefined)
  const [early, late] = ownerRoot(() => [part({}, part({ __base: { zIndex: -1 } })), part({}, part({ __base: () => ({ zIndex: z() }) }))])
  ownerRoot(() => insert(page, [early, late]))
  await settle()
  check()
  const isolated = (n: Node) => n.data!.s.includes('isolation:isolate')
  assert.deepEqual([isolated(page), isolated(early), isolated(late)], [false, true, false])
  z.set(2)
  await settle()
  check()
  assert.equal(isolated(late), true)
})

test('节点搬进、搬出容器：按容器宽度写的样式重新算', async () => {
  const [inside, moving] = ownerRoot(() => [part({ class: '@container' }), part({ class: 'p-1 @md:p-4' })])
  ownerRoot(() => insert(page, [inside, moving]))
  inside.rect = { left: 0, top: 0, width: 600, height: 10 }
  await settle()
  const padding = () => moving.sheet.paddingTop
  assert.equal(padding(), 4)
  append(inside, moving)
  await settle()
  assert.equal(padding(), 16)
  append(page, moving)
  await settle()
  assert.equal(padding(), 4)
  detach(moving)
  append(inside, moving)
  await settle()
  assert.equal(padding(), 16)
})

test('Each 的 key 为 index：按位置留住每一行，内容跟着换', async () => {
  const list = signal(['a', 'b'])
  let made = 0
  ownerRoot(() => insert(page, each(list, (item: any) => (made++, part({ tag: 'text' }, item)), 'index')))
  await settle()
  list.set(['c', 'b', 'd'])
  await settle()
  check()
  assert.deepEqual([words(page), made], ['c|b|d', 3])
})

const words = (node: Node): string => (node.tag === 'raw' ? node.props.text : node.children.map(words).join('|'))
const label = (value: string) => part({ tag: 'text' }, value)

test('只有一个子节点时，表达式里读的变了会跟着变；组件只建一次', async () => {
  const n = signal(0)
  const Name = context('无')
  let made = 0
  const Once = () => (made++, label(`一次${n()}`))
  const lone = (get: () => any) => ({ get children() { return get() } })
  const each1 = lone(() => [n()].map((v) => label(`值${v}`)))
  const once = lone(() => untracked(Once))
  ownerRoot(() => insert(page, [
    ErrorBoundary({ fallback: null, get children() { return each1.children } }),
    Loading({ get children() { return each1.children } }),
    Name.Provider({ value: 'x', get children() { return [n()].map((v) => untracked(() => label(`${Name()}${v}`))) } }),
    ErrorBoundary({ fallback: null, get children() { return once.children } }),
    Popover({ open: true, get children() { return each1.children } }),
  ]))
  await settle()
  assert.match(words(page), /值0.*值0.*x0.*一次0.*值0/)
  n.set(1)
  await settle()
  assert.match(words(page), /值1.*值1.*x1.*一次0.*值1/)
  assert.equal(made, 1)
})

test('弹出内容正在关时保持原样，又打开时读新的', async () => {
  const user = signal<{ name: string } | null>({ name: '甲' })
  let gone = ''
  const card = (u: any) => (cleanup(() => void (gone += u.name)), label(u.name))
  const fade = { popupClass: 'transition-opacity duration-150', popupEndingClass: 'opacity-0' }
  const own = (make: (props: any) => any) => make({ ...fade, get open() { return user() !== null }, get children() { return card(user()!) }, trigger: undefined })
  for (const make of [Popover, Sheet, Menu]) {
    gone = ''
    user.set({ name: '甲' })
    const stop = ownerRoot((stop) => (insert(page, own(make)), stop))
    await settle()
    assert.match(words(page), /甲/, make.name)
    user.set(null)
    await settle()
    assert.match(words(page), /甲/, make.name)
    assert.equal(gone, '')
    user.set({ name: '乙' })
    await settle()
    assert.match(words(page), /乙/, make.name)
    assert.doesNotMatch(words(page), /甲/)
    assert.equal(gone, '甲')
    stop()
  }
})

test('提示不随别的属性重建，跟着自己读的东西换', async () => {
  const [busy, on] = [signal(false), signal(true)]
  let made = 0
  const tip = () => (made++, Tooltip({ open: true, children: 'x' }))
  const [a, b] = ownerRoot(() => {
    const list = [part({}), part({})]
    insert(page, list)
    spread(list[0], { get disabled() { return busy() }, get tooltip() { return on() ? untracked(tip) : undefined } })
    bindProp(list[1], 'tooltip', () => (on() ? untracked(tip) : undefined))
    return list
  })
  const hints = () => [a, b].map((n) => n.children.filter((c) => c.tag === 'hint').length)
  await settle()
  assert.deepEqual([hints(), made], [[1, 1], 2])
  busy.set(true)
  await settle()
  assert.equal(made, 2)
  on.set(false)
  await settle()
  assert.deepEqual(hints(), [0, 0])
  on.set(true)
  await settle()
  assert.deepEqual([hints(), made], [[1, 1], 4])
})
