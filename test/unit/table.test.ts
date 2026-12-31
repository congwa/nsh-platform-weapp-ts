// 数据表：选中、加载、列宽、移动列和复制。用例和期望值来自官方 `nsh-base/tests/base/data_table.rs`。
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import './setup.ts'
import { Columns } from '../../src/runtime/base/table-columns.ts'
import { DataTable } from '../../src/runtime/base/table.ts'
import { emit, Node, walk } from '../../src/runtime/core/node.ts'
import { root, signal, untracked } from '../../src/runtime/core/reactive.ts'
import { h, insert } from '../../src/runtime/core/rt.ts'
import { commit, islands, live, mount, onWake, resetTree, setRoot } from '../../src/runtime/core/tree.ts'
import '../../src/runtime/elements/scroll.ts'
import { scrolls } from '../../src/runtime/input/scroll.ts'
import '../../src/runtime/elements/view.ts'

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
/** 每个节点都这么大：表格只量自己。 */
const size = { left: 0, top: 0, width: 600, height: 140 }
/** 滚动区里面有多宽。 */
let content = 600
let copied = ''
const query = {
  createSelectorQuery() {
    const ids: string[] = []
    const q: any = {
      in: () => q,
      select: (selector: string) => (ids.push(selector), q),
      boundingClientRect: () => q,
      exec: (done: (list: any[]) => void) => setTimeout(() => done(ids.map((id) => live.get(+id.slice(2)) && (id[1] === 'w' ? { ...size, width: content } : size))), 0),
    }
    return q
  },
  setClipboardData({ data, success }: any) {
    copied = data
    success?.({})
  },
}
;(globalThis as any).wx = new Proxy((globalThis as any).wx, { get: (wx, key) => (query as any)[key] ?? wx[key] })
onWake(() => queueMicrotask(commit))
let page: Node
beforeEach(async () => {
  await sleep(20)
  resetTree()
  page = new Node('view')
  setRoot(page)
  islands.set(page.id, {
    setData: (_: any, done: () => void) => void setTimeout(() => {
      done()
      // 滚动区滚到了要它去的地方。
      for (const n of find((n) => n.tag === 'scroll')) scrolls.scrolled(n, { scrollLeft: Math.min(n.own.aim[0], content - size.width), scrollTop: 0 })
    }, 0),
  } as any)
  mount(page)
})
const settled = async () => {
  for (let i = 0; i < 30; i++) await sleep()
}
const find = (test: (n: Node) => boolean) => {
  const out: Node[] = []
  walk(page, (n) => void (test(n) && out.push(n)))
  return out
}
/** 挂上一张表，等它量好。 */
async function table(props: any) {
  let api: any
  root(() => insert(page, untracked(() => DataTable(Object.defineProperties({ ref: (r: any) => void (api = r) }, Object.getOwnPropertyDescriptors(props)))) as any))
  await settled()
  return api
}
const shows = (text: string) => {
  let n: Node | null = find((n) => n.tag === 'raw' && n.props.text === text)[0]
  while (n && !n.hears('onPress')) n = n.parent
  return n!
}
const columns = (...keys: string[]) => keys.map((key) => ({ key }))

test('加载更多：换成同样多的另一批行时再要一次，失败的不重复要', async () => {
  const rows = signal(20)
  let loads = 0
  await table({
    columns: columns('n'), get data() { return Array.from({ length: rows() }, (_, n) => ({ n })) }, hasMore: true, loadMoreThreshold: 18,
    onLoadMore: () => void (++loads === 1 && rows.set(40)),
  })
  assert.deepEqual([loads, rows()], [1, 40])
  rows.set(20)
  await settled()
  assert.equal(loads, 2)

  const loading = signal(false)
  let tries = 0
  await table({ columns: columns('n'), data: Array.from({ length: 20 }, (_, n) => ({ n })), get hasMore() { return !loading() }, onLoadMore: () => (tries++, loading.set(true)) })
  assert.equal(tries, 1)
  loading.set(false)
  await settled()
  assert.equal(tries, 1)
})

test('选中：行、列还没有时先等着，有了再选中；用户自己选的不再等', async () => {
  const rows = signal<any[]>([])
  const api = await table({ columns: columns('symbol'), get data() { return rows() }, selection: { row: 1 } })
  const row = async () => (await api.selection())?.row ?? null
  const load = () => rows.set([{ symbol: 'AAPL' }, { symbol: 'MSFT' }])
  assert.equal(await row(), null)
  load()
  await settled()
  assert.equal(await row(), 1)
  // 再按一次同一行，行换掉以后也还会回来。
  emit(shows('MSFT'), 'onPress', {})
  rows.set([])
  assert.equal(await row(), null)
  load()
  await settled()
  assert.equal(await row(), 1)
  emit(shows('AAPL'), 'onPress', {})
  assert.equal(await row(), 0)
  rows.set([])
  load()
  assert.equal(await row(), null)

  const shown = signal(columns('loading'))
  const other = await table({ get columns() { return shown() }, data: [{ symbol: 'AAPL' }], selection: { column: 1 } })
  const column = async () => (await other.selection())?.column ?? null
  assert.equal(await column(), null)
  shown.set(columns('symbol', 'last'))
  assert.equal(await column(), 1)
  shown.set([])
  assert.equal(await column(), null)
  shown.set(columns('symbol', 'last'))
  assert.equal(await column(), 1)
  // 显示着的跟着列的 `key` 走。
  shown.set(columns('last', 'symbol'))
  assert.equal(await column(), 0)

  // 没有等到之前应用清掉，就不再选。
  const late = signal<any[]>([])
  const cleared = await table({ columns: columns('symbol'), get data() { return late() }, selection: { row: 1 } })
  cleared.select(null)
  late.set([{}, {}])
  assert.equal(await cleared.selection(), null)
})

test('列宽：把报出来的宽度写回来，拖动接着走，也不再分剩下的宽度', async () => {
  const made = (a: number, old?: Columns) => new Columns([{ key: 'a', width: a, grow: 1 }, { key: 'b', width: 100, grow: 1 }], old)
  const c = made(100)
  c.setRoom(400)
  c.setWidth(0, 150)
  assert.deepEqual(c.widths, [150, 250])
  assert.deepEqual(made(150, c).widths, [150, 250])
  // 应用换成别的宽度：从那里再分。
  assert.deepEqual(made(120, c).widths, [210, 190])

  const widths = signal<any>({ a: 100, b: 100 })
  let resizes = 0
  const api = await table({
    get columns() { return ['a', 'b'].map((key) => ({ key, width: widths()[key], grow: 1 })) }, data: [{ a: 1 }],
    onColumnResize: (e: any) => (resizes++, widths.set({ ...widths(), [e.key]: e.width })),
  })
  const handle = find((n) => n.props.testID === 'resize:a')[0].parent!
  assert.deepEqual(await api.columnWidths(), [300, 300])
  emit(handle, 'onResponderGrant', { pageX: 300 })
  for (const pageX of [290, 260, 240]) {
    emit(handle, 'onResponderMove', { pageX })
    await settled()
  }
  assert.deepEqual([await api.columnWidths(), resizes, handle.mounted], [[240, 360], 3, true])
})

/** 两边固定的列之间放得下四列，一共十二列会滚。 */
async function wide() {
  const list = signal(Array.from({ length: 14 }, (_, i) => ({ key: `c${i}`, width: 100, fixed: i === 0 ? 'left' : i === 13 ? 'right' : undefined })))
  const moves: string[] = []
  content = 1400
  const api = await table({
    get columns() { return list() }, data: [{}, {}], classes: { moveIndicator: 'bg-black' },
    onColumnMove: (e: any) => void moves.push(`${e.key} ${e.from}->${e.to}`),
  })
  return {
    moves, list,
    x: async () => (await api.scrollOffset()).x,
    line: () => find((n) => n.props.class === undefined ? false : String(n.props.class).includes('bg-black')).length,
    hold(name: string, from: number, to: number) {
      const title = shows(name)
      emit(title, 'onTouchStart', { pageX: from })
      emit(title, 'onResponderMove', { pageX: to })
      return title
    },
  }
}

test('移动列：按在边上时一直滚到头，松手只放一次', async () => {
  const t = await wide()
  // 固定的列不滚。
  const fixed = t.hold('c0', 20, 496)
  await sleep(160)
  assert.equal(Math.round(await t.x()), 0)
  emit(fixed, 'onResponderRelease', {})
  assert.deepEqual(t.moves, [])

  let title = t.hold('c1', 120, 496)
  await sleep(1500)
  assert.deepEqual([Math.round(await t.x()), t.moves, title.mounted, t.line()], [800, [], true, 1])
  emit(title, 'onResponderRelease', {})
  assert.deepEqual(t.moves, ['c1 1->12'])
  await settled()
  title = t.hold('c1', 420, 104)
  await sleep(1500)
  assert.equal(Math.round(await t.x()), 0)
  emit(title, 'onResponderRelease', {})
  assert.deepEqual(t.moves, ['c1 1->12', 'c1 12->1'])
})

for (const change of [false, true]) test(`移动列：${change ? '列变了' : '取消'}就停下，不接着滚`, async () => {
  const t = await wide()
  const title = t.hold('c1', 120, 496)
  await sleep(160)
  if (change) t.list.set(t.list().map((c, i) => (i ? c : { ...c, title: 'Left' })))
  else emit(title, 'onResponderTerminate', {})
  const at = await t.x()
  assert.ok(at > 0 && at < 800, String(at))
  // 列变了以后手指还在动，也不重新拖起来。
  if (change) emit(title, 'onResponderMove', { pageX: 497 })
  await sleep(200)
  if (change) emit(title, 'onResponderRelease', {})
  assert.deepEqual([await t.x(), t.moves, t.line()], [at, [], 0])
})

test('复制：多个格子按制表符分开，一个格子照原样', async () => {
  const api = await table({
    cellSelectable: true, rowSelectable: true, columnSelectable: true, rowCount: 7, dataStart: 1,
    columns: [{ key: 'outside' }, { key: 'first' }, { key: 'last', fixed: 'right' }, { key: 'hidden', hidden: true }, { key: 'middle', selectable: false }],
    data: [
      { first: '  a  b  ', middle: '   ', last: '\t', hidden: 'skip' },
      { first: 'line\nbreak', middle: 'crlf\r\nend', last: 'tab\tcell' },
      { first: '\na', middle: 'a\n', last: '\n' },
      { first: '   \n   ', middle: '<tag> & "q"', last: '' },
      { first: 'plain', middle: 'ok', last: 'end' },
    ],
  })
  const copy = (selection: any) => {
    api.select(selection)
    api.copy()
    return copied
  }
  assert.equal(copy({ range: { start: { row: 6, column: 2 }, end: { row: 0, column: 1 } } }), '\t\t\n  a  b  \t   \t"\t"\n"line\nbreak"\t"crlf\r\nend"\t"tab\tcell"\n"\na"\t"a\n"\t"\n"\n"   \n   "\t"<tag> & ""q"""\t\nplain\tok\tend\n\t\t')
  assert.equal(copy({ row: 1, column: 1 }), '  a  b  ')
  assert.equal(copy({ range: { start: { row: 1, column: 2 }, end: { row: 1, column: 2 } } }), '\t')
  assert.equal(copy({ row: 1 }), '\t  a  b  \t   \t\t')
})

test('格子里的按钮：旁边的视图写了 pointerEvents 也不在不收点按的节点里', async () => {
  let pressed = 0
  await table({
    columns: columns('a'), data: [{ a: 1 }],
    renderCell: () => h('view', null, h('view', { testID: 'button', onPress: () => void pressed++ }), h('view', { pointerEvents: 'auto' })),
  })
  const button = find((n) => n.props.testID === 'button')[0]
  for (let n = button.parent; n; n = n.parent) assert.ok(!['none', 'box-only'].includes(n.props.pointerEvents))
  emit(button, 'onPress', {})
  assert.equal(pressed, 1)
})
