// 数值：范围、步进、写法。和官方的 `numeric` 一致。

const digitsOf = (x: number) => {
  if (!Number.isFinite(x)) return 0
  let v = Math.abs(x)
  let d = 0
  // 两端相减会带一点误差。相对误差有上限，时间戳上的一毫秒才算数。
  const slack = () => Math.max(Math.min(Math.max(1e-9 * v, 1e-9), 1e-6), 4 * Number.EPSILON * v)
  // 很小的步长还没有出现第一个数字时，不当作误差。
  while (d < 10 && v && (v < 0.5 || Math.abs(v - Math.round(v)) > slack())) {
    v *= 10
    d++
  }
  return d
}
const plain = (text: string) => {
  const out = text.includes('.') ? text.replace(/\.?0+$/, '') : text
  return out === '-0' ? '0' : out
}
/** 最多这么多位小数，去掉末尾的 0。 */
export const decimal = (v: number, digits: number) => plain((Math.round(v * 10 ** digits) / 10 ** digits).toFixed(digits))

export class Range {
  min: number
  max: number
  step: number
  log: boolean
  constructor(min: number, max: number, step: number, scale?: string) {
    this.min = Number.isFinite(min) ? min : 0
    this.max = Number.isFinite(max) && max >= this.min ? max : this.min
    this.step = Number.isFinite(step) && step > 0 ? step : 0
    this.log = scale === 'logarithmic' && this.min > 0 && this.max > this.min
  }
  clamp(v: number) {
    return Number.isNaN(v) ? this.min : Math.min(Math.max(v, this.min), this.max)
  }
  private get keyStep() {
    return this.step || (this.max - this.min) / 100
  }
  private get digits() {
    return Math.max(digitsOf(this.keyStep), digitsOf(this.min), digitsOf(this.max))
  }
  private round(v: number) {
    const scale = 10 ** this.digits
    return this.clamp(Math.round(v * scale) / scale)
  }
  /** 从 `v` 走一步：停在格子上，不在格子上时先到最近的那一格；`max` 自己也算一格。 */
  stepBy(value: number, up: boolean) {
    const [from, step] = [this.clamp(value), this.keyStep]
    if (!this.step) return this.clamp(from + (up ? step : -step))
    if (this.max <= this.min) return this.min
    const k = (from - this.min) / step
    if ((this.max - this.min) / step >= 9e15) return this.snap(from + (up ? step : -step))
    const near = Math.round(k)
    const exact = Math.abs(from - this.round(this.min + near * step)) <= step * 1e-9
    const next = up ? (exact ? near + 1 : Math.ceil(k)) : exact ? near - 1 : Math.floor(k)
    return this.round(this.min + Math.max(0, next) * step)
  }
  /** 翻页：走全长的十分之一，至少一步。 */
  page(value: number, up: boolean) {
    const from = this.clamp(value)
    const next = this.snap(this.at(this.fraction(from) + (up ? 0.1 : -0.1)))
    return next === this.snap(from) ? this.stepBy(from, up) : next
  }
  snap(value: number) {
    const v = this.clamp(value)
    if (!this.step) return v
    const lo = this.min + Math.floor((v - this.min) / this.step) * this.step
    const hi = Math.min(lo + this.step, this.max)
    return this.round(v - lo < hi - v ? lo : hi)
  }
  fraction(value: number) {
    const v = this.clamp(value)
    if (this.max <= this.min) return 0
    const f = this.log ? Math.log(v / this.min) / Math.log(this.max / this.min) : (v - this.min) / (this.max - this.min)
    return Math.min(1, Math.max(0, f))
  }
  at(fraction: number) {
    const f = Math.min(1, Math.max(0, fraction || 0))
    return this.clamp(this.log ? this.min * (this.max / this.min) ** f : this.min + (this.max - this.min) * f)
  }
  format(v: number) {
    return plain(v.toFixed(this.digits))
  }
}

/** 全角的数字和符号换成半角。 */
export const ascii = (text: string) =>
  text.replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xff10 + 48)).replace(/\uFF0B/g, '+').replace(/[\uFF0D\u2212]/g, '-').replace(/[\uFF0E\u3002]/g, '.').replace(/\uFF0C/g, ',')
const commaDecimal = (text: string) => !text.includes('.') && text.split(',').length === 2
export const normalize = (text: string) => {
  const out = ascii(text)
  return commaDecimal(out) ? out.replace(',', '.') : out
}
/** 用户用逗号当小数点时，写回去也用逗号。 */
export const likewise = (text: string, like: string) => (commaDecimal(ascii(like)) ? text.replace('.', ',') : text)
/** 正在输入的数也算：`-`、`1.`。 */
export const isNumber = (text: string) => /^[+-]?\d*(\.\d*)?$/.test(text)
export function parse(text: string): number | null {
  const t = text.trim()
  if (!isNumber(t) || !/\d/.test(t)) return null
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}
/** 完整写出来，不用 `1e-7` 这样的写法。 */
export function numberText(v: number) {
  if (v === 0) return '0'
  const [, sign, first, rest = '', exp] = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(String(v)) || []
  if (!exp) return String(v)
  return sign + (+exp < 0 ? '0.' + '0'.repeat(-exp - 1) + first + rest : first + rest.padEnd(+exp, '0'))
}
export const clampTo = (v: number, min: number | null, max: number | null) => {
  const low = min === null ? v : Math.max(v, min)
  return max === null ? low : Math.min(low, max)
}

/** 加减一步之后的文字；到头了返回 null。 */
export function stepped(text: string, up: boolean, step: number, min: number | null, max: number | null): string | null {
  const fraction = (t: string) => t.split('.')[1]?.length || 0
  const current = parse(text)
  let next = (current ?? 0) + (up ? step : -step)
  let digits = Math.max(fraction(text.trim()), fraction(numberText(step)))
  if (min !== null && next < min) {
    next = min
    digits = Math.max(digits, fraction(numberText(min)))
  }
  if (max !== null && next > max) {
    next = max
    digits = Math.max(digits, fraction(numberText(max)))
  }
  if (current !== null && !(up ? next > current : next < current)) return null
  const out = next.toFixed(Math.min(digits, 100))
  return /^-[0.]+$/.test(out) ? out.slice(1) : out
}
