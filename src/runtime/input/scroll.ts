// 滚动区的行为：位置、程序滚动、吸附、惯性事件、下拉刷新、缩放。

import { batch } from '../core/reactive.ts'
import { emit, defineCommands, type Node } from '../core/node.ts'
import { afterCommit, touch } from '../core/tree.ts'
import { AnimatedValue } from '../motion/animated.ts'
import { measureAll } from '../services/measure.ts'

/** 小程序没有滚动结束事件：这么久没有新的滚动就算停了。 */
const REST_MS = 120
/** 动画滚动还没有第一个滚动事件时等这么久。 */
const GLIDE_MS = 400
/** 滚动动画半路没有动静时，最多再等几个 `REST_MS`。 */
const STALLS = 5
const REFRESH_HOLD_MS = 400

export interface Scroll {
  /** 横向从左边数起；从右到左的列表从开头，也就是右边数起。 */
  offset: { x: number; y: number }
  /** 横向、从右到左：`scroll-view` 报的位置右端是 0，往左是负数。 */
  rtl: boolean
  /** 还不知道内容多宽时，应用要的横向位置。 */
  later: number | null
  content: { width: number; height: number } | null
  /** 发给 `scroll-view` 的位置：[left, top, 动画]。 */
  aim: [number, number, boolean]
  /** 要求过、还没有到的位置。 */
  want: { x: number; y: number; retry: number } | null
  /** `scroll-view` 最后报的位置，没有换算。 */
  seen: { x: number; y: number }
  dragging: boolean; released: boolean; momentum: boolean; snapped: boolean; gliding: boolean
  next: [number, number] | null
  timer: any
  told: number; late: any
  locked: boolean; pulling: boolean; zoom: number; fromZoom: number
  /** 上下翻转着画（倒序列表）：微信的位置从底部算起。 */
  flip: boolean
  inner: any; sized: string; list?: any
  /** 横向的内容量出来多高；视口比它高，要撑满。 */
  tall: number; fills: boolean
  /** 别的模块（列表、浮层）也要知道滚动。 */
  heard: Set<() => void>
  watched?: (node: Node) => void
}
export const newScroll = (): Scroll => ({
  offset: { x: 0, y: 0 }, rtl: false, later: null, content: null, aim: [0, 0, false], want: null, seen: { x: 0, y: 0 }, dragging: false, released: false, momentum: false, snapped: false, gliding: false,
  next: null, timer: null, told: 0, late: null, locked: false, pulling: false, zoom: 1, fromZoom: 1, flip: false, inner: null, sized: '', tall: 0, fills: false, heard: new Set(),
})

const stateOf = (node: Node): Scroll => node.own
const horizontal = (node: Node) => !!node.props.horizontal
/** 应用看到的位置。翻转的列表从顶部重新算。 */
const seenOffset = (node: Node) => {
  const { flip, offset, content } = stateOf(node)
  return flip ? { x: offset.x, y: Math.max(0, (content?.height || 0) - viewport(node).height - offset.y) } : { ...offset }
}
export const mainOffset = (node: Node) => (horizontal(node) ? stateOf(node).offset.x : stateOf(node).offset.y)
/** 从 `scroll-view` 的位置换算，两个方向的算法一样。 */
const farthest = (node: Node) => Math.max(0, (stateOf(node).content?.width || 0) - viewport(node).width)
const fromView = (node: Node, x: number) => {
  const { rtl, list } = stateOf(node)
  return !rtl ? x : list ? 0 - x : farthest(node) + x
}
const toView = (node: Node, x: number) => {
  const { rtl, list } = stateOf(node)
  return !rtl ? x : list ? 0 - x : Math.min(0, x - farthest(node))
}
/** 从左边数起的横向位置。 */
export const leftOf = (node: Node, x = stateOf(node).offset.x) => (stateOf(node).rtl && stateOf(node).list ? Math.max(0, farthest(node) - x) : x)
/** 离开头多远：从右到左时开头在右边。反过来换算也是它。 */
export const fromStart = (node: Node, x: number) => (stateOf(node)?.rtl && !stateOf(node).list ? farthest(node) - x : x)
/** 量完大小：从右到左的内容变宽后，位置从左边数要重新算。 */
export function resized(node: Node) {
  const s = stateOf(node)
  if (!s?.rtl || s.list || !s.content || !node.rect) return
  if (s.later !== null) {
    const x = s.later
    s.later = null
    return scrollTo(node, x, s.offset.y, false)
  }
  const x = fromView(node, s.seen.x)
  if (s.want || s.dragging || Math.abs(x - s.offset.x) < 0.5) return
  s.offset = { x, y: s.offset.y }
  changed(node)
}
const viewport = (node: Node) => ({ width: node.rect?.width || 0, height: node.rect?.height || 0 })

function scrollEvent(node: Node) {
  const { content, zoom } = stateOf(node)
  return { offset: seenOffset(node), contentSize: { ...(content || viewport(node)) }, size: viewport(node), zoomScale: zoom }
}
/** 压着没报的滚动赶在它前面报；应用没有听这个事件就不提前。 */
const tell = (node: Node, name: string) => {
  if (!node.hears(name)) return
  flushLate(node)
  emit(node, name, { offset: seenOffset(node) })
}
function flushLate(node: Node) {
  const s = stateOf(node)
  if (!s.late) return
  clearTimeout(s.late)
  s.late = null
  s.told = Date.now()
  emit(node, 'onScroll', scrollEvent(node))
}

/** 位置变了：通知应用、动画值和关心它的模块。 */
function changed(node: Node) {
  const s = stateOf(node)
  const { scrollValue, fadingEdgeLength } = node.props
  if (scrollValue instanceof AnimatedValue) scrollValue.set(horizontal(node) ? s.offset.x : seenOffset(node).y)
  for (const fn of [...s.heard]) fn()
  if (fadingEdgeLength) touch(node)
  if (!node.hears('onScroll')) return
  const wait = (node.props.scrollEventThrottle || 0) - (Date.now() - s.told)
  if (wait <= 0) {
    clearTimeout(s.late)
    s.late = null
    s.told = Date.now()
    emit(node, 'onScroll', scrollEvent(node))
  } else s.late ||= setTimeout(() => batch(() => flushLate(node)), wait)
}

/** 停下后该吸到哪；不需要时返回 null。 */
export function snapTarget(node: Node): number | null {
  const s = stateOf(node)
  const { snapToOffsets, snapToInterval, snapToAlignment, pagingEnabled } = node.props
  if (pagingEnabled || !s.content || !node.rect) return null
  const at = mainOffset(node)
  const [length, total] = horizontal(node) ? [node.rect.width, s.content.width] : [node.rect.height, s.content.height]
  const max = Math.max(0, total - length)
  let target: number | null = null
  if (snapToOffsets?.length) {
    for (const offset of snapToOffsets) if (target === null || Math.abs(offset - at) < Math.abs(target - at)) target = offset
  } else if (snapToInterval > 0) {
    const shift = snapToAlignment === 'center' ? (length - snapToInterval) / 2 : snapToAlignment === 'end' ? length - snapToInterval : 0
    target = Math.round((at + shift) / snapToInterval) * snapToInterval - shift
  }
  if (target === null) return null
  target = Math.min(Math.max(0, target), max)
  return Math.abs(target - at) < 1 ? null : target
}

/** 把位置发给 `scroll-view`。它只在值变了时动，同一个位置要错开一点。 */
function aim(node: Node, x: number, y: number, animated: boolean, retry = 0) {
  const s = stateOf(node)
  x = Math.max(0, x)
  y = Math.max(0, y)
  if (s.rtl && !s.list && !s.content) {
    s.later = x
    x = 0
  }
  const [ox, oy] = s.aim
  const across = toView(node, x)
  s.aim = across === ox && y === oy ? (horizontal(node) ? [across + (s.rtl ? -0.01 : 0.01), y, animated] : [across, y + 0.01, animated]) : [across, y, animated]
  s.want = { x, y, retry }
  if (!animated && s.content && node.rect) {
    s.offset = { x: Math.min(x, Math.max(0, s.content.width - node.rect.width)), y: Math.min(y, Math.max(0, s.content.height - node.rect.height)) }
  } else if (!animated) s.offset = { x, y }
  touch(node)
  if (!animated) pendingAims.add(node)
}

const pendingAims = new Set<Node>()
afterCommit.push(() => {
  if (!pendingAims.size) return
  const list = [...pendingAims]
  pendingAims.clear()
  batch(() => {
    for (const node of list) {
      if (!node.mounted) continue
      changed(node)
      settle(node)
    }
  })
})
/**
 * 内容和滚动位置在同一次更新里变化时，scroll-view 可能按旧的内容高度截断位置。
 * 过一会儿没有到，就再设一次。
 */
function settle(node: Node) {
  const s = stateOf(node)
  const { want } = s
  if (!want) return
  setTimeout(() => {
    if (s.want !== want || s.dragging || !node.mounted) return
    if (want.retry >= 2) {
      // 到不了（比如内容变短了）：以实际位置为准。
      s.want = null
      s.offset = { x: fromView(node, s.seen.x), y: s.seen.y }
      batch(() => changed(node))
      return
    }
    aim(node, want.x, want.y, false, want.retry + 1)
  }, 50)
}

/**
 * 应用要求的滚动。虚拟列表滚动途中会算出新的高度、反复改目标：
 * 动画进行时先记下，停下后再走剩下的。
 */
export function scrollTo(node: Node, x: number, y: number, animated = true) {
  const s = stateOf(node)
  if (!s) return
  if (animated && s.gliding) {
    s.next = [x, y]
    return
  }
  s.next = null
  s.gliding = animated
  aim(node, x, y, animated)
  if (animated) rest(node, GLIDE_MS)
}

/** 应用要的位置到了，或者已经滚到头。 */
function arrived(node: Node): boolean {
  const { want, offset, content } = stateOf(node)
  if (!want || !content || !node.rect) return true
  const at = (to: number, now: number, room: number) => Math.abs(Math.min(to, Math.max(0, room)) - now) < 1
  return at(want.x, offset.x, content.width - viewport(node).width) && at(want.y, offset.y, content.height - viewport(node).height)
}
/** 一会儿没有动静就是停了。微信不说滚动动画什么时候结束：半路卡一下时还没到，再等几次。 */
function rest(node: Node, ms = REST_MS, patience = STALLS) {
  const s = stateOf(node)
  clearTimeout(s.timer)
  s.timer = setTimeout(() => {
    if (s.dragging || !node.mounted) return
    if (s.gliding && patience > 0 && !arrived(node)) return rest(node, REST_MS, patience - 1)
    s.gliding = false
    batch(() => {
      if (s.next) {
        const [x, y] = s.next
        s.next = null
        if (Math.abs(x - s.offset.x) >= 1 || Math.abs(y - s.offset.y) >= 1) {
          scrollTo(node, x, y, true)
          return
        }
      }
      const target = snapTarget(node)
      if (target !== null && !s.snapped) {
        s.snapped = true
        aim(node, horizontal(node) ? target : s.offset.x, horizontal(node) ? s.offset.y : target, true)
        rest(node)
        return
      }
      s.snapped = false
      s.released = false
      if (s.momentum) {
        s.momentum = false
        tell(node, 'onMomentumEnd')
      }
      tell(node, 'onScrollEnd')
      for (const fn of [...s.heard]) fn()
    })
  }, ms)
}

export const scrolls = {
  scrolled(node: Node, detail: any) {
    const s = stateOf(node)
    if (!s) return
    if (detail.scrollWidth) s.content = { width: detail.scrollWidth, height: detail.scrollHeight }
    s.seen = { x: detail.scrollLeft, y: detail.scrollTop }
    const [x, y] = [fromView(node, detail.scrollLeft), detail.scrollTop]
    const { want } = s
    // 应用刚要求滚到别处，这是更早的位置：不能盖掉目标，否则后面按目标累加的滚动会少一段。
    if (want && !s.dragging && !s.aim[2] && (Math.abs(want.x - x) >= 1 || Math.abs(want.y - y) >= 1)) return
    if (!s.aim[2] || (want && Math.abs(want.x - x) < 1 && Math.abs(want.y - y) < 1)) s.want = null
    const before = s.offset
    s.offset = { x, y }
    if (before.x === x && before.y === y) return
    batch(() => {
      if (s.released && !s.momentum && !s.dragging) {
        s.momentum = true
        tell(node, 'onMomentumStart')
      }
      changed(node)
    })
    rest(node)
  },
  dragStart(node: Node) {
    const s = stateOf(node)
    if (!s) return
    Object.assign(s, { dragging: true, gliding: false, next: null, want: null, snapped: false })
    const mode = node.props.keyboardDismissMode
    if ((mode === 'on-drag' || mode === 'interactive') && wx.hideKeyboard) wx.hideKeyboard({ fail() {} })
    batch(() => {
      if (s.momentum) tell(node, 'onMomentumEnd')
      s.momentum = false
      tell(node, 'onScrollDragStart')
    })
  },
  dragEnd(node: Node) {
    const s = stateOf(node)
    if (!s?.dragging) return
    s.dragging = false
    s.released = true
    batch(() => tell(node, 'onScrollDragEnd'))
    rest(node)
  },
  pull(node: Node, distance: number) {
    const value = node.props.pullValue
    if (value instanceof AnimatedValue) batch(() => value.set(Math.max(0, distance)))
  },
  refresh(node: Node) {
    const s = stateOf(node)
    if (!s) return
    // 先让组件停在刷新状态；应用没有把 `refreshing` 设为 true 时收回。
    s.pulling = true
    touch(node)
    batch(() => emit(node, 'onRefresh'))
    setTimeout(() => {
      if (!s.pulling) return
      s.pulling = false
      if (!node.mounted) return
      touch(node)
      if (!node.props.refreshing) this.pull(node, 0)
    }, REFRESH_HOLD_MS)
  },
}

/** 不让滚了，或者手势拿走了滚动：正在拖的到此为止，手指抬起时不再报一次。 */
export function letGo(node: Node) {
  if (!stateOf(node)?.dragging) return
  scrolls.dragEnd(node)
  // 后面没有惯性。
  stateOf(node).released = false
}

/** `scale` 夹在 `minimumZoomScale` 和 `maximumZoomScale` 之间，`(x, y)` 放到视口中间。 */
function zoomTo(node: Node, options: any) {
  const s = stateOf(node)
  if (!s) return
  const { minimumZoomScale: min = 1, maximumZoomScale: max = 1 } = node.props
  const before = s.zoom
  s.zoom = Math.min(max, Math.max(min, Number(options.scale) || 1))
  const size = viewport(node)
  const x = options.x ?? (s.offset.x + size.width / 2) / before
  const y = options.y ?? (s.offset.y + size.height / 2) / before
  if (s.content) s.content = { width: (s.content.width / before) * s.zoom, height: (s.content.height / before) * s.zoom }
  aim(node, x * s.zoom - size.width / 2, y * s.zoom - size.height / 2, false)
}
export const zoomable = (node: Node) => node.tag === 'scroll' && node.props.zoomable !== false && (node.props.maximumZoomScale || 1) > (node.props.minimumZoomScale || 1)
export function pinched(node: Node, phase: 'start' | 'move', scale: number, center: { x: number; y: number }) {
  const s = stateOf(node)
  if (phase === 'start') {
    s.fromZoom = s.zoom
    return
  }
  const { minimumZoomScale: min = 1, maximumZoomScale: max = 1 } = node.props
  const next = Math.min(max, Math.max(min, s.fromZoom * scale))
  if (Math.abs(next - s.zoom) < 0.005) return
  const local = { x: center.x - (node.rect?.left || 0), y: center.y - (node.rect?.top || 0) }
  const at = { x: (s.offset.x + local.x) / s.zoom, y: (s.offset.y + local.y) / s.zoom }
  if (s.content) s.content = { width: (s.content.width / s.zoom) * next, height: (s.content.height / s.zoom) * next }
  s.zoom = next
  aim(node, at.x * next - local.x, at.y * next - local.y, false)
}

defineCommands('scroll', {
  scrollTo(node, o: any = {}) {
    const s = stateOf(node)
    if (!s) return
    const at = seenOffset(node)
    const y = o.y ?? at.y
    scrollTo(node, o.x ?? at.x, s.flip ? Math.max(0, (s.content?.height || 0) - viewport(node).height - y) : y, o.animated ?? true)
  },
  scrollToEnd: (node, o: any = {}) => {
    const s = stateOf(node)
    if (s?.flip) return scrollTo(node, 0, 0, o?.animated ?? true)
    // 列表的总高度是估计的，滚动途中会变。
    if (s?.list?.count) return s.list.scrollToIndex({ index: s.list.count - 1, viewPosition: 1, animated: o?.animated ?? true, end: true })
    const far = 1e7
    const end = s?.content && node.rect ? { x: Math.max(0, s.content.width - node.rect.width), y: Math.max(0, s.content.height - node.rect.height) } : { x: far, y: far }
    scrollTo(node, horizontal(node) ? end.x : 0, horizontal(node) ? 0 : end.y, o?.animated ?? true)
  },
  zoomTo,
})

type Alignment = 'start' | 'center' | 'end' | 'nearest'
const ALIGNMENTS = ['start', 'center', 'end', 'nearest']
/** 一边露在外面多少，滚多少能对齐。 */
function gap(align: Alignment, start: number, size: number, view: number): number {
  const end = start + size - view
  if (align === 'start') return start
  if (align === 'end') return end
  if (align === 'center') return (start + end) / 2
  if (start >= 0 === end <= 0) return 0
  return (start < 0) === (size <= view) ? start : end
}
/** 等这次更新画到界面上再量。 */
const DRAWN_MS = 50
/** 从里到外滚动外围的滚动区，让 `node` 露出来。 */
function reveal(node: Node, { vertical = 'start', horizontal: across = 'nearest', animated = true }: { vertical?: Alignment; horizontal?: Alignment; animated?: boolean } = {}) {
  for (const align of [vertical, across]) if (!ALIGNMENTS.includes(align)) throw new TypeError(`reveal: 没有对齐方式 ${align}`)
  setTimeout(async () => {
    const outer: Node[] = []
    for (let n = node.parent; n; n = n.parent) if (n.tag === 'scroll' && n.own) outer.push(n)
    await measureAll([node, ...outer])
    if (!node.mounted || !node.rect) return
    let { left, top } = node.rect
    for (const scroll of outer) {
      const { rect } = scroll
      const { content, want, offset, flip } = stateOf(scroll)
      if (!rect || !content) continue
      // 已经要求过、还没有滚到的，从那里算起。
      const at = want ? { x: leftOf(scroll, want.x), y: want.y } : { x: leftOf(scroll), y: offset.y }
      left += leftOf(scroll) - at.x
      top += (offset.y - at.y) * (flip ? -1 : 1)
      const side = horizontal(scroll)
      const both = !!scroll.props.__both
      const dx = side || both ? gap(across, left - rect.left, node.rect.width, rect.width) : 0
      const dy = !side || both ? gap(vertical, top - rect.top, node.rect.height, rect.height) : 0
      const x = Math.min(Math.max(0, at.x + dx), Math.max(0, content.width - rect.width))
      const y = Math.min(Math.max(0, at.y + (flip ? -dy : dy)), Math.max(0, content.height - rect.height))
      if (Math.abs(x - at.x) >= 1 || Math.abs(y - at.y) >= 1) batch(() => scrollTo(scroll, leftOf(scroll, x), y, animated))
      left -= x - at.x
      top -= (y - at.y) * (flip ? -1 : 1)
    }
  }, DRAWN_MS)
}
defineCommands('*', { reveal: (node, options) => reveal(node, options) })
