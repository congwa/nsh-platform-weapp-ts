// 折线、面积、网格线、标线。

import { pixelRatio } from '../../core/env.ts'
import { computed, each, part, show, type Props } from './kit.ts'
import { anchor, dimmed, enlist, free, given, grown, hoverDot, numbers, Pair, paintOf, plotOf, reveal, strings, traced, valueExtent, type Axis, type PlotContext, type Point, type ValueScale } from './context.ts'
import { ticksOf } from './scale.ts'
import { STROKE_ROOM, type Brush } from './surface.ts'

export type Curve = 'natural' | 'linear' | 'stepAfter'

/** 沿着点画，从已经在第一个点上开始；`back` 反着走。 */
export function trace(cx: any, points: Point[], curve: Curve, back = false) {
  const n = points.length
  const at = (i: number) => points[Math.min(n - 1, Math.max(0, i))]
  for (let k = 1; k < n; k++) {
    const i = back ? n - 1 - k : k - 1
    const [a, b] = [points[i], points[i + 1]]
    const to = back ? a : b
    if (curve === 'linear') cx.lineTo(to.x, to.y)
    else if (curve === 'stepAfter') {
      cx.lineTo(b.x, a.y)
      cx.lineTo(to.x, to.y)
    } else {
      const [p, q] = [at(i - 1), at(i + 2)]
      const one: [number, number] = [a.x + (b.x - p.x) / 6, a.y + (b.y - p.y) / 6]
      const two: [number, number] = [b.x - (q.x - a.x) / 6, b.y - (q.y - a.y) / 6]
      if (back) cx.bezierCurveTo(...two, ...one, a.x, a.y)
      else cx.bezierCurveTo(...one, ...two, b.x, b.y)
    }
  }
}

/** 一列像素里的点太多时，只留首尾和最高最低的：画出来一样。 */
function thin(points: Point[], lows: Point[] | null, columns: number): [Point[], Point[] | null] {
  const n = points.length
  const column = (p: Point) => Math.floor(p.x * columns)
  const most = lows ? 6 : 4
  if (n < 3 || n <= (Math.abs(column(points[n - 1]) - column(points[0])) + 1) * most) return [points, lows]
  const rising = points[n - 1].x >= points[0].x
  for (let i = 1; i < n; i++) if (rising ? points[i].x < points[i - 1].x : points[i].x > points[i - 1].x) return [points, lows]
  const kept: number[] = []
  for (let start = 0; start < n; ) {
    let end = start
    while (end + 1 < n && column(points[end + 1]) === column(points[start])) end++
    const picks = new Set([start, end])
    for (const list of lows ? [points, lows] : [points]) {
      let [low, high] = [start, start]
      for (let i = start; i <= end; i++) {
        if (list[i].y < list[low].y) low = i
        if (list[i].y > list[high].y) high = i
      }
      picks.add(low).add(high)
    }
    kept.push(...[...picks].sort((a, b) => a - b))
    start = end + 1
  }
  return [kept.map((i) => points[i]), lows && kept.map((i) => lows[i])]
}

/** 平滑的曲线会超出最高的点。 */
const over = (points: Point[], curve: Curve, height: number) => {
  let most = 0
  points.forEach((p, i) => {
    let [lo, hi] = [p.y, p.y]
    if (curve === 'natural') {
      const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]]
      const swing = Math.abs(b.y - a.y) / 6
      lo -= swing
      hi += swing
    }
    most = Math.max(most, -lo, hi - height)
  })
  return most
}

function series(plot: PlotContext, props: Props, y: () => any, low: () => any, floor: () => number | null) {
  const rows = () => props.data || plot.rows()
  const ys = computed(() => numbers(rows(), y() ?? plot.props.y))
  const lowValues = computed(() => numbers(rows(), low()))
  const xs = computed(() => (props.data ? plot.xMap().ticks(props.data.length, numbers(props.data, props.x)) : plot.xs()))
  const edges = computed(() => {
    const top: Point[] = []
    const bottom: Point[] = []
    const map = plot.yMap(props.scale)
    const lows = lowValues()
    ;(ys() || []).forEach((v, i) => {
      const [x, at] = [xs()[i], map.tick(v)]
      if (!Number.isFinite(x) || !Number.isFinite(at)) return
      if (lows) {
        const under = map.tick(lows[i])
        if (!Number.isFinite(under)) return
        bottom.push({ x, y: under })
      }
      top.push({ x, y: at })
    })
    return { top, bottom: lows ? bottom : null }
  })
  const drawn = computed(() => thin(edges().top, edges().bottom, pixelRatio()))
  const curve = (): Curve => props.curve || 'natural'
  const dot = { x: new Pair(), y: new Pair() }
  enlist(plot.marks, {
    extent: () => valueExtent([ys(), lowValues()], floor()),
    axis: (): Axis => props.scale || 'y',
    points: edges,
    near(x) {
      let best: Point | null = null
      for (const p of edges().top) if (!best || Math.abs(p.x - x) < Math.abs(best.x - x)) best = p
      return best
    },
    dot,
  })
  const color = computed(() => plot.colors(strings(rows(), props.color))?.find(Boolean) || null)
  return {
    edges, drawn, curve, color,
    reach: () => over(edges().top, curve(), plot.size().height),
    dot: () => hoverDot(plot, props, () => plot.tween('x').shown(dot.x.view), () => plot.tween(props.scale || 'y').shown(dot.y.view)),
  }
}

export function Line(props: Props) {
  const plot = plotOf('Line')
  if (!plot) return null
  const line = series(plot, props, () => props.y, () => null, () => null)
  const scale = (): ValueScale => props.scale || 'y'
  return plot.surface.mark(
    props,
    {
      bleed: () => STROKE_ROOM + Math.ceil(line.reach()),
      draw(brush) {
        const [points] = line.drawn()
        if (!points.length) return
        reveal(plot, brush)
        brush.cx.beginPath()
        traced(plot, brush, true, scale(), () => {
          brush.cx.moveTo(points[0].x, points[0].y)
          trace(brush.cx, points, line.curve())
        })
        brush.stroke(paintOf(line.color(), brush.look.ink))
      },
    },
    show(() => props.dot, () =>
      each(() => line.edges().top.map((_, i) => i), (i) => {
        const at = () => line.edges().top[i()] || { x: 0, y: 0 }
        return anchor(
          { __base: () => ({ left: at().x, top: at().y }), __live: () => ({ tx: plot.tween('x').shift(at().x), ty: plot.tween(scale()).shift(at().y) }) },
          part({ class: () => props.dotClass, style: () => props.dotStyle, __base: free }),
        )
      }, (i) => i),
    ),
    line.dot(),
  )
}

export function Area(props: Props) {
  const plot = plotOf('Area')
  if (!plot) return null
  const fixed = () => (typeof props.y0 === 'number' ? props.y0 : null)
  const area = series(plot, props, () => props.y1, () => (fixed() === null ? props.y0 : null), fixed)
  const scale = (): ValueScale => props.scale || 'y'
  const base = () => {
    const map = plot.yMap(scale())
    if (fixed() !== null) return map.tick(fixed()) || 0
    return map.linear ? map.range[0] : plot.size().height
  }
  const outline = (brush: Brush) => {
    const { cx } = brush
    const [top, bottom] = area.drawn()
    const last = top[top.length - 1]
    cx.beginPath()
    traced(plot, brush, true, scale(), () => {
      cx.moveTo(top[0].x, top[0].y)
      trace(cx, top, area.curve())
      if (bottom) {
        cx.lineTo(bottom[bottom.length - 1].x, bottom[bottom.length - 1].y)
        trace(cx, bottom, area.curve(), true)
      }
    })
    if (!bottom) traced(plot, brush, true, fixed() === null ? null : scale(), () => {
      cx.lineTo(last.x, base())
      cx.lineTo(top[0].x, base())
    })
    cx.closePath()
  }
  return plot.surface.mark(
    props,
    {
      bleed: () => {
        const { height } = plot.size()
        const { bottom } = area.edges()
        return STROKE_ROOM + Math.ceil(Math.max(area.reach(), bottom ? over(bottom, area.curve(), height) : Math.max(-base(), base() - height)))
      },
      draw(brush) {
        const [top, bottom] = area.drawn()
        if (!top.length) return
        reveal(plot, brush)
        const backed = given(props, 'background')
        if (backed) {
          const ys = [...top, ...(bottom || [])].map((p) => p.y)
          if (!bottom) ys.push(base())
          const [lo, hi] = valueExtent([ys])
          outline(brush)
          brush.background(brush.part(props.backgroundClass, props.backgroundStyle), { x: Math.min(top[0].x, top[top.length - 1].x), y: lo, width: Math.abs(top[top.length - 1].x - top[0].x), height: hi - lo })
        }
        outline(brush)
        brush.fill(backed ? null : paintOf(area.color(), brush.look.ink))
        brush.cx.beginPath()
        traced(plot, brush, true, scale(), () => {
          brush.cx.moveTo(top[0].x, top[0].y)
          trace(brush.cx, top, area.curve())
        })
        brush.stroke(null)
      },
    },
    area.dot(),
  )
}

export function Grid(props: Props) {
  const plot = plotOf('Grid')
  if (!plot) return null
  return plot.surface.mark(props, {
    draw(brush) {
      const { cx } = brush
      const { width, height } = plot.size()
      const rows = plot.rows().length
      const scale: ValueScale = props.scale || 'y'
      const across = !props.x && !props.y && plot.bandAxis() === 'y'
      const xs: number[] = props.x || (across ? ticksOf(plot.xMap(), rows, props.ticks).values : [])
      const ys: number[] = props.y || (!props.x && !across ? ticksOf(plot.yMap(scale), rows, props.ticks).values : [])
      const ratio = pixelRatio()
      // 落在整像素上才不发虚。
      const sharp = (v: number) => (Math.floor(v * ratio) + 0.5) / ratio
      cx.beginPath()
      traced(plot, brush, true, null, () => {
        for (const v of xs) {
          const at = sharp(plot.xMap().tick(v))
          if (Number.isFinite(at)) { cx.moveTo(at, 0); cx.lineTo(at, height) }
        }
      })
      traced(plot, brush, false, scale, () => {
        for (const v of ys) {
          const at = sharp(plot.yMap(scale).tick(v))
          if (Number.isFinite(at)) { cx.moveTo(0, at); cx.lineTo(width, at) }
        }
      })
      brush.stroke(brush.look.ink)
    },
  })
}

/** 每一行从 `base` 到值的一段，和它在哪。 */
export function Rule(props: Props) {
  const plot = plotOf('Rule')
  if (!plot) return null
  const values = computed(() => numbers(plot.rows(), props.value ?? plot.props.y))
  const fixed = () => (props.base == null ? 0 : typeof props.base === 'number' ? props.base : null)
  const bases = computed(() => (fixed() === null ? numbers(plot.rows(), props.base) : null))
  const scale = (): ValueScale => props.scale || 'y'
  enlist(plot.marks, {
    // 没有值或没有底的行不算。
    extent: () => valueExtent([(values() || []).flatMap((v, i) => { const b = fixed() ?? bases()[i]; return Number.isFinite(v) && Number.isFinite(b) ? [b, v] : [] })], fixed()),
    axis: () => (plot.bandAxis() === 'y' ? 'x' : scale()),
  })
  const colors = computed(() => plot.colors(strings(plot.rows(), props.color)))
  return plot.surface.mark(props, {
    draw(brush) {
      const { cx } = brush
      const across = plot.bandAxis() === 'y'
      const band = (across ? plot.yMap() : plot.xMap()).band
      const map = across ? plot.xMap() : plot.yMap(scale())
      const list = values() || []
      const places = band ? list.map((_, i) => band.center(i)) : plot.xs()
      const steps = band ? [band.step] : places.slice(1).map((x, i) => Math.abs(x - places[i])).filter((d) => d > 0)
      const step = steps.length ? Math.min(...steps) : 0
      list.forEach((v, i) => {
        const at = places[i]
        const [from, to] = [map.tick(fixed() ?? bases()[i]), map.tick(v)]
        if (!Number.isFinite(at + from + to)) return
        const end = from + (to - from) * grown(plot, brush, i, list.length, props.stagger)
        brush.alpha(dimmed(plot, brush, props.inactiveOpacity, across ? plot.cross.y : plot.cross.x, at, step))
        cx.beginPath()
        traced(plot, brush, true, across ? null : scale(), () => {
          if (across) { cx.moveTo(from, at); cx.lineTo(end, at) } else { cx.moveTo(at, from); cx.lineTo(at, end) }
        })
        brush.stroke(paintOf(colors()?.[i], brush.look.ink))
      })
    },
  })
}

