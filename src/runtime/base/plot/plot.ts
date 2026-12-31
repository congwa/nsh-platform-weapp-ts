// `Plot`：比例尺、出现动画、手指划过时的十字线和提示。

import { reduceMotion } from '../../core/env.ts'
import { measureAll } from '../../services/measure.ts'
import { AnimatedNode, AnimatedValue } from '../../motion/animated.ts'
import { warnOnce } from '../../core/tree.ts'
import { onKeys } from '../keys.ts'
import { computed, context, effect, host, NO_REF, kept, part, show, signal, untracked, type Props } from '../parts.ts'
import { anchor, equal, free, given, numbers, Pair, plotContext, settled, Tween, valueExtent, type Axis, type Mark, type PlotContext, type Point, type Size } from './context.ts'
import { align, bandMap, extent, linearMap, ordinal, pointMap, shades, type AxisMap, type Range } from './scale.ts'
import { surface } from './surface.ts'

/** 两条 y 轴对齐时，刻度之间至少这么远。 */
const PITCH = 32
/** 横着划过这么远才开始读数，竖着划留给页面滚动。 */
const SLOP = 10

const memory = context<{ finished: Set<any>; epoch: () => number } | null>(null)

/** 里面的图表只播一次出现动画：滚出去再滚回来不重播。`id` 变了从头来。 */
export function PlotAppearScope(props: Props) {
  const finished = new Set<any>()
  const epoch = signal(0)
  let named = untracked(() => props.id)
  effect(() => {
    const id = props.id
    if (Object.is(id, named)) return
    named = id
    finished.clear()
    untracked(() => epoch.update((n) => n + 1))
  })
  return memory.Provider({ value: { finished, epoch }, get children() { return host(props, { skip: NO_REF }, () => props.children) } })
}

export function Plot(props: Props) {
  const tooltipContent = kept(() => props.tooltipContent)
  const rows = () => (props.data as any[]) || []
  const size = signal<Size>({ width: 0, height: 0 }, { equals: equal })
  const sized = computed(() => size().width > 0 && size().height > 0)
  const marks = signal<Mark[]>([])
  const cells = signal<any[]>([])
  const insets = signal<(() => [number, number])[]>([])
  const hits = signal<any[]>([])
  const hovered = signal<number | null>(null)
  const interactive = () => props.interactive !== false
  const kind = (scale: any) => scale?.type

  // 比例尺 ------------------------------------------------------------------

  const xValues = computed(() => numbers(rows(), props.x))
  const bandAxis = computed<'x' | 'y' | null>(() => (kind(props.xScale) === 'band' ? 'x' : kind(props.yScale) === 'band' ? 'y' : null))
  const inset = settled(() => insets().reduce<[number, number]>(([t, b], need) => [Math.max(t, need()[0]), Math.max(b, need()[1])], [0, 0]))
  const reach = (axis: Axis) => extent(marks().flatMap((m) => (m.axis() === axis ? m.extent() || [] : [])))
  const categoriesOf = (scale: () => any, axis: 'x' | 'y') =>
    settled<string[] | null>(() => {
      const s = scale()
      if (kind(s) !== 'band') return null
      if (s.domain) return [...new Set<string>(s.domain.map(String))]
      const texts = cells().map((c) => c[axis]()).filter(Boolean)
      return texts.length ? [...new Set<string>(texts.flat())].filter(Boolean) : null
    })
  const xCategories = categoriesOf(() => props.xScale, 'x')
  const yCategories = categoriesOf(() => props.yScale, 'y')

  const xMap = computed<AxisMap>(() => {
    const { width } = size()
    const count = rows().length
    const scale = props.xScale || { type: kind(props.yScale) === 'band' ? 'linear' : 'point' }
    const range: Range = scale.reverse ? [width, 0] : [0, width]
    if (scale.type === 'band') return bandMap(xCategories()?.length ?? count, range, scale)
    if (scale.type !== 'linear') return pointMap(count, range)
    const values = xValues()
    return linearMap(scale.domain || (values && extent(values)) || reach('x') || (count ? [0, count - 1] : [0, 0]), range)
  })
  const xs = computed(() => xMap().ticks(rows().length, xValues()))
  const aligned = settled(() => {
    if (props.alignTicks === false || (props.yScale && (kind(props.yScale) !== 'linear' || props.yScale.domain)) || props.y2Scale?.domain) return null
    const [y, y2] = [reach('y'), reach('y2')]
    if (!y || !y2) return null
    const [top, bottom] = inset()
    return align(y, y2, Math.min(10, Math.max(2, Math.floor((size().height - top - bottom) / PITCH))))
  })
  const yMap = computed<AxisMap>(() => {
    const { height } = size()
    const count = rows().length
    const scale = props.yScale
    const [top, bottom] = inset()
    const down: Range = scale?.reverse ? [height, 0] : [0, height]
    const up: Range = scale?.reverse ? [top, height - bottom] : [height - bottom, top]
    if (kind(scale) === 'point') return pointMap(count, down)
    if (kind(scale) === 'band') return bandMap(yCategories()?.length ?? count, down, scale)
    if (scale?.domain) return linearMap(scale.domain, up)
    const both = aligned()
    return both ? linearMap(both[0].domain, up, both[0].step) : linearMap(reach('y') || [0, 0], up)
  })
  const y2Map = computed<AxisMap>(() => {
    const scale = props.y2Scale
    if (scale && bandAxis() === 'y') warnOnce('plot:y2', 'y2Scale 沿 y 轴放数值，y 轴已经是分段的')
    const [top, bottom] = inset()
    const { height } = size()
    const range: Range = scale?.reverse ? [top, height - bottom] : [height - bottom, top]
    const both = scale?.domain ? null : aligned()
    return both ? linearMap(both[1].domain, range, both[1].step) : linearMap(scale?.domain || reach('y2') || [0, 0], range)
  })
  const hoverAxis = () => (bandAxis() === 'y' ? 'y' : 'x')
  const places = computed(() => (hoverAxis() === 'x' ? xs() : yMap().ticks(rows().length, null)))

  // 动画 --------------------------------------------------------------------

  const appear = { draw: new AnimatedValue(1), view: new AnimatedValue(1), timing: null as any }
  const appearing = signal(false)
  const scope = memory()
  let replaying = 0
  effect(() => {
    const generation = props.appearGeneration
    if (generation == null || !(size().width > 0)) return
    scope?.epoch()
    untracked(() => {
      const mine = ++replaying
      const timing = props.motion?.appear
      if (timing && (timing.duration ?? 300) > 0 && !reduceMotion() && !scope?.finished.has(generation)) {
        appear.timing = timing
        appear.draw.set(0)
        appear.view.set(0)
        appearing.set(true)
        void appear.view.timing(1, timing)
        void appear.draw.timing(1, { ...timing, easing: 'linear' }).then(({ finished }: any) => {
          if (!finished || mine !== replaying) return
          scope?.finished.add(generation)
          appearing.set(false)
        })
        return
      }
      appear.draw.set(1)
      appear.view.set(1)
      appearing.set(false)
      scope?.finished.add(generation)
    })
  })
  // 大小变了不重播。
  const update = () => props.motion?.update
  const tweens = { x: new Tween(xMap, update), y: new Tween(yMap, update), y2: new Tween(y2Map, update) }

  // 悬停 --------------------------------------------------------------------

  const cross = { x: new Pair(), y: new Pair() }
  const fade = new Pair()
  const flip = { x: signal(false), y: signal(false) }
  const pointerY = new AnimatedValue()
  const rowAt = (x: number) => flip.x.set(x > untracked(size).width / 2)
  const pointAt = (y: number) => {
    if (props.tooltipPlacement !== 'pointer') return
    pointerY.set(y)
    flip.y.set(y > untracked(size).height / 2)
  }
  const placeDots = (at: number, spring: any = null) => {
    for (const mark of marks()) {
      const p = mark.dot && mark.near?.(at)
      if (!p) continue
      mark.dot.x.move(p.x, spring)
      mark.dot.y.move(p.y, spring)
    }
  }
  /** 悬停的那一行是键盘走到的。 */
  let keyed = false
  const glide = () => (keyed && !reduceMotion() && props.motion?.pointer) || null
  const follow = (index: number | null, pointerX: number | null, keys = false) => {
    keyed = keys
    const was = hovered()
    if (was === index) {
      if (index !== null && pointerX !== null) {
        rowAt(pointerX)
        cross.x.set(pointerX)
      }
      return
    }
    hovered.set(index)
    props.onHoverChange?.({ index })
    const motion = props.motion || {}
    const fadeTo = (to: number, timing: any) => (timing && !reduceMotion() ? void fade.timing(to, timing) : fade.set(to))
    if (index === null) return fadeTo(0, motion.exit)
    const row = places()[index]
    const spring = was === null ? null : glide()
    if (hoverAxis() === 'x' || pointerX !== null) {
      const at = pointerX ?? row
      if (!Number.isFinite(at)) return
      rowAt(at)
      cross.x.move(at, spring)
      placeDots(at, spring)
    }
    if (hoverAxis() === 'y' && Number.isFinite(row)) cross.y.move(row, spring)
    if (was === null) fadeTo(1, motion.enter)
  }
  const nearest = (at: number): number | null => {
    let best: number | null = null
    places().forEach((x, i) => {
      if (Number.isFinite(x) && (best === null || Math.abs(x - at) < Math.abs(places()[best] - at))) best = i
    })
    return best
  }
  const hoverAt = (p: Point) => {
    if (!interactive()) return
    pointAt(p.y)
    const all = hits()
    if (all.length) {
      let found: number | null = null
      for (let i = all.length - 1; i >= 0 && found === null; i--) found = all[i].at(p)
      return follow(found, p.x)
    }
    if (hoverAxis() === 'x') return follow(nearest(p.x), null)
    cross.x.set(p.x)
    rowAt(p.x)
    follow(nearest(p.y), null)
  }
  // 数据变了，悬停的那一行跟着走；没有这一行了就收起。
  effect(() => {
    const at = places()
    const count = rows().length
    const radial = hits().length > 0
    for (const mark of marks()) mark.points?.()
    untracked(() => {
      const index = hovered()
      if (index === null) return
      if (index >= count || (!radial && !Number.isFinite(at[index]))) return follow(null, null, keyed)
      if (radial || hoverAxis() !== 'x') return
      rowAt(at[index])
      cross.x.set(at[index])
      placeDots(at[index])
    })
  })
  effect(() => {
    if (!interactive()) untracked(() => follow(null, null))
  })

  // 键盘 --------------------------------------------------------------------

  const centerOf = (row: number) => hits().reduceRight<Point | null>((found, hit) => found || hit.center(row), null)
  /** 走到旁边有数据的那一行：两头停住；格子图按格子走。 */
  const stepTo = (by: string): number | null => {
    const from = hovered()
    const grid = [...hits()].reverse().find((hit) => hit.grid)?.grid
    if (grid) return grid(from, by)
    const placed = rows().map((_, i) => i).filter((i) => (hits().length ? centerOf(i) : Number.isFinite(places()[i])))
    const [first, last] = [placed[0] ?? null, placed[placed.length - 1] ?? null]
    if (by === 'home') return first
    if (by === 'end') return last
    const here = placed.includes(from) ? from : null
    if (by === 'right') return from === null ? first : placed.find((i) => i > from) ?? here ?? last
    return from === null ? last : placed.filter((i) => i < from).pop() ?? here ?? first
  }
  const keyTo = (index: number | null) => {
    if (index === null) return follow(null, null, true)
    const { width, height } = size()
    if (hits().length) {
      const p = centerOf(index)
      if (!p) return
      pointAt(p.y)
      return follow(index, p.x, true)
    }
    const at = places()[index]
    if (hoverAxis() === 'x') pointAt(marks().map((m) => m.near?.(at)).find(Boolean)?.y ?? height / 2)
    else {
      cross.x.set(width / 2)
      rowAt(width / 2)
      pointAt(at)
    }
    follow(index, null, true)
  }
  const arrow = (by: string) => () => keyTo(stepTo(by))
  const keys = () => {
    if (!interactive()) return null
    const grid = hits().some((hit) => hit.grid)
    // 横轴从右往左画时，左右换过来。
    const flipped = !hits().length && hoverAxis() === 'x' && xMap().backward
    return {
      left: arrow(flipped ? 'right' : 'left'), right: arrow(flipped ? 'left' : 'right'), home: arrow('home'), end: arrow('end'),
      ...(grid ? { up: arrow('up'), down: arrow('down') } : {}),
      ...(hovered() === null ? {} : { escape: () => keyTo(null) }),
    }
  }

  let turn = 0
  let origin: Point | null = null
  let finger: Point = { x: 0, y: 0 }
  const track = (e: any) => {
    finger = { x: e.pageX, y: e.pageY }
    if (origin) hoverAt({ x: finger.x - origin.x, y: finger.y - origin.y })
  }
  const leave = () => {
    turn++
    origin = null
    follow(null, null)
  }

  const canvases = surface()
  const colors = ordinal()
  const cellExtent = settled(() => valueExtent(cells().map((c) => c.values())))
  const plot: PlotContext = {
    props, rows, xValues, xs, xMap, yMap: (scale) => (scale === 'y2' ? y2Map() : yMap()), tween: (axis) => tweens[axis],
    size, sized, bandAxis, surface: canvases, marks, bars: signal([]), cells, insets, hits, interactive, hovered, glide, cross, fade, appear, appearing,
    categories: (axis) => (axis === 'x' ? xCategories() : yCategories()),
    colors: (categories) => (props.colorScale?.type === 'ordinal' && categories ? colors(props.colorScale, categories) : null),
    shades: (values, found) => (values ? shades(props.colorScale, values, found === undefined ? cellExtent() : found) : null),
  }

  const root = host(
    props,
    {
      tag: 'plot', skip: NO_REF, accessible: true, role: 'image', focusable: interactive, onBlur: () => void (origin || follow(null, null, true)),
      accessibilityLabel: () => props.accessibilityLabel ?? undefined, accessibilityValue: () => props.accessibilityValue ?? undefined,
      panActivation: () => (interactive() ? { activeOffsetX: SLOP, failOffsetY: SLOP } : undefined),
      onLayout: ({ bounds }: any) => size.set({ width: bounds.size.width, height: bounds.size.height }),
      onResponderGrant: (e: any) => {
        const mine = ++turn
        origin = null
        track(e)
        void measureAll([root]).then(() => {
          if (mine !== turn || !root.rect) return
          origin = { x: root.rect.left, y: root.rect.top }
          untracked(() => hoverAt({ x: finger.x - origin.x, y: finger.y - origin.y }))
        })
        return true
      },
      onResponderMove: track, onResponderRelease: leave, onResponderTerminate: leave, onResponderTerminationRequest: () => false,
    },
    plotContext.Provider({ value: plot, get children() { return props.children } }),
    // 十字线：有分段时盖住整段。
    show(() => interactive() && given(props, 'crossLine'), () => {
      const line = () => part({ class: () => props.crossLineClass, style: () => props.crossLineStyle, __base: () => ({ flexShrink: '0', ...(hoverAxis() === 'x' ? { height: '100%' } : { width: '100%' }) }) })
      return part({
        pointerEvents: 'none',
        __base: () => {
          const wide = (hoverAxis() === 'x' ? xMap() : yMap()).band?.width || 0
          return { position: 'absolute', alignItems: 'center', justifyContent: 'center', ...(hoverAxis() === 'x' ? { left: -wide / 2, top: 0, bottom: 0, width: wide } : { left: 0, right: 0, top: -wide / 2, height: wide }) }
        },
        __live: () => (hoverAxis() === 'x' ? { tx: tweens.x.shown(cross.x.view), opacity: fade.view } : { ty: cross.y.view, opacity: fade.view }),
      }, line())
    }),
    show(() => interactive() && tooltipContent() != null, () => tooltip()),
  )

  /** 提示：在顶上居中，或在手指旁边；不出图表的边。 */
  function tooltip() {
    const box = signal<Size>({ width: 0, height: 0 }, { equals: equal })
    const pointer = () => props.tooltipPlacement === 'pointer'
    const offset = () => Number(props.tooltipOffset) || 0
    const held = (at: AnimatedNode, room: number, length: number, flipped: boolean) => {
      const low = pointer() ? (flipped ? length + offset() : -offset()) : 0
      const span = room - length
      return span > 0 ? at.interpolate({ inputRange: [low, low + span], outputRange: [low, low + span] }) : low + span / 2
    }
    const x = () => (hoverAxis() === 'x' ? tweens.x.shown(cross.x.view) : cross.x.view).add(pointer() ? 0 : -box().width / 2)
    return anchor(
      {
        __base: () => ({ justifyContent: pointer() && flip.x() ? 'flex-end' : 'flex-start', alignItems: pointer() && flip.y() ? 'flex-end' : 'flex-start' }),
        __live: () => ({ tx: held(x(), size().width, box().width, flip.x()), ty: pointer() ? held(pointerY, size().height, box().height, flip.y()) : 0, opacity: fade.view }),
      },
      part({
        onLayout: ({ bounds }: any) => box.set({ width: bounds.size.width, height: bounds.size.height }),
        __base: () => ({ ...free, width: 'max-content', ...(pointer() ? { [flip.x() ? 'marginRight' : 'marginLeft']: offset(), [flip.y() ? 'marginBottom' : 'marginTop']: offset() } : { marginTop: offset() }) }),
      }, tooltipContent),
    )
  }
  root.own = { bump: canvases.bump }
  onKeys(root, keys, { fixed: true })
  return root
}

