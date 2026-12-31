// 轮播：滚动由 `scroll-view` 做，这里管停在哪一张、首尾相接和指示。

import { reduceMotion } from '../core/env.ts'
import { fromStart, scrollTo } from '../input/scroll.ts'
import { measureAll } from '../services/measure.ts'
import { setStop } from '../core/focus.ts'
import { follower } from './follow.ts'
import { focused, onKeys } from './keys.ts'
import { afterAnswer, bindProp, cleanup, computed, context, effect, host, part, signal, untracked, type Node, type Props, type Signal } from './parts.ts'

const NEAR = 0.5
const RECENTER_MS = 600

interface Slide { node: Node; start: number; length: number; order: number; shift: Signal<number> }
interface Track {
  snaps: number[]
  /** 首尾相接时一圈多长；内容前后各留出一圈。 */
  period: number | null
  gap: number
  viewport: number
  /** 能滚多远；从右到左时停的位置按它换算。 */
  far: number
  /** 从右到左排。 */
  mirrored: boolean
}
const NO_TRACK: Track = { snaps: [], period: null, gap: 0, viewport: 0, far: 0, mirrored: false }

/** 到同一个位置的几张（最后几张滚不到头）算第一张。 */
const firstAt = (snaps: number[], index: number) => snaps.findIndex((s) => Math.abs(s - snaps[index]) <= NEAR)

class Carousel_ {
  props: Props
  horizontal: boolean
  looping: boolean
  slides = signal<Slide[]>([], { equals: false })
  track = signal<Track>(NO_TRACK)
  /** 滚到了哪里；换圈时把前后的几张挪过来。 */
  offset = signal(0)
  own: Signal<number>
  pending = signal<number | null>(null)
  scroller: Node | null = null
  root: Node | null = null
  /** 上一张、下一张和指示点。 */
  parts = new WeakSet<Node>()
  dragging = false
  flight: number | null = null
  passed: number[] = []
  placed: number | null = null
  period: number | null = null
  /** 上次停下时是不是从右到左。 */
  before = false
  wrap: boolean | null = null
  answered = false
  turn = 0
  measuring = false
  again = false

  constructor(props: Props) {
    this.props = props
    this.horizontal = untracked(() => props.axis) !== 'vertical'
    this.looping = untracked(() => !!props.looping)
    this.own = signal(untracked(() => Number(props.defaultIndex) || 0))
    effect(() => {
      void props.index
      untracked(() => this.pending.set(null))
    })
  }
  count = () => this.slides().length
  get mirrored() { return this.horizontal && !!this.scroller?.own?.rtl }
  /** 滚动区的位置和离开头的距离互相换算。 */
  main(at: number) { return this.horizontal && this.scroller ? fromStart(this.scroller, at) : at }
  given = () => (typeof this.props.index === 'number' ? this.props.index : undefined)
  shown = () => Math.max(0, Math.min(this.pending() ?? this.given() ?? this.own(), this.count() - 1))

  add(node: Node) {
    const slide: Slide = { node, start: 0, length: 0, order: 0, shift: signal(0) }
    this.slides.set([...untracked(this.slides), slide])
    cleanup(() => {
      this.slides.set(untracked(this.slides).filter((s) => s !== slide))
      void this.measure()
    })
    return slide
  }

  /** 按和第一张的距离算：正在滚的时候也准。 */
  async measure() {
    if (this.measuring) return void (this.again = true)
    this.measuring = true
    await Promise.resolve()
    const slides = untracked(this.slides)
    await measureAll([this.scroller, ...slides.map((s) => s.node)].filter(Boolean))
    this.measuring = false
    if (this.again) {
      this.again = false
      return void this.measure()
    }
    const { scroller } = this
    if (!scroller?.rect || !slides.length || slides.some((s) => !s.node.rect)) return
    // 位置都从开头算；从右到左时开头在右边。
    const shiftOf = (s: Slide) => (!this.horizontal ? s.node.rect.top : this.mirrored ? -s.node.rect.left - s.node.rect.width : s.node.rect.left) - untracked(s.shift)
    for (const s of slides) {
      s.start = shiftOf(s)
      s.length = this.horizontal ? s.node.rect.width : s.node.rect.height
    }
    const sorted = [...slides].sort((a, b) => a.start - b.start)
    const from = sorted[0].start
    sorted.forEach((s, i) => {
      s.start -= from
      s.order = i
    })
    if (sorted.some((s, i) => untracked(this.slides)[i] !== s)) this.slides.set(sorted)
    const viewport = this.horizontal ? scroller.rect.width : scroller.rect.height
    const end = sorted[sorted.length - 1]
    const gap = sorted[1] ? Math.max(0, sorted[1].start - sorted[0].length) : 0
    const whole = end.start + end.length + gap
    const widest = Math.max(...sorted.map((s) => s.length))
    const period = this.looping && sorted.length > 1 && whole + NEAR >= viewport + widest ? whole : null
    const content = scroller.own?.content
    const old = untracked(this.track)
    // 前后留出的两圈画出来之前，内容的长度不能当作最远的位置。
    const length = content ? (this.horizontal ? content.width : content.height) - (old.period === null ? 0 : 2 * old.period) : whole - gap
    const max = Math.max(0, length - viewport)
    const next: Track = { snaps: sorted.map((s) => (period === null ? Math.min(s.start, max) : s.start)), period, gap, viewport, far: content ? (this.horizontal ? content.width : content.height) - viewport : 0, mirrored: this.mirrored }
    if (JSON.stringify(next, round) !== JSON.stringify(old, round)) this.track.set(next)
  }
  /** 这一张要挪几圈才离视口最近。 */
  shiftFor(slide: Slide) {
    const { period, viewport } = this.track()
    if (period === null) return 0
    const y = this.offset() + viewport / 2 - (period + slide.start + slide.length / 2) + period / 2
    return Math.floor(y / period) * period
  }
  rest(index: number) {
    const { snaps, period } = untracked(this.track)
    return snaps[index] === undefined ? null : snaps[index] + (period ?? 0)
  }
  nearest(offset: number) {
    const { snaps, period } = untracked(this.track)
    let best: { index: number; at: number; cycle: number } | null = null
    for (const cycle of period === null ? [0] : [-1, 0, 1]) {
      snaps.forEach((s, index) => {
        const at = s + (period ?? 0) * (cycle + 1)
        if (!best || Math.abs(at - offset) < Math.abs(best.at - offset)) best = { index, at, cycle }
      })
    }
    return best && { ...best, index: firstAt(snaps, best.index) }
  }

  // 换一张 ------------------------------------------------------------------

  step(from: number, forward: boolean): number | null {
    const n = this.count()
    if (!n) return null
    const { snaps } = this.track()
    if (snaps.length !== n) {
      const to = forward ? from + 1 : from - 1
      return to >= 0 && to < n ? to : this.looping && n > 1 ? (forward ? 0 : n - 1) : null
    }
    const other = (s: number) => Math.abs(s - snaps[from]) > NEAR
    const wrap = this.looping && snaps.some(other)
    if (forward) {
      const at = snaps.findIndex((s, i) => i > from && other(s))
      return at >= 0 ? at : wrap ? 0 : null
    }
    for (let i = from - 1; i >= 0; i--) if (other(snaps[i])) return firstAt(snaps, i)
    return wrap ? firstAt(snaps, n - 1) : null
  }
  go(index: number) {
    if (index === untracked(this.shown)) return
    if (untracked(this.given) === undefined) this.own.set(index)
    this.props.onChange?.({ index })
  }
  goStep(forward: boolean) {
    const from = untracked(this.shown)
    const to = untracked(() => this.step(from, forward))
    if (to === null) return
    this.wrap = (forward ? to <= from : to >= from) ? forward : null
    this.go(to)
  }

  scrollTo(offset: number, animated: boolean) {
    const at = untracked(this.offset)
    if (this.flight === null && Math.abs(at - offset) <= NEAR) return
    this.turn++
    // 刚跳到的、正要离开的位置也算：它停下的消息可能这时才到。
    const left = this.flight ?? at
    if ((animated || this.flight !== null) && Math.abs(left - offset) > NEAR) this.passed = [...this.passed, left].slice(-3)
    this.flight = animated ? offset : null
    if (!animated) this.offset.set(offset)
    if (this.scroller) scrollTo(this.scroller, this.horizontal ? this.main(offset) : 0, this.horizontal ? 0 : offset, animated)
  }
  /** `index` 或者布局变了。 */
  show(index: number, track: Track) {
    const rest = this.rest(index)
    if (rest === null) return
    if (this.before !== track.mirrored) {
      // 换了方向：离开头一样远，滚动区里的位置不一样了。
      this.before = track.mirrored
      if (this.placed !== null) this.offset.set(NaN)
    }
    const from = this.placed
    const sameLoop = this.period === track.period
    this.placed = index
    this.period = track.period
    const { wrap } = this
    this.wrap = null
    const animated = from !== null && from !== index && !reduceMotion()
    if (track.period === null) return this.scrollTo(rest, animated)
    const { period, snaps } = track
    if (!animated) {
      const d = (((this.offset() - rest) % period) + period) % period
      if (!(sameLoop && from !== null && (d <= NEAR || period - d <= NEAR))) this.scrollTo(rest, false)
      return
    }
    const last = firstAt(snaps, snaps.length - 1)
    const many = snaps.length > 2
    const turn = (from === last && index === 0 && (many || wrap === true) ? 1 : 0) - (from === 0 && index === last && (many || wrap === false) ? 1 : 0)
    let cycle = this.nearest(this.offset())?.cycle ?? 0
    if (Math.abs(cycle + turn) > 1) {
      this.recenter()
      cycle = 0
    }
    this.scrollTo(rest + period * (cycle + turn), true)
    if (cycle + turn) this.recenterLater()
  }
  /** 回到中间那一圈：前后都还能滚。 */
  recenter() {
    const { period } = untracked(this.track)
    const at = untracked(this.offset)
    const near = this.nearest(at)
    if (period !== null && near?.cycle) this.scrollTo(at - period * near.cycle, false)
  }
  recenterLater() {
    const mine = this.turn
    setTimeout(() => mine === this.turn && !this.dragging && this.recenter(), RECENTER_MS)
  }

  // 滚动 --------------------------------------------------------------------

  dragStart() {
    this.flight = null
    this.passed = []
    if (this.dragging) return
    this.dragging = true
    this.props.onDragStart?.()
  }
  settled(offset: number) {
    const near = (at: number) => Math.abs(at - offset) <= NEAR
    // 半路换了目标，这是停在上一个目标的消息。
    if (!(this.flight !== null && near(this.flight)) && this.passed.some(near)) return
    this.flight = null
    this.passed = []
    this.offset.set(offset)
    if (this.dragging) {
      this.dragging = false
      this.props.onDragEnd?.()
    }
    const found = this.nearest(offset)
    if (!found) return
    if (Math.abs(found.at - offset) > NEAR) {
      this.scrollTo(found.at, !untracked(reduceMotion))
      this.recenterLater()
    } else if (found.cycle) this.recenter()
    const { index } = found
    const given = untracked(this.given)
    const { answered } = this
    this.answered = false
    // 最后几张停在同一个位置：现在显示的那一张留着，不换成其中的第一张。
    const kept = answered ? given && Math.min(given, untracked(this.count) - 1) : untracked(this.shown)
    const { snaps } = untracked(this.track)
    const stays = snaps[kept] !== undefined && firstAt(snaps, kept) === index
    this.placed = stays ? kept : index
    if (stays) return answered ? this.pending.set(null) : undefined
    if (given === undefined) this.own.set(index)
    else this.pending.set(index)
    this.props.onChange?.({ index })
    if (given !== undefined) afterAnswer(() => (this.dragging ? void (this.answered = true) : this.pending.set(null)))
  }
}
const round = (_: string, v: any) => (typeof v === 'number' ? Math.round(v * 2) / 2 : v)

const CarouselContext = context<Carousel_ | null>(null)

/** 上一张、下一张和指示点：有焦点时方向键也换张；自己变成禁用时焦点给轮播。 */
function controlOf(node: Node, ctl: Carousel_ | null) {
  if (!ctl) return node
  ctl.parts.add(node)
  setStop(node, { here: () => true, heir: () => ctl.root })
  return node
}

export function Carousel(props: Props) {
  const ctl = new Carousel_(props)
  const root = (ctl.root = host(
    props,
    {
      role: 'region', focusable: true,
      onFocusIn: () => props.onFocus?.(),
      onFocusOut: () => props.onBlur?.(),
    },
    CarouselContext.Provider({ value: ctl, get children() { return props.children } }),
  ))
  const [back, next] = ctl.horizontal ? ['left', 'right'] : ['up', 'down']
  /** 头一张、末一张；几张停在同一个位置时算其中的第一张，已经在那里就不动。 */
  const end = (last: boolean) => () => {
    const [n, shown, { snaps }] = [ctl.count(), ctl.shown(), ctl.track()]
    if (!n) return
    const known = snaps.length === n
    const to = !last ? 0 : known ? firstAt(snaps, n - 1) : n - 1
    if (!known || firstAt(snaps, shown) !== firstAt(snaps, to)) ctl.go(to)
  }
  onKeys(root, () => (focused() === root || ctl.parts.has(focused()) ? { [back]: () => ctl.goStep(false), [next]: () => ctl.goStep(true), home: end(false), end: end(true) } : null))
  return root
}

export function CarouselContent(props: Props) {
  const ctl = CarouselContext()
  if (!ctl) return host(props, { tag: 'scroll', horizontal: true, scrollbar: false }, () => props.children)
  const runway = () =>
    part({ pointerEvents: 'none', accessibilityElementsHidden: true, __base: () => {
      const { period, gap } = ctl.track()
      return period === null ? { display: 'none' } : { flexGrow: 0, flexShrink: 0, [ctl.horizontal ? 'width' : 'height']: period - gap }
    } })
  const stops = computed(() => {
    const { snaps, period } = ctl.track()
    const all = (period === null ? [0] : [0, 1, 2]).flatMap((k) => snaps.map((s) => s + (period ?? 0) * k)).sort((a, b) => a - b)
    return all.filter((s, i) => !i || s - all[i - 1] > NEAR).map((s) => ctl.main(s)).sort((a, b) => a - b)
  })
  // 每一张都和视口一样大：用 scroll-view 自己的翻页。
  const paged = computed(() => {
    const { viewport, snaps } = ctl.track()
    return snaps.length > 1 && viewport > 0 && stops().every((s) => Math.abs(s - Math.round(s / viewport) * viewport) <= 1)
  })
  const node = host(
    props,
    {
      tag: 'scroll', horizontal: ctl.horizontal, scrollbar: false, decelerationRate: 'fast',
      snapToOffsets: stops, pagingEnabled: paged,
      onLayout: () => void ctl.measure(),
      onContentSizeChange: () => void ctl.measure(),
      onScrollDragStart: () => ctl.dragStart(),
      onScrollEnd: (e: any) => ctl.settled(ctl.horizontal ? ctl.main(e.offset.x) : e.offset.y),
    },
    ...(ctl.looping ? [runway()] : []),
    () => props.children,
    ...(ctl.looping ? [runway()] : []),
  )
  ctl.scroller = node
  const heard = () => {
    const { offset } = node.own
    ctl.offset.set(ctl.horizontal ? ctl.main(offset.x) : offset.y)
  }
  effect(() => {
    const track = ctl.track()
    const index = ctl.shown()
    if (!track.snaps.length || track.snaps.length !== ctl.count()) return
    untracked(() => {
      node.own?.heard.add(heard)
      ctl.show(index, track)
    })
  })
  return node
}

export function CarouselItem(props: Props) {
  const ctl = CarouselContext()
  if (!ctl) return host(props, { role: 'group' }, () => props.children)
  let slide: Slide = null
  const node = host(props, { role: 'group', onLayout: () => void ctl.measure() }, () => props.children)
  slide = ctl.add(node)
  if (ctl.looping) {
    effect(() => {
      const next = ctl.shiftFor(slide)
      untracked(() => slide.shift.set(next))
    })
    bindProp(node, '__live', () => (slide.shift() ? { translate: ctl.horizontal ? [ctl.mirrored ? -slide.shift() : slide.shift(), 0] : [0, slide.shift()] } : {}))
  }
  return node
}
const control = (forward: boolean) => (props: Props) => {
  const ctl = CarouselContext()
  return controlOf(host(props, { role: 'button', disabled: () => !ctl || ctl.step(ctl.shown(), forward) === null, onPress: () => ctl?.goStep(forward) }, () => props.children), ctl)
}
export const CarouselPrevious = control(false)
export const CarouselNext = control(true)

// 指示 ----------------------------------------------------------------------

interface Dots { add(node: Node, index: () => number): void }
const DotsContext = context<Dots | null>(null)

export function CarouselPagination(props: Props) {
  const ctl = CarouselContext()
  const items = signal<{ node: Node; index: () => number }[]>([])
  const current = computed(() => (ctl ? items().find((i) => i.index() === ctl.shown())?.node ?? null : null))
  const { slider, watch } = follower(props, current)
  const dots: Dots = {
    add(node, index) {
      const item = { node, index }
      items.set([...untracked(items), item])
      cleanup(() => items.set(untracked(items).filter((i) => i !== item)))
    },
  }
  return watch(host(props, { role: 'group' }, slider, DotsContext.Provider({ value: dots, get children() { return props.children } })))
}

export function CarouselPaginationItem(props: Props) {
  const ctl = CarouselContext()
  const node = host(
    props,
    {
      role: 'button',
      disabled: () => !ctl || props.index >= ctl.count(),
      accessibilityState: () => ({ selected: !!ctl && ctl.shown() === props.index }),
      selectedStyle: () => props.selectedStyle,
      onPress: () => ctl?.go(untracked(() => props.index)),
    },
    () => props.children,
  )
  DotsContext()?.add(node, () => props.index)
  return controlOf(node, ctl)
}
