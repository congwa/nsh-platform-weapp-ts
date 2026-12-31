// `onTouchStart` 这类原始触摸、`onStartShouldSetResponder` 协商和 `PanResponder`。

import { batch, untracked } from '../core/reactive.ts'
import { emit, type Node } from '../core/node.ts'
import { onUnmount, setStates } from '../core/tree.ts'
import { STATE } from '../style/tailwind.ts'

const RAW = ['onTouchStart', 'onTouchMove', 'onTouchEnd', 'onTouchCancel']
const RESPONDER = ['onStartShouldSetResponder', 'onMoveShouldSetResponder', 'onResponderGrant', 'onResponderReject', 'onResponderStart', 'onResponderMove', 'onResponderEnd', 'onResponderRelease', 'onResponderTerminate', 'onResponderTerminationRequest']
const NAMES = [...RAW, ...RAW.map((n) => n + 'Capture'), ...RESPONDER, 'onStartShouldSetResponderCapture', 'onMoveShouldSetResponderCapture']

export const hearsTouches = (node: Node) => NAMES.some((name) => node.hears(name))
/** 一按下就可能拿走手势：移动要拦下，外面不滚。 */
export const grabs = (node: Node) => node.hears('onStartShouldSetResponder') || node.hears('onStartShouldSetResponderCapture')

export interface Point { id: number; path: Node[]; pageX: number; pageY: number; pressure: number; changed: boolean }
export type Phase = 'start' | 'move' | 'end' | 'cancel'

interface Gesture { moveX: number; moveY: number; x0: number; y0: number; dx: number; dy: number; vx: number; vy: number; numberActiveTouches: number; at: number }
const still = (): Gesture => ({ moveX: 0, moveY: 0, x0: 0, y0: 0, dx: 0, dy: 0, vx: 0, vy: 0, numberActiveTouches: 0, at: 0 })

/** 手指的平均位置；增量按平均位移累加，换手指时不跳。 */
function follow(g: Gesture, e: any, reset: boolean) {
  const list = e.touches.length ? e.touches : e.changedTouches
  const x = list.reduce((sum: number, t: any) => sum + t.pageX, 0) / list.length
  const y = list.reduce((sum: number, t: any) => sum + t.pageY, 0) / list.length
  if (reset) Object.assign(g, still(), { x0: x, y0: y, moveX: x, moveY: y, at: e.timestamp })
  else if (g.numberActiveTouches === e.touches.length || !e.touches.length) {
    const dt = e.timestamp - g.at
    const [mx, my] = [x - g.moveX, y - g.moveY]
    if (dt > 0 && e.touches.length) {
      g.vx = mx / dt
      g.vy = my / dt
      g.at = e.timestamp
    }
    g.dx += mx
    g.dy += my
  }
  g.moveX = x
  g.moveY = y
  g.numberActiveTouches = e.touches.length
}

let responder: Node | null = null
/** 拿着手势的节点一直是按下的样子，手指滑出去也不变，到松手为止。 */
export const holds = (node: Node) => node === responder
const press = (node: Node | null) => {
  if (responder) setStates(responder, STATE.pressed, false)
  responder = node
  if (node) setStates(node, STATE.pressed, true)
}
let grants = 0
const negotiation = still()
let block: (node: Node | null, on: boolean) => void = () => {}
/** 手势归某个节点时，外面的滚动区停下。 */
export const setBlock = (fn: typeof block) => void (block = fn)
let endPresses: (node: Node) => void = () => {}
/** 移动时拿到手势的节点：它自己和它里面的按下到此为止。 */
export const setEndPresses = (fn: typeof endPresses) => void (endPresses = fn)

const release = () => {
  if (!responder) return
  press(null)
  block(null, false)
}
function takeOver(node: Node, event: any, phase: Phase) {
  if (responder) {
    if (emit(responder, 'onResponderTerminationRequest', event) === false) {
      emit(node, 'onResponderReject', event)
      return
    }
    emit(responder, 'onResponderTerminate', event)
  }
  press(node)
  // 刚按下就拿到的不算：里面的按下照旧。
  if (phase === 'move') endPresses(node)
  const grant = ++grants
  const on = emit(node, 'onResponderGrant', event) === true
  if (responder === node && grants === grant) block(node, on)
}
function negotiate(phase: 'start' | 'move', path: Node[], event: any) {
  const kind = phase === 'start' ? 'onStartShouldSetResponder' : 'onMoveShouldSetResponder'
  const from = responder ? path.indexOf(responder) + 1 : 0
  const asked = path.slice(from)
  for (const [list, name] of [[asked.slice().reverse(), kind + 'Capture'], [asked, kind]] as [Node[], string][]) {
    for (const node of list) {
      if (node.props.panActivation) continue
      if (emit(node, name, event, negotiation) === true) {
        if (node !== responder) takeOver(node, event, phase)
        return
      }
    }
  }
}

/** @param points 现在的全部手指，和刚离开的 */
export function dispatchTouch(phase: Phase, points: Point[], time: number, activated?: Node | null) {
  const lifted = phase === 'end' || phase === 'cancel'
  const changed = points.filter((p) => p.changed)
  if (!changed.length) return
  const make = (p: Point) => {
    const target = p.path[0]
    const rect = target?.rect || { left: 0, top: 0 }
    return {
      identifier: p.id, target: target?.id ?? 0, pageX: p.pageX, pageY: p.pageY, locationX: p.pageX - rect.left, locationY: p.pageY - rect.top,
      timestamp: time, pointerType: 'touch', pressure: p.pressure, tiltX: 0, tiltY: 0, eraser: false, barrel: false, coalesced: [],
    }
  }
  const down = points.filter((p) => !lifted || !p.changed)
  const event: any = { ...make(changed[0]), touches: down.map(make), changedTouches: changed.map(make), stopped: false, stopPropagation() { this.stopped = true } }
  event.nativeEvent = event
  latest = event
  // 按住以后去掉的节点不再参与。
  const path = changed[0].path.filter((node) => node.mounted)
  batch(() =>
    untracked(() => {
      if (!lifted) follow(negotiation, event, phase === 'start' && points.length === 1)
      const grant = grants
      try {
        const name = { start: 'onTouchStart', move: 'onTouchMove', end: 'onTouchEnd', cancel: 'onTouchCancel' }[phase]
        for (const [list, prop] of [[path.slice().reverse(), name + 'Capture'], [path, name]] as [Node[], string][]) {
          for (const node of list) {
            if (event.stopped) break
            emit(node, prop, event)
          }
        }
        event.stopped = false
        if (activated && hearsTouches(activated) && responder !== activated) takeOver(activated, event, phase)
        if (phase === 'start' || phase === 'move') negotiate(phase, path, event)
        const node = responder
        if (!node) return
        if (phase === 'cancel') {
          emit(node, 'onResponderTerminate', event)
          release()
          return
        }
        emit(node, { start: 'onResponderStart', move: 'onResponderMove', end: 'onResponderEnd' }[phase], event)
        if (phase === 'end' && !down.length) {
          release()
          emit(node, 'onResponderRelease', event)
        }
      } finally {
        // 回调出错时也要放开。
        if (grants === grant && lifted && !down.length) release()
      }
    }),
  )
}

/** 最后一次触摸。 */
let latest: any = null
/** 拿着手势的节点被去掉了：等这次改动全部做完再告诉它，它的处理函数可以接着改同一个列表。 */
onUnmount.push((node) => {
  if (node !== responder) return
  const event = { ...latest, touches: [], changedTouches: latest.changedTouches.slice(0, 1) }
  release()
  setTimeout(() => emit(node, 'onResponderTerminate', event))
})

let states = 0
export const PanResponder = {
  create(config: any = {}) {
    const g = still()
    const state: any = { stateID: ++states, moveX: 0, moveY: 0, x0: 0, y0: 0, dx: 0, dy: 0, vx: 0, vy: 0, numberActiveTouches: 0 }
    const set = (e: any, reset = false) => {
      follow(g, e, reset)
      const { at: _, ...rest } = g
      Object.assign(state, rest)
    }
    const run = (name: string, e: any, otherwise?: any) => (typeof config[name] === 'function' ? config[name](e, state) : otherwise)
    const finish = (name: string) => (e: any) => {
      try {
        return run(name, e)
      } finally {
        state.stateID = ++states
      }
    }
    return {
      panHandlers: {
        onStartShouldSetResponderCapture(e: any) {
          if (e.touches.length === 1) set(e, true)
          state.numberActiveTouches = e.touches.length
          return run('onStartShouldSetPanResponderCapture', e, false)
        },
        onStartShouldSetResponder: (e: any) => run('onStartShouldSetPanResponder', e, false),
        onMoveShouldSetResponderCapture(e: any) {
          set(e)
          return run('onMoveShouldSetPanResponderCapture', e, false)
        },
        onMoveShouldSetResponder: (e: any) => run('onMoveShouldSetPanResponder', e, false),
        onResponderGrant(e: any) {
          set(e, true)
          run('onPanResponderGrant', e)
          return run('onShouldBlockNativeResponder', e, true)
        },
        onResponderReject: (e: any) => run('onPanResponderReject', e),
        onResponderStart(e: any) {
          set(e)
          return run('onPanResponderStart', e)
        },
        onResponderMove(e: any) {
          set(e)
          return run('onPanResponderMove', e)
        },
        onResponderEnd(e: any) {
          set(e)
          return run('onPanResponderEnd', e)
        },
        onResponderRelease: finish('onPanResponderRelease'),
        onResponderTerminate: finish('onPanResponderTerminate'),
        onResponderTerminationRequest: (e: any) => run('onPanResponderTerminationRequest', e, true),
      },
    }
  },
}
export const resetResponder = () => {
  responder = latest = null
}
