// 组件的行为：列表、停靠区、颜色、数据表、验证码、循环动画。挂在一棵真的树上，视图层是假的。
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { beforeEach, test } from 'node:test'
import './setup.ts'
import { Carousel, CarouselContent, CarouselItem, CarouselPaginationItem } from '../../src/runtime/base/carousel.ts'
import { Calendar, DatePicker } from '../../src/runtime/base/calendar.ts'
import { ColorPicker, ColorSlider } from '../../src/runtime/base/color.ts'
import { DockArea } from '../../src/runtime/base/dock/index.ts'
import { Button, Pagination } from '../../src/runtime/base/controls.ts'
import { OtpInput, Slider } from '../../src/runtime/base/fields.ts'
import { AvatarGroup, Collapsible } from '../../src/runtime/base/disclosure.ts'
import { Combobox, Command, fold, Select } from '../../src/runtime/base/listbox.ts'
import { Range, numberText, stepped } from '../../src/runtime/base/numeric.ts'
import { Popover, Tooltip } from '../../src/runtime/base/overlays.ts'
import { part } from '../../src/runtime/base/parts.ts'
import { ResizablePanel, ResizablePanelGroup } from '../../src/runtime/base/resizable.ts'
import { DataTable } from '../../src/runtime/base/table.ts'
import { Scrollbar } from '../../src/runtime/base/scrollbar.ts'
import { ToastStack } from '../../src/runtime/base/toast.ts'
import { elementOf, emit, Node, walk } from '../../src/runtime/core/node.ts'
import { cleanup, root as ownerRoot, signal, untracked } from '../../src/runtime/core/reactive.ts'
import { bindProp, element, h, insert } from '../../src/runtime/core/rt.ts'
import { commit, islands, live, mount, onWake, resetTree, setRoot, whenPainted } from '../../src/runtime/core/tree.ts'
import { List } from '../../src/runtime/elements/list.ts'
import { fields } from '../../src/runtime/elements/input.ts'
import '../../src/runtime/elements/scroll.ts'
import { scrolls } from '../../src/runtime/input/scroll.ts'
import { touches } from '../../src/runtime/input/touch.ts'
import { measureAll, remeasure } from '../../src/runtime/services/measure.ts'
import { placeBox } from '../../src/runtime/elements/surfaces.ts'
import { common } from '../../src/runtime/elements/view.ts'
import '../../src/runtime/elements/view.ts'
import { createNavStack, NavPage, NavStack } from '../../src/runtime/api/navigation.ts'
import { safeArea } from '../../src/runtime/core/env.ts'
import { config } from '../../src/runtime/services/config.ts'
import { Animated, createAnimatedValue, createMotion } from '../../src/runtime/motion/animated.ts'

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const find = (node: Node, test: (n: Node) => boolean) => {
  const out: Node[] = []
  walk(node, (n) => void (test(n) && out.push(n)))
  return out
}
const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })

let page: Node
const host: any = { setData: (_: any, done: () => void) => void setTimeout(done, 0) }
/** 查询节点的位置时，视图层的回答。 */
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
  // 上一个测试发出去的数据都画完。
  await sleep(20)
  resetTree()
  page = new Node('view')
  setRoot(page)
  islands.set(page.id, host)
  mount(page)
})
/** 等视图层显示完：改写成发过的内容时，输入框要分两次发。按画完算，不按时间算，机器忙时也准。 */
const painted = async () => {
  for (let i = 0; i < 4; i++) await new Promise<void>((done) => whenPainted(done))
}
/** 等测量、上报这一串零延时的回调跑完。按轮次算，进程停顿多久都一样。 */
const settled = async () => {
  for (let i = 0; i < 30; i++) await sleep()
}
/** 窗口、键盘让页面重新量了一遍。 */
const resized = async () => {
  remeasure()
  await settled()
}
const show = <T>(make: () => T) => ownerRoot(() => insert(page, untracked(make) as any))

test('列表：只改内容不再报加载更多、预取和可见的行；换了行要再报', async () => {
  const items = signal(Array.from({ length: 100 }, (_, id) => ({ id, liked: false })))
  const calls = { more: 0, seen: [] as number[], ahead: [] as number[][] }
  let list!: Node
  let top = 0
  rectOf = (node) => {
    if (node.tag === 'listcell') return box(0, node.own.cell.line * 50 - top, 300, 50)
    return node.tag === 'listwindow' ? box(0, -top, 300, node.own.list.count * 50) : box(0, 0, 300, 400)
  }
  show(() => (list = List({
    get each() { return items() },
    keyExtractor: (item: any) => item.id, estimatedItemSize: 50, loadMoreThreshold: 20,
    onLoadMore: () => void calls.more++,
    onPrefetch: ({ first, last }: any) => void calls.ahead.push([first, last]),
    onViewableItemsChange: ({ viewableItems }: any) => void calls.seen.push(viewableItems.length),
    children: (item: any) => h('text', null, () => String(item().liked)),
  }) as Node))
  await settled()
  const before = structuredClone(calls)
  assert.deepEqual([before.more, before.seen, before.ahead.length], [1, [8], 1])
  for (let i = 0; i < 3; i++) {
    items.set(items().map((item, k) => (k === i ? { ...item, liked: true } : item)))
    await settled()
  }
  assert.deepEqual(calls, before)
  // 滚走之后：报备好的行后面的那几行。
  list.own.offset.y = top = 900
  list.own.list.scrolled()
  await settled()
  assert.deepEqual(calls.ahead, [[21, 26], [39, 44]])
  items.set([{ id: 100, liked: false }, ...items().slice(1)])
  await settled()
  assert.deepEqual([calls.more, calls.ahead.length], [2, 3])
})

test('停在末尾的列表：视口变矮（键盘弹出）后仍停在末尾，离开了末尾的不动', async () => {
  let high = 400
  let list!: Node
  rectOf = (node, part) => {
    const top = list?.own.offset.y || 0
    if (node.tag === 'listcell') return box(0, node.own.cell.line * 50 - top, 300, 50)
    return part === 'w' || node.tag === 'listwindow' ? box(0, -top, 300, 5000) : box(0, 0, 300, high)
  }
  show(() => (list = List({ each: Array.from({ length: 100 }, (_, i) => i), estimatedItemSize: 50, alignment: 'bottom', children: (i: number) => h('text', null, i) }) as Node))
  await settled()
  assert.equal(list.own.offset.y, 4600)
  high = 200
  await resized()
  assert.equal(list.own.offset.y, 4800)
  scrolls.dragStart(list)
  scrolls.scrolled(list, { scrollLeft: 0, scrollTop: 1000, scrollWidth: 300, scrollHeight: 5000 })
  scrolls.dragEnd(list)
  high = 150
  await resized()
  assert.equal(list.own.offset.y, 1000)
})

test('从右到左的横向滚动：位置从左边数，内容变窄时离右边一样远', async () => {
  let wide = 1000
  rectOf = (node, part) => (part === 'w' ? { ...box(300 - wide, 0, wide, 50), right: 300 } : box(0, 0, 300, 50))
  const seen: number[] = []
  const make = (props: any) => {
    let node!: Node
    show(() => (node = part({ tag: 'scroll', horizontal: true, style: { direction: 'rtl' }, onScroll: (e: any) => void seen.push(e.offset.x), ...props })))
    return node
  }
  const [plain, given] = [make({}), make({ contentOffset: { x: 100, y: 0 } })]
  await settled()
  await sleep(80)
  // `scroll-view` 右端是 0，往左是负数。
  assert.deepEqual([plain.own.offset.x, plain.own.aim[0], given.own.offset.x, given.own.aim[0]], [700, 0, 100, -600])
  scrolls.scrolled(plain, { scrollLeft: -50, scrollTop: 0, scrollWidth: 1000, scrollHeight: 50 })
  assert.equal(seen.at(-1), 650)
  wide = 800
  await measureAll([plain])
  elementOf(plain).placed!(plain)
  assert.equal(plain.own.offset.x, 450)
})

test('从右到左的横向列表：从右边开始排，留白和位置都从右边算', async () => {
  let at = 0
  rectOf = (node, part) => {
    if (node.tag === 'listcell') return box(300 - 100 * (node.own.cell.line + 1) + at, 0, 100, 50)
    return part === 'w' || node.tag === 'listwindow' ? { ...box(at - 9700, 0, 10000, 50), right: 300 + at } : box(0, 0, 300, 50)
  }
  let list!: Node
  show(() => (list = List({ each: Array.from({ length: 100 }, (_, i) => i), horizontal: true, estimatedItemSize: 100, style: { direction: 'rtl' }, children: (i: number) => h('text', null, i) }) as Node))
  await settled()
  const lines = () => list.own.list.order.filter((c: any) => !c.idle).map((c: any) => c.line)
  assert.equal(lines()[0], 0)
  at = 5000
  scrolls.scrolled(list, { scrollLeft: -5000, scrollTop: 0, scrollWidth: 10000, scrollHeight: 50 })
  await settled()
  assert.ok(lines().includes(50) && lines().includes(52))
  const { win, order, bottom } = list.own.list
  assert.ok(bottom > 0 && win.sheet.paddingLeft === bottom && order.some((c: any) => c.node.sheet.marginRight > 0))
  list.own.list.scrollToIndex({ index: 10, animated: false })
  assert.deepEqual([list.own.offset.x, list.own.aim[0]], [1000, -1000])
})

test('从右到左：滑块的最小值在右边，走马灯从右边第一张开始', async () => {
  const direction = signal('rtl')
  const rtl = (make: () => any) => part({ style: () => ({ direction: direction() }) }, make)
  show(() => rtl(() => Slider({ value: 20 })))
  await settled()
  const [thumb] = find(page, (n) => n.props.role === 'adjustable')
  assert.equal(thumb.sheet.left, '80%')

  // 四张 240 宽，视口 390：离开头 0、240、480、570，从左边数反过来。
  let scroller!: Node
  let first!: Node
  rectOf = (node, name) => {
    const at = scroller?.own?.aim[0] || 0
    if (name === 'w') return { ...box(390 - 960 - at, 0, 960, 50), right: 390 - at }
    if (node.props.role === 'group') return box(390 - 240 * (node.parent!.children.indexOf(node) + 1) - at, 0, 240, 50)
    return box(0, 0, 390, 50)
  }
  const changes: number[] = []
  show(() => rtl(() => Carousel({
    onChange: (e: any) => void changes.push(e.index),
    get children() { return (scroller = CarouselContent({ children: [0, 1, 2, 3].map((i) => { const item = CarouselItem({ children: String(i) }) as Node; first ||= item; return item }) }) as Node) },
  })))
  await settled()
  await sleep(80)
  assert.deepEqual(untracked(() => scroller.props.snapToOffsets), [0, 90, 330, 570])
  assert.ok(first.mounted && scroller.own.offset.x === 570 && !changes.length)
  scrolls.dragStart(scroller)
  scrolls.scrolled(scroller, { scrollLeft: -240, scrollTop: 0, scrollWidth: 960, scrollHeight: 50 })
  scrolls.dragEnd(scroller)
  await sleep(200)
  assert.deepEqual(changes, [1])
  // 中途换成从左到右：还是第二张，离左边一样远。
  rectOf = (node, name) => {
    const at = scroller.own.aim[0] || 0
    if (name === 'w') return { ...box(-at, 0, 960, 50), right: 960 - at }
    if (node.props.role === 'group') return box(240 * node.parent!.children.indexOf(node) - at, 0, 240, 50)
    return box(0, 0, 390, 50)
  }
  direction.set('ltr')
  await resized()
  await sleep(80)
  assert.deepEqual([scroller.own.aim[0], changes], [240, [1]])
})

const dock = (props: any = {}) => {
  let api: any
  let node!: Node
  show(() => (node = DockArea(Object.defineProperties({
    compact: false, defaultLayout: { center: { type: 'tabs', id: 1, panels: ['a', 'b', 'c'], activeIndex: 0 } },
    ref: (r: any) => void (api = r), renderPanel: ({ id }: any) => part({ testID: id }),
  }, Object.getOwnPropertyDescriptors(props)))))
  return { api, node }
}

test('停靠区：放大再还原，面板回到原来的位置，还是同一个节点', async () => {
  const { api, node } = dock()
  const panel = (id: string) => find(page, (n) => n.props.testID === id).map((n) => n.id)
  const [a] = find(page, (n) => n.props.testID === 'a')
  const home = a.parent!.parent
  for (const other of [false, true]) {
    api.toggleZoom(1)
    await sleep(5)
    assert.deepEqual([panel('a'), a.mounted], [[a.id], true])
    assert.ok(a.parent!.parent !== home)
    if (other) api.selectPanel('b')
    api.toggleZoom()
    await sleep(5)
    assert.deepEqual([panel('a'), a.parent?.parent === home, a.mounted, panel('b').length], [[a.id], true, true, 1])
  }
  assert.equal(find(node, (n) => n.props.role === 'tablist').length, 1)
})

test('停靠区：放回原处、拖到外面，什么也不变', async () => {
  const changes: any[] = []
  const locked = signal(false)
  const { node } = dock({ get locked() { return locked() }, onLayoutChange: ({ layout }: any) => changes.push(layout.center.children[0].panels), onPanelDropOutside: () => changes.push('outside') })
  const tabs = find(node, (n) => n.props.role === 'tab')
  rectOf = (n) => (n.props.role === 'tab' ? box(tabs.indexOf(n) * 80, 0, 80, 40) : n.props.role === 'tablist' ? box(0, 0, 800, 40) : n.props.role === 'tabpanel' ? box(0, 40, 800, 560) : box(0, 0, 800, 600))
  await sleep(5)
  // 深处的节点由别的组件实例画。
  walk(page, (n) => void islands.set(n.id, host))
  const drag = async (i: number, pageX: number, pageY: number, before = () => {}) => {
    emit(tabs[i], 'onPressIn', {})
    emit(tabs[i], '__hold', {})
    emit(tabs[i], 'onResponderGrant', { pageX: i * 80 + 10, pageY: 20 })
    await sleep(10)
    emit(tabs[i], 'onResponderMove', { pageX, pageY })
    before()
    emit(tabs[i], 'onResponderRelease', {})
    await sleep(5)
  }
  await drag(0, 400, 320)
  await drag(1, 100, 20)
  await drag(1, 120, 1000)
  // 途中被锁定。
  await drag(0, 230, 20, () => locked.set(true))
  locked.set(false)
  assert.deepEqual(changes, [])
  await drag(0, 230, 20)
  assert.deepEqual(changes, [['b', 'c', 'a']])
})

test('颜色：黑、白、灰上拖得动每个空间的色相和饱和度', async () => {
  for (const [space, value, channel] of [['hsl', '#000000', 'hue'], ['hsl', '#ffffff', 'hue'], ['hsl', '#808080', 'hue'], ['hsl', '#000000', 'saturation'], ['hsl', '#ffffff', 'saturation'], ['hsb', '#808080', 'hue'], ['oklch', '#808080', 'hue']]) {
    let slider!: Node
    let changes = 0
    show(() => ColorPicker({ defaultValue: value, onChange: () => void changes++, get children() { return (slider = ColorSlider({ colorSpace: space, channel })) } }))
    await sleep(5)
    rectOf = () => box(0, 0, 100, 10)
    emit(slider, 'onResponderGrant', { pageX: 20, pageY: 5 })
    await sleep(5)
    emit(slider, 'onResponderMove', { pageX: 50, pageY: 5 })
    emit(slider, 'onResponderRelease', {})
    const { now, max } = find(slider, (n) => !!n.props.accessibilityValue)[0].props.accessibilityValue
    assert.deepEqual([now, changes > 0], [max / 2, true], `${space} ${value} ${channel}`)
  }
})

test('数据表：选中的列、格子、区域和菜单标记跟着列的 key 走', async () => {
  const columns = (...keys: string[]) => keys.map((key) => ({ key }))
  const shown = signal(columns('a', 'b', 'c'))
  let api: any
  show(() => DataTable({ get columns() { return shown() }, data: [{ a: 1, b: 2, c: 3 }, {}], cellSelectable: true, ref: (r: any) => void (api = r), onContextMenu() {} }))
  await sleep(5)
  const after = async (selection: any, ...keys: string[]) => {
    shown.set(columns('a', 'b', 'c'))
    api.select(selection)
    shown.set(columns(...keys))
    const { row = null, column = null, range = null } = (await api.selection()) || {}
    return range ? [range.start.column, range.end.column] : [row, column]
  }
  assert.deepEqual(await after({ column: 1 }, 'x', 'a', 'b', 'c'), [null, 2])
  assert.deepEqual(await after({ row: 1, column: 2 }, 'c', 'b', 'a'), [1, 0])
  assert.deepEqual(await after({ range: { start: { row: 0, column: 0 }, end: { row: 1, column: 1 } } }, 'x', 'a', 'b'), [1, 2])
  assert.deepEqual(await after({ row: 1, column: 2 }, 'a', 'b'), [null, null])
  shown.set(columns('a', 'b', 'c'))
  assert.equal(await api.selection(), null)
})

test('数据表：只改列、不改数据，格子换成新的列的值', async () => {
  rectOf = () => box(0, 0, 400, 300)
  const shown = signal([{ key: 'a' }, { key: 'b' }, { key: 'c' }])
  show(() => DataTable({ get columns() { return shown() }, data: [{ a: 'A', b: 'B', c: 'C' }] }))
  await settled()
  const values = () => find(page, (n) => n.tag === 'raw' && /^[ABC]$/.test(n.props.text)).map((n) => n.props.text)
  assert.deepEqual(values(), ['A', 'B', 'C'])
  shown.set([{ key: 'c' }, { key: 'b' }])
  await settled()
  assert.deepEqual(values().sort(), ['B', 'C'])
})

test('数据表：选择从有变成 null 时清空，一直是 null 的不管用户选的', async () => {
  const given = signal<any>(undefined)
  let api: any
  show(() => DataTable({ columns: [{ key: 'a' }], data: [{ a: 1 }, { a: 2 }], get selection() { return given() }, ref: (r: any) => void (api = r) }))
  await sleep(5)
  api.select({ row: 1 })
  given.set(null)
  assert.equal((await api.selection())?.row, 1)
  given.set({ row: 0 })
  given.set(null)
  assert.equal(await api.selection(), null)
})

test('日历：点看得见的日子不翻页，点别的月份的才翻', async () => {
  const value = signal<any>(null)
  show(() => Calendar({ defaultMonth: '2026-03-01', numberOfMonths: 2, get value() { return value() }, onChange: (e: any) => value.set(e.value ?? e.date) } as any))
  await sleep(5)
  const heads = () => find(page, (n) => n.props.role === 'header').map((n) => n.props.accessibilityLabel)
  const before = heads()
  assert.equal(before.length, 2)
  const day = (label: string) => find(page, (n) => n.props.role === 'button' && n.props.accessibilityLabel === label).at(-1)!
  emit(day('2026-04-15'), 'onPress', {})
  await sleep(5)
  assert.deepEqual(heads(), before)
})

test('一叠提示：空的时候按下去不展开，按着时最后一条没了要收起', async () => {
  const shown = signal(true)
  const said: boolean[] = []
  const stack = show(() => ToastStack({ get children() { return shown() ? h('view', null) : null }, onExpandedChange: (e: any) => said.push(e.expanded) } as any))
  await sleep(5)
  const node = page.children[0]
  emit(node, 'onTouchStart', {})
  shown.set(false)
  emit(node, 'onTouchStart', {})
  assert.deepEqual(said, [true, false])
  void stack
})

test('弹层：正在关的不换边', () => {
  const [anchor, size, area] = [box(0, 500, 10, 10), { width: 10, height: 200 }, box(0, 0, 100, 600)]
  assert.equal(placeBox(anchor, size, area, 'bottom', 'start', 0, false).side, 'top')
  assert.equal(placeBox(anchor, size, area, 'bottom', 'start', 0, false, false).side, 'bottom')
})

test('验证码：应用清空后再填同一个码、开头相同的码都收得到', async () => {
  const code = signal('')
  const seen: string[] = []
  let node!: Node
  show(() => (node = OtpInput({ length: 6, get value() { return code() }, onChange: ({ value }: any) => { seen.push(value); code.set(value) } })))
  await sleep(5)
  const [field] = find(node, (n) => n.tag === 'input')
  const type = async (value: string, clear = true) => {
    fields.input(field, { value })
    if (!clear) return
    await painted()
    code.set('')
    await painted()
  }
  for (const value of ['123456', '123456', '123499', '1', '1']) await type(value)
  assert.deepEqual(seen, ['123456', '123456', '123499', '1', '1'])
  // 视图层还没显示改写后的内容时连着敲。
  seen.length = 0
  await type('a', false)
  await type('a1', false)
  await type('a12', false)
  assert.deepEqual(seen, ['1', '12'])
})

test('无限循环：没人用时不占定时器，再用上时按原来的节奏接着播', async () => {
  const real = globalThis.setTimeout
  let ticks = 0
  globalThis.setTimeout = ((fn: any, ms: any, ...rest: any[]) => {
    if (ms === 16) ticks++
    return real(fn, ms, ...rest)
  }) as any
  const on = signal(false)
  try {
    // 模块里创建的值：两个错开半遍。
    const [a, b] = [createAnimatedValue(0), createAnimatedValue(0)]
    const turn = (v: any) => Animated.loop(Animated.timing(v, { toValue: 1, duration: 400, easing: 'linear' }))
    let ended = 0
    void turn(a).start(() => ended++)
    void Animated.sequence([Animated.delay(200), turn(b)]).start()
    show(() => () => on() ? untracked(() => {
      const motion = createMotion()
      motion.play({ keyframes: { opacity: [1, 0.4] }, duration: 100, iterations: 'infinite', direction: 'alternate' })
      return [h('view', { style: motion.style }), h('view', { style: { opacity: a } }), h('view', { style: { opacity: b } })]
    }) : null)
    const leave = async () => {
      on.set(false)
      await sleep(700)
      ticks = 0
      await sleep(100)
      assert.equal(ticks, 0)
    }
    on.set(true)
    await sleep(100)
    await leave()
    on.set(true)
    await sleep(60)
    const from = a.current()
    const apart = (((from - b.current()) % 1) + 1) % 1
    assert.ok(Math.abs(apart - 0.5) < 0.25, `错开 ${apart}`)
    await sleep(50)
    assert.notEqual(a.current(), from)
    await leave()
    // 停着的时候也停得下来，换得成别的动画。
    a.set(5)
    await sleep(5)
    assert.deepEqual([a.current(), ended], [5, 1])
    await b.timing(3, { duration: 20 })
    assert.equal(b.current(), 3)
  } finally {
    on.set(false)
    globalThis.setTimeout = real
  }
})

test('pointerEvents：box-none 里面照常，box-only 里面不接，none 里面写了 auto 才接', async () => {
  const outer = signal<string | undefined>('box-none')
  const nodes: Record<string, Node> = {}
  const box = (name: string, pointerEvents?: any, ...children: any[]) => (nodes[name] = part({ __live: () => ({ pointerEvents: typeof pointerEvents === 'function' ? pointerEvents() : pointerEvents }) }, ...children))
  show(() => box('outer', outer, box('plain', undefined, box('deep')), box('off', 'none', box('on', 'auto')), box('inner', 'box-none', box('leaf'))))
  // 空的是跟着上级。
  const seen = () => Object.fromEntries(Object.keys(nodes).map((name) => [name, /pointer-events:([a-z]+)/.exec(nodes[name].data!.s)?.[1] ?? '']))
  await sleep(5)
  assert.deepEqual(seen(), { deep: '', plain: 'auto', on: 'auto', off: 'none', leaf: 'auto', inner: 'none', outer: 'none' })
  outer.set('none')
  await sleep(5)
  assert.deepEqual(seen(), { deep: '', plain: '', on: 'auto', off: 'none', leaf: 'none', inner: 'none', outer: 'none' })
  outer.set('box-only')
  await sleep(5)
  assert.deepEqual(seen(), { deep: '', plain: 'none', on: 'none', off: 'none', leaf: 'none', inner: 'none', outer: 'auto' })
  outer.set(undefined)
  await sleep(5)
  assert.deepEqual(seen(), { deep: '', plain: '', on: 'auto', off: 'none', leaf: 'auto', inner: 'none', outer: '' })
})

test('分页：默认最多显示 5 页，两端各补齐', () => {
  const page = signal(1)
  const shown: any[] = []
  show(() => Pagination({ get page() { return page() }, totalPages: 12, renderItem: (item: any) => (shown.push([item.kind, item.page]), null) } as any))
  const pages = () => shown.splice(0).filter(([kind]) => kind === 'page').map(([, n]) => n)
  assert.deepEqual(pages(), [1, 2, 3, 4, 12])
})

test('命令面板：一开始点亮第一项就通知；点选另一项时不移动点亮的位置', async () => {
  const log: any[] = []
  const items = [{ id: 'a', label: 'A', disabled: true }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }]
  show(() => Command({ items, onHighlightChange: (e: any) => log.push(e.highlighted), onSelect: (e: any) => log.push('选 ' + e.id) } as any))
  assert.deepEqual(log, ['b'])
  const rows = find(page, (n) => n.props.role === 'option')
  assert.equal(rows.length, 3)
  emit(rows[2], 'onPress', {})
  assert.deepEqual(log, ['b', '选 c'])
})

test('正在输入：旁边的节点增减、输入框自己的样式变了，都不盖掉已经输入的字', async () => {
  const wrong = signal(false)
  let box!: Node
  show(() => {
    box = element('view')
    const field = element('input')
    bindProp(field, 'style', () => ({ color: wrong() ? '#ff0000' : '#000000' }))
    insert(box, [field, () => (wrong() ? element('view') : null)])
    return box
  })
  await sleep(5)
  const [field] = find(box, (n) => n.tag === 'input')
  const sent = () => (field.data as any).f.v
  fields.input(field, { value: 'a' })
  await sleep(5)
  assert.equal(sent(), '')
  wrong.set(true)
  await sleep(5)
  assert.equal(sent(), 'a')
  fields.input(field, { value: 'ab' })
  wrong.set(false)
  await sleep(5)
  assert.equal(sent(), 'ab')
})

test('应用给的一块内容只建一份：收起再展开还在，换了内容要更新', async () => {
  const [open, other] = [signal(false), signal(false)]
  let [made, gone] = [0, 0]
  const field = () => {
    made++
    cleanup(() => void gone++)
    return element('input')
  }
  show(() => Collapsible({ get open() { return open() }, get content() { return other() ? h('view', { testID: 'other' }) : field() } }))
  await sleep(5)
  assert.equal(made, 0)
  open.set(true)
  await sleep(5)
  const inputs = () => find(page, (n) => n.tag === 'input')
  const [first] = inputs()
  fields.input(first, { value: '写了一半' })
  open.set(false)
  await sleep(5)
  assert.equal(inputs().length, 0)
  open.set(true)
  await sleep(5)
  assert.equal(inputs()[0], first)
  assert.equal((first.data as any).f.v, '写了一半')
  assert.deepEqual([made, gone], [1, 0])
  other.set(true)
  await sleep(5)
  assert.equal(inputs().length, 0)
  assert.equal(find(page, (n) => n.props.testID === 'other').length, 1)
  assert.deepEqual([made, gone], [1, 1])
})

test('判断有没有给内容时不多建一份', async () => {
  let made = 0
  show(() => AvatarGroup({ limit: 1, get children() { return [h('view'), h('view')] }, get overflow() { made++; return h('view') } }))
  await sleep(5)
  assert.equal(made, 1)
})

test('tooltip：只有 <Tooltip> 会画出来，文字和别的节点不占页面的位置', async () => {
  let [plain, tipped]: Node[] = []
  show(() => [(plain = h('view', { tooltip: h('text', null, '提示') })), (tipped = h('view', { tooltip: Tooltip({ open: false }) }))])
  await sleep(5)
  assert.equal(plain.children.length, 0)
  assert.equal(tipped.children.length, 1)
})

test('textAlignVertical：文字包一层往下放；没写、藏起来的不包', async () => {
  const make = (style: any, ...children: any[]) => h('text', { style: { height: 60, ...style } }, ...children)
  const nodes = [make({ textAlignVertical: 'center' }, '字'), make({ textAlignVertical: 'top' }, '字'), make({ textAlignVertical: 'center', display: 'none' }, '字'), make({ textAlignVertical: 'bottom' }, '字', h('view'))]
  show(() => nodes)
  await sleep(5)
  assert.deepEqual(nodes.map((n) => (n.data as any).k), ['T', 't', 't', 'b'])
  assert.match((nodes[0].data as any).s, /display:flex;flex-direction:column;justify-content:center/)
  assert.match((nodes[2].data as any).s, /display:none/)
  assert.match((nodes[3].data as any).s, /align-content:flex-end/)
})

test('组合动画：每一步从上一步该结束的时刻算起，停顿、画得慢都不拖后', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  /** 时钟一次走 `ms` 毫秒：走得多就是进程停顿了这么久。 */
  const jump = async (ms: number) => {
    t.mock.timers.tick(ms)
    await new Promise((done) => setImmediate(done))
  }
  const pass = async (ms: number) => {
    for (let i = 0; i < ms; i++) await jump(1)
  }
  /** 从开始到结束用了多久。 */
  const timed = (animation: any) => {
    const began = Date.now()
    const out = { took: 0, times: 0 }
    void animation.start(() => ((out.took = Date.now() - began), out.times++))
    return out
  }
  const quick = host.setData
  try {
    // 每次画都要 10 毫秒：第一遍等画出起点，后面每遍的过渡缩短，准时结束。
    host.setData = (_: any, done: () => void) => void setTimeout(done, 10)
    const [a, b] = [createAnimatedValue(0), createAnimatedValue(0)]
    show(() => [h('view', { style: { opacity: a } }), h('view', { style: { opacity: b } })])
    await pass(60)
    const slow = timed(Animated.loop(Animated.timing(a, { toValue: 1, duration: 100, easing: 'linear' }), { iterations: 6 }))
    await pass(900)
    assert.equal(slow.times, 1)
    assert.ok(slow.took >= 600 && slow.took <= 620, `用了 ${slow.took}`)

    // 停顿 330 毫秒：100 毫秒一遍的循环整遍跳过，步子不乱。
    const turns = timed(Animated.loop(Animated.sequence([Animated.delay(60), Animated.delay(40)]), { iterations: 5 }))
    await pass(20)
    await jump(330)
    await pass(300)
    assert.deepEqual(turns, { took: 500, times: 1 })

    // 第二步带着第一步晚了的时间开始。
    timed(Animated.sequence([Animated.delay(20), Animated.timing(b, { toValue: 1, duration: 200, easing: 'linear' })]))
    await jump(120)
    await pass(20)
    assert.ok(Math.abs(b.current() - 0.6) < 0.1, `到了 ${b.current()}`)

    // 不花时间的无限循环让出线程，停得下来。
    const spin = Animated.loop(Animated.sequence([Animated.delay(0)]))
    void spin.start()
    await pass(40)
    spin.stop()
  } finally {
    host.setData = quick
  }
})

test('走马灯：最后几张停在同一个位置，要去的那一张到了还是它；划走再回来算其中的第一张', async () => {
  for (const controlled of [false, true]) {
    page.children.length = 0
    let scroller!: Node
    const dots: Node[] = []
    const changes: number[] = []
    const index = signal(0)
    rectOf = (node, name) => {
      const at = scroller?.own?.offset.x || 0
      if (name === 'w') return box(-at, 0, 500, 50)
      const i = scroller?.children.indexOf(node) ?? -1
      return i >= 0 ? box(100 * i - at, 0, 100, 50) : box(0, 0, 300, 50)
    }
    show(() => Carousel(Object.defineProperties({
      onChange: (e: any) => { changes.push(e.index); index.set(e.index) },
      get children() {
        scroller = CarouselContent({ children: [0, 1, 2, 3, 4].map((i) => CarouselItem({ children: String(i) })) }) as Node
        return [scroller, [0, 1, 2, 3, 4].map((i) => (dots[i] = CarouselPaginationItem({ index: i }) as Node))]
      },
    }, controlled ? { index: { get: () => index() } } : {})))
    await settled()
    await sleep(80)
    const chosen = () => dots.findIndex((n) => (n.props.accessibilityState as any)?.selected)
    const rest = async (x: number, dragged = true) => {
      if (dragged) scrolls.dragStart(scroller)
      scrolls.scrolled(scroller, { scrollLeft: x, scrollTop: 0, scrollWidth: 500, scrollHeight: 50 })
      if (dragged) scrolls.dragEnd(scroller)
      await sleep(200)
    }
    emit(dots[4], 'onPress', {})
    await rest(200, false)
    assert.deepEqual([chosen(), changes], [4, [4]], `controlled=${controlled}`)
    await rest(200)
    assert.deepEqual([chosen(), changes], [4, [4]])
    await rest(100)
    await rest(200)
    assert.deepEqual([chosen(), changes], [2, [4, 1, 2]])
  }
})

const handles = () => find(page, (n) => n.props.role === 'splitter')
const pull = async (handle: Node, by: number, last: 'onResponderRelease' | 'onResponderTerminate') => {
  emit(handle, 'onResponderGrant', { pageX: 100, pageY: 10 })
  await sleep(10)
  emit(handle, 'onResponderMove', { pageX: 100 + by, pageY: 10 })
  await sleep(5)
  emit(handle, last, {})
  await sleep(5)
}
const ariaRole = (node: Node) => {
  const out: any = {}
  common(node, out)
  return JSON.stringify(out)
}

test('分栏：系统收走手指时回到原来的大小，不通知；松手才算数', async () => {
  const told: number[][] = []
  let [a, b]: Node[] = []
  rectOf = (n) => (n === a ? box(0, 0, 200, 50) : n === b ? box(201, 0, 200, 50) : box(0, 0, 401, 50))
  show(() => ResizablePanelGroup({ onResize: (e: any) => told.push(e.sizes), get children() { return [(a = ResizablePanel({ size: 200 }) as Node), (b = ResizablePanel({ size: 200 }) as Node)] } }))
  await settled()
  const [handle] = handles()
  assert.match(ariaRole(handle), /"separator"/)
  const basis = () => a.sheet.flexBasis
  const before = basis()
  await pull(handle, 50, 'onResponderTerminate')
  assert.deepEqual([told, basis()], [[], before])
  await pull(handle, 50, 'onResponderRelease')
  assert.deepEqual(told, [[250, 150]])
  // 改过以后再取消，回到改过的大小。
  const after = basis()
  await pull(handle, 30, 'onResponderTerminate')
  assert.deepEqual([told.length, basis()], [1, after])
})

test('停靠区：系统收走手指时不改布局；对面空了的停靠区不占地方', async () => {
  const layouts: any[] = []
  const tabs = (id: number, ...panels: string[]) => ({ type: 'tabs', id, panels, activeIndex: 0 })
  rectOf = () => box(0, 0, 1000, 600)
  const { api } = dock({
    defaultLayout: { center: tabs(1, 'a'), left: { layout: tabs(2, 'files'), size: 500, open: true }, right: { layout: tabs(3, 'outline'), size: 700, open: true } },
    onLayoutChange: ({ layout }: any) => layouts.push(layout),
  })
  await settled()
  const left = handles().find((n) => n.sheet.right === 0)!
  assert.match(ariaRole(left), /"separator"/)
  const width = () => {
    for (let n: Node | null = left.parent; n; n = n.parent) if (typeof n.sheet.width === 'number') return n.sheet.width
  }
  // 左右一共 1200，放不下，挤小了。
  const squeezed = width()!
  assert.ok(squeezed < 500)
  // 取消、按一下没有挪动：都不把挤小了的宽度记下来。
  await pull(left, -40, 'onResponderTerminate')
  await pull(left, 0, 'onResponderRelease')
  assert.deepEqual([layouts, width()], [[], squeezed])
  api.movePanel('outline', { group: 1 })
  await settled()
  assert.equal(width(), 500)
})

test('数据表：拖列宽时系统收走手指，回到原来的宽度', async () => {
  rectOf = () => box(0, 0, 400, 300)
  const told: any[] = []
  show(() => DataTable({ columns: [{ key: 'a', width: 120, resizable: true }, { key: 'b', width: 120 }], columnResizable: true, data: [{ a: 1, b: 2 }], onColumnResize: (e: any) => told.push(e.width ?? e) } as any))
  await settled()
  const [handle] = handles()
  assert.ok(handle)
  await pull(handle, 40, 'onResponderTerminate')
  await settled()
  assert.equal(told.at(-1) ?? 120, 120)
})

test('很小的步长：对齐、写出来、加一步都不丢掉', () => {
  const r = new Range(0, 1e-8, 1e-10)
  assert.equal(r.snap(2.1e-10), 2e-10)
  assert.equal(r.format(1e-10), '0.0000000001')
  assert.equal(numberText(1e-7), '0.0000001')
  assert.equal(numberText(-1.5e-7), '-0.00000015')
  assert.equal(numberText(1.5e21), '1500000000000000000000')
  assert.equal(stepped('0', true, 1e-10, null, null), '0.0000000001')
})

test('表情：土耳其文的 i 不分有没有点、大小写', async () => {
  registerHooks({ load: (url, context, next) => (url.endsWith('.tsv') ? { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify('😀\t0\t1.0\t\tgrinning face\tface\n👍️\t1\t0.6\t\tthumbs up\thand')}` } : next(url, context)) })
  const { EmojiPicker } = await import('../../src/runtime/base/emoji.ts')
  assert.equal(fold('IŞIK'), 'işik')
  const query = signal('')
  let lit = ''
  show(() => EmojiPicker({ get query() { return query() }, annotations: [{ emoji: '😀', label: 'İLHAM', keywords: ['IŞIK'] }], onHighlightChange: (e: any) => void (lit = e.highlighted?.base ?? '') } as any))
  for (const [text, found] of [['ilham', '😀'], ['İlham', '😀'], ['ışık', '😀'], ['IŞIK', '😀'], ['thumbs', '👍️'], ['ilhamx', '']]) {
    query.set(text)
    await sleep(5)
    assert.equal(lit, found, text)
  }
})

/** 时间框里打字：框里的字前面接上新打的。 */
const typeTime = (text: string) => {
  const [field] = find(page, (n) => n.tag === 'input' && n.props.accessibilityLabel === '时间')
  emit(field, 'onFocus', {})
  for (const c of text) emit(field, 'onChange', { value: field.props.value + c })
}
const press = async (label: string) => {
  emit(find(page, (n) => n.props.role === 'button' && n.props.accessibilityLabel === label).at(-1)!, 'onPress', {})
  await settled()
}

test('日期选择：没选日子时改的时间留给第一次选的日子；放弃的改动不跟着旧值回来', async () => {
  rectOf = () => box(0, 0, 390, 800)
  const said: any[] = []
  show(() => DatePicker({ defaultOpen: true, defaultMonth: '2026-10-01', timePrecision: 'minute', timeAccessibilityLabel: '时间', trigger: h('view'), onChange: (e: any) => said.push(e.value) } as any))
  await settled()
  typeTime('09')
  assert.deepEqual(said, [])
  await press('2026-10-14')
  assert.deepEqual(said, ['2026-10-14T09:00'])

  page.children.length = 0
  const value = signal<any>('2026-10-14T00:00')
  show(() => DatePicker({ defaultOpen: true, timePrecision: 'minute', timeAccessibilityLabel: '时间', trigger: h('view'), get value() { return value() }, onChange: (e: any) => value.set(e.value) } as any))
  await settled()
  typeTime('09')
  assert.equal(value(), '2026-10-14T09:00')
  value.set('2026-10-14T00:00')
  await settled()
  await press('2026-10-15')
  assert.equal(value(), '2026-10-15T00:00')
})

test('组合框：盖着选中的标题打的字全是查询，接在后面打的只算新的', async () => {
  const items = [{ value: 'rust', title: 'Rust' }, { value: 'ruby', title: 'Ruby' }]
  const after = async (before: [number, number] | null, caretFirst: boolean, prepare = (_: Node, __: any) => {}) => {
    page.children.length = 0
    const value = signal(['rust'])
    let query = ''
    show(() => Combobox({ items, get value() { return value() }, onQueryChange: (e: any) => void (query = e.query) } as any))
    await sleep(5)
    const [field] = find(page, (n) => n.tag === 'input')
    if (before) emit(field, 'onSelectionChange', { start: before[0], end: before[1] })
    prepare(field, value)
    const caret = () => emit(field, 'onSelectionChange', { start: 5, end: 5 })
    if (caretFirst) caret()
    emit(field, 'onChange', { value: 'Rusty' })
    if (!caretFirst) caret()
    return query
  }
  for (const caretFirst of [false, true]) {
    assert.equal(await after([0, 4], caretFirst), 'Rusty')
    assert.equal(await after([3, 4], caretFirst), 'Rusty')
    assert.equal(await after([4, 4], caretFirst), 'y')
    assert.equal(await after(null, caretFirst), 'y')
  }
  // 换过别的标题再换回来：以前选中的不算。
  assert.equal(await after([0, 4], false, (_, value) => { value.set(['ruby']); value.set(['rust']) }), 'y')
  // 得到焦点时全选；再点一下，光标落在末尾。
  assert.equal(await after(null, false, (field) => emit(field, 'onFocus', {})), 'Rusty')
  assert.equal(await after(null, false, (field) => { emit(field, 'onFocus', {}); emit(field, 'onPress', {}); emit(field, 'onPress', {}) }), 'y')
})

test('列表：露出第一行、最后一行时，两头的留白也露出来', async () => {
  let scroller: Node | undefined
  const top = () => scroller?.own?.offset.y ?? 0
  // 40 行，每行 20 高，上下各留 8；视口 200 高。
  rectOf = (node, name) => {
    if (name === 'w') return box(0, -top(), 300, 816)
    if (node.props.role === 'option') return box(0, 8 + 20 * Number(node.props.accessibilityLabel) - top(), 300, 20)
    return box(0, 0, 300, 200)
  }
  const value = signal('39')
  const open = signal(false)
  show(() => Select({ get open() { return open() }, get value() { return value() }, items: Array.from({ length: 40 }, (_, i) => ({ value: String(i), title: String(i) })), trigger: h('view') } as any))
  await settled()
  const reopen = async (key: string) => {
    open.set(false)
    await sleep(500)
    value.set(key)
    open.set(true)
    await sleep(10)
    // 弹出的面板由别的组件实例画。
    walk(page, (n) => void islands.set(n.id, host))
    scroller = find(page, (n) => n.tag === 'scroll').at(-1)
    await sleep(200)
    return top()
  }
  assert.equal(await reopen('39'), 616)
  assert.equal(await reopen('20'), 228)
  // 关了再开，选中的还是那一行：列表是新的，也要滚过去。
  assert.equal(await reopen('20'), 228)
  assert.equal(await reopen('0'), 0)
})

test('插槽：别的组件把触发器传下来时，角色、状态、标签和点击都在应用的元素上', async () => {
  const log: string[] = []
  const [busy, other] = [signal(false), signal<string | null>('one')]
  /** 自己不画东西，只把应用给的触发器传给里面的弹层。 */
  const Styled = (props: any) => Popover({ get trigger() { return props.trigger }, onOpenChange: (e: any) => log.push(`open:${e.open}`), get children() { return h('view', { testID: 'content' }) } })
  let made = 0
  show(() => Styled({
    get trigger() {
      const name = other()
      if (!name) return null
      made++
      const node = h('view', { testID: name, role: 'button', accessibilityLabel: `按钮 ${name}`, onPress: () => log.push(`press:${name}`) })
      bindProp(node, 'accessibilityState', () => ({ busy: busy(), expanded: false }))
      return node
    },
  }))
  await settled()
  const one = find(page, (n) => n.props.testID === 'one')[0]
  assert.deepEqual([made, one.props.role, one.props.accessibilityLabel, one.props.accessibilityState], [1, 'button', '按钮 one', { busy: false, expanded: false, hasPopup: true }])
  emit(one, 'onPress', {})
  await settled()
  // 组件的先运行。
  assert.deepEqual(log, ['open:true', 'press:one'])
  assert.equal((one.props.accessibilityState as any).expanded, true)
  assert.equal(find(page, (n) => n.props.testID === 'content').length, 1)
  // 应用以后改自己的状态，两边合在一起。
  busy.set(true)
  assert.deepEqual(one.props.accessibilityState, { busy: true, expanded: true, hasPopup: true })
  // 清空、换一个元素：新的接着用，旧的不再听。
  other.set(null)
  await settled()
  other.set('two')
  await settled()
  const two = find(page, (n) => n.props.testID === 'two')[0]
  assert.equal((two.props.accessibilityState as any).expanded, true)
  log.length = 0
  emit(two, 'onPress', {})
  assert.deepEqual(log, ['open:false', 'press:two'])
  // 触发器是按钮组件时也一样。
  page.children.length = 0
  log.length = 0
  show(() => Styled({ trigger: Button({ testID: 'button', busy: true, onPress: () => log.push('press:button') }) }))
  await settled()
  const button = find(page, (n) => n.props.testID === 'button')[0]
  emit(button, 'onPress', {})
  assert.deepEqual([log, button.props.accessibilityState], [['open:true', 'press:button'], { selected: false, busy: true, expanded: true, hasPopup: true }])
})

test('插槽：组件拿走时，元素上还是应用自己写的', async () => {
  const taken = signal(true)
  const node = h('view', { role: 'link', accessibilityLabel: '自己的', onPress: () => {} })
  show(() => () => (taken() ? Select({ items: [], trigger: node, accessibilityLabel: '选一个', disabled: true } as any) : node))
  await settled()
  assert.deepEqual([node.props.role, node.props.accessibilityLabel, node.props.disabled], ['combobox', '选一个', true])
  taken.set(false)
  await settled()
  assert.deepEqual([node.props.role, node.props.accessibilityLabel, node.props.disabled, node.props.accessibilityState, node.extra?.size ?? 0], ['link', '自己的', undefined, undefined, 0])
})

test('按下：移动时外面拿走手势，里面的按下到此为止，不算点击也不算长按', async () => {
  rectOf = () => box(0, 0, 300, 300)
  for (const claims of ['onMoveShouldSetResponder', 'onStartShouldSetResponder']) {
    const heard: string[] = []
    const hear = (name: string) => () => void heard.push(name)
    let inner!: Node
    show(() => h('view', { [claims]: () => true, onResponderGrant: hear('grant') }, () => (inner = h('view', { delayLongPress: 300, onPress: hear('press'), onPressUp: hear('up'), onLongPress: hear('long') }) as Node)))
    await settled()
    const at = (x: number) => {
      const t = { identifier: 1, clientX: x, clientY: 10 }
      return { timeStamp: `${claims}${x}`, changedTouches: [t], touches: [t] }
    }
    touches.start(inner.id, at(10))
    await settled()
    // 没有超出点击的范围。
    touches.move(at(14))
    await settled()
    const taken = claims.startsWith('onMove')
    if (taken) assert.deepEqual(heard, ['up', 'grant'])
    touches.end(at(15), false)
    touches.tap(inner.id, at(15))
    await sleep(320)
    assert.deepEqual(heard, taken ? ['up', 'grant'] : ['grant', 'up', 'press'], claims)
  }
})
test('导航：页面里的导航栈，外面已经有标题时不再让开状态栏', async () => {
  const before = config.navigation
  config.navigation = 'custom'
  safeArea.set({ top: 44, right: 0, bottom: 0, left: 0 })
  const bars = signal(true)
  show(() => {
    const page = (title: string, shown: () => boolean, children: () => any) => () => NavPage({ headerTitle: title, get headerVisible() { return shown() }, get children() { return children() } })
    const inner = createNavStack(['b'])
    return NavStack({ state: createNavStack(['a']), children: page('外', () => bars(), () => NavStack({ state: inner, children: page('里', () => true, () => null) })) })
  })
  await settled()
  const tops = () => find(page, (n) => n.tag === 'headeritem').map((n) => n.props.style.paddingTop)
  assert.deepEqual(tops(), [44, 0])
  bars.set(false)
  await settled()
  assert.deepEqual(tops(), [44])
  config.navigation = before
  safeArea.set({ top: 0, right: 0, bottom: 0, left: 0 })
})
test('滚动区：拖到一半不让滚了，也报 onScrollDragEnd，只报一次', async () => {
  const heard: string[] = []
  const on = signal(true)
  let scroller!: Node
  rectOf = () => box(0, 0, 300, 400)
  show(() => (scroller = h('scroll', { scrollable: () => on(), ...Object.fromEntries(['onScrollDragStart', 'onScrollDragEnd', 'onMomentumStart', 'onScrollEnd'].map((name) => [name, () => void heard.push(name)])) }) as Node))
  await settled()
  scrolls.dragStart(scroller)
  scrolls.scrolled(scroller, { scrollLeft: 0, scrollTop: 50, scrollWidth: 300, scrollHeight: 2000 })
  on.set(false)
  await settled()
  assert.deepEqual(heard, ['onScrollDragStart', 'onScrollDragEnd'])
  scrolls.scrolled(scroller, { scrollLeft: 0, scrollTop: 60, scrollWidth: 300, scrollHeight: 2000 })
  scrolls.dragEnd(scroller)
  await sleep(150)
  assert.deepEqual(heard, ['onScrollDragStart', 'onScrollDragEnd', 'onScrollEnd'])
})

test('group：`data-*` 变了，里面 `group-data-*` 的样式跟着变', async () => {
  const on = signal<any>(undefined)
  let inner!: Node
  show(() => h('view', { class: 'group', 'data-dragging': on }, (inner = h('view', { class: 'group-data-dragging:opacity-50' }))))
  await sleep(5)
  assert.doesNotMatch(inner.data!.s, /opacity:0.5/)
  on.set('')
  await sleep(5)
  assert.match(inner.data!.s, /opacity:0.5/)
  on.set(undefined)
  await sleep(5)
  assert.doesNotMatch(inner.data!.s, /opacity:0.5/)
})

test('滚动区：一开始的 zoomScale 就画出来', async () => {
  const node = h('scroll', { zoomScale: 2, maximumZoomScale: 3 })
  show(() => node)
  await sleep(5)
  assert.match((node.data as any).w, /scale\(2\)/)
})

test('滚动区：还没有滚动时，不改 scrollValue 原来的值', async () => {
  const value = createAnimatedValue(7)
  const node = h('scroll', { scrollValue: value })
  show(() => node)
  await sleep(5)
  assert.equal(await value.getValue(), 7)
  scrolls.scrolled(node, { scrollLeft: 0, scrollTop: 20, scrollWidth: 100, scrollHeight: 400 })
  assert.equal(await value.getValue(), 20)
})

test('验证码：masked 时系统的输入框也藏起文字', async () => {
  let node!: Node
  show(() => (node = OtpInput({ length: 4, masked: true, value: '12' })))
  await sleep(5)
  assert.equal((find(node, (n) => n.tag === 'input')[0].data as any).f.pw, true)
})

test('滚动条：藏着时整条不接触摸，显示时轨道让触摸穿过去，只有滑块能拖', async () => {
  const target = h('scroll', null)
  let bar!: Node
  show(() => [target, (bar = Scrollbar({ scroll: target, mode: 'always' }))])
  await sleep(5)
  const chain = () => find(bar, () => true).map((n) => n.sheet.pointerEvents)
  assert.deepEqual(chain(), ['none', 'none', 'none', undefined])
  // `w` 是滚动区里面那一层。
  rectOf = (_, part) => box(0, 0, 100, part === 'w' ? 400 : 100)
  await sleep(80)
  await resized()
  target.own.heard.forEach((run: any) => run())
  await sleep(5)
  assert.deepEqual(chain(), ['box-none', 'box-none', 'box-none', undefined])
  rectOf = () => null
})

test('弹层、一屏也带上无障碍属性', () => {
  const node = h('modal', { accessibilityLabel: '设置' })
  const out: any = { k: 'v' }
  common(node, out)
  assert.equal(out.k, 'a')
  assert.equal(out.y.l, '设置')
})

test('读屏：accessible 把里面的文字合成一个来读，文字变了跟着变', async () => {
  const count = signal(1)
  const node = h('view', { accessible: true }, h('text', null, '未读'), h('text', null, () => String(count())))
  show(() => node)
  await sleep(5)
  assert.deepEqual([(node.data as any).k, (node.data as any).y.l], ['a', '未读 1'])
  count.set(2)
  await sleep(5)
  assert.equal((node.data as any).y.l, '未读 2')
})

test('滚动：scrollEventThrottle 压着的位置到时间才报；听了停下的，停下时先报', async () => {
  const run = async (more: any) => {
    const log: any[] = []
    const node = h('scroll', { scrollEventThrottle: 400, onScroll: (e: any) => log.push(e.offset.y), ...more(log) })
    show(() => node)
    await settled()
    for (const scrollTop of [100, 200]) scrolls.scrolled(node, { scrollLeft: 0, scrollTop, scrollWidth: 300, scrollHeight: 5000 })
    await sleep(250)
    const before = [...log]
    await sleep(250)
    return [before, log]
  }
  assert.deepEqual(await run(() => ({})), [[100], [100, 200]])
  assert.deepEqual(await run((log: any[]) => ({ onScrollEnd: () => log.push('停') })), [[100, 200, '停'], [100, 200, '停']])
})

test('滚动动画：半路没有动静时不算停下，到了才报；到不了的过一会儿也报', async () => {
  rectOf = () => ({ left: 0, top: 0, width: 300, height: 200 })
  const log: number[] = []
  const node = h('scroll', { onScrollEnd: (e: any) => log.push(e.offset.y) }) as Node
  show(() => node)
  await settled()
  const at = (scrollTop: number) => scrolls.scrolled(node, { scrollLeft: 0, scrollTop, scrollWidth: 300, scrollHeight: 5000 })
  at(1)
  await sleep(200)
  log.length = 0
  node.scrollTo({ y: 900 })
  at(300)
  await sleep(300)
  assert.deepEqual(log, [])
  at(900)
  await sleep(200)
  assert.deepEqual(log, [900])
  node.scrollTo({ y: 1500 })
  at(1200)
  await sleep(1000)
  assert.deepEqual(log, [900, 1200])
})
