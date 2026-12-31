// 图表的比例尺：数据 → 位置、颜色、刻度。算法和 d3 相同。

import { formatColor, mix, parseColor, rgbToOklab, type Rgba } from '../../style/color.ts'
import { tokenText } from '../../style/theme.ts'
import { env } from '../../core/tree.ts'

export type Range = [number, number]
export type Extent = [number, number]

export function extent(values: Iterable<number>): Extent | null {
  let lo = Infinity
  let hi = -Infinity
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  return lo > hi ? null : [lo, hi]
}

// 位置 ----------------------------------------------------------------------

export interface AxisMap {
  kind: 'point' | 'linear' | 'band'
  range: Range
  /** 值（或第几行）→ 位置，算不出时是 NaN。 */
  tick(value: number): number
  /** 每一行在哪。 */
  ticks(rows: number, values: number[] | null): number[]
  backward: boolean
  linear?: { domain: Extent; step: number | null }
  band?: Band
}

export function pointMap(rows: number, range: Range): AxisMap {
  const tick = (v: number) => (!rows || !Number.isFinite(v) ? NaN : rows === 1 ? (range[0] + range[1]) / 2 : range[0] + (v * (range[1] - range[0])) / (rows - 1))
  return { kind: 'point', range, tick, ticks: (n) => Array.from({ length: n }, (_, i) => tick(i)), backward: range[1] < range[0] }
}

export function linearMap(domain: Extent, range: Range, step: number | null = null): AxisMap {
  const start = Math.min(...domain)
  const span = Math.max(...domain) - start
  const tick = (v: number) => (Number.isFinite(v) ? range[0] + (span ? (v - start) / span : 0.5) * (range[1] - range[0]) : NaN)
  return {
    kind: 'linear', range, tick, backward: range[1] < range[0], linear: { domain: [start, start + span], step },
    ticks: (n, values) => (values ? values.map(tick) : Array.from({ length: n }, (_, i) => tick(i))),
  }
}

export interface Band {
  count: number
  step: number
  width: number
  maxWidth: number | null
  start(i: number): number
  center(i: number): number
  /** 一条带子里并排的几份。 */
  split(count: number): { width: number; start(i: number): number }
}
const share = (v: any, most = Infinity) => Math.min(most, Math.max(0, Number(v) || 0))

export function bandOf(rows: number, range: Range, scale: any): Band {
  const count = Math.max(rows, Math.floor(scale.bandCount || 0))
  const inner = share(scale.paddingInner, 1)
  const outer = share(scale.paddingOuter)
  const first = Math.min(...range)
  const length = Math.abs(range[1] - range[0])
  const step = count ? length / Math.max(1, count - inner + 2 * outer) : 0
  const full = step * (1 - inner)
  const maxWidth = scale.maxBandWidth ?? null
  const width = maxWidth === null ? full : Math.min(full, maxWidth)
  const lead = first + (length - step * (count - inner)) / 2
  const start = (i: number) => (i >= 0 && i < count ? lead + (scale.reverse ? count - 1 - i : i) * step + (full - width) / 2 : NaN)
  const gap = share(scale.groupPadding, 1)
  return {
    count, step, width, maxWidth, start,
    center: (i) => start(i) + width / 2,
    split(n) {
      const inside = n > 1 ? gap : 0
      const each = width / Math.max(1, n - inside)
      return { width: each * (1 - inside), start: (i) => i * each }
    },
  }
}
export function bandMap(rows: number, range: Range, scale: any): AxisMap {
  const band = bandOf(rows, range, scale)
  const tick = (v: number) => (Number.isFinite(v) ? band.center(0) + (scale.reverse ? -1 : 1) * v * band.step : NaN)
  return { kind: 'band', range, band, tick, ticks: (n) => Array.from({ length: n }, (_, i) => tick(i)), backward: !!scale.reverse }
}

// 两条 y 轴对齐 --------------------------------------------------------------

type Steps = [step: number, low: number, high: number]
function stepsOf([lo, hi]: Extent, most: number): Steps[] {
  const base = 10 ** Math.floor(Math.log10((hi - lo) / most))
  const out: Steps[] = []
  for (let k = 0; k < 4; k++) {
    for (const factor of [1, 2, 5]) {
      const step = base * 10 ** k * factor
      const [l, h] = [Math.floor(lo / step + 1e-9), Math.ceil(hi / step - 1e-9)]
      if (h - l >= 1 && h - l <= most && !out.some(([s]) => s === step)) out.push([step, l, h])
    }
  }
  return out
}
function widen(lo: number, hi: number, divisions: number): Extent {
  const extra = divisions - (hi - lo)
  if (lo === 0) return [lo, hi + extra]
  if (hi === 0) return [lo - extra, hi]
  const below = Math.trunc(extra / 2)
  return [lo - below, hi + extra - below]
}
export interface Aligned { domain: Extent; step: number }
/** 两条轴用同样多的整刻度，都跨过零时零在同一条线上。 */
export function align(a: Extent, b: Extent, most: number): [Aligned, Aligned] | null {
  most = Math.max(1, most)
  if (!(a[1] > a[0] && b[1] > b[0])) return null
  const zero = ([lo, hi]: Extent) => lo <= 0 && hi >= 0
  const both = zero(a) && zero(b)
  const enough = Math.min(3, most)
  let best: { dense: boolean; fill: number; divisions: number; pair: [Aligned, Aligned] } | null = null
  for (const [sa, la, ha] of stepsOf(a, most)) {
    for (const [sb, lb, hb] of stepsOf(b, most)) {
      let ka: Extent
      let kb: Extent
      let divisions: number
      if (both) {
        const [below, above] = [Math.max(-la, -lb), Math.max(ha, hb)]
        ka = kb = [-below, above]
        divisions = below + above
      } else {
        divisions = Math.max(ha - la, hb - lb)
        ka = widen(la, ha, divisions)
        kb = widen(lb, hb, divisions)
      }
      if (!divisions || divisions > most) continue
      // 往外取整后可能超过最大的数。
      if (!Number.isFinite(ka[1] * sa - ka[0] * sa) || !Number.isFinite(kb[1] * sb - kb[0] * sb)) continue
      const fill = (a[1] - a[0]) / (divisions * sa) + (b[1] - b[0]) / (divisions * sb)
      const dense = divisions >= enough
      if (best && !((dense && !best.dense) || (dense === best.dense && (fill > best.fill + 1e-9 || (Math.abs(fill - best.fill) <= 1e-9 && divisions > best.divisions))))) continue
      const at = ([lo, hi]: Extent, step: number): Aligned => ({ domain: [lo * step, hi * step], step })
      best = { dense, fill, divisions, pair: [at(ka, sa), at(kb, sb)] }
    }
  }
  return best && best.pair
}

// 刻度 ----------------------------------------------------------------------

function tickSpec(start: number, stop: number, count: number): [number, number, number] {
  const step = (stop - start) / Math.max(0, count)
  const power = Math.floor(Math.log10(step))
  const error = step / 10 ** power
  const factor = error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.SQRT2 ? 2 : 1
  let i1: number
  let i2: number
  let inc: number
  if (power < 0) {
    inc = 10 ** -power / factor
    i1 = Math.round(start * inc)
    i2 = Math.round(stop * inc)
    if (i1 / inc < start) i1++
    if (i2 / inc > stop) i2--
    inc = -inc
  } else {
    inc = 10 ** power * factor
    i1 = Math.round(start / inc)
    i2 = Math.round(stop / inc)
    if (i1 * inc < start) i1++
    if (i2 * inc > stop) i2--
  }
  return i2 < i1 && count >= 0.5 && count < 2 ? tickSpec(start, stop, count * 2) : [i1, i2, inc]
}
function linearTicks(lo: number, hi: number, count: number): number[] {
  if (!(count > 0) || !Number.isFinite(lo) || !Number.isFinite(hi)) return []
  if (lo === hi) return [lo]
  const [i1, i2, inc] = tickSpec(lo, hi, count)
  // 范围小到、大到步长算不出来时没有刻度。
  if (![i1, i2, inc].every(Number.isFinite)) return []
  return i2 >= i1 ? Array.from({ length: i2 - i1 + 1 }, (_, i) => (inc < 0 ? (i1 + i) / -inc : (i1 + i) * inc)) : []
}
/** 最少几位小数能写准。 */
const digitsOf = (value: number, slack: number) => {
  for (let p = 0; p < 6; p++) if (Math.abs(Math.round(value * 10 ** p) / 10 ** p - value) < slack) return p
  return 6
}

/** 应用给的刻度：不同的值写出来一样时多写几位，最多六位；还是一样就不加。 */
function distinct(values: number[], base: number) {
  const sorted = [...values].sort((a, b) => a - b)
  for (let digits = base; digits <= 6; digits++) {
    const at = (v: number) => Math.round(v * 10 ** digits)
    if (sorted.every((v, i) => !i || v === sorted[i - 1] || at(v) !== at(sorted[i - 1]))) return digits
  }
  return base
}

/** 一条轴的刻度，和写它们要几位小数。 */
export function ticksOf(map: AxisMap, rows: number, count: number | null | undefined, given?: number[] | null): { values: number[]; digits: number } {
  if (map.linear) {
    const { domain: [lo, hi], step } = map.linear
    if (step !== null && count == null && !given) return { values: Array.from({ length: Math.max(0, Math.round((hi - lo) / step)) + 1 }, (_, i) => lo + i * step), digits: digitsOf(step, 1e-6 * Math.max(step, 1e-6)) }
    const want = count ?? 10
    const slack = (hi - lo) * 1e-9
    const values = given ? given.filter((v) => v >= lo - slack && v <= hi + slack) : linearTicks(lo, hi, want)
    const inc: number | null = lo === hi || !(want > 0) ? null : tickSpec(lo, hi, want)[2]
    const digits = inc === null ? digitsOf(lo, 1e-9) : inc < 0 && Number.isFinite(inc) ? Math.max(0, Math.ceil(Math.log10(-inc))) : 0
    return { values, digits: given ? distinct(values, digits) : digits }
  }
  const places = map.band ? map.band.count : rows
  if (given) return { values: given.filter((v) => v >= 0 && v <= places - 1), digits: 0 }
  let values = Array.from({ length: places }, (_, i) => i)
  if (count === 0) values = []
  else if (count === 1) values = values.slice(0, 1)
  else if (count != null && count < places) values = Array.from({ length: count }, (_, k) => Math.round((k * (places - 1)) / (count - 1)))
  return { values: values.filter((i) => i < rows), digits: 0 }
}

/** `−1,234.5`。 */
export function tickText(value: number, digits: number): string {
  if (!Number.isFinite(value)) return ''
  const [whole, fraction] = Math.abs(value).toFixed(Math.min(100, digits)).split('.')
  const zero = !/[1-9]/.test(whole + (fraction || ''))
  return (value < 0 && !zero ? '\u2212' : '') + whole.replace(/\B(?=(\d{3})+$)/g, ',') + (fraction ? '.' + fraction : '')
}

// 颜色 ----------------------------------------------------------------------

export const colorOf = (text: any): Rgba | null => (typeof text === 'string' ? parseColor(text, (name) => tokenText(name, env.dark)) : null)

/** 类别 → 颜色。不在 `domain` 里的，第一次遇到时排到后面。 */
export function ordinal() {
  let scale: any = null
  let met = new Map<string, number>()
  const key = (s: any) => JSON.stringify([s.domain, s.range, s.unknown])
  let known = ''
  return (next: any, categories: string[]): (Rgba | null)[] => {
    if (scale !== next && key(next) !== known) {
      known = key(next)
      met = new Map()
      for (const c of next.domain || []) if (!met.has(c)) met.set(c, met.size)
    }
    scale = next
    const colors = (next.range || []).map(colorOf)
    const unknown = next.unknown == null ? null : colorOf(next.unknown)
    return categories.map((c) => {
      if (!c || !colors.length) return null
      if (!met.has(c)) {
        if (unknown) return unknown
        met.set(c, met.size)
      }
      return colors[met.get(c) % colors.length]
    })
  }
}

/** 数值 → 颜色。 */
export function shades(scale: any, values: number[], found: Extent | null): (Rgba | null)[] | null {
  if (!scale || scale.type === 'ordinal') return null
  const pivot = scale.type === 'diverging' ? (scale.pivot ?? 0) : null
  let domain: Extent | null = scale.domain ? [...(scale.domain as Extent)] : found
  if (!domain) return null
  if (pivot !== null && !scale.domain) {
    const reach = Math.max(Math.abs(domain[0] - pivot), Math.abs(domain[1] - pivot))
    domain = [pivot - reach, pivot + reach]
  }
  const [lo, hi] = domain
  const colors: Rgba[] = (scale.range || []).map(colorOf).filter(Boolean)
  const unknown = scale.unknown == null ? null : colorOf(scale.unknown)
  return values.map((v) => {
    if (!Number.isFinite(v)) return unknown
    if (!colors.length) return null
    let t: number
    if (pivot !== null) {
      const side = (from: number, to: number) => (to === from ? 0 : (v - from) / (to - from))
      t = (lo > hi ? v > pivot : v < pivot) ? (1 - side(pivot, lo)) / 2 : 0.5 + side(pivot, hi) / 2
    } else t = hi === lo ? 0.5 : (v - lo) / (hi - lo)
    const at = Math.min(1, Math.max(0, t)) * (colors.length - 1)
    const i = Math.min(Math.floor(at), Math.max(0, colors.length - 2))
    return at === i || colors.length === 1 ? colors[i] : mix(colors[i], colors[i + 1], at - i, 'oklab')
  })
}

export const blend = (a: Rgba | null, b: Rgba | null, t: number): Rgba | null => (a && b ? mix(a, b, t, 'oklab') : b)
export const css = (color: Rgba) => formatColor(color)
/** 深到上面的字该用浅色。 */
export const isDark = (color: Rgba | null) => !!color && rgbToOklab(color)[0] < 0.65
