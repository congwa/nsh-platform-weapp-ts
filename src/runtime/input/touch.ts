// 触摸 → 按下、长按、拖动、双指和原始触摸。
// 点击用微信的 `tap`：滚动和拖动由微信判断，不会误报。

import { batch } from '../core/reactive.ts'
import { chainOf, contains, elementOf, emit, listens, type Node } from '../core/node.ts'
import { grip, live, setStates, touch, tracksPress, env } from '../core/tree.ts'
import { STATE } from '../style/tailwind.ts'
import { AnimatedValue } from '../motion/animated.ts'
import { leftOf, letGo, pinched, zoomable } from './scroll.ts'
import { measureAll } from '../services/measure.ts'
import { dispatchTouch, grabs, hearsTouches, setBlock, setEndPresses, type Phase, type Point, holds } from './responder.ts'

/** 按住这么久弹出菜单（`__hold`，不影响里面能点的）。 */
const HOLD_MS = 400
const TAPS = ['onPress', 'onPressDown', 'onPressUp']
const SLOP = 10
const PAN_SLOP = 6
const VELOCITY_MS = 100
const DOUBLE_MS = 300
/** 等位置量好最多这么久。 */
const MEASURE_MS = 60

/** 听移动、但不拦滚动的节点：页面替它们收集移动。 */
export const movers = new Set<Node>()

const pansOf = (node: Node) => !!node.props.pan || listens(node, 'onPanStart', 'onPanEnd')
const pinches = (node: Node) => zoomable(node) || !!node.props.pinch || listens(node, 'onPinchStart', 'onPinchEnd', 'onPinch')
const rotates = (node: Node) => !!node.props.rotation || listens(node, 'onRotationStart', 'onRotationEnd')
/** 只绑了一个轴的拖动，另一个轴留给外面滚。 */
function axisOf(node: Node): 'x' | 'y' | null {
  const { pan } = node.props
  if (!pan || !pan.x === !pan.y) return null
  return pan.x ? 'x' : 'y'
}

/** 触摸移动要不要送到逻辑层：0 不要，1 要，2 要并拦下滚动。 */
export function gestureOf(node: Node): number {
  if (node.props.panActivation || zoomable(node)) return 1
  const pan = pansOf(node)
  if (pan && !axisOf(node)) return 2
  if (pinches(node) || rotates(node) || grabs(node)) return 2
  return pan || hearsTouches(node) ? 1 : 0
}

/** 谁接这次按下：最里面能点的节点；它只听长按时，点击归外面能点的。 */
export function pickPress(chain: Node[]): { press: Node | null; long: Node | null } {
  let long: Node | null = null
  for (const node of chain) {
    if (node.props.disabled || !listens(node, ...TAPS, 'onLongPress')) continue
    const taps = listens(node, ...TAPS)
    if (!long) {
      if (taps) return { press: node, long: node.hears('onLongPress') ? node : null }
      long = node
    } else if (taps) return { press: node, long }
  }
  return { press: null, long }
}

/** `panActivation` 是否已满足：true 开始，false 放弃，undefined 还不确定。 */
export function decide(a: any, dx: number, dy: number): boolean | undefined {
  const past = (limit: any, d: number) => limit != null && Math.abs(d) > limit
  if (past(a.failOffsetX, dx) || past(a.failOffsetY, dy)) return false
  const way = a.edge ? ({ left: 'right', right: 'left', top: 'down', bottom: 'up' } as any)[a.edge] : a.direction
  if (way) {
    const horizontal = way === 'left' || way === 'right'
    const along = (way === 'right' || way === 'down' ? 1 : -1) * (horizontal ? dx : dy)
    const across = Math.abs(horizontal ? dy : dx)
    const limit = (horizontal ? a.activeOffsetX : a.activeOffsetY) ?? 10
    if (along > limit && along >= across) return true
    return -along > limit || ((horizontal ? a.failOffsetY : a.failOffsetX) == null && across > limit && across > along) ? false : undefined
  }
  const active = a.activeOffsetX == null && a.activeOffsetY == null ? Math.hypot(dx, dy) > 10 : past(a.activeOffsetX, dx) || past(a.activeOffsetY, dy)
  return active ? true : undefined
}

export function startsAt(a: any, x: number, y: number, width: number, height: number): boolean {
  switch (a?.edge) {
    case 'left': return x <= 20
    case 'right': return x >= width - 20
    case 'top': return y <= 20
    case 'bottom': return y >= height - 20
    default: return true
  }
}

interface Finger {
  id: number; x: number; y: number; startX: number; startY: number; pressure: number
  chain: Node[]; press: Node | null; long: Node | null; clicks: number
  pan: Node | null; panScrolls: Node[]; gate: Node | null; gateScrolls: Node[]; gateState: number; pinch: Node | null
  path: Node[]; states: Node[]; samples: [number, number, number][]
  mode: 'pan' | null; pressed: boolean; longFired: boolean; cancelled: boolean; taken: boolean; timer: any; hold: any; locked: Node[]; from: { x?: number; y?: number }; letGo: () => void
}
interface Pair { node: Node; distance: number; angle: number; scale: number; rotation: number; fromScale: number; fromAngle: number; samples: [number, number, number][] }

const fingers = new Map<number, Finger>()
let pair: Pair | null = null
let last: Finger | null = null
/** 抬手后多久以内的 tap 算是这根手指的。读屏软件的点击没有按下和抬手。 */
const TAP_MS = 500
let liftedAt = 0
let lastTap: { node: Node; x: number; y: number; t: number; clicks: number } | null = null
/** 冒泡会让外层组件再报一次同一个事件。 */
let seen: Record<string, string> = {}
const now = () => Date.now()

/** 按下时最先问一声：浮层外的按下、收起键盘。 */
export const pressHooks: ((chain: Node[], x: number, y: number) => void)[] = []

function again(kind: string, e: any) {
  const t = e.changedTouches?.[0] || e.detail || {}
  const key = `${e.timeStamp}/${t.identifier}/${t.clientX ?? t.x}/${t.clientY ?? t.y}`
  if (seen[kind] === key) return true
  seen[kind] = key
  return false
}

const pressable = (node: Node) => node.sheet.pointerEvents !== 'none' && node.sheet.pointerEvents !== 'box-none'
function chainAt(id: number): Node[] {
  const node = live.get(id)
  if (!node) return []
  let chain = chainOf(node)
  const only = chain.map((n) => n.sheet.pointerEvents).lastIndexOf('box-only')
  if (only > 0) chain = chain.slice(only)
  return chain.filter((n, i) => i > 0 || pressable(n))
}

const MODIFIERS = { control: false, alt: false, shift: false, platform: false, altGraph: false }
const pressEvent = (node: Node, f: { x: number; y: number; clicks: number }) => ({
  position: { x: f.x - (node.rect?.left || 0), y: f.y - (node.rect?.top || 0) },
  pagePosition: { x: f.x, y: f.y },
  modifiers: MODIFIERS,
  clickCount: f.clicks || 1,
})

// 触摸和点击的事件里有位置：先量好再按顺序发。
let waiting: Promise<void> | null = null
const queue: (() => void)[] = []
function ordered(run: () => void) {
  if (waiting) queue.push(run)
  else run()
}
function measureFirst(nodes: Node[]) {
  if (!nodes.length) return
  const mine = Promise.race([measureAll(nodes), new Promise<void>((done) => setTimeout(done, MEASURE_MS))])
  waiting = mine
  void mine.then(() => {
    if (waiting !== mine) return
    waiting = null
    while (queue.length && !waiting) queue.shift()()
  })
}

function report(phase: Phase, changed: Finger, activated?: Node | null) {
  if (!changed.path.length) return
  const points: Point[] = [...fingers.values()].filter((f) => f.path.length).map((f) => ({ id: f.id, path: f.path, pageX: f.x, pageY: f.y, pressure: f.pressure, changed: f === changed }))
  const time = now()
  ordered(() => dispatchTouch(phase, points, time, activated))
}

export const touches = {
  start(id: number, e: any) {
    if (again('start', e)) return
    const chain = chainAt(id)
    this.dropLost(e)
    batch(() => {
      for (const t of e.changedTouches) down(chain, t, grip(live.get(id)))
    })
  },
  /**
   * 手指按着的节点被移走时（虚拟列表滚动会回收行），微信不再送来它的 `touchend`。
   * 下一次按下时，把已经不在屏幕上的手指当作取消。
   */
  dropLost(e: any) {
    const starting = new Set(e.changedTouches.map((t: any) => t.identifier))
    const here = new Set((e.touches || []).map((t: any) => t.identifier))
    for (const f of [...fingers.values()]) if (starting.has(f.id) || (e.touches && !here.has(f.id))) lift(f, true)
  },
  move(e: any) {
    if (again('move', e)) return
    batch(() => {
      for (const t of e.changedTouches) {
        const f = fingers.get(t.identifier)
        if (f) moved(f, t)
      }
    })
  },
  end(e: any, cancelled: boolean) {
    if (again('end', e)) return
    batch(() => {
      for (const t of e.changedTouches) {
        const f = fingers.get(t.identifier)
        if (!f) continue
        if (!cancelled) {
          f.x = t.clientX
          f.y = t.clientY
        }
        lift(f, cancelled)
      }
    })
  },
  tap(id: number, e: any) {
    if (again('tap', e)) return
    const f = now() - liftedAt < TAP_MS ? last : null
    last = null
    // 长按、拖动、手势被外面拿走之后的 tap 不算点击。
    if (f && (f.longFired || f.mode || f.cancelled || f.taken)) return
    const chain = f?.chain.length ? f.chain : chainAt(id)
    if (!chain.length) return
    batch(() => {
      elementOf(chain[0]).tapped?.(chain[0])
      const press = f ? f.press : pickPress(chain).press
      if (!press || !press.mounted || press.props.disabled) return
      const at = f ? { x: f.x, y: f.y, clicks: f.clicks } : { x: e.detail?.x || 0, y: e.detail?.y || 0, clicks: 1 }
      lastTap = { node: press, x: at.x, y: at.y, t: now(), clicks: at.clicks }
      // 一般在抬手之前就量好了：直接发，微信有些接口只能在点击事件里调用。
      ordered(() => batch(() => press.mounted && !f?.taken && emit(press, 'onPress', pressEvent(press, at))))
    })
  },
}

function down(chain: Node[], t: any, letGo: () => void) {
  const [x, y] = [t.clientX, t.clientY]
  const time = now()
  for (const hook of pressHooks) hook(chain, x, y)
  const admits = (n: Node) => !n.props.disabled && startsAt(n.props.panActivation, x, y, env.width, env.height)
  const pan = chain.find((n) => pansOf(n) && admits(n)) || null
  const gate = chain.find((n) => n.props.panActivation && admits(n)) || null
  const inside = (host: Node | null) => (host ? chain.slice(0, chain.indexOf(host)).filter((n) => n.tag === 'scroll') : [])
  // 输入框外面的节点听不到点在它上面的。
  const { press, long } = pickPress(chain[0]?.tag === 'input' ? [chain[0]] : chain)
  const twice = lastTap && press && lastTap.node === press && time - lastTap.t < DOUBLE_MS && Math.hypot(x - lastTap.x, y - lastTap.y) < 24
  const f: Finger = {
    id: t.identifier, x, y, startX: x, startY: y, pressure: t.force ?? 1,
    chain, press, long, clicks: twice ? lastTap.clicks + 1 : 1,
    pan, panScrolls: inside(pan), gate, gateScrolls: inside(gate), gateState: 0,
    pinch: chain.find((n) => pinches(n) || rotates(n)) || null,
    path: chain.filter(hearsTouches),
    states: chain.filter((n) => !n.props.disabled && tracksPress(n)),
    samples: [[time, x, y]], mode: null, pressed: false, longFired: false, cancelled: false, taken: false, timer: null, hold: null, locked: [], from: {}, letGo,
  }
  // 按在能点的节点上时，外面的不变成按下的样子。
  if (press) f.states = f.states.filter((n) => contains(press, n) || !listens(n, ...TAPS))
  fingers.set(f.id, f)
  measureFirst([...f.path, ...(press ? [press] : []), ...(long ? [long] : [])])
  report('start', f)
  if (fingers.size === 2 && beginPair()) return
  for (const n of f.states) setStates(n, STATE.pressed, true)
  waitHold(f)
  if (press || long) {
    f.pressed = true
    if (press) emit(press, 'onPressDown', pressEvent(press, f))
  }
  if (long) {
    f.timer = setTimeout(() => {
      if (!f.pressed) return
      f.longFired = true
      batch(() => emit(long, 'onLongPress', pressEvent(long, f)))
    }, long.props.delayLongPress ?? 500)
  }
}

/** 等着按住的。 */
function waitHold(f: Finger) {
  const node = f.chain.find((n) => n.hears('__hold') && !n.props.disabled)
  if (!node) return
  f.hold = setTimeout(() => {
    f.hold = null
    batch(() => {
      f.longFired = true
      release(f)
      emit(node, '__hold', { x: f.startX, y: f.startY })
    })
  }, HOLD_MS)
}

/** 按下结束：状态复原，发 `onPressUp`。点击另由 `tap` 发。 */
function release(f: Finger) {
  for (const n of f.states) if (!holds(n)) setStates(n, STATE.pressed, false)
  f.states = []
  if (!f.pressed) return
  f.pressed = false
  clearTimeout(f.timer)
  if (f.press) emit(f.press, 'onPressUp', pressEvent(f.press, f))
}

function moved(f: Finger, t: any) {
  const time = now()
  f.x = t.clientX
  f.y = t.clientY
  f.pressure = t.force ?? 1
  f.samples.push([time, f.x, f.y])
  while (f.samples.length > 2 && time - f.samples[0][0] > VELOCITY_MS * 2) f.samples.shift()
  const [dx, dy] = [f.x - f.startX, f.y - f.startY]
  let activated: Node | null = null
  if (f.gate && !f.gateState) {
    const decision = decide(f.gate.props.panActivation, dx, dy)
    if (decision === false || (decision && scrollTakes(f.gateScrolls, dx, dy))) f.gateState = 2
    else if (decision) {
      f.gateState = 1
      activated = f.gate
      release(f)
      lock(f, f.gate)
    }
  }
  report('move', f, activated)
  if (pair) {
    movePair()
    return
  }
  if (Math.hypot(dx, dy) > SLOP) {
    clearTimeout(f.hold)
    release(f)
  }
  if (!f.mode && f.pan && Math.hypot(dx, dy) > PAN_SLOP) {
    const activation = f.pan.props.panActivation
    const axis = axisOf(f.pan)
    let decision = activation ? decide(activation, dx, dy) : axis ? (axis === 'x' ? Math.abs(dx) > Math.abs(dy) : Math.abs(dy) > Math.abs(dx)) : true
    if (decision && scrollTakes(f.panScrolls, dx, dy)) decision = false
    if (decision === false) f.pan = null
    else if (decision) {
      f.mode = 'pan'
      release(f)
      lock(f, f.pan)
      beginPan(f)
    }
  }
  if (f.mode === 'pan') movePan(f, dx, dy)
}

function lift(f: Finger, cancelled: boolean) {
  f.samples.push([now(), f.x, f.y])
  f.pressure = 0
  report(cancelled ? 'cancel' : 'end', f)
  fingers.delete(f.id)
  f.letGo()
  clearTimeout(f.hold)
  release(f)
  unlock(f)
  f.cancelled = cancelled
  if (pair) endPair()
  else if (f.mode === 'pan') endPan(f, cancelled)
  last = f
  liftedAt = now()
}

// 拖动 ----------------------------------------------------------------------

const animated = (v: any): AnimatedValue | null => (v instanceof AnimatedValue ? v : null)

function beginPan(f: Finger) {
  const { x, y } = f.pan.props.pan || {}
  for (const [axis, value] of [['x', animated(x)], ['y', animated(y)]] as const) {
    if (!value) continue
    value.stop()
    f.from[axis] = value.raw
  }
  emit(f.pan, 'onPanStart', panEvent(f, 0, 0, false))
}
function movePan(f: Finger, dx: number, dy: number) {
  const { x, y } = f.pan.props.pan || {}
  if (animated(x) && f.from.x !== undefined) x.set(f.from.x + dx)
  if (animated(y) && f.from.y !== undefined) y.set(f.from.y + dy)
}
const endPan = (f: Finger, cancelled: boolean) => emit(f.pan, 'onPanEnd', panEvent(f, f.x - f.startX, f.y - f.startY, cancelled))
function panEvent(f: Finger, dx: number, dy: number, cancelled: boolean) {
  const { x, y } = f.pan.props.pan || {}
  const value: any = {}
  if (animated(x)) value.x = x.raw + x.offset
  if (animated(y)) value.y = y.raw + y.offset
  const [vx, vy] = cancelled ? [0, 0] : velocity(f.samples)
  return { cancelled, origin: { x: f.startX, y: f.startY }, translation: { x: dx, y: dy }, velocity: { x: vx, y: vy }, ...(x || y ? { value } : {}) }
}
/** 最近 100 毫秒的平均速度，每秒。 */
function velocity(samples: [number, number, number][]): [number, number] {
  const end = samples[samples.length - 1]
  let first = end
  for (let i = samples.length - 2; i >= 0 && end[0] - samples[i][0] <= VELOCITY_MS; i--) first = samples[i]
  const dt = end[0] - first[0]
  return dt < 1 ? [0, 0] : [((end[1] - first[1]) / dt) * 1000, ((end[2] - first[2]) / dt) * 1000]
}

/** 手势开始后，外面的滚动区停下，手指抬起再放开。 */
function lock(f: { locked: Node[] }, host: Node) {
  for (const n of chainOf(host)) {
    if (n.tag !== 'scroll' || !n.own || n.own.locked) continue
    n.own.locked = true
    letGo(n)
    f.locked.push(n)
    touch(n)
  }
}
function unlock(f: { locked: Node[] }) {
  for (const n of f.locked.splice(0)) {
    n.own.locked = false
    if (n.mounted) touch(n)
  }
}
const held = { locked: [] as Node[] }
setBlock((node, on) => {
  unlock(held)
  if (node && on) lock(held, node)
})

setEndPresses((node) => {
  for (const f of new Set(last ? [...fingers.values(), last] : fingers.values())) {
    if (f.long && contains(node, f.long)) clearTimeout(f.timer)
    if (!f.press || !contains(node, f.press)) continue
    f.taken = true
    release(f)
  }
})

/** 手势里面的滚动区还能往这个方向滚，就让它滚。 */
function scrollTakes(scrolls: Node[], dx: number, dy: number) {
  return scrolls.some((n) => {
    if (n.props.scrollable === false || !n.own?.content || !n.rect) return false
    const horizontal = !!n.props.horizontal
    const [d, other] = horizontal ? [dx, dy] : [dy, dx]
    if (Math.abs(d) <= Math.abs(other)) return false
    const at = horizontal ? leftOf(n) : n.own.offset.y
    const room = horizontal ? n.own.content.width - n.rect.width : n.own.content.height - n.rect.height
    return d < 0 ? at < room - 0.5 : at > 0.5
  })
}

// 双指 ----------------------------------------------------------------------

const ends = () => [...fingers.values()]
function beginPair(): boolean {
  const [a, b] = ends()
  const node = a.pinch || b.pinch
  if (!node) return false
  for (const f of [a, b]) release(f)
  const scale = animated(node.props.pinch?.scale)
  const angle = animated(node.props.rotation?.angle)
  scale?.stop()
  angle?.stop()
  pair = { node, distance: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x), scale: 1, rotation: 0, fromScale: scale ? scale.raw : 1, fromAngle: angle ? angle.raw : 0, samples: [[now(), 1, 0]] }
  if (zoomable(node)) pinched(node, 'start', 1, { x: 0, y: 0 })
  else lock(a, node)
  emit(node, 'onPinchStart', { scale: 1, velocity: 0 })
  emit(node, 'onRotationStart', { rotation: 0, velocity: 0 })
  return true
}
function movePair() {
  const [a, b] = ends()
  if (!a || !b) return
  const { node } = pair
  const before = pair.scale
  pair.scale = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pair.distance)
  // 单位是度；跨过 ±180° 时接着转。
  const turn = Math.atan2(b.y - a.y, b.x - a.x) - pair.angle - (pair.rotation * Math.PI) / 180
  pair.rotation += (Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI
  pair.samples.push([now(), pair.scale, pair.rotation])
  if (pair.samples.length > 20) pair.samples.shift()
  if (zoomable(node)) pinched(node, 'move', pair.scale, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  animated(node.props.pinch?.scale)?.set(pair.fromScale * pair.scale)
  animated(node.props.rotation?.angle)?.set(pair.fromAngle + pair.rotation)
  if (node.hears('onPinch')) {
    const page = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    emit(node, 'onPinch', { position: { x: page.x - (node.rect?.left || 0), y: page.y - (node.rect?.top || 0) }, pagePosition: page, delta: pair.scale / before - 1, phase: 'move', modifiers: MODIFIERS })
  }
}
function endPair() {
  const { node, scale, rotation, samples } = pair
  const [vs, vr] = velocity(samples)
  pair = null
  emit(node, 'onPinchEnd', { scale, velocity: vs })
  emit(node, 'onRotationEnd', { rotation, velocity: vr })
  for (const f of ends()) Object.assign(f, { press: null, long: null, pan: null, pinch: null, gate: null })
}

export function resetTouches() {
  for (const f of fingers.values()) for (const timer of [f.timer, f.hold]) clearTimeout(timer)
  fingers.clear()
  movers.clear()
  pair = last = lastTap = waiting = null
  queue.length = 0
  held.locked.length = 0
  seen = {}
}
