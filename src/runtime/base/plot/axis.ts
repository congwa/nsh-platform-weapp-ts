// 坐标轴的刻度文字，和图上任意位置的文字。

import { computed, each, effect, equalsOf, FILL, host, part, show, signal, untracked, type Props, type Sheet } from './kit.ts'
import { anchor, enlist, free, given, grownView, plotOf, settled, type ValueScale } from './context.ts'
import { tickText, ticksOf } from './scale.ts'

/** 图从左往右画：从右到左的页面里，刻度的排列也不镜像。 */
const LTR = { __rtl: { flexDirection: 'row-reverse' } }

/** 两头的文字超出图表多少，数值的范围就往里收多少。 */
function insetsOf(heights: Map<number, number>, shares: Map<number, number>, height: number): [number, number] {
  let [top, bottom] = [0, 0]
  const pairs = [...heights].filter(([i]) => shares.has(i)).map(([i, h]) => [Math.min(1, Math.max(0, shares.get(i))), h / 2])
  for (let k = 0; k < 4; k++) {
    top = Math.min(height / 3, Math.max(0, ...pairs.filter(([f]) => f < 1).map(([f, half]) => (half - f * (height - bottom)) / (1 - f))))
    bottom = Math.min(height / 3, Math.max(0, ...pairs.filter(([f]) => f > 0).map(([f, half]) => (half - (1 - f) * (height - top)) / f)))
  }
  return [top, bottom]
}

export function PlotAxis(props: Props) {
  const plot = plotOf('PlotAxis')
  if (!plot) return null
  const placement = () => props.placement || 'bottom'
  const alongX = () => placement() === 'bottom' || placement() === 'top'
  const inside = () => props.labelPlacement === 'inside'
  const scale = (): ValueScale => props.scale || 'y'
  const map = () => (alongX() ? plot.xMap() : plot.yMap(scale()))
  const tween = () => plot.tween(alongX() ? 'x' : scale())
  const names = () => (alongX() ? plot.categories('x') : scale() === 'y' ? plot.categories('y') : null)
  const labels = settled(() => {
    const list = names()
    const { values, digits } = ticksOf(map(), list ? list.length : plot.rows().length, props.ticks, props.tickValues)
    return values.map((value, i) => ({ value, text: props.format ? String(props.format(value, i) ?? '') : (list && Number.isInteger(value) && list[value]) || tickText(value, digits) }))
  })
  const heights = signal<Map<number, number>>(new Map())
  const shares = signal<[number, number][]>([], { equals: (a, b) => a.length === b.length && a.every(([i, s], k) => i === b[k][0] && Math.abs(s - b[k][1]) <= 1e-4) })
  // 占比不随收进来多少变，但算它要读比例尺：放在 effect 里，不成环。
  effect(() => {
    const m = map()
    const [a, b] = m.range
    const span = Math.abs(a - b)
    const now = m.linear && span > 0 ? labels().map((l, i): [number, number] => [i, (m.tick(l.value) - Math.min(a, b)) / span]).filter(([, s]) => s >= -1e-3 && s <= 1 + 1e-3) : []
    untracked(() => shares.set(now))
  })
  enlist(plot.insets, () => (alongX() || inside() || !plot.sized() ? [0, 0] : insetsOf(heights(), new Map(shares()), plot.size().height)))

  const extent = () => (alongX() ? plot.size().width : plot.size().height)
  const edge = () => ({ top: 0, left: 0, bottom: plot.size().height, right: plot.size().width } as any)[placement()]
  /** 文字往右、往下长。 */
  const forward = () => (placement() === 'bottom' || placement() === 'right') !== inside()
  const grow = () => (forward() ? 'flex-start' : 'flex-end')
  const at = (i: number) => {
    const label = labels()[i]
    const t = label ? map().tick(label.value) : NaN
    return Number.isFinite(t) ? t : null
  }
  const glide = (i: number): Sheet => ({ [alongX() ? 'tx' : 'ty']: tween().shift(at(i) ?? NaN) })
  const direction = () => (alongX() ? 'column' : 'row')
  const indices = () => labels().map((_, i) => i)
  const anchored = (i: number): Sheet => {
    const t = at(i)
    if (t === null) return { display: 'none' }
    const { height } = plot.size()
    if (alongX()) {
      const room = Math.max(0, Math.min(t, extent() - t))
      return {
        left: t - room, width: 2 * room,
        ...(forward() ? { top: edge() } : placement() === 'top' ? { bottom: height } : { bottom: 0 }),
      }
    }
    return { left: edge(), width: 0, justifyContent: grow(), ...(inside() ? { top: 0, height: t } : { top: t - extent(), height: 2 * extent() }) }
  }
  return host(
    props, { __base: FILL, pointerEvents: 'none' },
    show(() => plot.sized() && given(props, 'line'), () =>
      part(
        { __base: () => ({ position: 'absolute', flexDirection: direction(), justifyContent: grow(), ...(alongX() ? { left: 0, top: edge(), width: extent(), height: 0 } : { top: 0, left: edge(), height: extent(), width: 0, ...LTR }) }) },
        part({ class: () => props.lineClass, style: () => props.lineStyle, __base: free }),
      ),
    ),
    show(() => plot.sized() && given(props, 'tick'), () =>
      each(indices, (item) => {
        const i = untracked(item) as number
        return part(
          {
            __base: () => (at(i) === null ? { display: 'none' } : { position: 'absolute', width: 0, height: 0, alignItems: 'center', flexDirection: direction(), justifyContent: grow(), ...(alongX() ? { left: at(i), top: edge() } : { top: at(i), left: edge(), ...LTR }) }),
            __live: () => glide(i),
          },
          part({ class: () => props.tickClass, style: () => props.tickStyle, __base: free }),
        )
      }, (i) => i),
    ),
    show(plot.sized, () =>
      each(indices, (item) => {
        const i = untracked(item) as number
        effect(() => () => untracked(() => heights.update((all) => new Map([...all].filter(([k]) => k !== i)))))
        // 比两边的空档宽时，朝着图表里面多出来。
        const near = () => (at(i) ?? 0) <= extent() / 2 || (inside() && !alongX())
        return part(
          { __base: () => ({ position: 'absolute', flexDirection: 'row', alignItems: 'stretch', ...LTR, ...anchored(i) }), __live: () => glide(i) },
          part(
            { __base: () => ({ ...(alongX() ? { flexGrow: '1', flexShrink: '1', flexBasis: '0%', minWidth: 0, flexDirection: 'row', ...LTR } : { ...free, flexDirection: 'column' }), justifyContent: near() ? 'flex-start' : 'flex-end' }) },
            part(
              {
                __base: () => ({ ...free, ...(alongX() ? { marginLeft: 'auto', marginRight: 'auto' } : inside() ? { marginTop: 'auto' } : { marginTop: 'auto', marginBottom: 'auto' }) }),
                onLayout: ({ bounds }: any) => {
                  const { height } = bounds.size
                  if (Math.abs((untracked(heights).get(i) ?? -9) - height) > 1) heights.update((all) => new Map(all).set(i, height))
                },
              },
              part({ tag: 'text', class: () => props.labelClass, style: () => props.labelStyle, __base: { noWrap: true } }, () => labels()[i]?.text ?? ''),
            ),
          ),
        )
      }, (i) => i),
    ),
  )
}

export function PlotLabel(props: Props) {
  const plot = plotOf('PlotLabel')
  if (!plot) return null
  const texts = computed<any[]>(() => props.texts || [], { equals: equalsOf })
  const scale = (): ValueScale => props.scale || 'y'
  return host(
    props, { __base: FILL, pointerEvents: 'none' },
    show(plot.sized, () =>
      each(() => texts().map((_, i) => i), (item) => {
        const i = untracked(item) as number
        const place = () => {
          const t = texts()[i]
          const [x, y] = t ? [plot.xMap().tick(t.x), plot.yMap(scale()).tick(t.y)] : [NaN, NaN]
          return Number.isFinite(x + y) ? { x, y } : null
        }
        const shown = grownView(plot, 0, 1)
        return anchor(
          {
            __base: () => {
              const at = place()
              return at ? { left: at.x, top: at.y, alignItems: 'flex-start', justifyContent: ({ center: 'center', right: 'flex-end' } as any)[texts()[i]?.align] || 'flex-start' } : { display: 'none' }
            },
            __live: () => ({ tx: plot.tween('x').shift(place()?.x ?? NaN), ty: plot.tween(scale()).shift(place()?.y ?? NaN), opacity: shown }),
          },
          part({ tag: 'text', class: () => texts()[i]?.class, style: () => texts()[i]?.style, __base: free }, () => texts()[i]?.text ?? ''),
        )
      }, (i) => i),
    ),
  )
}
