// 弹出内容的公用部分：开关状态、出现和离开、底部面板的动作、下拉的两种样子。

import { keyboardFrame, reduceMotion, safeArea, windowSize } from '../core/env.ts'
import { inMs, transitionMs } from '../style/css.ts'
import { AnimatedValue, type AnimatedNode } from '../motion/animated.ts'
import { afterAnswer, cleanup, computed, effect, lifecycle, look, part, show, signal, untracked, type Accessor, type Node, type Props, type Sheet, type Signal } from './parts.ts'
import { leaveBar } from './controls.ts'

export type Reason = 'triggerPress' | 'pressOutside' | 'backdropPress' | 'swipe' | 'cancel' | 'select' | 'hover' | 'focus' | 'longPress' | 'contextMenu' | 'inputChange'

export interface Open {
  (): boolean
  /** 请求打开或关上；受控时等应用回答，回答之前不重复请求。 */
  request(next: boolean, reason: Reason): void
  /** 不受控时直接关上，不通知。 */
  reset(): void
}
export function openState(props: Props, report: (next: boolean, reason: Reason) => void, enabled: () => boolean = () => true): Open {
  const own = signal(!!untracked(() => props.defaultOpen))
  const given = () => (props.open === undefined || props.open === null ? undefined : !!props.open)
  const read = () => given() ?? own()
  let asked: boolean | null = null
  return Object.assign(read, {
    request(next: boolean, reason: Reason) {
      if (!untracked(enabled) || (asked ?? untracked(read)) === next) return
      report(next, reason)
      if (untracked(given) === undefined) own.set(next)
      else {
        asked = next
        afterAnswer(() => void (asked = null))
      }
    },
    reset() {
      if (untracked(given) === undefined) own.set(false)
    },
  })
}

// 出现和离开 ----------------------------------------------------------------

const FIRST_FRAME = 50
const EXIT_CAP = 2000

/** 状态类盖过平时的类。 */
export const important = (cls: string) =>
  cls.split(/\s+/).filter(Boolean).map((t) => (t.endsWith('!') || t.split(':').pop().startsWith('!') ? t : `${t}!`)).join(' ')

export interface Looks { class?: () => any; style?: () => any; startingClass: () => any; startingStyle: () => any; endingClass: () => any; endingStyle: () => any }
/** `popupClass`、`popupStartingClass`…… */
export const looksOf = (props: Props, name = 'popup'): Looks => {
  const key = (part: string) => (name ? `${name}${part}` : part[0].toLowerCase() + part.slice(1))
  return { ...(name ? look(props, name) : {}), startingClass: () => props[key('StartingClass')], startingStyle: () => props[key('StartingStyle')], endingClass: () => props[key('EndingClass')], endingStyle: () => props[key('EndingStyle')] }
}

export interface Presence { mounted: Accessor<boolean>; part(own: Props, ...children: any[]): Node; node: Node | null }
export function presence(open: () => boolean, looks: Looks): Presence {
  const mounted = signal(false)
  const status = signal<'starting' | 'open' | 'ending'>('open')
  let turn = 0
  const timers = new Set<any>()
  const later = (fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      fn()
    }, ms)
    timers.add(timer)
  }
  cleanup(() => timers.forEach(clearTimeout))
  const enter = (mine: number) => void (mine === turn && untracked(status) === 'starting' && status.set('open'))
  const has = (cls: () => any, style: () => any) => untracked(() => !!cls() || !!style())
  const self: Presence = {
    mounted, node: null,
    part(own, ...children) {
      const mine = turn
      return (self.node = part(
        {
          tag: 'overlay', ...own,
          class: () => {
            const base = looks.class?.()
            const s = status()
            const state = s === 'open' ? '' : s === 'starting' ? important(looks.startingClass() || '') : `${important(looks.endingClass() || '')} pointer-events-none!`
            return [base, state].filter(Boolean).join(' ')
          },
          style: () => {
            const s = status()
            return s === 'open' ? looks.style?.() : [looks.style?.(), s === 'starting' ? looks.startingStyle() : looks.endingStyle()]
          },
          closing: () => status() === 'ending',
          // 放好位置之后才开始过渡。
          __ready: () => later(() => enter(mine), 16),
        },
        ...children,
      ))
    },
  }
  effect(() => {
    const now = !!open()
    untracked(() => {
      const s = status()
      if (now) {
        if (mounted()) {
          if (s === 'ending') {
            turn++
            status.set('open')
          }
          return
        }
        const mine = ++turn
        const starting = !reduceMotion() && has(looks.startingClass, looks.startingStyle)
        status.set(starting ? 'starting' : 'open')
        mounted.set(true)
        if (starting) later(() => enter(mine), FIRST_FRAME * 6)
      } else if (mounted() && s !== 'ending') {
        const mine = ++turn
        const finish = () => {
          if (mine !== turn) return
          mounted.set(false)
          status.set('open')
        }
        if (reduceMotion() || !has(looks.endingClass, looks.endingStyle)) return finish()
        status.set('ending')
        later(() => {
          const sheet = self.node?.sheet || {}
          const time = transitionMs(sheet)
          later(finish, time ? Math.min(EXIT_CAP, time + inMs(sheet.transitionDelay)) : 0)
        }, 30)
        later(finish, EXIT_CAP)
      }
    })
  })
  return self
}

/** 弹出内容的子节点：正在关的时候保持原样，关之前读的数据可以先清掉；又打开时，读过的变了才重读。 */
export function whileOpen(open: () => boolean, read: () => any): () => any {
  const options = { equals: (a: any, b: any) => !Array.isArray(a) && Object.is(a, b) }
  const content = computed(read, options)
  let made = false
  return computed((last) => {
    if (!open() && made) return last
    made = true
    return content()
  }, options)
}

// 面板滑进滑出 --------------------------------------------------------------

const SHEET_IN = 280
const SHEET_OUT = 200
type Side = 'top' | 'bottom' | 'left' | 'right'
interface Size { width: number; height: number }

export const keyboardLift = () => Math.max(0, keyboardFrame().height - safeArea().bottom)
export const panelMaxHeight = () => windowSize().height - safeArea().top - keyboardLift()
/** 小于 0 时是 0，不夹上边。 */
export const positive = (v: AnimatedNode) => v.interpolate({ inputRange: [0, 100000], outputRange: [0, 100000] })
export const share = (v: AnimatedNode) => v.interpolate({ inputRange: [0, 1], outputRange: [0, 1] })
export const swipedAway = (e: any, height: number) => {
  const distance = Math.max(0, e.value?.y || 0)
  return !e.cancelled && distance > 0 && (distance >= height * 0.3 || e.velocity.y >= 800)
}

export interface Motion {
  shown: Accessor<boolean>; settled: Accessor<boolean>
  /** 0 在外面，1 到位。 */
  fade: AnimatedValue
  drag: AnimatedValue
  height: AnimatedValue
  x: AnimatedNode; y: AnimatedNode
  panel: Size
  /** 停在离全开多远的地方（分档）。 */
  rest: number
  /** 关上时拖动的距离不收回。 */
  holdDrag: boolean
  there(): boolean
  laidOut(size: Size): void
  comeIn(): void
}
export function sheetMotion(open: () => boolean, side: () => Side): Motion {
  const shown = signal(false)
  const settled = signal(false)
  const leaving = signal(false)
  const fade = new AnimatedValue(0)
  const drag = new AnimatedValue(0)
  const height = new AnimatedValue(1)
  const [awayX, awayY] = [new AnimatedValue(0), new AnimatedValue(0)]
  const remaining = fade.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })
  let closing = false
  let entering = false
  let turn = 0
  let timer: any
  cleanup(() => clearTimeout(timer))
  const after = (ms: number, fn: () => void) => {
    clearTimeout(timer)
    const mine = ++turn
    timer = setTimeout(() => mine === turn && fn(), ms)
  }
  const setAway = ({ width, height: tall }: Size) => {
    const s = untracked(side)
    const [x, y] = s === 'left' ? [-width, 0] : s === 'right' ? [width, 0] : s === 'top' ? [0, -tall] : [0, tall]
    if (awayX.raw !== x) awayX.set(x)
    if (awayY.raw !== y) awayY.set(y)
  }
  const self: Motion = {
    shown, settled, fade, drag, height, x: awayX.mul(remaining), y: awayY.mul(remaining), panel: { width: 1, height: 1 }, rest: 0, holdDrag: false,
    there: () => settled() || (shown() && leaving()),
    laidOut(size) {
      self.panel = size
      if (height.raw !== Math.max(1, size.height)) height.set(Math.max(1, size.height))
      setAway(size)
      if (!entering) return
      entering = false
      self.comeIn()
    },
    comeIn() {
      const done = () => {
        settled.set(true)
        leaving.set(false)
      }
      if (untracked(reduceMotion)) {
        turn++
        drag.set(self.rest)
        fade.set(1)
        return done()
      }
      if (drag.raw !== self.rest) void drag.timing(self.rest, { duration: SHEET_IN, easing: 'easeOut' })
      if (fade.raw !== 1) void fade.timing(1, { duration: SHEET_IN, easing: 'easeOut' })
      after(SHEET_IN + 40, done)
    },
  }
  effect(() => {
    const now = !!open()
    side()
    untracked(() => {
      if (now) {
        if (closing) {
          closing = false
          self.comeIn()
          return
        }
        if (shown()) return
        fade.set(0)
        drag.set(self.rest)
        setAway(windowSize())
        entering = true
        shown.set(true)
      } else if (shown() && !closing) {
        entering = false
        settled.set(false)
        const gone = () => {
          closing = false
          shown.set(false)
          leaving.set(false)
        }
        if (reduceMotion()) return gone()
        closing = true
        leaving.set(true)
        if (!self.holdDrag && drag.raw) void drag.timing(0, { duration: SHEET_OUT, easing: 'easeIn' })
        void fade.timing(0, { duration: SHEET_OUT, easing: 'easeIn' })
        after(SHEET_OUT + 40, gone)
      }
    })
  })
  return self
}

/** 用在 `__fade` 上。同样的不透明度得到同一个节点，重画时不用重新接动画。 */
export function fading(value: AnimatedNode) {
  let last: any
  let made = value
  return (own: any) => {
    if (own !== last) made = (last = own) === undefined || own === null ? value : value.mul(own)
    return made
  }
}

export const backdrop = (props: Props, own: Props): Node =>
  part({ tag: 'overlay', ...look(props, 'backdrop'), accessibilityElementsHidden: true, focusable: false, ...own, __base: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } })

/** 能往下拖着关上的底部面板，和它后面的遮罩。 */
export function bottomPanel(props: Props, motion: Motion, own: { keys?(panel: Node): void; open: () => boolean; dismiss(reason: Reason): void; cancel?(): void; pan?: boolean; role?: string }, ...children: any[]): Node[] {
  const { drag, fade, height } = motion
  const [y, dim] = own.pan ? [motion.y.add(positive(drag)), share(fade.sub(share(drag.div(height))))] : [motion.y, fade]
  const panel = part(
    {
      tag: 'overlay', role: own.role, __modal: true, ...look(props, 'popup'),
      __base: () => ({ position: 'absolute', left: 0, right: 0, bottom: keyboardLift(), maxHeight: panelMaxHeight() }),
      __live: { translate: [0, y] },
      closing: () => !own.open(),
      onLayout: ({ bounds }: any) => motion.laidOut(bounds.size),
      onRequestClose: () => (own.cancel ? own.cancel() : own.dismiss('cancel')),
      ...(own.pan
        ? {
            pan: () => (own.open() && motion.settled() ? { y: drag } : undefined),
            onPanEnd: (e: any) => {
              if (!untracked(own.open)) return
              if (swipedAway(e, motion.panel.height)) own.dismiss('swipe')
              afterAnswer(() => untracked(own.open) && motion.comeIn())
            },
          }
        : {}),
    },
    ...children,
  )
  own.keys?.(panel)
  return [backdrop(props, { __fade: fading(dim), onPress: () => own.dismiss('backdropPress') }), panel]
}

// 下拉 ----------------------------------------------------------------------

export const asSheet = (presentation: any) => presentation !== 'popover'

export interface Dropdown {
  props: Props
  open: () => boolean
  dismiss(reason: Reason): void
  shown(there: boolean): void
  position?(e: any): void
  anchor: Accessor<Node | null>
  width: Accessor<number | null>
  content(sheet: boolean): any
  /** 打开着的时候按键归它。 */
  keys?(popup: Node): void
}
/** 打开着的时候不换样子。 */
export function dropdown(d: Dropdown) {
  const there = signal(false)
  let decided: boolean | null = null
  const sheet = computed(() => {
    const wanted = asSheet(d.props.presentation)
    if (decided === null || (!d.open() && !there())) decided = wanted
    return decided
  })
  const lived = (now: boolean) => {
    there.set(now)
    d.shown(now)
  }
  const dismiss = (reason: Reason) => void (untracked(d.open) && d.dismiss(reason))
  return () => {
    const is = sheet()
    return untracked(() => {
      if (is) {
        const motion = sheetMotion(d.open, () => 'bottom')
        lifecycle(motion.there, () => lived(true), () => lived(false))
        return show(motion.shown, () => leaveBar(() => bottomPanel(d.props, motion, { open: d.open, dismiss, keys: d.keys }, d.content(true))))
      }
      const popup = presence(() => d.open() && d.width() !== null, looksOf(d.props))
      lifecycle(popup.mounted, () => lived(true), () => lived(false))
      return show(popup.mounted, () =>
        leaveBar(() => {
          const room = signal<Size | null>(null)
          const [w, hh] = [() => room()?.width ?? windowSize().width, () => room()?.height ?? windowSize().height]
          const node = popup.part(
            {
              ...floating(d.props, d.anchor, FROM_START),
              __base: (): Sheet => ({ minWidth: Math.min(d.width() || 0, w()), maxWidth: w(), maxHeight: hh() }),
              onPosition: (e: any) => {
                room.set(e.placement === 'left' || e.placement === 'right' ? { width: untracked(windowSize).width, height: e.available.height } : e.available)
                d.position?.(e)
              },
              onPressOutside: () => dismiss('pressOutside'),
              onRequestClose: () => dismiss('cancel'),
            },
            d.content(false),
          )
          d.keys?.(node)
          return node
        }),
      )
    })
  }
}

/** `defaults` 是这个组件自己的默认位置：下拉和菜单与触发器的开头对齐，提示在上面、离开 4。 */
export const floating = (props: Props, anchor: () => any, defaults: { placement?: string; align?: string; offset?: number; margin?: number } = {}): Props => ({
  anchor: () => anchor(), placement: () => props.placement ?? defaults.placement, align: () => props.align ?? defaults.align, offset: () => props.offset ?? defaults.offset, margin: () => props.margin ?? defaults.margin,
})
export const FROM_START = { align: 'start' }

/** 弹出内容后面看不见的一层：点它就关上，下面的不会被点到。 */
export const shield = (on: () => boolean, press: () => void) =>
  part({ tag: 'overlay', accessibilityElementsHidden: true, focusable: false, __base: () => ({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, pointerEvents: on() ? 'auto' : 'none' }), onPress: press })

/** 触发器：记下节点，听它的宽度。 */
export function triggerRef(): { node: Signal<Node | null>; width: Signal<number | null>; own: Props } {
  const node = signal<Node | null>(null)
  const width = signal<number | null>(null)
  return { node, width, own: { onLayout: ({ bounds }: any) => width.set(bounds.size.width) } }
}
