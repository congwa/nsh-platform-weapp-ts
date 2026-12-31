// 提示条：一条、一叠，和管它们先后的 `ToastManager`。

import { keymap } from '../api/keymap.ts'
import { reduceMotion } from '../core/env.ts'
import { each } from '../core/rt.ts'
import { AnimatedValue, type AnimatedNode } from '../motion/animated.ts'
import { important, positive } from './popup.ts'
import { bits, changes, computed, effect, host, isNode, Node, part, signal, untracked, type Props, type Signal } from './parts.ts'

type Status = 'starting' | 'present' | 'ending'
const MOTION = { duration: 400, exitDuration: 200, collapsedPeek: 14, expandedGap: 14, collapsedScaleStep: 0.05, collapsedVisible: 3 }
const motionOf = (given: any): typeof MOTION => {
  const out: any = { ...MOTION }
  for (const key of Object.keys(MOTION)) if (typeof given?.[key] === 'number') out[key] = given[key]
  return out
}

const SLOP = 10
const FLICK = 500
const SETTLE_MS = 200
const FIRST_FRAME = 50

export function Toast(props: Props) {
  const status = (): Status => props.transitionStatus ?? 'present'
  const entered = signal(untracked(reduceMotion))
  if (!untracked(entered)) setTimeout(() => entered.set(true), FIRST_FRAME)
  const drag = new AnimatedValue(0)
  const swiping = signal(false)
  const moved = signal(false)
  const direction = () => (props.swipeDirection === undefined ? 'right' : props.swipeDirection) as 'right' | 'left' | 'up' | 'down' | null
  const horizontal = () => direction() === 'right' || direction() === 'left'
  const sign = () => (direction() === 'right' || direction() === 'down' ? 1 : -1)
  // 只能往一个方向拖。
  const away = computed<AnimatedNode>(() => positive(drag.mul(sign())).mul(sign()))
  let size = { width: 0, height: 0 }
  return host(props, {
    role: () => props.role ?? 'alert',
    accessibilityLiveRegion: 'polite',
    class: () => {
      const own = status() === 'ending' ? props.endingClass : swiping() ? props.swipingClass : status() === 'starting' && !entered() ? props.startingClass : null
      return [props.class, own ? important(own) : ''].filter(Boolean).join(' ')
    },
    skip: { class: 1 },
    __live: () => (swiping() || moved() ? { translate: horizontal() ? [away(), 0] : [0, away()] } : {}),
    onLayout: ({ bounds }: any) => (size = bounds.size),
    panActivation: () => (direction() ? { direction: direction(), activeOffsetX: SLOP, activeOffsetY: SLOP } : undefined),
    pan: () => (direction() && status() !== 'ending' ? { [horizontal() ? 'x' : 'y']: drag } : undefined),
    onPanStart() {
      moved.set(true)
      swiping.set(true)
    },
    onPanEnd(e: any) {
      swiping.set(false)
      const [axis, side] = untracked(() => [horizontal() ? 'x' : 'y', sign()] as const)
      const distance = e.translation[axis] * side
      if (!e.cancelled && (distance >= (untracked(() => props.swipeThreshold) ?? 50) || e.velocity[axis] * side >= FLICK)) {
        void drag.timing(side * (Math.max(axis === 'x' ? size.width : size.height, distance) + 16), { duration: SETTLE_MS, easing: 'easeOut' })
        props.onDismissRequest?.()
      } else void drag.timing(0, { duration: SETTLE_MS, easing: 'easeOut' })
    },
  }, () => props.children)
}

// 一叠 ----------------------------------------------------------------------

/** 子节点里的元素，展开数组和函数。 */
function nodesIn(value: any, out: Node[] = []): Node[] {
  if (isNode(value)) {
    if (value.tag !== 'raw') out.push(value)
  } else if (Array.isArray(value)) for (const v of value) nodesIn(v, out)
  else if (typeof value === 'function') nodesIn(value(), out)
  return out
}

export function ToastStack(props: Props) {
  const expanded = signal(false)
  const heights = new Map<Node, Signal<number>>()
  const motion = computed(() => motionOf(props.motion))
  const bottom = () => String(props.placement ?? 'topRight').startsWith('bottom')
  const given = computed(() => props.children)
  const nodes = computed(() => nodesIn(given()))
  const heightOf = (node: Node) => {
    if (!heights.has(node)) heights.set(node, signal(0))
    return heights.get(node)
  }
  const all = computed(() => nodes().map((n) => heightOf(n)()))
  changes(expanded, () => props.onExpandedChange?.({ expanded: true }), () => props.onExpandedChange?.({ expanded: false }))
  // 有通知时 Escape 交给应用关；在后面打开的弹出层先关。
  const escapes = computed(() => (props.closeOnEscape ?? true) && nodes().length > 0)
  effect(() => void (escapes() && keymap.bind('escape', () => props.onCancel?.())))
  const height = () => {
    const { expandedGap: gap, collapsedPeek: peek } = motion()
    const list = all()
    const n = list.length
    if (!n) return 0
    return expanded() ? list.reduce((a, b) => a + b, 0) + gap * (n - 1) : Math.max(list[n - 1] + peek * (n - 1), ...list.map((h, i) => h + peek * (n - 1 - i)))
  }
  const item = (node: () => Node, index: () => number) => {
    const child = untracked(node)
    const [y, scale, opacity] = [new AnimatedValue(0), new AnimatedValue(1), new AnimatedValue(1)]
    const shown = signal(true)
    let first = true
    effect(() => {
      const { expandedGap: gap, collapsedPeek: peek, collapsedScaleStep: step, collapsedVisible, duration } = motion()
      const list = all()
      const rank = Math.max(0, list.length - 1 - index())
      const visible = Math.max(1, collapsedVisible)
      const open = expanded()
      const distance = open ? list.slice(index() + 1).reduce((a, b) => a + b, 0) + gap * rank : peek * rank
      const on = open || rank < visible
      const to = [bottom() ? -distance : distance, open ? 1 : 1 - step * Math.min(rank, visible - 1), on ? 1 : 0]
      untracked(() => {
        shown.set(on)
        const still = first || reduceMotion()
        first = false
        const k = (2 * Math.PI) / (Math.max(10, duration) / 1000)
        ;[y, scale, opacity].forEach((value, i) => void (still ? value.set(to[i]) : value.spring(to[i], { mass: 1, stiffness: k * k, damping: 2 * k })))
      })
    })
    return part(
      {
        __base: () => ({ position: 'absolute', left: 0, right: 0, ...(bottom() ? { bottom: 0 } : { top: 0 }) }),
        __live: { translate: [0, y], transform: [{ scaleX: scale }], opacity },
        pointerEvents: () => (shown() ? 'box-none' : 'none'),
        onLayout: ({ bounds }: any) => heightOf(child).set(bounds.size.height),
      },
      child,
    )
  }
  effect(() => {
    const here = new Set(nodes())
    for (const node of [...heights.keys()]) if (!here.has(node)) heights.delete(node)
    // 按着的时候最后一条没了，收不到抬手。
    if (!here.size) untracked(() => expanded.set(false))
  })
  return host(
    props,
    {
      __base: () => ({ position: 'relative', height: height() }),
      __states: () => bits({ expanded: expanded() }),
      onTouchStart: () => void (untracked(nodes).length && expanded.set(true)),
      onTouchEnd: () => expanded.set(false),
      onTouchCancel: () => expanded.set(false),
    },
    each(nodes, item, (n) => n),
  )
}

// 先后 ----------------------------------------------------------------------

interface Entry { id: string; value: any; status: Status; left: number | null; elapsed: number; last: number }
export class ToastManager {
  #list: Entry[] = []
  #motion: typeof MOTION
  constructor(motion?: any) {
    this.#motion = motionOf(motion)
  }
  /** 同一个 `id` 的换成新的，返回原来的值。 */
  push(id: string, value: any, options?: { timeout?: number | null } | null) {
    const at = this.#list.findIndex((e) => e.id === id)
    const old = at < 0 ? null : this.#list.splice(at, 1)[0].value
    const timeout = options?.timeout
    this.#list.push({ id, value, status: 'starting', left: typeof timeout === 'number' && timeout >= 0 && isFinite(timeout) ? timeout : null, elapsed: 0, last: Date.now() })
    return old
  }
  #end(e: Entry) {
    if (e.status === 'ending') return false
    Object.assign(e, { status: 'ending', elapsed: 0, last: Date.now() })
    return true
  }
  dismiss(id: string) {
    const e = this.#list.find((e) => e.id === id)
    return !!e && this.#end(e)
  }
  dismissAll() {
    return this.#list.filter((e) => this.#end(e)).map((e) => e.id)
  }
  advance(paused?: boolean | null) {
    const now = Date.now()
    const out = { changed: false, presented: [] as string[], ending: [] as string[], removed: [] as any[] }
    for (const e of this.#list) {
      const passed = Math.max(0, now - e.last)
      e.last = now
      if (e.status !== 'present') e.elapsed += passed
      if (e.status === 'starting' && e.elapsed >= this.#motion.duration) {
        Object.assign(e, { status: 'present', elapsed: 0 })
        out.presented.push(e.id)
      } else if (e.status === 'present' && !paused && e.left !== null) {
        e.left -= passed
        if (e.left > 0) continue
        Object.assign(e, { status: 'ending', elapsed: 0 })
        out.ending.push(e.id)
      }
    }
    this.#list = this.#list.filter((e) => {
      const gone = e.status === 'ending' && e.elapsed >= this.#motion.exitDuration
      if (gone) out.removed.push(this.#entry(e))
      return !gone
    })
    out.changed = !!(out.presented.length || out.ending.length || out.removed.length)
    return out
  }
  #entry = ({ id, value, status }: Entry) => ({ id, value, status })
  entries() {
    return this.#list.map(this.#entry)
  }
  /** 最新的 `limit` 条，加上正在离开的。 */
  visible(limit: number) {
    let skip = Math.max(0, this.#list.filter((e) => e.status !== 'ending').length - limit)
    return this.#list.filter((e) => e.status === 'ending' || skip-- <= 0).map(this.#entry)
  }
  get(id: string) {
    return this.#list.find((e) => e.id === id)?.value ?? null
  }
  len() {
    return this.#list.length
  }
  isEmpty() {
    return !this.#list.length
  }
  dispose() {
    this.#list = []
  }
  [Symbol.dispose]() {
    this.dispose()
  }
}
