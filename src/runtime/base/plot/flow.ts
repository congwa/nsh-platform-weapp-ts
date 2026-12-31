// 桑基图和矩形树图。

import type { Rgba } from '../../style/color.ts'
import { reduceMotion } from '../../core/env.ts'
import { warnOnce } from '../../core/tree.ts'
import { computed, each, effect, equalsOf, part, show, signal, untracked, type Props, type Sheet } from './kit.ts'
import { anchor, classes, enlist, follower, free, given, grown, grownView, lerp, numbers, Pair, paintOf, plotOf, poses, settled, strings, valueExtent, type PlotContext, type Point, type Size } from './context.ts'
import { box, corners, dimOf, lastHovered } from './bar.ts'
import { blend, isDark } from './scale.ts'
import { flowLayout, type Flow, type FlowNode } from './sankey-layout.ts'
import { childrenOf, grow, levelOf, treemapLayout, type Box4, type Leaf } from './treemap-layout.ts'
import { STROKE_ROOM } from './surface.ts'

const mixList = <T extends number[]>(a: T, b: T, t: number): T => b.map((v, i) => lerp(a[i], v, t)) as T
const sizeOf = () => signal<Size>({ width: 0, height: 0 }, { equals: equalsOf })
const measured = (into: ReturnType<typeof sizeOf>) => ({ bounds }: any) => into.set({ width: bounds.size.width, height: bounds.size.height })

// 桑基图 --------------------------------------------------------------------

/** 连线两头的左右位置和上下边。 */
type Ribbon = [sx: number, sTop: number, sBottom: number, tx: number, tTop: number, tBottom: number]
interface FlowPose { nodes: Box4[]; ribbons: { key: string; index: number; at: Ribbon }[] }

const nodeBox = (n: FlowNode): Box4 => [n.x0, n.y0, n.x1 - n.x0, Math.max(1, n.y1 - n.y0)]
const nodeFrom = (from: FlowPose, i: number, to: Box4): Box4 => from.nodes[i] || [to[0], to[1] + to[3] / 2, to[2], 0]
/** 新来的连线从最细长到该有的粗细。 */
function thin([sx, st, sb, tx, tt, tb]: Ribbon, min: number): Ribbon {
  const [s, t] = [(st + sb) / 2, (tt + tb) / 2]
  return [sx, s - min / 2, s + min / 2, tx, t - min / 2, t + min / 2]
}

export function Sankey(props: Props) {
  const plot = plotOf('Sankey')
  if (!plot) return null
  const min = () => Math.max(0, props.minLinkWidth ?? 1)
  const links = () => (props.links as any[]) || []
  const flow = computed<Flow | null>(() => {
    if (!plot.sized()) return null
    const made = flowLayout(plot.rows().length, links().map((l) => ({ source: Number(l.source), target: Number(l.target), value: Number(l.value) > 0 && Number.isFinite(Number(l.value)) ? Number(l.value) : 0 })), {
      ...plot.size(), nodeWidth: Math.max(0, props.nodeWidth ?? 24), nodePadding: Math.max(0, props.nodePadding ?? 8),
      align: props.nodeAlign || 'justify', iterations: props.iterations ?? 6, sqrt: props.valueScale === 'sqrt',
    })
    if (typeof made !== 'string') return made
    warnOnce(`sankey:${made}`, `Sankey 没有画：${made}`)
    return null
  })
  const pose = poses<FlowPose>(plot, () => {
    const g = flow()
    if (!g) return null
    const seen = new Map<string, number>()
    return {
      nodes: g.nodes.map(nodeBox),
      ribbons: g.links.flatMap((l) => {
        const pair = `${l.source}>${l.target}`
        const nth = seen.get(pair) || 0
        seen.set(pair, nth + 1)
        if (!(l.value > 0)) return []
        const [s, t] = [Math.max(l.sourceWidth, min()) / 2, Math.max(l.targetWidth, min()) / 2]
        return [{ key: `${pair}#${nth}`, index: l.index, at: [g.nodes[l.source].x1, l.y0 - s, l.y0 + s, g.nodes[l.target].x0, l.y1 - t, l.y1 + t] as Ribbon }]
      }),
    }
  }, (a, b, t) => ({
    nodes: b.nodes.map((n, i) => mixList(nodeFrom(a, i, n), n, t)),
    ribbons: b.ribbons.map((r) => ({ ...r, at: mixList(a.ribbons.find((x) => x.key === r.key)?.at || thin(r.at, untracked(min)), r.at, t) })),
  }))
  const over = (n: FlowNode, p: Point) => {
    const [x, y, w, h] = nodeBox(n)
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h
  }
  enlist(plot.hits, {
    at: (p) => flow()?.nodes.find((n) => over(n, p))?.index ?? null,
    center(row) {
      const n = flow()?.nodes[row]
      return n && n.value > 0 ? { x: (n.x0 + n.x1) / 2, y: (n.y0 + n.y1) / 2 } : null
    },
  })
  // 不碰着这个节点的连线淡下去。
  const away = new Map<number, Pair>()
  const awayOf = (i: number) => {
    if (!away.has(i)) away.set(i, new Pair())
    return away.get(i)
  }
  effect(() => {
    const node = plot.hovered()
    const list = links()
    if (node === null || !props.hoverDim) return
    untracked(() => {
      const spring = reduceMotion() || plot.fade.draw.current() === 0 ? null : plot.props.motion?.pointer
      list.forEach((l, i) => awayOf(i).move(l.source === node || l.target === node ? 0 : 1, spring))
    })
  })
  const linkClasses = computed(() => classes(links(), props.linkClass))
  const backClasses = computed(() => classes(links(), props.linkBackgroundClass))
  const nodeClasses = computed(() => classes(plot.rows(), props.nodeClass))
  /** 每个节点流过多少，用原来的数。 */
  const flows = computed(() => plot.rows().map((_, i) => {
    const total = (end: 'source' | 'target') => links().reduce((n, l) => n + (Number(l[end]) === i && Number(l.value) > 0 ? Number(l.value) : 0), 0)
    return Math.max(total('source'), total('target'))
  }))
  const names = computed(() => (props.nodeLabel == null ? null : strings(plot.rows(), props.nodeLabel)))
  const amounts = computed(() => (props.valueLabel == null ? null : plot.rows().map((row, i) => String(props.valueLabel(row, flows()[i], i) ?? ''))))
  const sideOf = (n: FlowNode) => (n.layer === 0 ? 'before' : n.layer === flow().layers - 1 ? 'after' : 'above')
  const spotOf = (side: string, [x, y, w, h]: Box4): Point => (side === 'before' ? { x, y: y + h / 2 } : side === 'after' ? { x: x + w, y: y + h / 2 } : { x: x + w / 2, y })
  return plot.surface.mark(
    props,
    {
      bleed: () => STROKE_ROOM + Math.ceil(min() / 2),
      draw(brush) {
        const { cx } = brush
        const now = pose.at(brush)
        if (!now) return
        const { width, height } = plot.size()
        const b = brush.bleed
        if (plot.appearing()) {
          cx.beginPath()
          cx.rect(-b, -b, grown(plot, brush, 0, 1) * width + b, height + 2 * b)
          cx.clip()
        }
        const dim = Math.min(1, Math.max(0, props.hoverDim || 0))
        const fade = dim ? brush.read(plot.fade.draw) : 0
        const backed = given(props, 'linkBackground')
        const trace = ([sx, st, sb, tx, tt, tb]: Ribbon) => {
          const mx = (sx + tx) / 2
          cx.beginPath()
          cx.moveTo(sx, st)
          cx.bezierCurveTo(mx, st, mx, tt, tx, tt)
          cx.lineTo(tx, tb)
          cx.bezierCurveTo(mx, tb, mx, sb, sx, sb)
          cx.closePath()
        }
        const lit = (i: number) => (dim ? 1 - brush.read(awayOf(i).draw) * fade * dim : 1)
        if (backed) for (const { index, at } of now.ribbons) {
          const look = brush.part(backClasses()?.[index], props.linkBackgroundStyle)
          brush.alpha(lit(index), look)
          trace(at)
          const top = Math.min(at[1], at[4])
          brush.background(look, { x: at[0], y: top, width: at[3] - at[0], height: Math.max(at[2], at[5]) - top })
        }
        for (const { index, at } of now.ribbons) {
          const look = brush.part(linkClasses()?.[index], props.linkStyle)
          brush.alpha(lit(index), look)
          trace(at)
          brush.fill(backed ? null : look.ink, look)
          brush.stroke(null, look)
        }
        now.nodes.forEach((n, i) => {
          const look = brush.part(nodeClasses()?.[i], props.nodeStyle)
          brush.alpha(1, look)
          box(cx, ...n, corners(props.nodeCornerRadius))
          brush.fill(look.ink, look)
          brush.stroke(null, look)
        })
      },
    },
    show(() => (names() || amounts()) && flow(), () => {
      const shown = grownView(plot, 0, 1)
      return each(() => (flow()?.nodes || []).map((n) => n.index), (item) => {
        const i = untracked(item) as number
        const size = sizeOf()
        const node = () => flow()?.nodes[i]
        const place = () => {
          const n = node()
          if (!n) return { side: 'after', x: 0, y: 0 }
          const side = sideOf(n)
          const at = spotOf(side, nodeBox(n))
          const half = size().height / 2
          return { side, x: at.x, y: side === 'above' ? at.y : Math.max(half, Math.min(at.y, plot.size().height - half)) }
        }
        const moved = () => {
          const [n, from] = [node(), pose.from()]
          if (!n || !from) return { x: 0, y: 0 }
          const [a, b] = [spotOf(sideOf(n), nodeFrom(from, i, nodeBox(n))), spotOf(sideOf(n), nodeBox(n))]
          return { x: a.x - b.x, y: a.y - b.y }
        }
        return anchor(
          {
            __base: () => {
              const { side, x, y } = place()
              return { left: x, top: y, justifyContent: ({ before: 'flex-end', after: 'flex-start' } as any)[side] || 'center', alignItems: side === 'above' ? 'flex-end' : 'center' }
            },
            __live: () => ({ tx: pose.away(moved().x), ty: pose.away(moved().y), opacity: shown }),
          },
          part(
            {
              class: () => props.nodeLabelClass, style: () => props.nodeLabelStyle, onLayout: measured(size),
              __base: () => ({ ...free, width: 'max-content', alignItems: ({ before: 'flex-end', after: 'flex-start' } as any)[place().side] || 'center' }),
            },
            show(() => amounts(), () => part({ tag: 'text', class: () => props.valueLabelClass, style: () => props.valueLabelStyle, __base: { ...free, noWrap: true } }, () => amounts()?.[i] ?? '')),
            show(() => names(), () => part({ tag: 'text', __base: { ...free, noWrap: true } }, () => names()?.[i] ?? '')),
          ),
        )
      }, (i) => i)
    }),
  )
}

// 矩形树图 ------------------------------------------------------------------

interface Spot extends Leaf { id: string; color: Rgba | null; cls: string; gone?: boolean }
const shrunk = (s: Spot, q: number): Spot => {
  const [x, y] = [(s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2]
  return { ...s, box: [x + (s.box[0] - x) * q, y + (s.box[1] - y) * q, x + (s.box[2] - x) * q, y + (s.box[3] - y) * q] }
}
const mixSpots = (from: Spot[], to: Spot[], t: number): Spot[] => {
  const [was, is] = [new Map(from.map((s) => [s.id, s])), new Set(to.map((s) => s.id))]
  return [
    ...to.map((s) => {
      const a = was.get(s.id)
      return a ? { ...s, box: mixList(a.box, s.box, t), color: blend(a.color, s.color, t) } : shrunk(s, t)
    }),
    ...from.filter((s) => !is.has(s.id)).map((s) => ({ ...shrunk(s, 1 - t), gone: true })),
  ]
}
const levels = (v: any): number[] => (Array.isArray(v) ? v : [v || 0])

export function Treemap(props: Props) {
  const plot = plotOf('Treemap')
  if (!plot) return null
  const ids = computed(() => (props.id == null ? plot.rows().map((_, i) => String(i)) : strings(plot.rows(), props.id)))
  const tree = computed(() => {
    const made = grow(ids(), props.parent == null ? ids().map(() => '') : strings(plot.rows(), props.parent), numbers(plot.rows(), props.value) || [])
    for (const p of made.problems) warnOnce(`treemap:${p}`, `Treemap：${p}`)
    return made
  })
  const laid = settled(() => (plot.sized() ? treemapLayout(tree(), {
    ...plot.size(), ratio: props.ratio ?? (1 + Math.sqrt(5)) / 2, byValue: props.sort !== 'data',
    inner: levels(props.paddingInner), outer: levels(props.paddingOuter), top: levels(props.paddingTop),
  }) : null))
  const byRow = computed(() => new Map((laid() || []).map((n) => [n.row, n])))
  const colors = computed(() => plot.colors(strings(plot.rows(), props.color)))
  const shades = computed(() => {
    const values = numbers(plot.rows(), props.colorValue)
    return plot.shades(values, valueExtent([values]))
  })
  const leafClasses = computed(() => classes(plot.rows(), props.leafClass))
  const groupClasses = computed(() => classes(plot.rows(), props.groupClass))
  const pose = poses<Spot[]>(plot, () => laid()?.map((n) => ({ ...n, id: ids()[n.row], color: colors()?.[n.row] || shades()?.[n.row] || null, cls: (n.group ? groupClasses() : leafClasses())?.[n.row] || '' })) || null, mixSpots)
  enlist(plot.hits, {
    // 从外往里找，标题和边距算分组自己的。
    at({ x, y }) {
      const all = laid() || []
      const nearest = (places: number[], reach: number) => {
        let [best, found] = [reach, null as number | null]
        for (const i of places) {
          const [x0, y0, x1, y1] = all[i].box
          const far = Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(y0 - y, y - y1, 0))
          if (far < best || (found === null && far <= best)) [best, found] = [far, i]
        }
        return found
      }
      let at = nearest(childrenOf(all, null), levelOf(levels(props.paddingInner), 0) + 1)
      while (at !== null) {
        const n = all[at]
        const [x0, y0, x1, y1] = n.content
        if (!n.group || x < x0 || x > x1 || y < y0 || y > y1) return n.row
        at = nearest(childrenOf(all, at), Infinity)
      }
      return null
    },
    center(row) {
      const n = byRow().get(row)
      return n ? { x: (n.box[0] + n.box[2]) / 2, y: (n.box[1] + n.box[3]) / 2 } : null
    },
  })
  const last = lastHovered(plot)
  /** 在悬停的那一块里面。 */
  const nested = (s: Leaf) => {
    const on = byRow().get(last())
    return !!on && s.first >= on.first && s.last <= on.last
  }
  const roots = () => childrenOf(laid() || [], null).length
  const hasGroups = () => given(props, 'group')
  const hover = follower(plot, (row) => {
    const n = byRow().get(row)
    return n ? { x: n.box[0], y: n.box[1] } : null
  })
  return plot.surface.mark(
    props,
    {
      draw(brush) {
        const radii = corners(props.cornerRadii)
        const dim = dimOf(plot, props.inactiveOpacity)
        const fade = dim ? brush.read(plot.fade.draw) : 0
        const spots = pose.at(brush) || []
        // 分组在下，深的在上，再上面是叶子。
        const order = [...spots.filter((s) => s.group && hasGroups()).sort((a, b) => a.depth - b.depth), ...spots.filter((s) => !s.group)]
        for (const s of order) {
          const [x0, y0, x1, y1] = s.gone ? s.box : shrunk(s, grown(plot, brush, s.root, roots(), props.stagger)).box
          const look = brush.part(s.cls, s.group ? props.groupStyle : props.leafStyle)
          brush.alpha(dim && !s.gone && !nested(s) ? 1 - dim * fade : 1, look)
          box(brush.cx, x0, y0, x1 - x0, y1 - y0, radii)
          brush.fill(paintOf(s.color, look.ink), look)
          brush.stroke(null, look)
        }
      },
    },
    treemapLabels(plot, props, pose, nested, roots),
    show(() => plot.interactive() && given(props, 'hover'), () =>
      part({
        pointerEvents: 'none',
        __base: () => {
          const [x0, y0, x1, y1] = byRow().get(last())?.box || [0, 0, 0, 0]
          return { position: 'absolute', left: 0, top: 0, width: x1 - x0, height: y1 - y0 }
        },
        __live: () => ({ tx: hover.x.view, ty: hover.y.view, opacity: hover.opacity() }),
      }, part({ class: () => props.hoverClass, style: () => props.hoverStyle, __base: { flexGrow: '1', flexShrink: '1', flexBasis: '0%' } })),
    ),
  )
}

/** 叶子写名字和数值，分组把名字写在标题里；放不下的不显示。 */
function treemapLabels(plot: PlotContext, props: Props, pose: ReturnType<typeof poses<Spot[]>>, nested: (s: Leaf) => boolean, roots: () => number) {
  const names = computed(() => (props.label == null ? null : strings(plot.rows(), props.label)))
  const groupNames = computed(() => (props.groupLabel == null ? null : strings(plot.rows(), props.groupLabel)))
  const sums = computed(() => {
    const [ids, parents, own] = [props.id == null ? null : strings(plot.rows(), props.id), props.parent == null ? null : strings(plot.rows(), props.parent), numbers(plot.rows(), props.value) || []]
    return grow(ids || own.map((_, i) => String(i)), parents || own.map(() => ''), own).value
  })
  const amounts = computed(() => (props.valueLabel == null ? null : plot.rows().map((row, i) => String(props.valueLabel(row, sums()[i], i) ?? ''))))
  const shown = () => (pose.rest() || []).filter((s) => (s.group ? s.header > 0 && groupNames()?.[s.row] : names()?.[s.row]))
  return each(() => shown().map((s) => `${s.row}${s.group ? 'g' : ''}`), (item) => {
    const key = untracked(item) as string
    const row = parseInt(key)
    const group = key.endsWith('g')
    const spot = () => (pose.rest() || []).find((s) => s.row === row && s.group === group)
    const band = (s: Spot): Box4 => (group ? [s.box[0], s.box[1], s.box[2], s.box[1] + s.header] : s.box)
    const boxes = computed(() => {
      const s = spot()
      if (!s) return null
      const to = band(s)
      const was = pose.from()?.find((x) => x.id === s.id)
      const from = was ? band(was) : to
      return { to, width: Math.max(0, Math.min(to[2] - to[0], from[2] - from[0])), height: Math.max(0, Math.min(to[3] - to[1], from[3] - from[1])), x: from[0] - to[0], y: from[1] - to[1], fresh: !!pose.from() && !was }
    })
    const [content, name, value] = [sizeOf(), sizeOf(), sizeOf()]
    const nameFits = () => name().height > 0 && name().height <= content().height + 0.5 && content().width >= 2 * name().height
    const valueFits = () => nameFits() && value().height > 0 && name().height + value().height <= content().height + 0.5 && value().width <= content().width + 0.5
    const center = () => !group && props.labelPlacement === 'center'
    const seen = grownView(plot, untracked(() => spot()?.root || 0), untracked(roots), props.stagger)
    const entering = untracked(() => boxes()?.fresh)
    return part(
      {
        pointerEvents: 'none', 'data-dark': () => isDark(spot()?.color) || undefined,
        class: () => (group ? props.groupLabelClass : props.labelClass), style: () => (group ? props.groupLabelStyle : props.labelStyle),
        __base: (): Sheet => ({ position: 'absolute', overflow: 'hidden' }),
        __live: (): Sheet => {
          const b = boxes()
          if (!b) return { display: 'none' }
          const dim = dimOf(plot, props.inactiveOpacity)
          let opacity = dim && spot() && !nested(spot()) ? plot.fade.view.mul(-dim).add(1).mul(seen) : seen.mul(1)
          if (entering) opacity = opacity.mul(pose.progress.view)
          return { left: b.to[0], top: b.to[1], width: b.width, height: b.height, tx: pose.away(b.x), ty: pose.away(b.y), opacity }
        },
      },
      part(
        {
          onLayout: measured(content),
          __base: () => ({ flexGrow: '1', flexShrink: '1', flexBasis: '0%', minHeight: 0, overflow: 'hidden', alignItems: center() ? 'center' : 'flex-start', justifyContent: center() ? 'center' : 'flex-start' }),
        },
        part({ tag: 'text', onLayout: measured(name), __base: { numberOfLines: 1, minWidth: 0, maxWidth: '100%' }, __live: () => (nameFits() ? {} : { opacity: 0 }) }, () => (group ? groupNames() : names())?.[row] ?? ''),
        show(() => !group && amounts(), () =>
          part(
            { __base: { flexDirection: 'row', alignItems: 'flex-start' }, __live: () => (valueFits() ? {} : { height: 0, opacity: 0 }) },
            part({ tag: 'text', class: () => props.valueLabelClass, style: () => props.valueLabelStyle, onLayout: measured(value), __base: { ...free, noWrap: true } }, () => amounts()?.[row] ?? ''),
          ),
        ),
      ),
    )
  }, (key) => key)
}
