// `AnimatedValue`、插值和组合动画。
// 值在逻辑层算，绑定它的节点只重写样式；能用 CSS 过渡表示的（`timing` + 贝塞尔曲线，
// 绑定的样式随值线性变化）发一次 `setData`，由视图层自己播放。

import { formatColor, mix, parseColor, type Rgba } from '../style/color.ts'
import { bezierCss, cssEasing, ease, easeSlope, reversed, type EasingValue } from './easing.ts'
import { springAt } from '../style/spring.ts'
import { motions } from './presets.ts'
import { isLive, type Live } from '../style/css.ts'
import { pending, setEntering, setOnUse, touchMoved, transitions, users, whenPainted, afterCommit, live as liveNodes } from '../core/tree.ts'
import { reduceMotion } from '../core/env.ts'
import { batch, untracked } from '../core/reactive.ts'
import type { Node } from '../core/node.ts'

type Read = (value: AnimatedValue) => number
export type Operand = number | AnimatedNode
const shownOf: Read = (v) => v.shown
const now = () => Date.now()

export class AnimatedNode implements Live {
  inputs: AnimatedNode[]
  private clamps?: DiffClamp[]
  constructor(inputs: AnimatedNode[] = []) {
    this.inputs = inputs
  }
  /** 现在该画的值。 */
  live(): number | string {
    return this.evaluate(shownOf)
  }
  evaluate(_read: Read): number | string {
    return 0
  }
  number(read: Read = shownOf): number {
    const v = this.evaluate(read)
    return typeof v === 'number' ? v : parseFloat(v) || 0
  }
  interpolate(config: any): AnimatedNode {
    return new Interpolation(this, config)
  }
  diffClamp(min: Operand, max: Operand, options?: { snap?: boolean }): AnimatedNode {
    // 同样的参数得到同一个节点：它有自己的累计值，重画时不能从头来。
    const made = (this.clamps ||= [])
    const known = made.find((c) => c.min === min && c.max === max && c.snap === !!options?.snap)
    if (known) return known
    const next = new DiffClamp(this, min, max, !!options?.snap)
    made.push(next)
    return next
  }
  add(b: Operand): AnimatedNode { return new MathNode('add', this, b) }
  sub(b: Operand): AnimatedNode { return new MathNode('sub', this, b) }
  mul(b: Operand): AnimatedNode { return new MathNode('mul', this, b) }
  div(b: Operand): AnimatedNode { return new MathNode('div', this, b) }
  mod(b: Operand): AnimatedNode { return new MathNode('mod', this, b) }
  /** @internal 依赖的动画值。 */
  roots(out = new Set<AnimatedValue>()): Set<AnimatedValue> {
    for (const input of this.inputs) input.roots(out)
    return out
  }
}

const valueOf = (v: Operand, read: Read): number => (typeof v === 'number' ? v : v instanceof AnimatedNode ? v.number(read) : Number(v) || 0)

class MathNode extends AnimatedNode {
  op: string
  a: Operand
  b: Operand
  constructor(op: string, a: Operand, b: Operand) {
    super([a, b].filter((v): v is AnimatedNode => v instanceof AnimatedNode))
    this.op = op
    this.a = a
    this.b = b
  }
  evaluate(read: Read) {
    const a = valueOf(this.a, read)
    const b = valueOf(this.b, read)
    switch (this.op) {
      case 'add': return a + b
      case 'sub': return a - b
      case 'mul': return a * b
      case 'div': return b === 0 ? 0 : a / b
      default: return b === 0 ? 0 : ((a % b) + b) % b
    }
  }
}

class Interpolation extends AnimatedNode {
  input: number[]
  output: number[] | Rgba[]
  kind: 'number' | 'unit' | 'color' = 'number'
  unit = ''
  left: string
  right: string
  easing: EasingValue | undefined
  constructor(source: AnimatedNode, config: any) {
    super([source])
    this.input = config.inputRange.map(Number)
    const { outputRange } = config
    if (typeof outputRange[0] === 'number') this.output = outputRange
    else {
      const parts = outputRange.map((v: any) => /^(-?[\d.]+(?:e-?\d+)?)([a-z%]*)$/i.exec(String(v).trim()))
      if (parts.every(Boolean)) {
        this.kind = 'unit'
        this.output = parts.map((p: any) => Number(p[1]))
        this.unit = parts.map((p: any) => p[2]).find(Boolean) || ''
      } else {
        this.kind = 'color'
        this.output = outputRange.map((v: string) => parseColor(v) || [0, 0, 0, 0])
      }
    }
    this.left = config.extrapolateLeft ?? config.extrapolate ?? 'clamp'
    this.right = config.extrapolateRight ?? config.extrapolate ?? 'clamp'
    this.easing = config.easing
  }
  evaluate(read: Read): number | string {
    const x = this.inputs[0].number(read)
    const { input, output } = this
    const n = Math.min(input.length, output.length)
    if (!n) return x
    const last = input[n - 1]
    const side = x < input[0] ? this.left : this.right
    if (n === 1 || ((x < input[0] || x > last) && side !== 'extend')) {
      if (side === 'identity' && n > 1) return x
      return this.format(output[n === 1 || x < input[0] ? 0 : n - 1])
    }
    let i = 0
    while (i < n - 2 && x > input[i + 1]) i++
    const span = input[i + 1] - input[i]
    let t = span ? (x - input[i]) / span : 0
    if (this.easing !== undefined && t >= 0 && t <= 1) t = ease(this.easing, t)
    // 透明度不同的两个颜色按预乘混，和 CSS 过渡一样：渐隐时不会先变暗。
    if (this.kind === 'color') return this.format(mix(output[i] as Rgba, output[i + 1] as Rgba, Math.min(1, Math.max(0, t))))
    const [a, b] = [output[i] as number, output[i + 1] as number]
    return this.format(a + (b - a) * t)
  }
  format(v: number | Rgba): number | string {
    return this.kind === 'color' ? formatColor(v as Rgba) : this.kind === 'unit' ? `${+(v as number).toFixed(4)}${this.unit}` : (v as number)
  }
}

/** 累计输入的变化，夹在两个值之间（向下滚收起、向上滚出现的顶栏）。 */
class DiffClamp extends AnimatedNode {
  min: Operand
  max: Operand
  snap: boolean
  last: number
  state: number
  timer: any = null
  constructor(source: AnimatedNode, min: Operand, max: Operand, snap: boolean) {
    super([source, min, max].filter((v): v is AnimatedNode => v instanceof AnimatedNode))
    this.min = min
    this.max = max
    this.snap = snap
    this.last = source.number()
    this.state = this.clamp(this.last)
  }
  /** 不是数的一边不限制。 */
  bounds(): [number, number] {
    const [low, high] = [valueOf(this.min, shownOf), valueOf(this.max, shownOf)]
    const min = Number.isNaN(low) ? -Infinity : low
    return [min, Number.isNaN(high) ? Infinity : Math.max(min, high)]
  }
  clamp(v: number) {
    const [min, max] = this.bounds()
    return Math.min(max, Math.max(min, v))
  }
  evaluate(read: Read) {
    const x = this.inputs[0].number(read)
    const next = this.clamp(this.state + x - this.last)
    if (read !== shownOf) return next
    if (x !== this.last) {
      this.last = x
      this.state = next
      if (this.snap) this.settle()
    }
    return this.state
  }
  settle() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      const [min, max] = this.bounds()
      if (this.state <= min || this.state >= max) return
      const from = this.state
      const to = from - min < max - from ? min : max
      if (!Number.isFinite(to)) return
      const began = now()
      const step = () => {
        const p = Math.min(1, (now() - began) / 200)
        this.state = from + (to - from) * ease('easeOut', p)
        for (const node of users.get(this) || []) touchMoved(node)
        if (p < 1) this.timer = setTimeout(step, 16)
      }
      step()
    }, 150)
  }
}

// 动画值 --------------------------------------------------------------------

type Finish = (finished: boolean) => void

export class AnimatedValue extends AnimatedNode {
  /** 不含偏移的值。 */
  raw: number
  offset = 0
  /** CSS 过渡进行中时是终点。 */
  shown: number
  velocity = 0
  run: Run | Rest | null = null
  /** 用在样式里的节点（自己或算出来的）。 */
  sinks = new Set<AnimatedNode>()
  /** 每次变化都要知道的（画布、滚动、原生组件的属性）。 */
  listeners = new Set<() => void>()
  constructor(value = 0) {
    super()
    this.raw = Number(value) || 0
    this.shown = this.raw
  }
  roots(out = new Set<AnimatedValue>()) {
    return out.add(this)
  }
  evaluate(read: Read) {
    return read(this)
  }
  /** @internal 这一刻的值，过渡进行中按时间算。 */
  current(): number {
    return this.run ? this.run.now() : this.raw
  }
  /** @internal */
  write(raw: number) {
    this.raw = raw
    this.shown = raw + this.offset
    for (const sink of this.sinks) for (const node of users.get(sink) || []) touchMoved(node)
    for (const listener of [...this.listeners]) listener()
  }
  set(value: number) {
    this.run?.end(false)
    this.velocity = 0
    this.write(Number(value) || 0)
  }
  stop() {
    this.run?.end(false)
    this.velocity = 0
    return Promise.resolve({ value: this.raw + this.offset })
  }
  getValue() {
    return Promise.resolve(this.current() + this.offset)
  }
  setOffset(offset: number) {
    this.offset = Number(offset) || 0
    this.write(this.raw)
  }
  flattenOffset() {
    this.raw += this.offset
    this.offset = 0
    this.write(this.raw)
  }
  extractOffset() {
    this.offset += this.raw
    this.raw = 0
    this.write(0)
  }
  timing(to: number, options: any = {}) { return begin(this, { ...options, type: 'timing', to }) }
  spring(to: number, options: any = {}) { return begin(this, { ...options, type: 'spring', to }) }
  decay(options: any = {}) { return begin(this, { ...options, type: 'decay' }) }
  keyframes(frames: any[], options: any = {}) { return Animated.keyframes(this, { ...options, keyframes: frames }).start() }
}
AnimatedValue.prototype.live = function () {
  return this.shown
}

setOnUse((value, used) => {
  if (!(value instanceof AnimatedNode)) return
  for (const root of value.roots()) {
    root.run?.demote()
    if (used) root.sinks.add(value)
    else root.sinks.delete(value)
  }
})

/** 动画值每次变化时调用 `fn`；返回取消函数。 */
export function subscribe(value: any, fn: () => void): () => void {
  if (!(value instanceof AnimatedNode)) return () => {}
  const roots = [...value.roots()]
  for (const root of roots) {
    root.run?.demote()
    root.listeners.add(fn)
  }
  return () => {
    for (const root of roots) root.listeners.delete(fn)
  }
}

/** 样式或属性里的值：动画值取现在的数。 */
export const plain = (v: any): any => (isLive(v) ? v.live() : v)

// 驱动 ----------------------------------------------------------------------

export interface Spec { type: 'timing' | 'spring' | 'decay'; to?: number; duration?: number; delay?: number; easing?: EasingValue; stiffness?: number; damping?: number; mass?: number; velocity?: number; deceleration?: number; clamp?: [number, number]; bounce?: number; frameRate?: number }
interface Motion { value: number; velocity: number; done: boolean }

/** `t` 是开始以来的毫秒。 */
function driver(spec: Spec, from: number, velocity: number): (t: number) => Motion {
  const delay = Math.max(0, spec.delay || 0)
  if (spec.type === 'timing') {
    const to = Number.isFinite(spec.to) ? spec.to : from
    const duration = spec.duration === undefined || spec.duration === null ? 300 : Number.isFinite(spec.duration) ? Math.max(0, spec.duration) : 0
    const easing = spec.easing ?? 'easeInOut'
    return (t) => {
      t -= delay
      if (t < 0) return { value: from, velocity: 0, done: false }
      if (t >= duration) return { value: to, velocity: 0, done: true }
      return { value: from + (to - from) * ease(easing, t / duration), velocity: 0, done: false }
    }
  }
  if (spec.type === 'spring') {
    const { to = 0, stiffness = 170, damping = 26, mass = 1 } = spec
    if (!(stiffness > 0 && mass > 0)) return () => ({ value: to, velocity: 0, done: true })
    return (t) => {
      const [x, v] = springAt(from - to, velocity, stiffness, Math.max(0, damping), mass, t / 1000)
      const done = Math.abs(x) < 0.001 && Math.abs(v) < 0.001
      return { value: done ? to : to + x, velocity: done ? 0 : v, done }
    }
  }
  const k = 1 - Math.min(0.999999, Math.max(0, spec.deceleration ?? 0.998))
  const bounds = spec.clamp ? [Math.min(...spec.clamp), Math.max(...spec.clamp)] : null
  let start = 0
  let origin = from
  let speed = velocity / 1000
  return (time) => {
    for (let i = 0; i < 16; i++) {
      const t = time - start
      if (bounds && (origin < bounds[0] || origin > bounds[1])) return { value: Math.min(bounds[1], Math.max(bounds[0], origin)), velocity: 0, done: true }
      const bound = bounds ? (speed > 0 ? bounds[1] : bounds[0]) : 0
      const reach = bounds && speed ? ((bound - origin) * k) / speed : Infinity
      const hit = reach < 1 ? -Math.log(1 - Math.max(0, reach)) / k : Infinity
      if (hit > t) {
        const e = Math.exp(-k * t)
        return { value: origin + (speed / k) * (1 - e), velocity: speed * e * 1000, done: Math.abs(speed * e) < 0.0005 }
      }
      const back = -speed * Math.exp(-k * hit) * Math.min(1, Math.max(0, spec.bounce || 0))
      origin = bound
      start += hit
      speed = back
      if (Math.abs(back) < 0.0005) return { value: bound, velocity: 0, done: true }
    }
    return { value: origin, velocity: 0, done: true }
  }
}

/** 组合动画的下一步该从什么时刻算起（上一步应该结束的时刻，会比现在早一点）；`null` 是从现在。只在两步交接时有值。 */
let due: number | null = null
function handOver(at: number, done: Finish) {
  due = Math.min(at, now())
  done(true)
  due = null
}
const frames = new Set<Run>()
let timer: any = null
let lastPush = 0
function tick() {
  timer = null
  const t = now()
  // 视图层还没画完上一帧：等它，最多等 50 毫秒。
  if (pending > 0 && t - lastPush < 50) {
    schedule()
    return
  }
  lastPush = t
  batch(() => {
    for (const run of [...frames]) run.frame(t)
  })
  schedule()
}
function schedule() {
  if (timer === null && frames.size) timer = setTimeout(tick, 16)
}

const GROUPS: Record<string, string> = { tx: 'transform', ty: 'transform', sx: 'transform', sy: 'transform', rotate: 'transform', transform: 'transform', opacity: 'opacity', backgroundColor: 'background-color', color: 'color', left: 'left', top: 'top', width: 'width', height: 'height' }
const uses = (v: any, value: AnimatedValue, depth = 0): AnimatedNode[] => {
  if (v instanceof AnimatedNode) return v.roots().has(value) ? [v] : []
  if (typeof v !== 'object' || v === null || depth > 2) return []
  return (Array.isArray(v) ? v : Object.values(v)).flatMap((x) => uses(x, value, depth + 1))
}
/** 颜色按预乘的通道比：CSS 过渡就是这样混的。 */
const numbers = (v: number | string): number[] => {
  const color = typeof v === 'string' && parseColor(v)
  return color ? [...color.slice(0, 3).map((x) => x * color[3]), color[3]] : [typeof v === 'number' ? v : parseFloat(v)]
}

/** 样式随值线性变化，过渡才和逐帧算的一样。 */
function linear(node: AnimatedNode, value: AnimatedValue, from: number, to: number): boolean {
  const at = (p: number) => numbers(node.evaluate((v) => (v === value ? from + (to - from) * p + v.offset : v.shown)))
  const [a, b] = [at(0), at(1)]
  if (a.length !== b.length) return false
  return [0.25, 0.5, 0.75].every((p) => at(p).every((x, i) => Math.abs(x - (a[i] + (b[i] - a[i]) * p)) <= Math.max(0.6 * +(a.length > 1), 1e-3 * Math.max(1, Math.abs(b[i] - a[i])))))
}

class Run {
  value: AnimatedValue
  spec: Spec
  step: (t: number) => Motion
  from: number
  began = now()
  finish: Finish
  mode: 'wait' | 'css' | 'frames' = 'wait'
  timer: any = null
  held: [Node, string][] = []
  seen = 0
  constructor(value: AnimatedValue, spec: Spec, finish: Finish) {
    this.value = value
    this.spec = spec
    this.finish = finish
    this.from = value.raw
    this.step = driver(spec, value.raw, spec.velocity ?? value.velocity)
  }
  now() {
    return this.step(now() - this.began).value
  }
  /** 这一刻每秒走多少，接着播的动画从这个速度开始。 */
  speed(): number {
    if (this.mode === 'wait') return 0
    if (this.spec.type !== 'timing') return this.value.velocity
    const { to, duration = 300, delay = 0, easing = 'easeInOut' } = this.spec
    const t = now() - this.began - Math.max(0, delay)
    if (!Number.isFinite(to) || !(t >= 0 && t < duration)) return 0
    const speed = ((to - this.from) * easeSlope(easing, t / duration) * 1000) / duration
    return Number.isFinite(speed) ? speed : 0
  }
  /** `at` 是该开始的时刻（组合动画里上一步结束的时刻），没有就从现在算。 */
  start(at: number | null) {
    const { duration = 300, delay = 0 } = this.spec
    if (at !== null) this.began = at
    if (this.spec.type === 'timing' && this.began + this.total() <= now()) {
      this.value.write(this.spec.to ?? this.from)
      this.end(true)
      return
    }
    const curve = this.spec.type === 'timing' && !this.spec.frameRate && duration >= 50 ? cssEasing(this.spec.easing ?? 'easeInOut') : null
    if (!curve || delay > 0 || this.value.listeners.size) {
      this.play()
      return
    }
    // 先让视图层画出起点，过渡才有得可走。
    whenPainted(() => {
      if (this.value.run !== this || this.mode !== 'wait') return
      const t = now()
      if (at === null) this.began = t
      // 开始得晚了就缩短过渡，准时结束；只剩小半时逐帧播。
      const left = this.began + duration - t
      if (left < Math.max(50, duration / 2) || !this.transition(curve, duration, left)) this.play()
    })
  }
  total() {
    const { duration = 300, delay = 0 } = this.spec
    return (duration > 0 ? duration : 0) + (delay > 0 ? delay : 0)
  }
  /** 逐帧播放。 */
  play() {
    this.mode = 'frames'
    frames.add(this)
    schedule()
  }
  transition(curve: string, duration: number, left: number): boolean {
    const { value } = this
    const { to = 0 } = this.spec
    const found: [Node, string][] = []
    for (const sink of value.sinks) {
      for (const node of users.get(sink) || []) {
        for (const key of Object.keys(node.sheet)) {
          const own = uses(node.sheet[key], value)
          if (!own.length) continue
          const group = GROUPS[key]
          if (!group || !own.every((v) => linear(v, value, this.from, to))) return false
          if (!found.some(([n, g]) => n === node && g === group)) found.push([node, group])
        }
      }
    }
    if (!found.length || found.length > 50) return false
    const pace = `${duration} ${curve}`
    let css = `${left}ms ${curve}`
    for (const [node, group] of found) {
      const other = transitions.get(node)?.get(group)
      if (other && other.pace === pace && Math.abs((other.run as Run).began - this.began) <= 8) css = other.css
      else if (other) {
        ;(other.run as Run).demote()
        return false
      }
      for (const run of frames) if (run.value !== value && [...run.value.sinks].some((s) => users.get(s)?.has(node)) && Object.keys(node.sheet).some((k) => GROUPS[k] === group && uses(node.sheet[k], run.value).length)) return false
    }
    for (const [node, group] of found) {
      if (!transitions.has(node)) transitions.set(node, new Map())
      transitions.get(node).set(group, { css, pace, run: this })
    }
    this.held = found
    this.mode = 'css'
    value.shown = to + value.offset
    for (const [node] of found) touchMoved(node)
    this.timer = setTimeout(() => {
      this.release()
      value.write(to)
      batch(() => this.end(true))
    }, left)
    return true
  }
  release() {
    clearTimeout(this.timer)
    for (const [node, group] of this.held.splice(0)) {
      const own = transitions.get(node)
      if (own?.get(group)?.run !== this) continue
      own.delete(group)
      if (!own.size) transitions.delete(node)
      if (liveNodes.has(node.id)) touchMoved(node)
    }
  }
  /** 改成逐帧（又有别的动画作用在同一个样式上）。 */
  demote() {
    if (this.mode === 'frames') return
    if (this.mode === 'css') {
      this.release()
      this.value.write(this.now())
    }
    this.play()
  }
  frame(t: number) {
    const { frameRate } = this.spec
    if (frameRate && t - this.seen < 1000 / frameRate - 4) return
    this.seen = t
    const { value, velocity, done } = this.step(t - this.began)
    this.value.velocity = velocity
    this.value.write(value)
    if (done) this.end(true)
  }
  end(finished: boolean) {
    if (this.value.run !== this) return
    if (this.mode === 'css' && !finished) {
      const at = this.now()
      this.release()
      this.value.write(at)
    }
    this.value.run = null
    frames.delete(this)
    this.value.velocity = 0
    if (finished) handOver(this.spec.type === 'timing' ? this.began + this.total() : now(), this.finish)
    else this.finish(false)
  }
}

/**
 * 没有样式和监听用着的无限循环停在两遍之间：组件卸载了没人会来停它。
 * 又用上时按停了多久接着播，错开的几个循环仍然错开。
 */
class Rest {
  values: AnimatedValue[]
  /** `false` 是被停下或换成别的动画。 */
  finish: Finish
  waking = false
  constructor(values: AnimatedValue[], finish: Finish) {
    this.values = values
    this.finish = finish
    for (const v of values) v.run = this
  }
  now() {
    return this.values[0].raw
  }
  /** 又用上了。等这次提交完再播。 */
  demote() {
    if (this.waking) return
    this.waking = true
    setTimeout(() => batch(() => this.close(true)), 0)
  }
  end(_finished: boolean) {
    this.close(false)
  }
  close(goOn: boolean) {
    if (!this.values.some((v) => v.run === this)) return
    for (const v of this.values) if (v.run === this) v.run = null
    this.finish(goOn)
  }
}

export function animate(value: AnimatedValue, spec: Spec, finish: Finish) {
  const at = due
  due = null
  // 打断正在播的：从它这一刻的速度接着走。
  if (value.run) {
    const speed = value.run instanceof Run ? value.run.speed() : 0
    value.run.end(false)
    value.velocity = speed
  }
  const run = new Run(value, spec, finish)
  value.run = run
  run.start(at)
}
const begin = (value: AnimatedValue, spec: Spec) => new Promise<{ finished: boolean }>((resolve) => animate(value, spec, (finished) => resolve({ finished })))

// 组合 ----------------------------------------------------------------------

export interface Composite { start(callback?: (result: { finished: boolean }) => void): Promise<{ finished: boolean }>; stop(): void; reset(): void }
interface Part { play(done: Finish): void; halt(): void; values: AnimatedValue[] }
const parts = new WeakMap<object, Part>()

function composite(part: Part): Composite {
  let running: ((finished: boolean) => void) | null = null
  const origin = new Map<AnimatedValue, number>()
  const out: Composite = {
    start(callback) {
      // 重新开始自己：和被别的动画打断一样，速度留着。
      const speeds = running ? part.values.map((v) => (v.run instanceof Run ? v.run.speed() : 0)) : []
      out.stop()
      speeds.forEach((speed, i) => { part.values[i].velocity = speed })
      for (const v of part.values) if (!origin.has(v)) origin.set(v, v.raw)
      return new Promise((resolve) => {
        running = (finished) => {
          running = null
          due = null
          callback?.({ finished })
          resolve({ finished })
        }
        due = null
        part.play((finished) => running?.(finished))
        due = null
        if (speeds.length) for (const v of part.values) if (!v.run) v.velocity = 0
      })
    },
    stop() {
      const end = running
      if (!end) return
      part.halt()
      if (running === end) end(false)
    },
    reset() {
      out.stop()
      for (const [v, raw] of origin) v.set(raw)
    },
  }
  parts.set(out, part)
  return out
}
const partOf = (c: any): Part => {
  const part = parts.get(c)
  if (!part) throw new TypeError('这里要一个动画')
  return part
}
const list = (items: any): Part[] => (Array.isArray(items) ? items : []).filter((c) => parts.has(c)).map(partOf)

function drive(value: AnimatedValue, spec: Spec): Part {
  if (!(value instanceof AnimatedValue)) throw new TypeError('这里要一个 AnimatedValue')
  return { values: [value], play: (done) => animate(value, spec, done), halt: () => value.run?.end(false) }
}
function wait(ms: number): Part {
  let timer: any
  return {
    values: [],
    play(done) {
      const at = due
      due = null
      const end = (at ?? now()) + (ms > 0 ? ms : 0)
      if (at !== null && end <= now()) handOver(end, done)
      // 再长的时间 `setTimeout` 装不下，会立刻触发。
      else if (end - now() < 2 ** 31) timer = setTimeout(() => batch(() => handOver(end, done)), end - now())
    },
    halt: () => clearTimeout(timer),
  }
}
function sequence(items: Part[]): Part {
  let at = -1
  return {
    values: items.flatMap((p) => p.values),
    play(done) {
      const next = (i: number) => {
        at = i
        if (i >= items.length) {
          at = -1
          done(true)
          return
        }
        items[i].play((finished) => {
          if (at !== i) return
          if (finished) next(i + 1)
          else {
            at = -1
            done(false)
          }
        })
      }
      next(0)
    },
    halt() {
      const i = at
      at = -1
      items[i]?.halt()
    },
  }
}
function parallel(items: Part[], stopTogether: boolean): Part {
  let left = new Set<Part>()
  return {
    values: items.flatMap((p) => p.values),
    play(done) {
      if (!items.length) {
        done(true)
        return
      }
      const mine = (left = new Set(items))
      const at = due
      let last = at ?? 0
      let ok = true
      for (const item of items) {
        due = at
        item.play((finished) => {
          if (!mine.delete(item)) return
          last = Math.max(last, due ?? now())
          if (!finished) {
            ok = false
            if (stopTogether) {
              const rest = [...mine]
              mine.clear()
              for (const other of rest) other.halt()
            }
          }
          if (!mine.size && left === mine) {
            left = new Set()
            due = last
            done(ok)
          }
        })
      }
    },
    halt() {
      const rest = [...left]
      left.clear()
      for (const item of rest) item.halt()
    },
  }
}
function loop(item: Part, iterations: number, reset: boolean): Part {
  let on = 0
  let rest: Rest | null = null
  return {
    values: item.values,
    play(done) {
      const mine = ++on
      const origin = item.values.map((v) => v.raw)
      const next = (n: number) => {
        if (iterations >= 0 && n >= iterations) {
          done(true)
          return
        }
        const at = due
        due = null
        if (reset && n) item.values.forEach((v, i) => v.set(origin[i]))
        const began = at ?? now()
        due = at
        item.play((finished) => {
          if (on !== mine) return
          if (!finished) {
            done(false)
            return
          }
          const end = due ?? now()
          const span = end - began
          if (iterations < 0 && item.values.every((v) => !v.run && !v.sinks.size && !v.listeners.size)) {
            rest = new Rest(item.values, (goOn) => {
              if (on !== mine) return
              if (!goOn) return done(false)
              due = now() - ((now() - end) % Math.max(1, span))
              next(n + 1)
              due = null
            })
            due = null
          }
          // 不花时间的动画无限循环时，让出线程。
          else if (span < 1) setTimeout(() => on === mine && next(n + 1), 16)
          else {
            // 停顿了好几遍的时间：整遍跳过，不一遍一遍补。
            const missed = Math.min(Math.floor((now() - end) / span), iterations < 0 ? Infinity : iterations - n - 1)
            due = end + missed * span
            next(n + 1 + missed)
          }
        })
      }
      next(0)
    },
    halt() {
      on++
      rest?.end(false)
      item.halt()
    },
  }
}

// 关键帧 --------------------------------------------------------------------

interface Frame { offset: number; value: number; easing?: EasingValue }

export function resolveFrames(list: any[]): Frame[] {
  const given = list.map((k) => (typeof k === 'object' && k !== null ? k : { value: k }))
  const offsets: (number | null)[] = given.map((k) => (Number.isFinite(k.offset) ? Math.min(1, Math.max(0, k.offset)) : null))
  const n = offsets.length
  if (n === 1) offsets[0] ??= 1
  else if (n) {
    offsets[0] ??= 0
    offsets[n - 1] ??= 1
  }
  for (let i = 0; i < n; i++) {
    if (offsets[i] !== null) continue
    let end = i
    while (offsets[end] === null) end++
    const [a, b] = [offsets[i - 1], offsets[end]]
    for (let k = i; k < end; k++) offsets[k] = a + ((b - a) * (k - i + 1)) / (end - i + 1)
  }
  let last = 0
  return given.map((k, i) => ({ offset: (last = Math.max(last, offsets[i])), value: parseFloat(k.value) || 0, easing: k.easing }))
}

const backwards = (direction: string | undefined, index: number) => (direction === 'reverse' ? true : direction === 'alternate' ? index % 2 === 1 : direction === 'alternate-reverse' ? index % 2 === 0 : false)
const countOf = (iterations: any) => (iterations === 'infinite' || iterations === Infinity ? -1 : iterations === undefined || iterations === null ? 1 : Math.max(0, Math.floor(iterations)))

function framesPart(value: AnimatedValue, config: any): Part {
  const list = resolveFrames(config.keyframes)
  const { duration = 300, delay = 0, easing = 'ease', direction, frameRate } = config
  const run = (to: number, ms: number, e: EasingValue) => drive(value, { type: 'timing', to, duration: ms, easing: e, frameRate })
  const pass = (back: boolean): Part => {
    const items: Frame[] = back
      ? list.map((_, i) => list.length - 1 - i).map((i) => ({ offset: 1 - list[i].offset, value: list[i].value, easing: i ? reversed(list[i - 1].easing ?? easing) : easing }))
      : list
    if (!items.length) return sequence([])
    const steps = [run(items[0].value, items[0].offset * duration, easing)]
    for (let i = 0; i + 1 < items.length; i++) steps.push(run(items[i + 1].value, (items[i + 1].offset - items[i].offset) * duration, items[i].easing ?? easing))
    const last = items[items.length - 1].offset
    if (last < 1) steps.push(wait((1 - last) * duration))
    return sequence(steps)
  }
  const n = countOf(config.iterations)
  const alternates = direction === 'alternate' || direction === 'alternate-reverse'
  let body: Part
  if (n === 0) body = sequence([])
  else if (n === 1) body = pass(backwards(direction, 0))
  else if (!alternates) body = loop(pass(backwards(direction, 0)), n, false)
  else {
    const pair = () => sequence([pass(backwards(direction, 0)), pass(backwards(direction, 1))])
    body = n < 0 ? loop(pair(), -1, false) : n % 2 ? sequence([loop(pair(), n >> 1, false), pass(backwards(direction, 0))]) : loop(pair(), n >> 1, false)
  }
  if (!(delay > 0)) return body
  const back = backwards(direction, 0)
  const first = back ? list[list.length - 1] : list[0]
  const holds = first && (back ? first.offset === 1 : first.offset === 0)
  return sequence([...(holds ? [run(first.value, 0, 'linear')] : []), wait(delay), body])
}

/** 关键帧的起点和终点。 */
function ends(list: any[], config: any): [number, number] {
  const items = resolveFrames(list)
  const [first, last] = [items[0]?.value ?? 0, items[items.length - 1]?.value ?? 0]
  const at = (back: boolean, end: boolean) => (back !== end ? last : first)
  const n = countOf(config.iterations)
  const start = at(backwards(config.direction, 0), false)
  return [start, n === 0 ? start : at(backwards(config.direction, n < 0 ? 0 : n - 1), true)]
}

const operand = (v: any): Operand => (typeof v === 'number' || v instanceof AnimatedNode ? v : Number(v) || 0)
const math = (op: string) => (a: any, b: any) => new MathNode(op, operand(a), operand(b))
const sample = (spec: Spec, from = 0, fps = 60) => {
  const step = driver(spec, from, spec.velocity ?? 0)
  const out: number[] = []
  for (let i = 0; i < 3600; i++) {
    const { value, done } = step((i * 1000) / fps)
    out.push(value)
    if (done) break
  }
  return out
}

export const Animated = {
  timing: (value: AnimatedValue, { toValue, ...rest }: any = {}) => composite(drive(value, { ...rest, type: 'timing', to: toValue })),
  spring: (value: AnimatedValue, { toValue, ...rest }: any = {}) => composite(drive(value, { ...rest, type: 'spring', to: toValue })),
  decay: (value: AnimatedValue, config: any = {}) => composite(drive(value, { ...config, type: 'decay' })),
  sequence: (items: any) => composite(sequence(list(items))),
  parallel: (items: any, options?: any) => composite(parallel(list(items), options?.stopTogether ?? true)),
  delay: (ms: number) => composite(wait(ms)),
  stagger(ms: number, items: any, options?: any) {
    const all = list(items)
    const n = all.length
    const from = options?.from ?? 'first'
    const at = (i: number) => (from === 'first' ? i : from === 'last' ? n - 1 - i : from === 'center' ? Math.floor(Math.abs(i - (n - 1) / 2)) : Math.abs(i - Math.min(n - 1, Number(from) || 0)))
    return composite(parallel(all.map((item, i) => sequence([wait(ms * at(i)), item])), true))
  },
  loop: (animation: any, options?: any) => composite(loop(partOf(animation), options?.iterations ?? -1, options?.resetBeforeIteration ?? true)),
  keyframes: (value: AnimatedValue, config: any) => composite(framesPart(value, config)),
  add: math('add'), subtract: math('sub'), multiply: math('mul'), divide: math('div'), modulo: math('mod'),
  diffClamp: (value: AnimatedNode, min: any, max: any, options?: any) => value.diffClamp(min, max, options),
  sampleSpring: (config: any = {}, fps?: number) => sample({ ...config, type: 'spring', to: config.toValue }, config.from, fps),
  sampleDecay: (config: any = {}, fps?: number) => sample({ ...config, type: 'decay' }, config.from, fps),
}

export const createAnimatedValue = (value = 0) => new AnimatedValue(value)

// 动作 ----------------------------------------------------------------------

const CHANNELS = ['opacity', 'translateX', 'translateY', 'rotate', 'rotateX', 'rotateY', 'scale', 'scaleX', 'scaleY']
const identity = (channel: string) => (channel === 'opacity' || channel.startsWith('scale') ? 1 : 0)

/** `keyframes` 的两种写法都变成按通道分的。 */
function tracksOf(spec: any): Record<string, any[]> {
  if (!Array.isArray(spec.keyframes)) return spec.keyframes || {}
  const out: Record<string, any[]> = {}
  const shared = resolveFrames(spec.keyframes.map((k: any) => ({ offset: k.offset, value: 0 })))
  spec.keyframes.forEach((frame: any, i: number) => {
    for (const channel of CHANNELS) if (frame[channel] !== undefined) (out[channel] ||= []).push({ offset: shared[i].offset, value: frame[channel], easing: frame.easing })
  })
  return out
}
const specOf = (motion: any, options?: any): any => {
  const base = typeof motion === 'string' ? (motions as any)[motion] : motion
  if (!base) throw new TypeError(`没有动作 ${motion}`)
  return options ? { ...base, ...options } : base
}

export function createMotion(options: any = {}) {
  const enter = options.enter === undefined ? null : specOf(options.enter, options)
  const starts: Record<string, number> = {}
  if (enter) for (const [channel, list] of Object.entries(tracksOf(enter))) starts[channel] = ends(list, enter)[0]
  const motion: any = {}
  for (const channel of CHANNELS) motion[channel] = new AnimatedValue(starts[channel] ?? options.initial?.[channel] ?? identity(channel))
  const transform = [...CHANNELS.slice(1, 6).map((channel) => ({ [channel]: motion[channel] })), { scaleX: motion.scale.mul(motion.scaleX) }, { scaleY: motion.scale.mul(motion.scaleY) }]
  Object.assign(motion, {
    transform,
    style: { opacity: motion.opacity, transform },
    animation(value: any, config?: any) {
      const spec = specOf(value, config)
      const { spring } = spec
      const reduced = untracked(reduceMotion) && !spec.ignoreReduceMotion
      const items = Object.entries(tracksOf(spec)).filter(([channel, list]) => CHANNELS.includes(channel) && list.length).map(([channel, list]) => {
        const node: AnimatedValue = motion[channel]
        if (reduced) return drive(node, { type: 'timing', to: ends(list, spec)[1], duration: 0 })
        if (spring) return drive(node, { ...spring, type: 'spring', to: ends(list, { ...spec, iterations: 1 })[1] })
        return framesPart(node, { ...spec, keyframes: list })
      })
      const all = parallel(items, true)
      return composite(spring && !reduced && spec.delay > 0 ? sequence([wait(spec.delay), all]) : all)
    },
    play(value: any, config?: any) {
      try {
        return motion.animation(value, config).start()
      } catch (error) {
        return Promise.reject(error)
      }
    },
    stop() {
      for (const channel of CHANNELS) motion[channel].stop()
    },
    reset() {
      for (const channel of CHANNELS) motion[channel].set(identity(channel))
    },
  })
  if (enter) motion.play(options.enter, options)
  return motion
}
export { motions }

// 布局动画 ------------------------------------------------------------------

const TYPES = ['easeInEaseOut', 'spring', 'linear', 'easeIn', 'easeOut', 'keyboard', 'bezier']
const LAYOUT_CSS: Record<string, string> = { easeInEaseOut: 'ease-in-out', linear: 'linear', easeIn: 'ease-in', easeOut: 'ease-out', spring: 'cubic-bezier(.22,1.2,.36,1)', keyboard: 'cubic-bezier(.2,.8,.2,1)' }
const layoutConfig = (duration: number, type = 'easeInEaseOut', property = 'opacity') => ({ duration, create: { type, property }, update: { type }, delete: { type, property } })

/** 微信的布局在视图层，位置变化不能插值：新出现的节点播放进入动画，其余直接到位。 */
export const LayoutAnimation = {
  Types: Object.fromEntries(TYPES.map((x) => [x, x])),
  Properties: { opacity: 'opacity', scaleXY: 'scaleXY' },
  Presets: {
    easeInEaseOut: layoutConfig(300),
    linear: layoutConfig(500, 'linear'),
    spring: { duration: 700, create: { type: 'linear', property: 'opacity' }, update: { type: 'spring', springDamping: 0.4 }, delete: { type: 'linear', property: 'opacity' } },
  } as Record<string, any>,
  create: layoutConfig,
  configureNext(config: any, onEnd?: () => void) {
    const phase = config?.create
    const duration = phase?.duration ?? config?.duration ?? 300
    if (phase && !untracked(reduceMotion)) {
      const curve = phase.bezier ? bezierCss(phase.bezier) : LAYOUT_CSS[phase.type] || 'ease-in-out'
      setEntering(`;animation:${phase.property === 'scaleXY' || phase.property === 'scale' ? 'nsh-grow' : 'nsh-appear'} ${duration}ms ${curve} ${phase.delay || 0}ms backwards`)
      const clear = () => {
        setEntering('')
        afterCommit.splice(afterCommit.indexOf(clear), 1)
      }
      afterCommit.push(clear)
    }
    if (typeof onEnd === 'function') setTimeout(() => batch(onEnd), config?.duration ?? 300)
  },
} as any
for (const name of ['easeInEaseOut', 'linear', 'spring']) LayoutAnimation[name] = (onEnd?: () => void) => LayoutAnimation.configureNext(LayoutAnimation.Presets[name], onEnd)
