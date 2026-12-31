// 弹簧。公式和停下来的时间对照 nsh 的 `element/animated.rs`。

/** 离目标 `x0`、速度 `v0` 的弹簧，`t` 秒后离目标多远、多快。 */
export function springAt(x0: number, v0: number, k: number, c: number, m: number, t: number): [number, number] {
  const w0 = Math.sqrt(k / m)
  const zeta = c / (2 * Math.sqrt(k * m))
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta)
    const b = (v0 + zeta * w0 * x0) / wd
    const e = Math.exp(-zeta * w0 * t)
    const [s, co] = [Math.sin(wd * t), Math.cos(wd * t)]
    return [e * (x0 * co + b * s), e * ((b * wd - zeta * w0 * x0) * co - (x0 * wd + zeta * w0 * b) * s)]
  }
  if (Math.abs(zeta - 1) < 1e-9) {
    const e = Math.exp(-w0 * t)
    const b = v0 + w0 * x0
    return [e * (x0 + b * t), e * (b - w0 * (x0 + b * t))]
  }
  const s = Math.sqrt(zeta * zeta - 1)
  const r1 = -w0 / (zeta + s)
  const r2 = -w0 * (zeta + s)
  const c1 = (v0 - r2 * x0) / (r1 - r2)
  const c2 = x0 - c1
  const [e1, e2] = [Math.exp(r1 * t), Math.exp(r2 * t)]
  return [c1 * e1 + c2 * e2, c1 * r1 * e1 + c2 * r2 * e2]
}

/** 从静止松开，多少毫秒后离目标不到路程的千分之一（过冲时千分之二）。停不下来的是 0，最长 10 秒。 */
export function settleMs(k: number, c: number, m = 1): number {
  if (!(k > 0 && c > 0 && m > 0)) return 0
  const w = Math.sqrt(k / m)
  const zeta = c / (2 * Math.sqrt(k * m))
  const s = Math.sqrt(Math.max(0, zeta * zeta - 1))
  // 阻尼比略小于 1 时摆幅很长，按真正停下来的时间算。
  const seconds = Math.abs(zeta - 1) < 1e-3 ? 9.233 / w : zeta < 1 ? Math.max(Math.log(1000) / zeta, 9.233 - 30 * (1 - zeta)) / w : (Math.log(1000) + Math.log((zeta + s) / (2 * s))) / (w * (zeta - s))
  return Math.round(Math.min(10000, Number.isFinite(seconds) ? seconds * 1000 : 1000))
}

const fitted = new Map<string, { ms: number; css: string }>()
/**
 * 弹簧的 CSS 过渡：时长和最接近的 `cubic-bezier`。旧的 WebView 没有 `linear()`。
 * 一条贝塞尔曲线最多过冲一次，来回晃几次的弹簧只有第一下是准的。
 */
export function springCss(k: number, c: number, m = 1): { ms: number; css: string } {
  const key = [k, c, m].join()
  const had = fitted.get(key)
  if (had) return had
  const ms = settleMs(k, c, m)
  let css = 'linear'
  if (ms) {
    const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s
    const error = ([x1, y1, x2, y2]: number[]) => {
      let sum = 0
      for (let i = 1; i < 24; i++) sum += (at(y1, y2, i / 24) - 1 + springAt(1, 0, k, c, m, (at(x1, x2, i / 24) * ms) / 1000)[0]) ** 2
      return sum
    }
    let best = [0.2, 0.9, 0.3, 1]
    let least = error(best)
    for (let step = 0.2; step > 0.002; ) {
      let better = false
      for (let i = 0; i < 4; i++) {
        for (const by of [step, -step]) {
          const next = best.slice()
          next[i] = i % 2 ? next[i] + by : Math.min(1, Math.max(0, next[i] + by))
          const now = error(next)
          if (now < least) [best, least, better] = [next, now, true]
        }
      }
      if (!better) step /= 2
    }
    css = `cubic-bezier(${best.map((n) => +n.toFixed(4)).join(',')})`
  }
  const out = { ms, css }
  fitted.set(key, out)
  return out
}
