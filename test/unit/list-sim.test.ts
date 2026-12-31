// 列表的滚动位置：视图层照 `scroll-view` 的样子模拟——内容或视口变了就把位置夹住，位置真的变了才报。
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import './setup.ts'
import { Node } from '../../src/runtime/core/node.ts'
import { root as ownerRoot, signal, untracked } from '../../src/runtime/core/reactive.ts'
import { h, insert } from '../../src/runtime/core/rt.ts'
import { commit, islands, live, mount, onWake, resetTree, setRoot } from '../../src/runtime/core/tree.ts'
import { List, pageOnTop, type ListState } from '../../src/runtime/elements/list.ts'
import '../../src/runtime/elements/scroll.ts'
import '../../src/runtime/elements/view.ts'
import { scrolls } from '../../src/runtime/input/scroll.ts'
import { remeasure } from '../../src/runtime/services/measure.ts'

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
let page: Node
let rectOf: (node: Node, part?: string) => any = () => null
const query = {
  createSelectorQuery() {
    const ids: string[] = []
    const q: any = {
      in: () => q,
      select: (selector: string) => (ids.push(selector), q),
      boundingClientRect: () => q,
      exec: (done: (list: any[]) => void) => setTimeout(() => done(ids.map((id) => live.get(+id.slice(2)) && rectOf(live.get(+id.slice(2))!, id[1]))), 0),
    }
    return q
  },
}
;(globalThis as any).wx = new Proxy((globalThis as any).wx, { get: (wx, key) => (query as any)[key] ?? wx[key] })
onWake(() => queueMicrotask(commit))
beforeEach(async () => {
  await sleep(20)
  resetTree()
  page = new Node('view')
  setRoot(page)
  islands.set(page.id, { setData: (_: any, done: () => void) => void setTimeout(done, 0) } as any)
  mount(page)
})

/** 一个 `scroll-view`：`rows` 是每一行实际多高，按键查。 */
class Phone {
  viewport = 400
  offset = 0
  seen = 0
  aimed = ''
  list!: Node
  height: (key: any) => number
  constructor(height: (key: any) => number) {
    this.height = height
  }
  get own(): ListState { return this.list.own.list }
  size(cell: any) { return cell.idle ? this.own.sizes.get(cell.key) ?? this.own.estimate : this.height(cell.key) }
  /** 一行在内容里的开头。 */
  topOf(key: any): number {
    let y = this.own.top
    for (const cell of this.own.order) {
      y += cell.lead
      if (cell.key === key) return y
      y += this.size(cell)
    }
    return y
  }
  get content() { return this.topOf(NaN) + this.own.bottom }
  get end() { return Math.max(0, this.content - this.viewport) }
  rect = (node: Node, part?: string) => {
    const box = (top: number, height: number) => ({ left: 0, top, width: 300, height })
    if (node.tag === 'listcell') return box(this.topOf(node.own.cell.key) - this.offset, this.size(node.own.cell))
    return part === 'w' || node.tag === 'listwindow' ? box(-this.offset, this.content) : box(0, this.viewport)
  }
  draw() {
    const [, y] = this.list.own.aim
    if (this.aimed !== String(this.list.own.aim)) this.offset = y
    this.aimed = String(this.list.own.aim)
    this.offset = Math.min(this.end, Math.max(0, this.offset))
    if (Math.abs(this.offset - this.seen) < 0.5) return
    this.seen = this.offset
    scrolls.scrolled(this.list, { scrollLeft: 0, scrollTop: this.offset, scrollWidth: 300, scrollHeight: this.content })
  }
  /** 画完、量完，一直到停下。 */
  async rest() {
    rectOf = this.rect
    for (let i = 0; i < 12; i++) {
      await sleep(2)
      this.draw()
      await sleep(2)
      remeasure()
    }
    await sleep(140)
    this.draw()
    await sleep(20)
  }
  drag(to: number) {
    scrolls.dragStart(this.list)
    this.offset = to
    this.draw()
    scrolls.dragEnd(this.list)
  }
}
const open = (phone: Phone, props: any) => {
  rectOf = phone.rect
  ownerRoot(() => insert(page, untracked(() => (phone.list = List(Object.defineProperties({ estimatedItemSize: 50, keyExtractor: (key: any) => key, children: () => h('view', null) }, Object.getOwnPropertyDescriptors(props))) as Node)) as any))
  return phone.rest()
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i)

test('列表：视口变高的同时来了新行，还停在末尾', async () => {
  for (const wait of [0, 3]) for (const row of [10, 200]) {
    const phone = new Phone((key) => (key < 40 ? 50 : row))
    const rows = signal(range(40))
    phone.viewport = 332
    await open(phone, { get each() { return rows() }, estimatedItemSize: 64, alignment: 'bottom', maintainVisibleContentPosition: { autoscrollToBottomThreshold: 40 } })
    assert.equal(phone.offset, phone.end, `打开 ${wait} ${row}`)
    for (const step of [1, 2]) {
      phone.viewport = 400
      // 先报夹住的位置，再来新行。
      for (let i = 0; i < wait; i++) {
        await sleep(2)
        phone.draw()
      }
      rows.set(range(40 + step))
      await phone.rest()
      assert.ok(Math.abs(phone.offset - phone.end) < 1, `${wait} ${row} ${step}: ${phone.offset} ${phone.end}`)
      phone.viewport = 332
      await phone.rest()
      assert.ok(Math.abs(phone.offset - phone.end) < 1, `${wait} ${row} ${step} 变矮: ${phone.offset} ${phone.end}`)
    }
  }
})
test('列表：没有拖动（滚轮）也能离开末尾，来了新行不拉回去', async () => {
  const phone = new Phone(() => 50)
  const rows = signal(range(40))
  await open(phone, { get each() { return rows() }, alignment: 'bottom' })
  phone.offset = 1500
  phone.draw()
  rows.set(range(41))
  await phone.rest()
  assert.equal(phone.offset, 1500)
  phone.offset = phone.end
  phone.draw()
  await phone.rest()
  rows.set(range(42))
  await phone.rest()
  assert.equal(phone.offset, phone.end)
})
test('列表：动画滚到已经在的地方以后，照旧跟着末尾', async () => {
  for (const add of [0, 1, 2]) {
    const phone = new Phone(() => 50)
    const rows = signal(range(40))
    await open(phone, { get each() { return rows() }, alignment: 'bottom', maintainVisibleContentPosition: { autoscrollToBottomThreshold: 40 } })
    assert.equal(phone.offset, 1600)
    if (!add) phone.own.scrollToIndex({ index: 39, viewOffset: 350, animated: true })
    for (let i = 0; i < add; i++) {
      rows.set(range(41 + i))
      phone.own.scrollToIndex({ index: 40 + i, viewOffset: 350, animated: true })
      await phone.rest()
    }
    assert.ok(Math.abs(phone.offset - phone.end) < 1, `${add}: ${phone.offset}`)
    phone.viewport = 332
    await phone.rest()
    assert.ok(Math.abs(phone.offset - phone.end) < 1, `${add} 变矮: ${phone.offset} ${phone.end}`)
  }
})
test('列表：同一次更新里先跳走、再动画滚回来，停在最后要去的地方', async () => {
  const phone = new Phone(() => 50)
  await open(phone, { each: range(40), alignment: 'bottom', maintainVisibleContentPosition: { autoscrollToBottomThreshold: 40 } })
  for (const [jump, to, at] of [[0, 39, 1600], [20, 0, 0], [20, 20, 1000]]) {
    phone.own.scrollToIndex({ index: jump, animated: false })
    phone.own.scrollToIndex({ index: to, animated: true })
    await phone.rest()
    assert.ok(Math.abs(phone.offset - at) < 1, `${jump} → ${to}: ${phone.offset}`)
    assert.ok(Math.abs(phone.own.at - at) < 1, `${jump} → ${to}: ${phone.own.at}`)
  }
})
test('列表：上面的一行换成更高的几行，正在看的行不动', async () => {
  for (const above of [0, 8]) {
    const phone = new Phone((key) => (String(key).startsWith('n') ? 100 : 40))
    const rows = signal(range(40).map((i) => `r${i}`))
    await open(phone, { get each() { return rows() }, estimatedItemSize: 40 })
    phone.drag(400 - above)
    await phone.rest()
    rows.set(rows().flatMap((key) => (key === 'r5' ? ['n1', 'n2', 'n3'] : [key])))
    await phone.rest()
    assert.ok(Math.abs(phone.topOf('r10') - phone.offset - above) < 1, `${above}: ${phone.topOf('r10') - phone.offset}`)
  }
})
test('列表：前面来了一页、末尾去掉同样多的行时，再问前一页', async () => {
  const old = [1, 2, 3, 4, 5, 9]
  for (const page of [[7, 1, 2, 3, 4, 5], [7, 8, 1, 2, 3, 4], [7, 8, 1, 2, 3, 9]]) assert.ok(pageOnTop(old, page), String(page))
  // 本来就有的行挪了位置、原来的开头不在了、总数变了，都不算。
  for (const other of [[9, 5, 4, 3, 2, 1], [9, 1, 2, 3, 4, 5], [5, 9, 1, 2, 3, 4], [7, 2, 3, 4, 5, 8], [7, 1, 2, 3], old]) assert.ok(!pageOnTop(old, other), String(other))

  for (const [count, asks] of [[100, 2], [15, 1]]) {
    const phone = new Phone(() => 50)
    const rows = signal(range(count))
    let asked = 0
    await open(phone, { get each() { return rows() }, onLoadMoreAtStart: () => void asked++ })
    phone.drag(Math.min(2000, phone.end))
    await phone.rest()
    phone.drag(100)
    await phone.rest()
    assert.equal(asked, 1, `${count}`)
    rows.set([1000, 1001, ...rows().slice(0, -2)])
    await phone.rest()
    assert.equal(asked, asks, `${count}`)
  }
})
