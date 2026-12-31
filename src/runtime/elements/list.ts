// `List`：只创建屏幕附近的行。
//
// 行放在普通的文档流里：没有创建的行由上下留白和间距补上，量到的高度比估计的准时改留白。
// 离开屏幕的行先清空内容、留着高度，攒多了再一起去掉——每次去掉都要重发一遍先后。

import { batch, cleanup, computed, getOwner, renderEffect, root as rootOwner, runWithOwner, signal, untracked, type Owner, type Signal } from '../core/reactive.ts'
import { chainOf, defineCommands, defineElement, isNode, Node } from '../core/node.ts'
import { beforeCommit, env, place, touch, wakeUp, rtlAbove } from '../core/tree.ts'
import { insertInto, ref as setRef, spread } from '../core/rt.ts'
import { newScroll, scrollTo, type Scroll } from '../input/scroll.ts'
import { measureAll, remeasure } from '../services/measure.ts'
import type { Sheet } from '../style/css.ts'
import { contentSheet } from './scroll.ts'
import { common } from './view.ts'

const OWN = ['each', 'children', 'header', 'footer', 'empty', 'separator', 'initialScrollIndex', 'initialScrollAtEnd', 'keyExtractor', 'onViewableItemsChange', 'viewabilityConfig', 'estimatedItemSize', 'numColumns', 'inverted', 'maintainVisibleContentPosition', 'alignment', 'stickyHeaderIndices', 'stickyHeaderOffset', 'onLoadMore', 'loadMoreThreshold', 'onLoadMoreAtStart', 'loadMoreAtStartThreshold', 'onPrefetch', 'viewport', 'ref']
const SKIP = Object.fromEntries(OWN.map((key) => [key, true]))
/** 空行攒到这么多就去掉。 */
const MAX_IDLE = 60
/** `onPrefetch` 往前看几行。 */
const PREFETCH = 6

type Source = readonly any[] | { length: number; at(index: number): any; spliceFrom?(old: any): any }
const lengthOf = (each: Source) => (each ? Math.max(0, Math.trunc(Number(each.length)) || 0) : 0)
const itemAt = (each: Source, i: number) => (Array.isArray(each) ? each[i] : (each as any).at(i))

interface Cell {
  key: any
  line: number
  node: Node
  /** 每一列的序号。空行没有内容。 */
  index: Signal<number>[]
  dispose: (() => void) | null
  idle: boolean
  lead: number
}
interface Extra { node: Node; dispose(): void }

/** 总数没变，前面是新来的一页：原来的开头两行一起往下移，末尾去掉同样多的行（最后几行没动的也算）。 */
export function pageOnTop(old: any[], next: any[]): boolean {
  const { length } = old
  if (next.length !== length) return false
  let end = length
  while (end && Object.is(old[end - 1], next[end - 1])) end--
  const by = next.indexOf(old[0])
  return by > 0 && by + 1 < end && next[by + 1] === old[1] && next[end - 1] === old[end - 1 - by] && !old.slice(end - by, end).includes(next[0]) && old.indexOf(next[0]) < 0
}

export class ListState {
  props: any
  node: Node
  /** 行的上级：上下留白在它的内边距里。 */
  win = new Node('listwindow')
  owner: Owner | null = getOwner()
  data: Signal<Source> = signal<Source>([], { equals: false })
  count = 0
  cells = new Map<any, Cell>()
  order: Cell[] = []
  sizes = new Map<any, number>()
  keys: any[] | null = null
  offsets: Float64Array | null = null
  extras: Record<string, Extra | null> = {}
  /** 滚动它的滚动区：自己，或外面的（`viewport="parent"`）。 */
  scroller: Node | null = null
  origin = 0
  top = 0
  bottom = 0
  /** 看得见的第一行，和它的开头离视口开头多远。 */
  anchor: { key: any; delta: number } | null = null
  /** 滚动的目标。途中量到更准的高度时，跟着改。 */
  pinned: { index: number; viewPosition: number; viewOffset: number; until: number; end?: boolean; animated?: boolean } | null = null
  following = false
  /** 不是用户滚的，却离开了末尾：多半是视口刚变高、微信把位置夹住了。离内容末尾这么远，量到新的视口再定还跟不跟。 */
  doubt: { left: number; tries: number } | null = null
  direction = 1
  wasAt = 0
  visible: [number, number] = [-1, -1]
  told: [number, number] = [-1, -1]
  viewTimer: any = null
  prefetched: [number, number] | null = null
  nearEnd = -1
  nearStart = true
  moved = false
  /** 位置被用户或应用改过：靠近开头时才加载前一页。 */
  approached = false
  keeping = false
  started = false

  constructor(props: any) {
    this.props = props
    this.node = new Node(this.outside ? 'listbox' : 'scroll')
    this.node.own = newScroll()
    this.node.own.list = this
    this.win.own = { list: this }
    this.node.own.flip = this.inverted
  }
  get outside() { return this.props.viewport === 'parent' }
  get inverted() { return !!this.props.inverted && !this.outside }
  get horizontal() { return !!this.props.horizontal }
  get columns() { return this.horizontal ? 1 : Math.max(1, Math.trunc(this.props.numColumns) || 1) }
  get lines() { return Math.ceil(this.count / this.columns) }
  get estimate() { return this.props.estimatedItemSize > 0 ? this.props.estimatedItemSize : 50 }
  get inner(): Sheet { return this.node.own.inner || {} }
  /** 横向、从右到左：第一项在右边。 */
  get rtl() { return this.horizontal && !!this.node.own.rtl }
  /** 外面的滚动区从左边数，列表从开头数。 */
  main(x: number) { return this.rtl && this.outside && this.scroller?.rect ? Math.max(0, (this.scroll.content?.width || 0) - this.scroller.rect.width) - x : x }
  get gap() { return Number(this.horizontal ? this.inner.columnGap : this.inner.rowGap) || 0 }
  get viewportSize() {
    const { rect } = (this.outside ? this.scroller : this.node) || {}
    const size = rect && (this.horizontal ? rect.width : rect.height)
    return size > 0 ? size : this.horizontal ? env.width : env.height
  }
  get scroll(): Scroll | null { return this.scroller?.own || null }
  /** 视口的开头在内容里的位置（翻转的列表从底部算）。 */
  get at() { return this.scroll ? (this.horizontal ? this.main(this.scroll.offset.x) : this.scroll.offset.y) - this.origin : -this.origin }
  get stickies(): number[] { return this.columns === 1 && !this.inverted ? this.props.stickyHeaderIndices || [] : [] }

  extraSize(role: string) {
    const { rect } = this.extras[role]?.node || {}
    const size = rect ? (this.horizontal ? rect.width : rect.height) : 0
    return size > 0 ? size + this.gap : 0
  }
  /** 第一行前面有多少内容。 */
  get lead() {
    const pad = Number(this.inner[this.inverted ? 'paddingBottom' : this.horizontal ? (this.rtl ? 'paddingRight' : 'paddingLeft') : 'paddingTop']) || 0
    return pad + this.extraSize('header')
  }

  // 数据 --------------------------------------------------------------------

  keyOf(line: number) {
    if (this.columns > 1 || !this.keys) return line
    return this.keys[line]
  }
  setItems(next: Source) {
    const old = untracked(this.data)
    const count = lengthOf(next)
    const was = this.keys
    // 有行换掉或挪动过；只在末尾加行不算。
    let changed: boolean
    if (Array.isArray(next)) {
      const { keyExtractor } = this.props
      if (typeof keyExtractor === 'function') this.keys = next.map((item, i) => keyExtractor(item, i))
      else {
        // 数字和字符串可能重复：加上是第几个。
        const seen = new Map<any, number>()
        this.keys = next.map((item) => {
          if (typeof item === 'object' && item !== null && !seen.has(item)) {
            seen.set(item, 1)
            return item
          }
          const n = seen.get(item) || 0
          seen.set(item, n + 1)
          return n ? `${String(item)}#${n}` : typeof item === 'object' ? `#${n}` : `${typeof item}:${String(item)}`
        })
      }
      changed = !was || was.some((key, i) => !Object.is(key, this.keys[i]))
    } else {
      this.keys = null
      changed = this.shift(old, next, count)
    }
    this.count = count
    this.offsets = null
    // 前面来了一页、末尾去掉同样多的行：总数没变，也要能再问下一页。太短的列表离不开开头，不再问。
    if (this.loadedAt === count && this.columns === 1 && was && this.keys && pageOnTop(was, this.keys) && this.total > this.viewportSize * (1 + (this.props.loadMoreAtStartThreshold ?? 1))) this.loadedAt = -1
    const lines = this.lines
    const at = new Map<any, number>()
    if (this.keys && this.columns === 1) this.keys.forEach((key, i) => at.set(key, i))
    batch(() => {
      // 先定下行的新序号，再换数据：同一行不会先闪出别的内容。
      for (const cell of [...this.order]) {
        const line = this.keys && this.columns === 1 ? at.get(cell.key) : cell.key < lines ? cell.key : undefined
        if (line === undefined) this.remove(cell)
        else this.move(cell, line)
      }
      this.data.set(next)
    })
    this.order.sort((a, b) => a.line - b.line)
    if (this.sizes.size > lines * 2 + 200) for (const key of [...this.sizes.keys()]) if (!at.has(key) && this.keys && this.columns === 1) this.sizes.delete(key)
    if (changed) {
      this.prefetched = null
      this.nearEnd = -1
    }
    dirty.add(this)
    wakeUp()
  }
  /** 按序号取的数据：来源说明哪一段变了时，把后面的行挪过去。返回原有的行变没变。 */
  shift(old: Source, next: Source, count: number): boolean {
    if (old === next || !this.count) return false
    const from = typeof (next as any).spliceFrom === 'function' ? (next as any).spliceFrom(old) : null
    const [start, removed, inserted] = Array.isArray(from) ? from : from ? [from.at ?? from.index, from.removed, from.inserted] : count >= this.count ? [this.count, 0, count - this.count] : [count, this.count - count, 0]
    const changed = removed > 0 || (inserted > 0 && start < this.count)
    if (this.columns > 1) return changed
    const by = inserted - removed
    const moved = <T>(map: Map<any, T>) => {
      const out = new Map<any, T>()
      for (const [key, value] of map) {
        if (key < start) out.set(key, value)
        else if (key >= start + removed) out.set(key + by, value)
      }
      return out
    }
    for (const cell of [...this.order]) if (cell.key >= start && cell.key < start + removed) this.remove(cell)
    this.sizes = moved(this.sizes)
    this.cells = moved(this.cells)
    for (const [key, cell] of this.cells) cell.key = key
    if (this.anchor && this.anchor.key >= start + removed) this.anchor.key += by
    return changed
  }

  // 位置 --------------------------------------------------------------------

  sizeOf(line: number) { return this.sizes.get(this.keyOf(line)) ?? this.estimate }
  /** `offsets[i]`：第 i 行的开头；最后一项是全部行的长度加一个间距。 */
  layout(): Float64Array {
    if (this.offsets) return this.offsets
    const { lines, gap, estimate } = this
    const out = (this.offsets = new Float64Array(lines + 1))
    for (let i = 0; i < lines; i++) out[i + 1] = out[i] + (this.sizes.size ? this.sizeOf(i) : estimate) + gap
    return out
  }
  lineAt(position: number) {
    const offsets = this.layout()
    let [a, b] = [0, Math.max(0, this.lines - 1)]
    while (a < b) {
      const m = (a + b + 1) >> 1
      if (offsets[m] <= position) a = m
      else b = m - 1
    }
    return a
  }

  // 行 ----------------------------------------------------------------------

  indexOf = (line: number, column: number) => line * this.columns + column
  move(cell: Cell, line: number) {
    if (cell.line === line) return
    cell.line = line
    cell.index.forEach((index, column) => index.set(this.indexOf(line, column)))
    if (this.stickies.length) touch(cell.node)
  }
  remove(cell: Cell) {
    this.cells.delete(cell.key)
    this.order = this.order.filter((c) => c !== cell)
    cell.dispose?.()
    cell.dispose = null
  }
  /** 有内容的行。 */
  fill(cell: Cell) {
    if (cell.dispose) return
    const { columns, props } = this
    runWithOwner(this.owner, () =>
      rootOwner((dispose) => {
        cell.dispose = dispose
        cell.index = Array.from({ length: columns }, (_, column) => signal(this.indexOf(cell.line, column)))
        const render = (into: Node, index: Signal<number>) => {
          let last: any
          const item = computed(() => {
            const i = index()
            const each = this.data()
            if (i >= 0 && i < lengthOf(each)) last = itemAt(each, i)
            return last
          })
          const content = untracked(() => props.children(item, index))
          if (columns === 1 && 'separator' in props) {
            const inside = computed(() => index() < lengthOf(this.data()) - 1)
            const separator = computed(() => (inside() ? untracked(() => slotOf(props.separator)) : null))
            insertInto(into, this.inverted ? [separator, content] : [content, separator])
          } else insertInto(into, content)
        }
        if (columns === 1) render(cell.node, cell.index[0])
        else {
          const slots = cell.index.map((index) => {
            const column = new Node('listcolumn')
            // 最后一行可能不满。
            const there = computed(() => index() < lengthOf(this.data()))
            let made = false
            renderEffect(() => {
              if (!there() || made) return
              made = true
              untracked(() => render(column, index))
            })
            return column
          })
          place(cell.node, slots, [], null)
        }
      }),
    )
    cell.idle = false
    touch(cell.node)
  }
  /** 空行：只留高度。 */
  drain(cell: Cell) {
    if (!cell.dispose) return
    cell.dispose()
    cell.dispose = null
    place(cell.node, [], [...cell.node.children], null)
    cell.idle = true
    touch(cell.node)
  }
  make(line: number): Cell {
    const cell: Cell = { key: this.keyOf(line), line, node: new Node('listcell'), index: [], dispose: null, idle: true, lead: 0 }
    cell.node.own = { list: this, cell }
    this.cells.set(cell.key, cell)
    return cell
  }

  update() {
    const { lines, gap } = this
    if (!this.node.mounted && this.started) return
    const offsets = this.layout()
    const vp = this.viewportSize
    this.keep()
    const start = this.at - this.lead
    // `setData` 要时间：前进的方向多备一些。
    const near = vp * 0.5
    const [back, ahead] = this.direction > 0 ? [near, vp * 1.5] : [vp * 1.5, near]
    let [from, to] = [0, -1]
    if (lines) {
      from = this.lineAt(Math.max(0, start - back))
      to = this.lineAt(Math.max(0, start + vp + ahead))
    }
    const want = new Set<number>()
    for (let i = from; i <= to; i++) want.add(i)
    // 吸顶的行一直在。
    let stuck = -1
    const first = lines ? this.lineAt(Math.max(0, start)) : -1
    for (const i of this.stickies) if (i < lines && i <= first && i > stuck) stuck = i
    if (stuck >= 0) want.add(stuck)
    if (this.pinned && this.scroll?.gliding) this.pinned.until = Date.now() + 1000
    else if (this.pinned && this.pinned.until < Date.now()) this.pinned = null
    let changed = false
    for (const line of want) {
      let cell = this.cells.get(this.keyOf(line))
      if (!cell) {
        cell = this.make(line)
        this.order.push(cell)
        changed = true
      }
      this.fill(cell)
    }
    const farther = vp * 1.5
    for (const cell of this.order) {
      if (cell.idle || want.has(cell.line)) continue
      const [a, b] = [offsets[cell.line], offsets[cell.line + 1]]
      if (b > start - back - farther && a < start + vp + ahead + farther) continue
      this.drain(cell)
    }
    const idle = this.order.filter((c) => c.idle)
    if (idle.length > MAX_IDLE || idle.some((c) => !this.sizes.has(c.key))) {
      for (const cell of idle) this.remove(cell)
      changed = true
    }
    if (changed) this.order.sort((a, b) => a.line - b.line)
    // 没有创建的行：第一行之前、最后一行之后放进留白，中间的放进下一行的间距。
    const head = this.order[0]
    const tail = this.order[this.order.length - 1]
    const top = head ? offsets[head.line] : 0
    const bottom = lines ? offsets[lines] - (tail ? offsets[tail.line + 1] : 0) : 0
    let before = head ? head.line - 1 : -1
    for (const cell of this.order) {
      const lead = cell.line - before > 1 ? offsets[cell.line] - offsets[before + 1] : 0
      before = cell.line
      if (Math.abs(lead - cell.lead) < 0.5) continue
      cell.lead = lead
      touch(cell.node)
    }
    if (Math.abs(top - this.top) >= 0.5 || Math.abs(bottom - this.bottom) >= 0.5 || this.win.own.gap !== gap || this.win.own.empty !== !lines) {
      Object.assign(this, { top, bottom })
      Object.assign(this.win.own, { gap, empty: !lines })
      touch(this.win)
    }
    const nodes = this.order.map((c) => c.node)
    if (nodes.length !== this.win.children.length || nodes.some((n, i) => n !== this.win.children[i])) place(this.win, nodes, [...this.win.children], null)
    this.started = true
    if (!this.anchor && !this.pinned) this.settle()
    this.report(start, vp, from, to)
  }

  // 保持位置 ----------------------------------------------------------------

  get total() {
    const offsets = this.layout()
    const pad = Number(this.inner[this.inverted ? 'paddingTop' : this.horizontal ? (this.rtl ? 'paddingLeft' : 'paddingRight') : 'paddingBottom']) || 0
    return this.lead + Math.max(0, offsets[this.lines] - this.gap) + (this.extraSize('footer') || 0) + pad
  }
  get held() { return !!this.scroll && (this.scroll.dragging || this.scroll.momentum) }
  goTo(position: number, animated: boolean) {
    const { scroller } = this
    if (!scroller) return
    const to = Math.max(0, position + this.origin)
    if (this.horizontal) scrollTo(scroller, this.main(to), scroller.own.offset.y, animated)
    else scrollTo(scroller, scroller.own.offset.x, to, animated)
  }
  /** 上面的行变了多少，滚动位置就跟着变多少。 */
  keep() {
    if (!this.scroller || !this.started) return
    if (this.pinned) {
      const to = this.positionOf(this.pinned)
      if (Math.abs(to - this.at) > 0.5 && !this.scroll.gliding) this.goTo(to, false)
      return
    }
    const { anchor } = this
    if (!anchor || this.following || (this.inverted && (!this.props.onLoadMoreAtStart || this.at <= 1))) return
    if (!this.outside && this.at < 0) return
    const line = this.keys && this.columns === 1 ? this.cells.get(anchor.key)?.line : anchor.key
    if (line === undefined || line >= this.lines) return
    // 停在最前面时，新加在前面的行要露出来；往前翻页的列表除外。
    if (!this.outside && !this.inverted && this.at <= 0.5 && (line === 0 || !this.props.onLoadMoreAtStart)) return this.settle()
    const to = this.lead + this.layout()[line] - anchor.delta
    if (Math.abs(to - this.at) <= 0.5 || (this.outside && this.at < 0)) return
    if (this.scroll.gliding) return
    this.keeping = true
    this.goTo(to, false)
  }
  /** 位置是用户或应用定的：记下现在看着哪一行。 */
  settle() {
    const start = this.at - this.lead
    if (!this.lines) {
      this.anchor = null
      return
    }
    let line = this.lineAt(Math.max(0, start))
    const offsets = this.layout()
    // 只露出一部分的行算在上面。
    if (offsets[line] < start - 0.5 && line + 1 < this.lines && offsets[line + 1] < start + this.viewportSize) line++
    this.anchor = { key: this.keyOf(line), delta: offsets[line] - start }
  }
  get threshold() {
    const { alignment, maintainVisibleContentPosition: keep, initialScrollAtEnd } = this.props
    if (keep?.autoscrollToBottomThreshold !== undefined) return keep.autoscrollToBottomThreshold
    return alignment === 'bottom' ? 2 : initialScrollAtEnd && !this.moved ? 2 : -1
  }
  scrolled = () => {
    const { at } = this
    const moved = Math.abs(at - this.wasAt)
    if (moved > 0.5) this.direction = at > this.wasAt ? 1 : -1
    const back = at < this.wasAt
    this.wasAt = at
    if (this.held) {
      this.moved = true
      this.pinned = null
    }
    // 惯性、滚动条和应用要求的滚动也算离开过开头；`keep()` 只是补偿，不算。
    if (moved > 1 && !this.keeping) this.approached = true
    this.keeping = false
    const { threshold } = this
    // 动画到了：不再盯着目标，后面照旧跟着末尾或正在看的行。
    if (this.pinned?.animated && !this.scroll.gliding && this.landed(this.positionOf(this.pinned))) this.pinned = null
    if (threshold >= 0 && !this.inverted && !this.scroll.gliding) {
      const left = this.total - at
      const ends = left - this.viewportSize <= threshold + 0.5
      if (!ends && this.following && !this.held && !this.outside && (back || this.doubt)) {
        this.doubt = { left, tries: 0 }
        remeasure()
      } else {
        this.following = ends
        this.doubt = null
      }
    }
    if (!this.pinned) this.settle()
    dirty.add(this)
    wakeUp()
  }
  /** 量过一遍视口。 */
  checked() {
    if (!this.doubt) return
    if (this.doubt.left - this.viewportSize <= this.threshold + 0.5) {
      this.doubt = null
      this.measured()
    } else if (++this.doubt.tries > 1) {
      this.doubt = null
      this.following = false
    }
    // 这一遍可能是视口变高之前就开始量的。
    else remeasure()
  }
  attached() {
    this.scroller = this.outside ? chainOf(this.node.parent).find((n) => n.tag === 'scroll') || null : this.node
    this.scroller?.own.heard.add(this.scrolled)
    const { initialScrollIndex: index, initialScrollAtEnd, alignment } = this.props
    if (!this.outside && !this.inverted && (initialScrollAtEnd || alignment === 'bottom')) {
      this.following = true
      this.goTo(Math.max(0, this.total - this.viewportSize), false)
    } else if (typeof index === 'number' && index > 0) this.scrollToIndex({ index, animated: false })
    dirty.add(this)
    wakeUp()
  }
  detached() {
    this.scroller?.own?.heard.delete(this.scrolled)
    clearTimeout(this.viewTimer)
  }
  /** 量完大小。 */
  measured() {
    if (!this.node.mounted) return
    this.offsets = null
    if (this.following && !this.held && !this.doubt) {
      const far = Math.max(0, this.total - this.viewportSize)
      const step = far - this.at
      const animated = !!this.props.maintainVisibleContentPosition?.animated && this.moved && step >= this.viewportSize / 4
      if (step > 0.5) this.goTo(far, animated)
    }
    dirty.add(this)
    wakeUp()
  }
  positionOf({ index, viewPosition, viewOffset, end }: { index: number; viewPosition: number; viewOffset: number; end?: boolean }) {
    if (end && !this.outside) return Math.max(0, this.total - this.viewportSize)
    const line = Math.min(this.lines - 1, Math.max(0, Math.floor(index / this.columns)))
    const offsets = this.layout()
    const size = offsets[line + 1] - offsets[line] - this.gap
    const to = this.lead + offsets[line] - viewPosition * (this.viewportSize - size) - viewOffset
    return this.outside ? to : Math.max(0, Math.min(to, Math.max(0, this.total - this.viewportSize)))
  }
  /** 就在 `to`，看得见的行也都量过了。 */
  landed(to: number) {
    if (Math.abs(to - this.at) > 0.5) return false
    const start = this.at - this.lead
    for (let line = this.lineAt(Math.max(0, start)), last = this.lineAt(Math.max(0, start + this.viewportSize)); line <= last; line++) if (!this.sizes.has(this.keyOf(line))) return false
    return true
  }
  scrollToIndex({ index = 0, animated = true, viewPosition = 0, viewOffset = 0, end = false }: any = {}) {
    if (!this.lines) return
    this.pinned = { index: Math.max(0, Math.min(this.count - 1, index)), viewPosition: this.inverted ? 1 - viewPosition : viewPosition, viewOffset, until: Date.now() + 1000, end, animated }
    const to = this.positionOf(this.pinned)
    // 动画滚到已经在的地方：微信不会报任何滚动，不能留着目标等它。
    if (animated && this.scroll && !this.scroll.gliding && !this.held && this.landed(to)) {
      this.pinned = null
      this.scrolled()
      return
    }
    this.following = false
    this.goTo(to, animated)
    dirty.add(this)
    wakeUp()
  }
  async position() {
    await measureAll([this.node, ...this.order.map((c) => c.node)])
    if (!this.lines) return null
    const start = Math.max(0, this.at - this.lead)
    const line = this.lineAt(start)
    return { index: this.indexOf(line, 0), offset: start - this.layout()[line] }
  }

  // 事件 --------------------------------------------------------------------

  report(start: number, vp: number, head: number, tail: number) {
    const { props, lines, count } = this
    if (!this.node.mounted || !this.node.rect) return
    const offsets = this.layout()
    const later: (() => void)[] = []
    const toEnd = this.total - this.at - vp
    if (props.onLoadMore) {
      const near = toEnd <= (props.loadMoreThreshold ?? 1) * vp
      if (!near) this.nearEnd = -1
      else if (this.nearEnd !== count && count) {
        this.nearEnd = count
        later.push(() => this.props.onLoadMore?.())
      }
    }
    if (props.onLoadMoreAtStart) {
      const near = this.at <= (props.loadMoreAtStartThreshold ?? 1) * vp
      if (!near) this.nearStart = false
      else if (!this.nearStart && this.approached) {
        this.nearStart = true
        later.push(() => this.props.onLoadMoreAtStart?.())
      } else if (this.approached && this.nearStart && this.loadedAt !== count) later.push(() => this.props.onLoadMoreAtStart?.())
      if (near && this.approached) this.loadedAt = count
    }
    if (props.onPrefetch && tail >= head) {
      const [from, to] = this.direction > 0 ? [tail + 1, Math.min(tail + PREFETCH, lines - 1)] : [Math.max(0, head - PREFETCH), head - 1]
      const [a, b] = [from * this.columns, Math.min(count, (to + 1) * this.columns) - 1]
      const was = this.prefetched
      this.prefetched = from <= to ? [a, b] : null
      // 上次报过的不再报。
      const fresh = was && was[0] <= b && a <= was[1] ? [[a, was[0] - 1], [was[1] + 1, b]] : [[a, b]]
      for (const [first, last] of fresh) if (from <= to && first <= last) later.push(() => this.props.onPrefetch?.({ first, last }))
    }
    if (props.onViewableItemsChange) {
      const { itemVisibleThreshold: part, viewAreaCoverageThreshold: cover, minimumViewTime = 0 } = props.viewabilityConfig || {}
      let [first, last] = [-1, -1]
      for (let i = lines ? this.lineAt(Math.max(0, start)) : 0; i < lines && offsets[i] < start + vp; i++) {
        const size = offsets[i + 1] - offsets[i] - this.gap
        const seen = Math.min(offsets[i] + size, start + vp) - Math.max(offsets[i], start)
        const ok = part !== undefined ? seen >= part * size - 0.5 : cover !== undefined ? seen >= cover * vp - 0.5 || (seen >= size - 0.5 && size > 0) : seen > 0
        if (!ok) continue
        if (first < 0) first = i
        last = i
      }
      const next: [number, number] = first < 0 ? [-1, -1] : [this.indexOf(first, 0), Math.min(count - 1, this.indexOf(last, this.columns - 1))]
      if (next[0] !== this.visible[0] || next[1] !== this.visible[1]) {
        this.visible = next
        clearTimeout(this.viewTimer)
        if (minimumViewTime > 0) this.viewTimer = setTimeout(() => batch(() => this.tellVisible()), minimumViewTime)
        else later.push(() => this.tellVisible())
      }
    }
    // 处理函数会改数据，等这次提交完。
    if (later.length) Promise.resolve().then(() => batch(() => later.forEach((fn) => runListener(this, fn))))
  }
  loadedAt = -1
  tellVisible() {
    const [first, last] = this.visible
    const [a, b] = this.told
    if ((first === a && last === b) || !this.node.mounted) return
    this.told = [first, last]
    const each = untracked(this.data)
    const { keyExtractor } = this.props
    const token = (index: number, isViewable: boolean) => {
      const item = itemAt(each, index)
      return { item, index, isViewable, key: typeof keyExtractor === 'function' ? keyExtractor(item, index) : String(item?.key ?? item?.id ?? index) }
    }
    const viewableItems = []
    const changed = []
    for (let i = Math.max(0, first); i <= last && i < this.count; i++) {
      const t = token(i, true)
      viewableItems.push(t)
      if (a < 0 || i < a || i > b) changed.push(t)
    }
    if (a >= 0) for (let i = a; i <= b && i < this.count; i++) if (i < first || i > last || first < 0) changed.push(token(i, false))
    this.props.onViewableItemsChange?.({ viewableItems, changed })
  }
}
const runListener = (list: ListState, fn: () => void) => runWithOwner(list.owner, () => untracked(fn))
const slotOf = (slot: any) => (typeof slot === 'function' && !isNode(slot) ? slot({}) : slot)

const dirty = new Set<ListState>()
beforeCommit.push(() => {
  if (!dirty.size) return
  const lists = [...dirty]
  dirty.clear()
  for (const list of lists) list.update()
})

// 元素 ----------------------------------------------------------------------

/** 外面的滚动区滚动的列表。 */
defineElement('listbox', {
  kind: 'v',
  describe(node, out, sheet) {
    node.own.rtl = !!node.props.horizontal && (sheet.direction ? sheet.direction === 'rtl' : rtlAbove(node))
    common(node, out)
    const inner = (node.own.inner = contentSheet(node, sheet))
    Object.assign(sheet, inner)
  },
  attach: (node) => node.own.list.attached(),
  detach: (node) => node.own.list.detached(),
  placed: (node) => located(node.own.list),
})

defineElement('listwindow', {
  kind: 'v',
  describe(node, _, sheet) {
    const { list, gap, empty }: { list: ListState; gap: number; empty: boolean } = node.own
    const { horizontal, inner } = list
    if (empty !== false) {
      sheet.display = 'none'
      return
    }
    Object.assign(sheet, { flexDirection: horizontal ? 'row' : 'column', alignItems: inner.alignItems ?? 'stretch', [horizontal ? 'columnGap' : 'rowGap']: gap })
    if (horizontal) Object.assign(sheet, list.rtl ? { paddingRight: list.top, paddingLeft: list.bottom } : { paddingLeft: list.top, paddingRight: list.bottom })
    else Object.assign(sheet, { paddingTop: list.top, paddingBottom: list.bottom })
  },
})

defineElement('listcell', {
  kind: 'v',
  describe(node, _, sheet) {
    const { list, cell }: { list: ListState; cell: Cell } = node.own
    const { horizontal } = list
    if (cell.idle) sheet[horizontal ? 'width' : 'height'] = list.sizes.get(cell.key) ?? list.estimate
    if (list.columns > 1) Object.assign(sheet, { flexDirection: 'row', columnGap: list.inner.columnGap ?? 0 })
    if (cell.lead) sheet[horizontal ? (list.rtl ? 'marginRight' : 'marginLeft') : 'marginTop'] = cell.lead
    if (list.inverted) sheet.transform = 'scaleY(-1)'
    if (list.stickies.includes(cell.line)) Object.assign(sheet, { position: 'sticky', [horizontal ? (list.rtl ? 'right' : 'left') : 'top']: list.props.stickyHeaderOffset ?? 0, zIndex: 1 })
  },
  placed(node) {
    const { list, cell }: { list: ListState; cell: Cell } = node.own
    if (cell.idle || !node.rect) return
    const size = list.horizontal ? node.rect.width : node.rect.height
    const known = list.sizes.get(cell.key)
    if (known !== undefined && Math.abs(known - size) < 0.1) return
    // 藏起来的列表（`display: none`）量出来是 0。
    if (!node.rect.width && !node.rect.height) return
    list.sizes.set(cell.key, size)
    list.measured()
  },
})
defineElement('listcolumn', { kind: 'v', base: { flexGrow: 1, flexShrink: 1, flexBasis: 0 } })
defineElement('listextra', {
  kind: 'v',
  describe(node, _, sheet) {
    const { list, role }: { list: ListState; role: string } = node.own
    if (list.inverted) sheet.transform = 'scaleY(-1)'
    if (role === 'empty') sheet.flexGrow = 1
  },
  measured: (node) => node.own.list.measured(),
})

/** 外面的滚动区里，列表从哪里开始。 */
function located(list: ListState) {
  const { scroller, node, horizontal } = list
  if (list.outside && node.rect) {
    const outer = scroller?.rect
    const offset = scroller ? (horizontal ? list.main(scroller.own.offset.x) : scroller.own.offset.y) : 0
    const origin = (horizontal ? (list.rtl && outer ? outer.left + outer.width - node.rect.left - node.rect.width : node.rect.left - (outer?.left || 0)) : node.rect.top - (outer?.top || 0)) + offset
    // 滚动途中量到的有误差。
    if (Math.abs(origin - list.origin) > 1 && !(scroller && list.held)) {
      list.origin = origin
      dirty.add(list)
      wakeUp()
    }
  }
}

export function List(props: any) {
  const list = new ListState(props)
  const { node, win } = list
  spread(node, props, SKIP)
  const extra = (role: string): Extra =>
    rootOwner((dispose) => {
      const box = new Node('listextra')
      box.own = { list, role }
      insertInto(box, () => slotOf(props[role]))
      return { node: box, dispose }
    })
  const show = () => {
    const nodes = ['header', 'window', 'empty', 'footer'].map((role) => (role === 'window' ? win : list.extras[role]?.node)).filter(Boolean)
    if (nodes.length !== node.children.length || nodes.some((n, i) => n !== node.children[i])) place(node, nodes, [...node.children], null)
  }
  for (const role of ['header', 'footer']) if (role in props) list.extras[role] = extra(role)
  renderEffect(() => {
    const each = props.each
    untracked(() => {
      list.setItems(each)
      if ('empty' in props) {
        if (!list.count) list.extras.empty ||= extra('empty')
        else if (list.extras.empty) {
          list.extras.empty.dispose()
          list.extras.empty = null
        }
      }
      show()
    })
  })
  for (const key of ['numColumns', 'estimatedItemSize', 'stickyHeaderIndices', 'stickyHeaderOffset']) {
    if (!(key in props)) continue
    let first = true
    renderEffect(() => {
      void props[key]
      if (first) {
        first = false
        return
      }
      if (key === 'numColumns') untracked(() => {
        for (const cell of [...list.order]) list.remove(cell)
        list.sizes.clear()
      })
      list.offsets = null
      for (const cell of list.order) touch(cell.node)
      dirty.add(list)
      wakeUp()
    })
  }
  cleanup(() => {
    for (const cell of [...list.order]) cell.dispose?.()
    for (const role of Object.keys(list.extras)) list.extras[role]?.dispose()
    clearTimeout(list.viewTimer)
    dirty.delete(list)
  })
  if (props.ref) setRef(props.ref, node)
  return node
}

for (const tag of ['scroll', 'listbox']) defineCommands(tag, {
  scrollToIndex: (node, options) => node.own?.list?.scrollToIndex(options),
  measureScrollPosition: (node) => node.own?.list?.position() ?? Promise.resolve(null),
})
defineCommands('listbox', {
  scrollToEnd: (node, o) => node.own.list.scrollToIndex({ index: node.own.list.count - 1, viewPosition: 1, animated: o?.animated ?? true }),
  scrollTo: (node, o) => node.own.list.goTo(node.own.list.horizontal ? o?.x ?? 0 : o?.y ?? 0, o?.animated ?? true),
})
