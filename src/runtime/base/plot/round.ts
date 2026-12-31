// 圆的图形：饼、弧、雷达图的线和网格。角度从 12 点钟开始，顺时针，单位是弧度。

import { currentRem } from '../../style/tailwind.ts'
import { reduceMotion } from '../../core/env.ts'
import { computed, each, effect, part, show, untracked, type Props } from './kit.ts'
import { anchor, classes, enlist, follower, free, given, grown, grownView, hoverDot, lerp, numbers, Pair, paintOf, plotOf, poses, strings, valueExtent, type PlotContext, type Point, type Size } from './context.ts'
import { sum } from './bar.ts'
import { trace, type Curve } from './line.ts'
import { linearMap, type Extent } from './scale.ts'
import { STROKE_ROOM, type Brush } from './surface.ts'

const TAU = 2 * Math.PI
const EPSILON = 1e-6

/** 半径：点数，或图表短边一半的几成。 */
interface Radius { points: number; share: number }
const radiusOf = (length: any, fallback: any): Radius => {
  const v = length ?? fallback
  if (typeof v === 'number') return { points: v, share: 0 }
  const n = parseFloat(v) || 0
  return String(v).endsWith('%') ? { points: 0, share: n / 100 } : { points: String(v).endsWith('rem') ? n * currentRem() : n, share: 0 }
}
const mixRadius = (a: Radius, b: Radius, t: number): Radius => ({ points: lerp(a.points, b.points, t), share: lerp(a.share, b.share, t) })
const half = (size: Size) => Math.min(size.width, size.height) / 2
const lengthOf = (r: Radius, size: Size) => Math.max(0, r.points + r.share * half(size))
const centerOf = (size: Size): Point => ({ x: size.width / 2, y: size.height / 2 })
const polar = (center: Point, angle: number, radius: number): Point => ({ x: center.x + radius * Math.sin(angle), y: center.y - radius * Math.cos(angle) })
const turned = (angle: number) => ((angle % TAU) + TAU) % TAU

// 扇形 ----------------------------------------------------------------------

interface Shape { inner: number; outer: number; lo: number; hi: number }

/** 画一块扇形：`pad` 是和旁边隔开的角度，`corner` 是圆角，`lift` 把外缘推出去。画不出来时返回 false。 */
export function sector(cx: any, center: Point, shape: Shape, pad: number, corner: number, lift = 0): boolean {
  const { lo, hi, outer: r1 } = shape
  const span = hi - lo
  if (r1 < EPSILON || span < EPSILON) return false
  const h = r1 * Math.sin((span >= TAU - EPSILON ? 0 : Math.min(Math.PI, Math.max(0, pad || 0))) / 2)
  const wide = Math.sin(span / 2)
  const narrow = span < Math.PI
  if (narrow && r1 * wide <= h) return false
  let r0 = Math.max(0, shape.inner)
  const rc = span >= TAU - EPSILON ? 0 : Math.max(0, Math.min(corner || 0, (r1 - r0) / 2, (r1 - h) / 2))
  const turn = (offset: number, distance: number) => Math.min(Math.asin(Math.min(1, offset / distance)), span / 2)
  const rim = narrow ? Math.max(0, Math.min(rc, (r1 * wide - h) / (1 + wide))) : rc
  const out = { r: rim, d: r1 - rim, a: turn(h + rim, r1 - rim) }
  // 内缘：两条边先相交时，从交点开始。
  let hole = { r: 0, d: r0, a: 0 }
  if (h > 0) {
    const meet = narrow ? (wide > EPSILON ? h / wide : Infinity) : 0
    if (meet >= r1) hole = { r: 0, d: r1, a: span / 2 }
    else if (meet > r0) hole = { r: 0, d: meet, a: span / 2 }
    else {
      const r = Math.max(r0, h)
      hole = { r: 0, d: r, a: Math.asin(Math.min(1, h / r)) }
    }
  }
  if (rc > 0 && r0 > h && hole.d === r0) {
    const r = narrow ? Math.max(0, Math.min(rc, (r0 * wide - h) / (1 - wide))) : rc
    hole = { r, d: r0 + r, a: turn(h + r, r0 + r) }
  }
  const up = -Math.PI / 2
  const arc = (at: Point, r: number, from: number, length: number, back = false) => cx.arc(at.x, at.y, Math.max(0, r), from + up, from + up + (back ? -1 : 1) * Math.max(0, length), back)
  const around = (angle: number, distance: number) => polar(center, angle, distance)
  cx.beginPath()
  if (out.r > 0) arc(around(lo + out.a, out.d + lift), out.r, lo - Math.PI / 2, Math.PI / 2 + out.a)
  arc(center, out.d + out.r + lift, lo + out.a, span - 2 * out.a)
  if (out.r > 0) arc(around(hi - out.a, out.d + lift), out.r, hi - out.a, Math.PI / 2 + out.a)
  if (hole.r > 0) arc(around(hi - hole.a, hole.d), hole.r, hi + Math.PI / 2, Math.PI / 2 - hole.a)
  arc(center, hole.d - hole.r, hi - hole.a, span - 2 * hole.a, true)
  if (hole.r > 0) arc(around(lo + hole.a, hole.d), hole.r, lo + hole.a + Math.PI, Math.PI / 2 - hole.a)
  cx.closePath()
  return true
}

interface ArcPose { inner: Radius; outer: Radius; lo: number; hi: number }
const shapeOf = (pose: { inner: Radius; outer: Radius }, lo: number, hi: number, size: Size): Shape => ({ inner: lengthOf(pose.inner, size), outer: lengthOf(pose.outer, size), lo: Math.min(lo, hi), hi: Math.max(lo, hi) })

export function Arc(props: Props) {
  const plot = plotOf('Arc')
  if (!plot) return null
  const start = () => props.startAngle ?? 0
  const pose = poses<ArcPose>(plot, () => {
    const end = props.endAngle ?? TAU
    return { inner: radiusOf(props.innerRadius, 0), outer: radiusOf(props.outerRadius, '100%'), lo: Math.min(start(), end), hi: Math.max(start(), end) }
  }, (a, b, t) => ({ inner: mixRadius(a.inner, b.inner, t), outer: mixRadius(a.outer, b.outer, t), lo: lerp(a.lo, b.lo, t), hi: lerp(a.hi, b.hi, t) }))
  return plot.surface.mark(props, {
    bleed: () => STROKE_ROOM + Math.ceil(Math.max(0, lengthOf(radiusOf(props.outerRadius, '100%'), plot.size()) - half(plot.size()))),
    draw(brush) {
      const at = pose.at(brush)
      const q = grown(plot, brush, 0, 1)
      const shape = shapeOf(at, lerp(start(), at.lo, q), lerp(start(), at.hi, q), plot.size())
      if (!sector(brush.cx, centerOf(plot.size()), shape, 0, props.cornerRadius)) return
      brush.fill(brush.look.ink)
      brush.stroke(null)
    },
  })
}

// 饼 ------------------------------------------------------------------------

interface Slice { row: number; start: number; end: number }
interface PiePose { inner: Radius; outer: Radius; start: number; slices: Slice[] }

export function slicesOf(values: number[], start: number, end: number): Slice[] {
  const kept = values.map((v, row) => ({ v, row })).filter(({ v }) => v > 0 && Number.isFinite(v))
  let unit = 1
  let whole = kept.reduce((n, { v }) => n + v, 0)
  if (whole === Infinity) {
    unit = Math.max(...kept.map(({ v }) => v))
    whole = kept.reduce((n, { v }) => n + v / unit, 0)
  }
  let [at, done] = [start, 0]
  // 按累计的份额算，最后一块正好停在 `end`。
  return kept.map(({ v, row }) => {
    const from = at
    done += v / unit
    at = done === whole ? end : start + (done / whole) * (end - start)
    return { row, start: from, end: at }
  })
}
/** 原来没有的扇形从它前一块的末尾长出来。 */
const sliceFrom = (from: Slice[], row: number, start: number): [number, number] => {
  const own = from.find((s) => s.row === row)
  if (own) return [own.start, own.end]
  const before = from.filter((s) => s.row < row).pop()
  return [before?.end ?? start, before?.end ?? start]
}
const mixPies = (a: PiePose, b: PiePose, t: number): PiePose => ({
  inner: mixRadius(a.inner, b.inner, t), outer: mixRadius(a.outer, b.outer, t), start: b.start,
  slices: b.slices.map((s) => {
    const [from, to] = sliceFrom(a.slices, s.row, b.start)
    return { row: s.row, start: lerp(from, s.start, t), end: lerp(to, s.end, t) }
  }),
})

/** 每块扇形的悬停：指着时到 1。 */
function lifts(plot: PlotContext) {
  const all = new Map<number, Pair>()
  const of = (row: number) => {
    if (!all.has(row)) all.set(row, new Pair())
    return all.get(row)
  }
  let was: number | null = null
  effect(() => {
    const row = plot.hovered()
    untracked(() => {
      if (row === was) return
      const spring = reduceMotion() ? null : plot.props.motion?.pointer
      if (was !== null) of(was).move(0, spring)
      if (row !== null) of(row).move(1, spring)
      was = row
    })
  })
  return of
}

export function Pie(props: Props) {
  const plot = plotOf('Pie')
  if (!plot) return null
  const start = () => props.startAngle ?? 0
  const end = () => props.endAngle ?? TAU
  const values = computed(() => numbers(plot.rows(), props.value ?? plot.props.y))
  const pose = poses<PiePose>(plot, () => ({ inner: radiusOf(props.innerRadius, 0), outer: radiusOf(props.outerRadius, '100%'), start: start(), slices: slicesOf(values() || [], start(), end()) }), mixPies)
  const rest = computed(() => pose.rest() || { inner: radiusOf(0, 0), outer: radiusOf(0, 0), start: 0, slices: [] })
  const outer = () => lengthOf(rest().outer, plot.size())
  const lift = () => Math.max(0, props.hoverLift || 0)
  const lifted = lifts(plot)
  enlist(plot.hits, {
    at(p) {
      const c = centerOf(plot.size())
      const r = Math.hypot(p.x - c.x, p.y - c.y)
      if (r < lengthOf(rest().inner, plot.size()) || r > outer()) return null
      const from = Math.min(start(), end())
      const angle = from + turned(Math.atan2(p.y - c.y, p.x - c.x) + Math.PI / 2 - from)
      return rest().slices.find((s) => angle >= Math.min(s.start, s.end) && angle < Math.max(s.start, s.end))?.row ?? null
    },
    center(row) {
      const s = rest().slices.find((x) => x.row === row)
      return s ? polar(centerOf(plot.size()), (s.start + s.end) / 2, (outer() + lengthOf(rest().inner, plot.size())) / 2) : null
    },
  })
  const colors = computed(() => plot.colors(strings(plot.rows(), props.color)))
  const styles = computed(() => classes(plot.rows(), props.sliceClass))
  const texts = computed(() => (props.label == null ? null : strings(plot.rows(), props.label)))
  const lineStyles = computed(() => classes(plot.rows(), props.labelLineClass))
  const hasLine = () => given(props, 'labelLine')
  const gap = () => props.labelGap ?? 15
  /** 这一帧每块扇形的形状。 */
  const shapes = (brush: Brush) => {
    const at = pose.at(brush)
    const q = grown(plot, brush, 0, 1)
    return at.slices.map((s) => ({ row: s.row, shape: shapeOf(at, lerp(at.start, s.start, q), lerp(at.start, s.end, q), plot.size()) }))
  }
  /** 引线：扇形外缘 → 拐点 → 文字。 */
  const line = (shape: Shape, side: number, up = 0) => {
    const c = centerOf(plot.size())
    const middle = (shape.lo + shape.hi) / 2
    const r = shape.outer + gap()
    const [dx, dy] = [up * Math.sin(middle), -up * Math.cos(middle)]
    const shift = (p: Point) => ({ x: p.x + dx, y: p.y + dy })
    const elbow = polar(c, middle, r)
    return { rim: shift(polar(c, middle, shape.outer)), elbow: shift(elbow), end: shift({ x: c.x + side * r, y: elbow.y }) }
  }
  const sideOf = (s: Slice) => (Math.sin((s.start + s.end) / 2) > 0 ? 1 : -1)
  const labelled = () => rest().slices.filter((s) => texts()?.[s.row] && Math.abs(s.end - s.start) >= Math.PI / 360)
  return plot.surface.mark(
    props,
    {
      bleed: () => STROKE_ROOM + Math.ceil(Math.max(0, outer() + lift() + (hasLine() ? Math.max(0, gap()) : 0) - half(plot.size()))),
      draw(brush) {
        const { cx } = brush
        const c = centerOf(plot.size())
        const all = shapes(brush)
        const fade = lift() || props.hoverDim ? brush.read(plot.fade.draw) : 0
        const dim = Math.min(1, Math.max(0, props.hoverDim || 0))
        for (const { row, shape } of all) {
          const on = lift() || dim ? brush.read(lifted(row).draw) : 0
          const look = brush.part(styles()?.[row], props.sliceStyle)
          brush.alpha(1 - dim * (1 - on) * fade, look)
          if (!sector(cx, c, shape, props.padAngle, props.cornerRadius, on * fade * lift())) continue
          brush.fill(paintOf(colors()?.[row], look.ink), look)
          brush.stroke(null, look)
        }
        if (!texts() || !hasLine()) return
        const seen = Math.min(1, Math.max(0, (grown(plot, brush, 0, 1) - 0.7) / 0.3))
        for (const s of labelled()) {
          const shape = all.find((a) => a.row === s.row)?.shape
          if (!shape) continue
          const { rim, elbow, end: tip } = line(shape, sideOf(s), lift() ? brush.read(lifted(s.row).draw) * fade * lift() : 0)
          const look = brush.part(lineStyles()?.[s.row], props.labelLineStyle)
          brush.alpha(seen, look)
          cx.beginPath()
          cx.moveTo(rim.x, rim.y)
          cx.lineTo(elbow.x, elbow.y)
          cx.lineTo(tip.x, tip.y)
          brush.stroke(look.ink, look)
        }
      },
    },
    show(() => texts() !== null, () => {
      const shown = grownView(plot, 0, 1).interpolate({ inputRange: [0.7, 1], outputRange: [0, 1] })
      return each(() => labelled().map((s) => s.row), (item) => {
        const row = untracked(item) as number
        const slice = () => rest().slices.find((s) => s.row === row)
        const place = () => {
          const s = slice()
          return s ? line(shapeOf(rest(), s.start, s.end, plot.size()), sideOf(s)).end : { x: 0, y: 0 }
        }
        // 换数据时从旧位置滑过来。
        const before = () => {
          const from = pose.from()
          if (!from || !slice()) return place()
          const [a, b] = sliceFrom(from.slices, row, rest().start)
          return line(shapeOf(from, a, b, plot.size()), sideOf(slice())).end
        }
        const rise = () => {
          const s = slice()
          if (!s || !lift()) return { x: 0, y: 0 }
          const by = lifted(row).view.mul(plot.fade.view)
          return { x: by.mul(lift() * Math.sin((s.start + s.end) / 2)), y: by.mul(-lift() * Math.cos((s.start + s.end) / 2)) }
        }
        return anchor(
          {
            __base: () => ({ left: place().x, top: place().y, justifyContent: slice() && sideOf(slice()) > 0 ? 'flex-start' : 'flex-end' }),
            __live: () => ({ tx: sum(pose.away(before().x - place().x), rise().x), ty: sum(pose.away(before().y - place().y), rise().y), opacity: shown }),
          },
          part({ tag: 'text', class: () => props.labelClass, style: () => props.labelStyle, __base: free }, () => texts()?.[row] ?? ''),
        )
      }, (row) => row)
    }),
  )
}

// 雷达图 --------------------------------------------------------------------

const spoke = (i: number, count: number, start: number, end: number) => {
  const steps = Math.abs(end - start) >= TAU - 1e-4 ? count : count - 1
  return steps > 0 ? start + ((end - start) * i) / steps : start
}
const mixDomain = (a: Extent | null, b: Extent | null, t: number): Extent | null => (a && b ? [lerp(a[0], b[0], t), lerp(a[1], b[1], t)] : b)

interface Spokes { spokes: { row: number; angle: number; value: number }[]; domain: Extent | null; inner: Radius; outer: Radius }
const mixSpokes = (a: Spokes, b: Spokes, t: number): Spokes => ({
  domain: mixDomain(a.domain, b.domain, t), inner: mixRadius(a.inner, b.inner, t), outer: mixRadius(a.outer, b.outer, t),
  spokes: b.spokes.map((s) => {
    const was = a.spokes.find((x) => x.row === s.row)
    return was ? { row: s.row, angle: lerp(was.angle, s.angle, t), value: lerp(was.value, s.value, t) } : s
  }),
})

export function RadialLine(props: Props) {
  const plot = plotOf('RadialLine')
  if (!plot) return null
  const radii = computed(() => numbers(plot.rows(), props.radius ?? plot.props.y))
  const angles = computed(() => numbers(plot.rows(), props.angle))
  enlist(plot.marks, { extent: () => radii() && valueExtent([radii()], 0), axis: () => 'y' as const })
  const pose = poses<Spokes>(plot, () => {
    const list = radii() || []
    return {
      domain: plot.yMap().linear?.domain || null, inner: radiusOf(props.innerRadius, 0), outer: radiusOf(props.outerRadius, '100%'),
      spokes: list.flatMap((value, row) => {
        const angle = angles() ? angles()[row] : spoke(row, list.length, props.startAngle ?? 0, props.endAngle ?? TAU)
        return Number.isFinite(value) && Number.isFinite(angle) ? [{ row, angle, value }] : []
      }),
    }
  }, mixSpokes)
  const frame = (at: Spokes | null, q = 1) => {
    const size = plot.size()
    const center = centerOf(size)
    const [inner, outer] = at ? [lengthOf(at.inner, size), lengthOf(at.outer, size)] : [0, 0]
    const map = at?.domain ? linearMap(at.domain, [inner, outer]) : null
    const points = map ? at.spokes.map((s) => ({ row: s.row, angle: s.angle, ...polar(center, s.angle, lerp(inner, map.tick(s.value), q)) })) : []
    return { center, inner, outer, points }
  }
  const rest = computed(() => frame(pose.rest()))
  const pointOf = (row: number) => rest().points.find((p) => p.row === row) || null
  enlist(plot.hits, {
    at(p) {
      const { center, outer, points } = rest()
      if (Math.hypot(p.x - center.x, p.y - center.y) > outer) return null
      const angle = Math.atan2(p.y - center.y, p.x - center.x) + Math.PI / 2
      const apart = (a: number) => Math.min(turned(angle - a), TAU - turned(angle - a))
      let best: (typeof points)[0] | null = null
      for (const at of points) if (!best || apart(at.angle) < apart(best.angle)) best = at
      return best && best.row
    },
    center: pointOf,
  })
  const curve = (): Curve => props.curve || 'linear'
  /** 沿着点走一圈（或一段）。闭合时多接几个点，头尾也是平滑的。 */
  const along = (cx: any, points: Point[], closed: boolean, join = false) => {
    if (!points.length) return
    if (join) cx.lineTo(points[0].x, points[0].y)
    else cx.moveTo(points[0].x, points[0].y)
    if (!closed || points.length < 3) return trace(cx, points, curve())
    const n = points.length
    for (let i = 0; i < n; i++) segment(cx, points[(i + n - 1) % n], points[i], points[(i + 1) % n], points[(i + 2) % n], curve())
    cx.closePath()
  }
  const hover = follower(plot, pointOf)
  return plot.surface.mark(
    props,
    {
      bleed: () => {
        const { width, height } = plot.size()
        return STROKE_ROOM + Math.ceil(Math.max(0, ...rest().points.flatMap((p) => [-p.x, p.x - width, -p.y, p.y - height])))
      },
      draw(brush) {
        const { cx } = brush
        const { center, inner, outer, points } = frame(pose.at(brush), grown(plot, brush, 0, 1))
        if (!points.length) return
        const closed = !!props.closed
        const area = () => {
          cx.beginPath()
          along(cx, points, closed)
          if (points.length < 2) return
          const under = [...points].reverse().map((p) => polar(center, p.angle, inner))
          if (closed && points.length > 2) {
            if (inner > 0) along(cx, under, true)
            return
          }
          if (inner > 0) along(cx, under, false, true)
          else cx.lineTo(center.x, center.y)
          cx.closePath()
        }
        if (given(props, 'background')) {
          area()
          brush.background(brush.part(props.backgroundClass, props.backgroundStyle), { x: center.x - outer, y: center.y - outer, width: 2 * outer, height: 2 * outer })
        }
        area()
        brush.fill(null)
        cx.beginPath()
        along(cx, points, closed)
        brush.stroke(brush.look.ink)
      },
    },
    show(() => props.dot, () => {
      const seen = grownView(plot, 0, 1)
      return each(() => rest().points.map((p) => p.row), (item) => {
        const row = untracked(item) as number
        const at = () => pointOf(row) || { x: 0, y: 0 }
        const away = (axis: 'x' | 'y') => {
          if (plot.appearing()) {
            const p = rest().points.find((x) => x.row === row)
            return p ? seen.mul(-1).add(1).mul(polar(rest().center, p.angle, rest().inner)[axis] - p[axis]) : 0
          }
          const was = pose.from() && frame(pose.from()).points.find((p) => p.row === row)
          return was ? pose.away(was[axis] - at()[axis]) : 0
        }
        return anchor(
          { __base: () => ({ left: at().x, top: at().y }), __live: () => ({ tx: away('x'), ty: away('y') }) },
          part({ class: () => props.dotClass, style: () => props.dotStyle, __base: free }),
        )
      }, (row) => row)
    }),
    hoverDot(plot, props, () => hover.x.view, () => hover.y.view),
  )
}
function segment(cx: any, p: Point, a: Point, b: Point, q: Point, curve: Curve) {
  if (curve === 'natural') cx.bezierCurveTo(a.x + (b.x - p.x) / 6, a.y + (b.y - p.y) / 6, b.x - (q.x - a.x) / 6, b.y - (q.y - a.y) / 6, b.x, b.y)
  else {
    if (curve === 'stepAfter') cx.lineTo(b.x, a.y)
    cx.lineTo(b.x, b.y)
  }
}

export function RadialGrid(props: Props) {
  const plot = plotOf('RadialGrid')
  if (!plot) return null
  type Grid = Omit<Spokes, 'spokes'>
  const pose = poses<Grid>(plot, () => ({ domain: plot.yMap().linear?.domain || null, inner: radiusOf(props.innerRadius, 0), outer: radiusOf(props.outerRadius, '100%') }),
    (a, b, t) => ({ domain: mixDomain(a.domain, b.domain, t), inner: mixRadius(a.inner, b.inner, t), outer: mixRadius(a.outer, b.outer, t) }))
  return plot.surface.mark(props, {
    bleed: () => STROKE_ROOM + Math.ceil(Math.max(0, lengthOf(radiusOf(props.outerRadius, '100%'), plot.size()) - half(plot.size()))),
    draw(brush) {
      const { cx } = brush
      const size = plot.size()
      const at = pose.at(brush)
      const center = centerOf(size)
      const [inner, outer] = [lengthOf(at.inner, size), lengthOf(at.outer, size)]
      const [start, end] = [props.startAngle ?? 0, props.endAngle ?? TAU]
      const whole = Math.abs(end - start) >= TAU - 1e-4
      const count = plot.rows().length
      const angles = Array.from({ length: count }, (_, i) => spoke(i, count, start, end))
      const polygon = !props.circular && count >= (whole ? 3 : 2)
      const map = at.domain && linearMap(at.domain, [inner, outer])
      cx.beginPath()
      for (const ring of map ? props.rings || [] : []) {
        const r = map.tick(ring)
        if (!Number.isFinite(r)) continue
        if (polygon) {
          angles.forEach((a, i) => {
            const p = polar(center, a, r)
            if (i) cx.lineTo(p.x, p.y)
            else cx.moveTo(p.x, p.y)
          })
          if (whole) cx.closePath()
          continue
        }
        const first = polar(center, start, r)
        cx.moveTo(first.x, first.y)
        cx.arc(center.x, center.y, Math.max(0, r), start - Math.PI / 2, whole ? start - Math.PI / 2 + TAU : end - Math.PI / 2, !whole && end < start)
      }
      if (props.spokes) for (const a of angles) {
        const [from, to] = [polar(center, a, inner), polar(center, a, outer)]
        cx.moveTo(from.x, from.y)
        cx.lineTo(to.x, to.y)
      }
      brush.stroke(brush.look.ink)
    },
  })
}
