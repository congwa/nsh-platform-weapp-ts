// 缓动曲线。公式和参数对照 nsh 的 `animation/driver.rs`。

type Curve = 'quad' | 'cubic' | 'poly' | 'sin' | 'circle' | 'exp' | 'elastic' | 'back' | 'bounce'
type Mode = 'in' | 'out' | 'inOut'
export type EasingValue = string | number[] | { curve: Curve; param?: number; mode: Mode } | { steps: number; position?: string }

const NAMED: Record<string, number[]> = { ease: [0.25, 0.1, 0.25, 1], easeIn: [0.42, 0, 1, 1], easeOut: [0, 0, 0.58, 1], easeInOut: [0.42, 0, 0.58, 1] }
const DEFAULTS: Record<string, number> = { poly: 2, elastic: 1, back: 1.70158 }

const unit = (n: number) => Math.min(1, Math.max(0, n))

/** 控制点的 x 限制在 0..1；超出时 CSS 会丢掉整条声明。 */
export const bezierCss = ([x1, y1, x2, y2]: number[]) => `cubic-bezier(${[unit(x1), y1, unit(x2), y2].map((n) => +n.toFixed(4)).join(',')})`

export function bezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  x1 = unit(x1)
  x2 = unit(x2)
  if (x <= 0) return 0
  if (x >= 1) return 1
  const at = (a: number, b: number, t: number) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t
  let t = x
  for (let i = 0; i < 8; i++) {
    const slope = 3 * (1 - 3 * x2 + 3 * x1) * t * t + 2 * (3 * x2 - 6 * x1) * t + 3 * x1
    const error = at(x1, x2, t) - x
    if (Math.abs(error) < 1e-6) return at(y1, y2, t)
    if (Math.abs(slope) < 1e-6) break
    t -= error / slope
  }
  let lo = 0
  let hi = 1
  t = x
  while (hi - lo > 1e-6) {
    if (at(x1, x2, t) < x) lo = t
    else hi = t
    t = (lo + hi) / 2
  }
  return at(y1, y2, t)
}

function curveIn(curve: Curve, t: number, param: number): number {
  switch (curve) {
    case 'quad': return t * t
    case 'cubic': return t * t * t
    case 'poly': return t ** param
    case 'sin': return 1 - Math.cos((t * Math.PI) / 2)
    case 'circle': return 1 - Math.sqrt(Math.max(0, 1 - t * t))
    case 'exp': return 2 ** (10 * (t - 1))
    case 'elastic': return 1 - Math.cos((t * Math.PI) / 2) ** 3 * Math.cos(t * param * Math.PI)
    case 'back': return t * t * ((param + 1) * t - param)
    case 'bounce':
      if (t < 1 / 2.75) return 7.5625 * t * t
      if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75
      if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375
      return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375
  }
}

function steps(count: number, position: string, p: number): number {
  const kind = { start: 'jump-start', end: 'jump-end' }[position] || position
  count = Math.max(kind === 'jump-none' ? 2 : 1, count)
  const jumps = kind === 'jump-none' ? count - 1 : kind === 'jump-both' ? count + 1 : count
  let step = Math.floor(p * count) + (kind === 'jump-start' || kind === 'jump-both' ? 1 : 0)
  if (p >= 0 && step < 0) step = 0
  if (p <= 1 && step > jumps) step = jumps
  return step / jumps
}

export function ease(easing: EasingValue | undefined, p: number): number {
  if (easing === undefined || easing === 'linear') return p
  if (typeof easing === 'string') {
    const points = NAMED[easing]
    return points ? bezier(points[0], points[1], points[2], points[3], p) : p
  }
  if (Array.isArray(easing)) return bezier(easing[0], easing[1], easing[2], easing[3], p)
  if ('steps' in easing) return steps(easing.steps, easing.position || 'jump-end', p)
  const { curve, mode, param = DEFAULTS[curve] ?? 0 } = easing
  if (mode === 'out') return 1 - curveIn(curve, 1 - p, param)
  if (mode === 'inOut') return p < 0.5 ? curveIn(curve, p * 2, param) / 2 : 1 - curveIn(curve, (1 - p) * 2, param) / 2
  return curveIn(curve, p, param)
}

/** 曲线在 `p` 处有多陡：进度每走 1，输出走多少。 */
export function easeSlope(easing: EasingValue | undefined, p: number): number {
  // 台阶之间是不动的。
  if (typeof easing === 'object' && 'steps' in easing) return 0
  const [a, b] = [Math.max(0, p - 1e-4), Math.min(1, p + 1e-4)]
  return (ease(easing, b) - ease(easing, a)) / (b - a)
}

/** 倒着放：`1 - e(1 - t)`。 */
export function reversed(easing: EasingValue): EasingValue {
  if (easing === 'easeIn') return 'easeOut'
  if (easing === 'easeOut') return 'easeIn'
  if (easing === 'ease') return reversed(NAMED.ease)
  if (typeof easing === 'string') return easing
  if (Array.isArray(easing)) return [1 - easing[2], 1 - easing[3], 1 - easing[0], 1 - easing[1]]
  if ('steps' in easing) {
    const position = easing.position || 'jump-end'
    return { steps: easing.steps, position: position.endsWith('start') ? 'jump-end' : position.endsWith('end') ? 'jump-start' : position }
  }
  return { ...easing, mode: easing.mode === 'in' ? 'out' : easing.mode === 'out' ? 'in' : 'inOut' }
}

/** 能交给 CSS 过渡的曲线；不能时为 null。 */
export function cssEasing(easing: EasingValue | undefined): string | null {
  if (easing === undefined || easing === 'linear') return 'linear'
  const points = typeof easing === 'string' ? NAMED[easing] : Array.isArray(easing) ? easing : null
  return points ? bezierCss(points) : null
}

const mode = (e: any, next: Mode): any => {
  if (next === 'out' && (e === 'easeIn' || e === 'easeOut' || Array.isArray(e))) return reversed(e)
  return e && typeof e === 'object' && !Array.isArray(e) && 'curve' in e ? { ...e, mode: next } : e
}
const curve = (name: Curve) => ({ curve: name, mode: 'in' as Mode })
const withParam = (name: Curve) => (param = DEFAULTS[name]) => ({ curve: name, param, mode: 'in' as Mode })

export const Easing = {
  linear: 'linear', ease: 'ease',
  bezier: (...points: number[]) => points.slice(0, 4),
  steps: (count: number, position?: string) => ({ steps: count, ...(position === undefined ? {} : { position }) }),
  in: (e: any) => mode(e, 'in'), out: (e: any) => mode(e, 'out'), inOut: (e: any) => mode(e, 'inOut'),
  sample: (e: any, count: number) => Array.from({ length: Math.max(0, count) }, (_, i) => ease(e, count === 1 ? 0 : i / (count - 1))),
  quad: curve('quad'), cubic: curve('cubic'), sin: curve('sin'), circle: curve('circle'), exp: curve('exp'), bounce: curve('bounce'),
  poly: withParam('poly'), elastic: withParam('elastic'), back: withParam('back'),
}
