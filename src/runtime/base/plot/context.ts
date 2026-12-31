// 一个 `Plot` 和它的图形共用的东西：比例尺、出现和更新的动画、悬停。

import { reduceMotion } from '../../core/env.ts'
import { AnimatedNode, AnimatedValue } from '../../motion/animated.ts'
import { ease } from '../../motion/easing.ts'
import { warnOnce } from '../../core/tree.ts'
import { computed, context, effect, part, show, signal, untracked, type Accessor, type Props, type Signal, type Sheet } from '../parts.ts'
import type { Rgba } from '../../style/color.ts'
import { css, extent, type AxisMap, type Extent } from './scale.ts'
import type { Brush, Surface } from './surface.ts'

export type Axis = 'x' | 'y' | 'y2'
export type ValueScale = 'y' | 'y2'
export interface Size { width: number; height: number }
export interface Point { x: number; y: number }

// 数据 ----------------------------------------------------------------------

const reader = (accessor: any) => (typeof accessor === 'function' ? accessor : (row: any) => row?.[accessor])
/** 每一行的数；没有的是 NaN。 */
export const numbers = (rows: any[], accessor: any): number[] | null => {
  if (accessor == null) return null
  const read = reader(accessor)
  return rows.map((row, i) => {
    const v = read(row, i)
    return v == null || v === '' ? NaN : Number(v)
  })
}
export const strings = (rows: any[], accessor: any): string[] | null => {
  if (accessor == null) return null
  const read = reader(accessor)
  return rows.map((row, i) => String(read(row, i) ?? ''))
}
/** 每一行的类名：一个字符串，或行的函数。 */
export const classes = (rows: any[], cls: any): string[] | null => (cls == null ? null : rows.map((row, i) => (typeof cls === 'function' ? cls(row, i) || '' : cls)))

export const equal = (a: any, b: any): boolean => {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => equal(a[k], b[k]))
}
/** 算出来的内容没变就不往下传。 */
export const settled = <T>(read: () => T): Accessor<T> => computed(read, { equals: equal })

// 动画 ----------------------------------------------------------------------

/** 同一个值的两份：画布上的逐帧算，视图上的交给 CSS 过渡。 */
export class Pair {
  draw: AnimatedValue
  view: AnimatedValue
  constructor(value = 0) {
    this.draw = new AnimatedValue(value)
    this.view = new AnimatedValue(value)
  }
  set(value: number) {
    this.draw.set(value)
    this.view.set(value)
  }
  timing(to: number, options: any) {
    void this.view.timing(to, options)
    return this.draw.timing(to, options)
  }
  /** 有弹簧就弹过去。 */
  move(to: number, spring: any) {
    if (!spring) return this.set(to)
    void this.view.spring(to, spring)
    void this.draw.spring(to, spring)
  }
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const usable = (timing: any) => (timing && (timing.duration ?? 300) > 0 && !untracked(reduceMotion) ? timing : null)

interface Line { a: number; b: number }
const lineOf = (map: AxisMap): Line | null => {
  if (!map.linear) return null
  const [lo, hi] = map.linear.domain
  if (!(hi > lo) || map.range[0] === map.range[1]) return null
  const b = (map.range[1] - map.range[0]) / (hi - lo)
  return { a: map.range[0] - lo * b, b }
}

/** 线性比例尺换了范围时，画出来的东西滑到新位置。 */
export class Tween {
  progress = new Pair(1)
  /** 新位置 `p` 原来画在 `k0 + k1·p`。 */
  k0 = 0
  k1 = 1
  /** 正在滑：每次滑动一个新编号，停着是 0。 */
  moving: Accessor<number>
  private last: AxisMap | null = null
  private line: Line | null = null
  private run = 0
  private active = false
  constructor(map: () => AxisMap, timing: () => any) {
    const ended = signal(0)
    this.moving = computed(() => {
      ended()
      const next = map()
      const before = this.last
      const line = lineOf(next)
      if (before && equal([before.kind, before.range, before.linear], [next.kind, next.range, next.linear])) return this.active ? this.run : 0
      const from = this.active ? this.shownLine() : this.line
      this.last = next
      this.line = line
      const spec = before && from && line && equal(before.range, next.range) ? usable(untracked(timing)) : null
      if (!spec) {
        this.active = false
        return 0
      }
      this.k1 = from.b / line.b
      this.k0 = from.a - this.k1 * line.a
      this.active = true
      const run = ++this.run
      this.progress.set(0)
      void this.progress.timing(1, spec).then(({ finished }: any) => {
        if (!finished || run !== this.run) return
        this.active = false
        ended.update((n) => n + 1)
      })
      return run
    })
  }
  private shownLine(): Line {
    const t = this.progress.draw.current()
    const [k0, k1] = [lerp(this.k0, 0, t), lerp(this.k1, 1, t)]
    return { a: k0 + k1 * this.line.a, b: k1 * this.line.b }
  }
  /** 画布上的缩放和平移。 */
  matrix(brush: Brush): { scale: number; offset: number } | null {
    if (!this.moving()) return null
    const t = brush.read(this.progress.draw)
    return { scale: lerp(this.k1, 1, t), offset: lerp(this.k0, 0, t) }
  }
  /** 放在新位置 `p` 的视图要偏多少。 */
  shift(p: number): AnimatedNode | number {
    if (!this.moving() || !Number.isFinite(p)) return 0
    return this.progress.view.mul(-1).add(1).mul(this.k0 + this.k1 * p - p)
  }
  /** 一个会动的位置画在哪。 */
  shown(at: AnimatedNode): AnimatedNode {
    if (!this.moving()) return at
    const away = at.mul(this.k1 - 1).add(this.k0)
    return at.add(this.progress.view.mul(-1).add(1).mul(away))
  }
}

export interface Appear { draw: AnimatedValue; view: AnimatedValue; timing: any }

/** 按数据变形：`read` 的结果变了，从画着的样子过渡到新的。 */
export function poses<P>(plot: PlotContext, read: () => P | null, mix: (from: P, to: P, t: number) => P, sized = false) {
  const shown = signal<{ to: P; from: P | null; run: number } | null>(null, { equals: false })
  const progress = new Pair(1)
  let before: Size | null = null
  let run = 0
  effect(() => {
    const to = read()
    untracked(() => {
      const size = plot.size()
      const same = !sized || equal(before, size)
      before = size
      const now = shown()
      if (to === null) {
        if (now) shown.set(null)
        return
      }
      if (now && equal(now.to, to)) return
      const timing = now && same ? usable(plot.props.motion?.update) : null
      if (!timing) {
        run++
        shown.set({ to, from: null, run })
        return
      }
      const from = now.from ? mix(now.from, now.to, progress.draw.current()) : now.to
      const mine = ++run
      progress.set(0)
      shown.set({ to, from, run })
      void progress.timing(1, timing).then(({ finished }: any) => {
        if (finished && mine === run) shown.set({ to, from: null, run })
      })
    })
  })
  return {
    progress,
    /** 停下来的样子。 */
    rest: () => shown()?.to ?? null,
    from: () => shown()?.from ?? null,
    /** 这一帧的样子。 */
    at(brush: Brush): P | null {
      const s = shown()
      return !s ? null : s.from ? mix(s.from, s.to, brush.read(progress.draw)) : s.to
    },
    /** 视图从旧位置滑到新位置要偏多少。 */
    away: (delta: number): AnimatedNode | number => (delta ? progress.view.mul(-1).add(1).mul(delta) : 0),
  }
}
export type Poses<P> = ReturnType<typeof poses<P>>

// 图表 ----------------------------------------------------------------------

/** 登记在图表上的一个图形。 */
export interface Mark {
  extent: () => Extent | null
  axis: () => Axis
  /** 离 `x` 最近的点（悬停的圆点放在那里）。 */
  near?: (x: number) => Point | null
  points?: () => unknown
  dot?: { x: Pair; y: Pair }
}
export interface Hit {
  at(p: Point): number | null
  center(row: number): Point | null
  /** 格子图：方向键从这一行走到旁边的那一格。 */
  grid?: (from: number | null, step: string) => number | null
}

export interface PlotContext {
  props: Props
  rows(): any[]
  xValues(): number[] | null
  xs(): number[]
  xMap(): AxisMap
  yMap(scale?: ValueScale): AxisMap
  tween(axis: Axis): Tween
  size(): Size
  sized(): boolean
  bandAxis(): 'x' | 'y' | null
  surface: Surface
  marks: Signal<Mark[]>
  bars: Signal<any[]>
  cells: Signal<{ x(): string[] | null; y(): string[] | null; values(): number[] | null }[]>
  insets: Signal<(() => [number, number])[]>
  hits: Signal<Hit[]>
  interactive(): boolean
  hovered: Signal<number | null>
  /** 悬停是键盘走到的：换一行时滑过去。 */
  glide(): any
  cross: { x: Pair; y: Pair }
  fade: Pair
  appear: Appear
  appearing: Signal<boolean>
  categories(axis: 'x' | 'y'): string[] | null
  colors(categories: string[] | null): (Rgba | null)[] | null
  shades(values: number[] | null, found?: Extent | null): (Rgba | null)[] | null
}

export const plotContext = context<PlotContext>()
export function plotOf(name: string): PlotContext | null {
  const plot = plotContext()
  if (!plot) warnOnce(`plot:${name}`, `${name} 只能放在 Plot 里`)
  return plot || null
}

/** 图形存在期间留在列表里。 */
export function enlist<T>(list: Signal<T[]>, item: T): T {
  effect(() => {
    untracked(() => list.update((all) => [...all, item]))
    return () => untracked(() => list.update((all) => all.filter((x) => x !== item)))
  })
  return item
}

/** 出现动画里第 `i` 行长到了几成；`spread` 是错开的份额。 */
export function grown(plot: PlotContext, brush: Brush, i: number, count: number, spread = 0): number {
  if (!plot.appearing()) return 1
  const [start, length] = turnOf(i, count, spread)
  return ease(plot.appear.timing?.easing ?? 'easeInOut', Math.min(1, Math.max(0, (brush.read(plot.appear.draw) - start) / length)))
}
const turnOf = (i: number, count: number, spread: number): [number, number] => {
  const room = count > 1 ? Math.min(0.95, Math.max(0, spread || 0)) : 0
  return [count > 1 ? (room * Math.min(i, count - 1)) / (count - 1) : 0, 1 - room]
}
/** 同样的进度，给文字用：自己的一个值，能交给 CSS 过渡。 */
export function grownView(plot: PlotContext, i: number, count: number, spread = 0): AnimatedValue {
  const value = new AnimatedValue(1)
  effect(() => {
    if (!plot.appearing()) return value.set(1)
    const [start, length] = turnOf(i, count, spread)
    const { duration = 300, easing = 'easeInOut' } = plot.appear.timing || {}
    value.set(0)
    void value.timing(1, { duration: length * duration, delay: start * duration, easing })
  })
  return value
}

/** 路径跟着正在滑的比例尺变形。 */
export function traced(plot: PlotContext, brush: Brush, x: boolean, y: ValueScale | null, trace: () => void) {
  const along = x ? plot.tween('x').matrix(brush) : null
  const up = y ? plot.tween(y).matrix(brush) : null
  if (!along && !up) return trace()
  brush.cx.save()
  brush.cx.transform(along?.scale ?? 1, 0, 0, up?.scale ?? 1, along?.offset ?? 0, up?.offset ?? 0)
  trace()
  brush.cx.restore()
}

/** 出现动画：从起始的一边揭开。 */
export function reveal(plot: PlotContext, brush: Brush) {
  if (!plot.appearing()) return
  const { width, height } = plot.size()
  const b = brush.bleed
  const seen = grown(plot, brush, 0, 1) * width
  brush.cx.beginPath()
  if (plot.xMap().backward) brush.cx.rect(width - seen, -b, seen + b, height + 2 * b)
  else brush.cx.rect(-b, -b, seen + b, height + 2 * b)
  brush.cx.clip()
}

/** 悬停的那一行亮着，别的淡下去。`at` 是跟着悬停走的位置，`center`、`step` 是这一行的。 */
export function dimmed(plot: PlotContext, brush: Brush, inactive: any, at: Pair, center: number, step: number): number {
  const dim = inactive == null ? 0 : 1 - Math.min(1, Math.max(0, inactive))
  if (!(dim > 0 && step > 0) || !plot.interactive()) return 1
  return 1 - dim * Math.min(1, Math.abs(brush.read(at.draw) - center) / step) * brush.read(plot.fade.draw)
}

export const paintOf = (color: Rgba | null | undefined, initial: string) => (color ? css(color) : initial)

/** 类名或样式给了没有。 */
export const given = (props: Props, name: string) => props[`${name}Class`] != null || (props[`${name}Style`] != null && (!Array.isArray(props[`${name}Style`]) || props[`${name}Style`].length > 0))

/** 没有大小的定位点，里面的东西按 `align` 摆在它旁边。 */
export const anchor = (own: Props, ...children: any[]) => part({ pointerEvents: 'none', ...own, __base: () => ({ position: 'absolute', left: 0, top: 0, width: 0, height: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', ...own.__base?.() }) }, ...children)
/** 定位点里的部件：不缩小、不折行。 */
export const free: Sheet = { flexGrow: '0', flexShrink: '0', flexBasis: 'auto' }

/** 悬停的圆点：图形自己的外观，没有时用 `Plot` 的 `dotClass` / `dotStyle`。 */
export function hoverDot(plot: PlotContext, props: Props, x: () => any, y: () => any, own: Props = {}, opacity: () => any = () => plot.fade.view) {
  return show(
    () => plot.interactive() && (given(props, 'hoverDot') || given(plot.props, 'dot')),
    () => anchor(
      { __live: () => ({ tx: x(), ty: y(), opacity: opacity() }) },
      part({
        class: () => props.hoverDotClass ?? plot.props.dotClass,
        style: () => props.hoverDotStyle ?? plot.props.dotStyle,
        ...own, __base: () => ({ ...free, ...own.__base?.() }),
      }),
    ),
  )
}

/** 跟着悬停的那一行走的位置；键盘走到的滑过去，别的直接过去。 */
export function follower(plot: PlotContext, place: (row: number) => Point | null) {
  const x = new Pair()
  const y = new Pair()
  const mine = new Pair()
  let shown: number | null = null
  effect(() => {
    const row = plot.hovered()
    const at = row === null ? null : place(row)
    const spring = shown === null || shown === row ? null : untracked(plot.glide)
    shown = at && row
    if (!at) {
      if (row !== null) mine.set(0)
      return
    }
    mine.set(1)
    x.move(at.x, spring)
    y.move(at.y, spring)
  })
  return { x, y, mine, opacity: () => plot.fade.view.mul(mine.view) }
}

export const valueExtent = (list: (number[] | null | undefined)[], ...more: (number | null | undefined)[]) =>
  extent((function* () {
    for (const values of list) if (values) yield* values
    for (const v of more) if (v != null) yield v
  })())

