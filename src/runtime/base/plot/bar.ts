// 柱、点、格子。

import type { Rgba } from '../../style/color.ts'
import type { AnimatedNode } from '../../motion/animated.ts'
import { computed, each, effect, equalsOf, part, show, signal, untracked, type Props } from './kit.ts'
import { anchor, dimmed, enlist, follower, free, given, grown, grownView, hoverDot, lerp, numbers, paintOf, plotOf, poses, settled, strings, valueExtent, type Axis, type PlotContext, type Point, type Size, type ValueScale } from './context.ts'
import { blend, isDark, type Band } from './scale.ts'
import { STROKE_ROOM, type Brush } from './surface.ts'

export const sum = (a: AnimatedNode | number, b: AnimatedNode | number): AnimatedNode | number => (typeof a === 'number' ? (typeof b === 'number' ? a + b : a ? b.add(a) : b) : b === 0 ? a : a.add(b))
export const corners = (radii: any): number[] => (typeof radii === 'object' && radii ? [radii.topLeft, radii.topRight, radii.bottomRight, radii.bottomLeft] : [radii, radii, radii, radii]).map((r) => Math.max(0, Number(r) || 0))
export function box(cx: any, x: number, y: number, w: number, h: number, radii: number[]) {
  cx.beginPath()
  if (radii.some((r) => r > 0)) cx.roundRect(x, y, w, h, radii)
  else cx.rect(x, y, w, h)
}
/** 最后悬停过的一行：淡出时它还亮着。 */
export function lastHovered(plot: PlotContext) {
  const last = signal(-1)
  effect(() => {
    const row = plot.hovered()
    if (row !== null) untracked(() => last.set(row))
  })
  return last
}
export const dimOf = (plot: PlotContext, inactive: any) => (inactive == null || !plot.interactive() ? 0 : 1 - Math.min(1, Math.max(0, inactive)))

// 柱 ------------------------------------------------------------------------

interface Rect { row: number; start: number; thick: number; center: number; from: number; to: number; origin: number }
interface Entry { stack(): any; scale(): ValueScale; fixed(): number | null; values(): number[] | null; bases(): number[] | null }

/** 每根柱子从哪到哪：同一个 `stack` 的一根叠一根，别的并排。 */
function layout(all: Entry[], mine: Entry) {
  const slots: (string | null)[] = []
  const piles = new Map<string, { ends: number[]; origins: number[]; floor: number | null }>()
  let found: { slot: number; segments: [number, number][]; origins: number[]; floor: number | null } | null = null
  for (const bar of all) {
    const id = bar.stack() == null ? null : `${bar.scale()}:${bar.stack()}`
    let slot = id === null ? -1 : slots.indexOf(id)
    if (slot < 0) slot = slots.push(id) - 1
    const values = bar.values() || []
    const floor = bar.fixed()
    const base = (i: number) => floor ?? bar.bases()?.[i] ?? NaN
    if (id === null) {
      const origins = values.map((_, i) => base(i))
      if (bar === mine) found = { slot, origins, floor, segments: values.map((v, i) => [origins[i], v]) }
      continue
    }
    let pile = piles.get(id)
    if (!pile) piles.set(id, (pile = { ends: values.map((_, i) => base(i)), origins: values.map((_, i) => base(i)), floor }))
    while (pile.ends.length < values.length) {
      pile.ends.push(pile.floor ?? NaN)
      pile.origins.push(pile.floor ?? NaN)
    }
    const segments = values.map((v, i): [number, number] => {
      const lo = pile.ends[i]
      if (!Number.isFinite(v) || !Number.isFinite(lo)) return [NaN, NaN]
      return [lo, (pile.ends[i] = lo + v)]
    })
    if (bar === mine) found = { slot, segments, origins: pile.origins.slice(0, values.length), floor: pile.floor }
  }
  return found && { ...found, slots: slots.length }
}

export function Bar(props: Props) {
  const plot = plotOf('Bar')
  if (!plot) return null
  const scale = (): ValueScale => props.scale || 'y'
  const fixed = () => (props.base == null ? 0 : typeof props.base === 'number' ? props.base : null)
  const values = computed(() => numbers(plot.rows(), props.value ?? plot.props.y))
  const bases = computed(() => (fixed() === null ? numbers(plot.rows(), props.base) : null))
  const mine: Entry = { stack: () => props.stack, scale, fixed, values, bases }
  const place = settled(() => layout(plot.bars(), mine))
  enlist(plot.marks, {
    extent: () => {
      const p = place()
      return p && valueExtent([p.segments.flat(), p.origins], p.floor)
    },
    axis: () => (plot.bandAxis() === 'y' ? 'x' : scale()),
  })
  enlist(plot.bars, mine)
  const across = () => plot.bandAxis() === 'y'
  const axis = (): Axis => (across() ? 'x' : scale())
  const geometry = computed<{ step: number; rows: number; bars: Rect[] } | null>(() => {
    const p = place()
    const band = (across() ? plot.yMap() : plot.xMap()).band
    if (!p || !band || !plot.sized()) return null
    const map = across() ? plot.xMap() : plot.yMap(scale())
    const group = band.split(p.slots)
    const bars = p.segments.flatMap(([lo, hi], row): Rect[] => {
      const rect = { row, start: band.start(row) + group.start(p.slot), thick: group.width, center: band.center(row), from: map.tick(lo), to: map.tick(hi), origin: map.tick(p.origins[row]) }
      return lo !== hi && [rect.start, rect.from, rect.to, rect.origin].every(Number.isFinite) ? [rect] : []
    })
    return { step: band.step, rows: band.count, bars }
  })
  const colors = computed(() => plot.colors(strings(plot.rows(), props.color)))
  const draw = (brush: Brush, fill: (bar: Rect, x: number, y: number, w: number, h: number) => void) => {
    const g = geometry()
    const radii = corners(props.cornerRadii)
    const moved = plot.tween(axis()).matrix(brush)
    for (const bar of g.bars) {
      const q = grown(plot, brush, bar.row, g.rows, props.stagger)
      let at = bar.origin + (Math.min(bar.from, bar.to) - bar.origin) * q
      let length = Math.abs(bar.to - bar.from) * q
      if (moved) {
        at = at * moved.scale + moved.offset
        length *= moved.scale
      }
      brush.alpha(dimmed(plot, brush, props.inactiveOpacity, across() ? plot.cross.y : plot.cross.x, bar.center, g.step))
      const rect: [number, number, number, number] = across() ? [at, bar.start, length, bar.thick] : [bar.start, at, bar.thick, length]
      box(brush.cx, ...rect, radii)
      fill(bar, ...rect)
    }
  }
  return plot.surface.mark(
    props,
    {
      draw(brush) {
        if (!geometry()?.bars.length) return
        const backed = given(props, 'background')
        if (backed) {
          const look = brush.part(props.backgroundClass, props.backgroundStyle)
          draw(brush, (_, x, y, width, height) => brush.background(look, { x, y, width, height }))
          if (!brush.look.fill && !colors()) return
        }
        draw(brush, (bar) => brush.fill(paintOf(colors()?.[bar.row], backed ? 'none' : brush.look.ink)))
      },
    },
    show(() => props.label != null, () => {
      const texts = computed(() => strings(plot.rows(), props.label))
      return each(() => (geometry()?.bars || []).map((b) => b.row), (row) => {
        const i = untracked(row) as number
        const bar = () => geometry()?.bars.find((b) => b.row === i)
        const shown = grownView(plot, i, untracked(() => geometry()?.rows || 1), props.stagger)
        return anchor(
          {
            __base: () => {
              const b = bar()
              if (!b) return { display: 'none' }
              const middle = b.start + b.thick / 2
              return across()
                ? { left: b.to, top: middle, justifyContent: b.to >= b.from ? 'flex-start' : 'flex-end' }
                : { left: middle, top: b.to, alignItems: b.to <= b.from ? 'flex-end' : 'flex-start' }
            },
            __live: () => {
              const b = bar()
              if (!b) return {}
              const ride = sum(plot.appearing() ? shown.mul(-1).add(1).mul(b.origin - b.to) : 0, plot.tween(axis()).shift(b.to))
              return { [across() ? 'tx' : 'ty']: ride, opacity: shown }
            },
          },
          part({ tag: 'text', class: () => props.labelClass, style: () => props.labelStyle, __base: free }, () => texts()?.[i] ?? ''),
        )
      }, (row) => row)
    }),
  )
}

// 点 ------------------------------------------------------------------------

interface Spot { x: number; value: number; r: number }
const spotShown = (s: Spot | undefined) => !!s && Number.isFinite(s.value) && Number.isFinite(s.r)
const mixSpots = (from: Spot[], to: Spot[], t: number): Spot[] =>
  Array.from({ length: Math.max(from.length, to.length) }, (_, i) => {
    const [a, b] = [from[i], to[i]]
    const [was, is] = [spotShown(a), spotShown(b)]
    if (was && is) return { x: lerp(a.x, b.x, t), value: lerp(a.value, b.value, t), r: lerp(a.r, b.r, t) }
    if (is) return { ...b, r: b.r * t }
    if (was) return { ...a, r: a.r * (1 - t) }
    return { x: NaN, value: NaN, r: NaN }
  })

/** 平方根比例：面积和数值成正比。 */
function radius(value: number, domain: [number, number], [a, b]: [number, number]): number {
  if (!Number.isFinite(value)) return NaN
  const root = (v: number) => Math.sign(v) * Math.sqrt(Math.abs(v))
  const span = root(domain[1]) - root(domain[0])
  const t = span ? Math.min(1, Math.max(0, (root(value) - root(domain[0])) / span)) : 0.5
  return Math.max(0, a + (b - a) * t)
}

export function Dot(props: Props) {
  const plot = plotOf('Dot')
  if (!plot) return null
  const scale = (): ValueScale => props.scale || 'y'
  const values = computed(() => numbers(plot.rows(), props.value ?? plot.props.y))
  enlist(plot.marks, { extent: () => valueExtent([values()]), axis: () => (plot.bandAxis() === 'y' ? 'x' : scale()) })
  const pose = poses<Spot[]>(plot, () => {
    const list = values()
    if (!list) return []
    const size = props.r ?? 3
    const sizes = typeof size === 'number' ? null : numbers(plot.rows(), size)
    const domain = sizes && props.rScale ? props.rScale.domain || [0, valueExtent([sizes])?.[1] ?? 0] : null
    return list.map((value, i) => ({
      x: plot.xValues()?.[i] ?? NaN, value,
      r: !sizes ? (size as number) : domain ? radius(sizes[i], domain, props.rScale.range) : sizes[i] >= 0 ? sizes[i] : NaN,
    }))
  }, mixSpots)
  // 大的先画，小的在上面。
  const placed = (spots: Spot[] | null) => {
    const [x, y, up] = [plot.xMap(), plot.yMap(), plot.yMap(scale())]
    const across = !!y.band && !x.band
    return (spots || []).flatMap((s, row) => {
      if (!spotShown(s)) return []
      const along = (map: typeof x) => map.tick(map.linear && Number.isFinite(s.x) ? s.x : row)
      const at = across ? { x: x.tick(s.value), y: along(y) } : { x: along(x), y: up.tick(s.value) }
      return Number.isFinite(at.x) && Number.isFinite(at.y) ? [{ row, ...at, r: s.r }] : []
    }).sort((a, b) => b.r - a.r)
  }
  const rest = computed(() => (plot.sized() ? placed(pose.rest()) : []))
  enlist(plot.hits, {
    at(p) {
      const near = (d: Point) => Math.hypot(d.x - p.x, d.y - p.y)
      let best: ReturnType<typeof placed>[0] | null = null
      for (const d of [...rest()].reverse()) if (near(d) - d.r <= (props.hitRadius ?? 8) && (!best || near(d) < near(best))) best = d
      return best && best.row
    },
    center: (row) => rest().find((d) => d.row === row) || null,
  })
  const colors = computed(() => plot.colors(strings(plot.rows(), props.color)))
  const last = lastHovered(plot)
  const hover = follower(plot, (row) => rest().find((d) => d.row === row) || null)
  const diameter = computed(() => (rest().find((d) => d.row === last())?.r || 0) * 2)
  const across = () => plot.bandAxis() === 'y'
  return plot.surface.mark(
    props,
    {
      bleed: () => STROKE_ROOM + Math.ceil(Math.max(0, ...[...(pose.rest() || []), ...(pose.from() || [])].map((s) => s.r).filter(Number.isFinite))),
      draw(brush) {
        const along = plot.tween('x').matrix(brush)
        const up = across() ? null : plot.tween(scale()).matrix(brush)
        const dim = dimOf(plot, props.inactiveOpacity)
        const spots = pose.at(brush) || []
        for (const d of placed(spots)) {
          const r = d.r * grown(plot, brush, d.row, spots.length, props.stagger)
          if (dim > 0) brush.alpha(d.row === last() ? 1 : 1 - dim * brush.read(plot.fade.draw))
          brush.cx.beginPath()
          brush.cx.arc(along ? d.x * along.scale + along.offset : d.x, up ? d.y * up.scale + up.offset : d.y, r, 0, 2 * Math.PI)
          brush.fill(paintOf(colors()?.[d.row], brush.look.ink))
          brush.stroke(null)
        }
      },
    },
    hoverDot(plot, props, () => plot.tween('x').shown(hover.x.view), () => (across() ? hover.y.view : plot.tween(scale()).shown(hover.y.view)), { __base: () => ({ width: diameter(), height: diameter() }) }, hover.opacity),
  )
}

// 格子 ----------------------------------------------------------------------

/** 位置是占图表的几成。 */
interface Tile { x: number; y: number; w: number; h: number; color: Rgba | null }
const HOLE: Tile = { x: NaN, y: NaN, w: 0, h: 0, color: null }
const tileShown = (t: Tile | undefined) => !!t && Number.isFinite(t.x) && Number.isFinite(t.y)
const shrunk = (t: Tile, q: number): Tile => ({ ...t, x: t.x + (t.w * (1 - q)) / 2, y: t.y + (t.h * (1 - q)) / 2, w: t.w * q, h: t.h * q })
const mixTiles = (from: Tile[], to: Tile[], t: number): Tile[] =>
  Array.from({ length: Math.max(from.length, to.length) }, (_, i) => {
    const [a, b] = [from[i], to[i]]
    const [was, is] = [tileShown(a), tileShown(b)]
    if (was && is) return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t), color: blend(a.color, b.color, t) }
    return is ? shrunk(b, t) : was ? shrunk(a, 1 - t) : HOLE
  })

export function Cell(props: Props) {
  const plot = plotOf('Cell')
  if (!plot) return null
  const xs = settled(() => strings(plot.rows(), props.x))
  const ys = settled(() => strings(plot.rows(), props.y))
  const values = computed(() => numbers(plot.rows(), props.value))
  enlist(plot.cells, { x: xs, y: ys, values })
  const colors = computed(() => plot.colors(strings(plot.rows(), props.color)))
  const pose = poses<Tile[]>(plot, () => {
    const bands = [plot.xMap().band, plot.yMap().band]
    const names = [plot.categories('x'), plot.categories('y')]
    const texts = [xs(), ys()]
    const ramp = !!plot.props.colorScale && plot.props.colorScale.type !== 'ordinal'
    const shades = plot.shades(values())
    if (!bands[0] || !bands[1] || !names[0] || !names[1] || !texts[0] || !texts[1] || (ramp && !values())) return []
    const { width, height } = plot.size()
    if (!width || !height) return []
    const index = names.map((list) => new Map(list.map((c, i) => [c, i])))
    const span = (band: Band, i: number | undefined, length: number) => {
      if (i === undefined || i >= band.count) return [NaN, 0]
      return [band.start(i) / length, band.width / length]
    }
    return texts[0].map((x, row) => {
      const [left, w] = span(bands[0], index[0].get(x), width)
      const [top, h] = span(bands[1], index[1].get(texts[1][row]), height)
      const color = colors()?.[row] || shades?.[row] || null
      return !Number.isFinite(left + top) || (ramp && !color) ? HOLE : { x: left, y: top, w, h, color }
    })
  }, mixTiles, true)
  const boundsOf = (t: Tile) => {
    const { width, height } = plot.size()
    return { x: t.x * width, y: t.y * height, width: t.w * width, height: t.h * height }
  }
  const rest = computed(() => (plot.sized() ? pose.rest() || [] : []))
  const at = (row: number) => (tileShown(rest()[row]) ? boundsOf(rest()[row]) : null)
  enlist(plot.hits, {
    at(p) {
      const gap = (b: Band | undefined) => (b ? Math.max(0, b.step - b.width) : 0)
      let best = Math.max(gap(plot.xMap().band), gap(plot.yMap().band)) + 1
      let found: number | null = null
      rest().forEach((_, row) => {
        const b = at(row)
        if (!b) return
        const far = Math.hypot(Math.max(b.x - p.x, p.x - b.x - b.width, 0), Math.max(b.y - p.y, p.y - b.y - b.height, 0))
        if (far < best || (found === null && far <= best)) [best, found] = [far, row]
      })
      return found
    },
    grid(from, step) {
      const cells = rest().flatMap((_, row) => {
        const b = at(row)
        return b ? [{ row, x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }] : []
      })
      const back = step === 'left' || step === 'up'
      const pick = (list: typeof cells, last: boolean, by: (a: (typeof cells)[0], b: (typeof cells)[0]) => number) => [...list].sort(by)[last ? list.length - 1 : 0]?.row
      const here = cells.find((c) => c.row === from)
      if (!here) return pick(cells, back || step === 'end', (a, b) => a.y - b.y || a.x - b.x) ?? null
      const along = step === 'up' || step === 'down' ? 'y' : 'x'
      const line = cells.filter((c) => (along === 'x' ? Math.abs(c.y - here.y) < Math.max(here.h / 2, 0.5) : Math.abs(c.x - here.x) < Math.max(here.w / 2, 0.5)))
      const ends = step === 'home' || step === 'end'
      const reach = ends ? line : line.filter((c) => (back ? c[along] < here[along] : c[along] > here[along]))
      return pick(reach, back || step === 'end', (a, b) => a[along] - b[along]) ?? here.row
    },
    center(row) {
      const b = at(row)
      return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    },
  })
  const last = lastHovered(plot)
  const hover = follower(plot, (row) => at(row))
  return plot.surface.mark(
    props,
    {
      draw(brush) {
        const radii = corners(props.cornerRadii)
        const dim = dimOf(plot, props.inactiveOpacity)
        const tiles = pose.at(brush) || []
        tiles.forEach((tile, row) => {
          if (!tileShown(tile)) return
          const b = boundsOf(shrunk(tile, grown(plot, brush, row, tiles.length, props.stagger)))
          brush.alpha(dim > 0 && row !== last() ? 1 - dim * brush.read(plot.fade.draw) : 1)
          box(brush.cx, b.x, b.y, b.width, b.height, radii)
          brush.fill(paintOf(tile.color, brush.look.ink))
          brush.stroke(null)
        })
      },
    },
    show(() => props.label != null, () => {
      const texts = computed(() => strings(plot.rows(), props.label))
      return each(() => rest().flatMap((t, i) => (tileShown(t) ? [i] : [])), (row) => {
        const i = untracked(row) as number
        const size = signal<Size>({ width: 0, height: 0 }, { equals: equalsOf })
        const shown = grownView(plot, i, untracked(() => rest().length), props.stagger)
        return anchor(
          {
            __base: () => {
              const b = at(i)
              return b ? { left: b.x + b.width / 2, top: b.y + b.height / 2 } : { display: 'none' }
            },
            __live: () => {
              const dim = dimOf(plot, props.inactiveOpacity)
              return { opacity: dim > 0 && last() !== i ? plot.fade.view.mul(-dim).add(1).mul(shown) : shown }
            },
          },
          part({
            tag: 'text', class: () => props.labelClass, style: () => props.labelStyle, __base: free,
            'data-dark': () => isDark(rest()[i]?.color) || undefined,
            onLayout: ({ bounds }: any) => size.set({ width: bounds.size.width, height: bounds.size.height }),
            // 放不下的不显示。
            __live: () => {
              const b = at(i)
              return b && size().width > 0 && size().width <= b.width && size().height <= b.height ? {} : { opacity: 0 }
            },
          }, () => texts()?.[i] ?? ''),
        )
      }, (row) => row)
    }),
    show(() => plot.interactive() && given(props, 'hoverCell'), () =>
      part({
        pointerEvents: 'none',
        __base: () => ({ position: 'absolute', left: 0, top: 0, width: at(last())?.width || 0, height: at(last())?.height || 0 }),
        __live: () => ({ tx: hover.x.view, ty: hover.y.view, opacity: hover.opacity() }),
      }, part({ class: () => props.hoverCellClass, style: () => props.hoverCellStyle, __base: { flexGrow: '1', flexShrink: '1', flexBasis: '0%' } })),
    ),
  )
}
