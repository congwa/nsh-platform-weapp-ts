// 气泡、悬停卡片、提示、侧边面板。

import { dismissKeyboard } from '../elements/input.ts'
import { keyboard, watching } from '../core/focus.ts'
import { reduceMotion, safeArea, windowSize } from '../core/env.ts'
import { AnimatedValue } from '../motion/animated.ts'
import { barTrigger, leaveBar } from './controls.ts'
import { backdrop, fading, floating, keyboardLift, looksOf, openState, positive, presence, share, sheetMotion, shield, swipedAway, triggerRef, whileOpen, type Reason } from './popup.ts'
import { afterAnswer, cleanup, computed, effect, h, host, insert, lifecycle, look, kept, part, show, signal, untracked, wire, type Node, type Props } from './parts.ts'

/** 触发器：组件的状态和按下。 */
export function trigger(props: Props, open: () => boolean, node: { set(n: Node): void }, own: Props) {
  const join = barTrigger()
  return wire(() => props.trigger, (n) => {
    node.set(n)
    return { ...join(n), accessibilityState: () => ({ expanded: open(), hasPopup: true }), __expanded: () => open(), ...own }
  })
}
const position = (props: Props) => ({ placement, bounds, available }: any) => props.onPosition?.({ placement, bounds, available })

export function Popover(props: Props) {
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }))
  const cancel = (reason: Reason, allowed: boolean) => {
    if (!untracked(open)) return
    props.onCancel?.()
    if (allowed) open.request(false, reason)
  }
  const popup = presence(open, looksOf(props))
  lifecycle(popup.mounted, () => props.onOpen?.(), () => props.onClose?.())
  const ref = triggerRef()
  const outside = () => props.closeOnPressOutside ?? true
  return host(
    props, {},
    trigger(props, open, ref.node, { onPress: () => open.request(!untracked(open), 'triggerPress') }),
    show(popup.mounted, () =>
      leaveBar(() => [
        shield(() => open() && outside(), () => cancel('pressOutside', true)),
        popup.part({ ...floating(props, () => props.anchor ?? ref.node()), onPosition: position(props), onRequestClose: () => cancel('cancel', props.closeOnEscape ?? true) }, whileOpen(open, () => props.children)),
      ]),
    ),
  )
}

export function HoverCard(props: Props) {
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }))
  const popup = presence(open, looksOf(props))
  lifecycle(popup.mounted, () => props.onOpen?.(), () => props.onClose?.())
  const ref = triggerRef()
  return host(
    props, {},
    trigger(props, open, ref.node, { onPress: () => open.request(!untracked(open), 'triggerPress') }),
    show(popup.mounted, () =>
      leaveBar(() =>
        popup.part(
          { ...floating(props, () => ref.node()), onPosition: position(props), onPressOutside: () => open.request(false, 'pressOutside'), onRequestClose: () => open.request(false, 'cancel') },
          whileOpen(open, () => props.children),
        ),
      ),
    ),
  )
}

/** 官方在触摸屏上不自动弹出提示，只有 `open` 能让它出来；Windows 上键盘把焦点移到那个节点时也出来（macOS 上不）。写在 `tooltip` 属性或子节点里，指着外面的节点。 */
export function Tooltip(props: Props) {
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }))
  const popup = presence(() => open() && !props.disabled, { ...looksOf(props, ''), class: () => props.class, style: () => props.style })
  lifecycle(popup.mounted, () => props.onOpen?.(), () => props.onClose?.())
  const holder = h('hint')
  // 提示自己先建好，再放进那个节点里。
  if (keyboard.clicks) {
    let node: Node | null = null
    afterAnswer(() => {
      node = holder.parent
      if (node) watching.set(node, (on) => void (untracked(open) !== on && (!on || (!props.disabled && props.delay !== Infinity)) && open.request(on, 'focus')))
    })
    cleanup(() => node && watching.delete(node))
  }
  insert(holder, show(popup.mounted, () => leaveBar(() => popup.part({ ...floating(props, () => holder.parent, { placement: 'top', offset: 4, margin: 4 }), __base: { pointerEvents: 'none' }, testID: () => props.testID }, () => props.children))))
  return holder
}

// 侧边面板 ------------------------------------------------------------------

const PULL = { inputRange: [-600, -300, -150, -75, -30, 0], outputRange: [-41.9, -37.2, -30.3, -22.2, -12.3, 0] }
const FLICK = 500
/** 分档之间的弹簧：响应 320 毫秒，阻尼比 0.9。 */
const SPRING = { stiffness: (2 * Math.PI / 0.32) ** 2, damping: (4 * Math.PI * 0.9) / 0.32, mass: 1 }

const same = (a: any, b: any) => a === b || (!!a && !!b && typeof a === 'object' && typeof b === 'object' && a.height === b.height && a.fraction === b.fraction)
export function detentHeight(detent: any, room: number, screen: number) {
  const height = detent === 'medium' ? screen * 0.5 : detent === 'large' ? room : 'height' in detent ? detent.height : room * Math.min(1, Math.max(0, detent.fraction))
  return Math.min(Math.max(0, height), Math.max(0, room))
}
/** 松手后停在哪一档（按离全开的距离从小到大），`null` 是关上。 */
export function settleDetent(offsets: number[], height: number, at: number, velocity: number, canClose: boolean): number | null {
  const last = offsets.length - 1
  const lowest = offsets[last]
  if (canClose && at > lowest && (at - lowest >= (height - lowest) * 0.3 || velocity >= 800)) return null
  if (velocity >= FLICK) {
    const i = offsets.findIndex((o) => o > at)
    return i < 0 ? last : i
  }
  if (velocity <= -FLICK) {
    for (let i = last; i >= 0; i--) if (offsets[i] < at) return i
    return 0
  }
  return offsets.reduce((best, o, i) => (Math.abs(o - at) < Math.abs(offsets[best] - at) ? i : best), 0)
}

export function Sheet(props: Props) {
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }))
  const side = () => props.side ?? 'bottom'
  const motion = sheetMotion(open, side)
  const { drag, fade, height } = motion
  const laid = signal(0)

  // 分档 ----
  const own = signal<any>(untracked(() => props.defaultDetent))
  const heights = computed<number[]>(() => {
    const list = side() === 'bottom' ? props.detents || [] : []
    const screen = windowSize().height
    return list.map((d: any) => detentHeight(d, screen - safeArea().top, screen))
  })
  const active = () => heights().length > 0
  const current = computed(() => {
    const list = heights()
    if (!list.length) return -1
    const wanted = props.detent ?? own()
    const i = wanted === undefined ? -1 : props.detents.findIndex((d: any) => same(d, wanted))
    return i >= 0 ? i : list.indexOf(Math.min(...list))
  })
  const resting = computed(() => (keyboardLift() > 0 && active() ? heights().indexOf(Math.max(...heights())) : current()))
  const target = () => (resting() < 0 ? 0 : Math.max(0, laid() - heights()[resting()]))
  let aimed: number | null = null
  let dragging = false
  const goTo = (y: number, velocity?: number) => {
    aimed = y
    if (untracked(reduceMotion)) drag.set(y)
    else void drag.spring(y, { ...SPRING, ...(velocity === undefined ? {} : { velocity }) })
  }
  const placeAt = () => {
    const y = untracked(target)
    if (!dragging && aimed !== y) goTo(y)
  }
  effect(() => {
    const y = target()
    const on = active()
    const ready = motion.settled()
    untracked(() => {
      motion.holdDrag = on
      motion.rest = y
      if (!ready || !open()) return
      if (on) placeAt()
      else if (aimed) {
        aimed = null
        motion.comeIn()
      }
    })
  })
  const request = (index: number) => {
    const next = untracked(() => props.detents[index])
    props.onDetentChange?.({ detent: next })
    if (untracked(() => props.detent) == null) own.set(next)
    else afterAnswer(placeAt)
  }
  const cycle = () => {
    const list = untracked(heights)
    if (list.length < 2) return
    const order = list.map((_, i) => i).sort((a, b) => list[a] - list[b])
    request(order[(order.indexOf(untracked(current)) + 1) % order.length])
    placeAt()
  }
  // 拖动最多到哪：能关上时到底，否则到最低的一档。
  const [limit, fadeFrom, fadeSpan, footerStop, canSwipe] = [1, 0, 1, 1, 1].map((v) => new AnimatedValue(v))
  const swipe = () => (props.closeOnSwipe ?? true) && side() === 'bottom'
  effect(() => {
    const [tall, list, close, lift] = [Math.max(1, laid()), heights(), swipe(), keyboardLift()]
    const lowest = Math.max(0, ...list.map((o) => tall - o))
    untracked(() => {
      const put = (v: AnimatedValue, n: number) => void (v.raw !== n && v.set(n))
      put(limit, close ? tall : Math.max(0.01, lowest))
      put(fadeFrom, lowest)
      put(fadeSpan, Math.max(1, tall - lowest))
      put(footerStop, Math.max(0.01, lift > 0 ? tall : lowest))
      put(canSwipe, close ? 1 : 0)
    })
  })

  const cancel = (reason: Reason, allowed: boolean) => {
    if (!untracked(open)) return
    props.onCancel?.()
    if (allowed) open.request(false, reason)
  }
  lifecycle(motion.there, () => props.onOpen?.(), () => props.onClose?.())
  const draggable = () => swipe() || heights().length >= 2

  const release = (e: any) => {
    dragging = false
    if (!untracked(open)) return
    const closes = untracked(() => props.closeOnSwipe ?? true)
    if (!untracked(active)) {
      if (closes && untracked(side) === 'bottom' && swipedAway(e, motion.panel.height)) cancel('swipe', true)
      afterAnswer(() => untracked(open) && motion.comeIn())
      return
    }
    const offsets = untracked(() => heights().map((o) => Math.max(0, laid() - o)))
    const now = untracked(current)
    const at = e.value?.y ?? offsets[now]
    if (e.cancelled || Math.abs(at - offsets[now]) < 0.5) {
      aimed = null
      return placeAt()
    }
    const order = offsets.map((_, i) => i).sort((a, b) => offsets[a] - offsets[b])
    const next = settleDetent(order.map((i) => offsets[i]), Math.max(1, untracked(laid)), at, e.velocity.y, closes)
    if (next === null) {
      cancel('swipe', true)
      afterAnswer(() => untracked(open) && placeAt())
      return
    }
    goTo(offsets[order[next]], e.velocity.y)
    if (order[next] !== now) request(order[next])
  }

  const [grabbed, footer] = [kept(() => props.grabberContent), kept(() => props.footer)]
  const layers = () => {
    const stepped = untracked(active)
    const held = positive(limit.sub(positive(limit.sub(drag)))).add(drag.interpolate({ ...PULL, extrapolate: 'clamp' }))
    const y = stepped ? height.mul(fade.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })).add(held.mul(fade)) : motion.y.add(positive(drag).mul(canSwipe))
    const dim = share(stepped ? fade.sub(share(drag.sub(fadeFrom).div(fadeSpan)).mul(canSwipe)) : fade.sub(share(drag.div(height)).mul(canSwipe)))
    const footerUp = share(drag.div(footerStop)).mul(footerStop).mul(fade).mul(-1)
    return [
      backdrop(props, { __fade: fading(dim), onPress: () => cancel('backdropPress', props.closeOnBackdropPress ?? true) }),
      part(
        {
          tag: 'overlay', role: 'dialog', __modal: true, accessibilityLabel: () => props.accessibilityLabel, testID: () => props.testID,
          ...look(props, 'popup'),
          __base: () => {
            const [s, lift] = [side(), keyboardLift()]
            const at = s === 'bottom' ? { left: 0, right: 0, bottom: lift, ...(lift > 0 ? { maxHeight: windowSize().height - safeArea().top - lift } : {}) } : s === 'top' ? { left: 0, right: 0, top: 0 } : s === 'left' ? { top: 0, bottom: lift, left: 0 } : { top: 0, bottom: lift, right: 0 }
            return { position: 'absolute', ...at, ...(active() ? { height: Math.max(...heights()) } : {}) }
          },
          __live: { translate: [motion.x, y] },
          closing: () => !open(),
          onLayout: ({ bounds }: any) => {
            laid.set(bounds.size.height)
            motion.rest = untracked(target)
            motion.laidOut(bounds.size)
          },
          pan: () => (draggable() && open() && motion.settled() ? { y: drag } : undefined),
          onPanStart: () => {
            dragging = true
            aimed = null
            dismissKeyboard()
          },
          onPanEnd: release,
          onRequestClose: () => cancel('cancel', props.closeOnEscape ?? true),
        },
        show(() => props.grabber, () =>
          part({ ...look(props, 'grabber'), role: 'adjustable', accessibilityLabel: () => props.grabberAccessibilityLabel, accessibilityValue: () => (heights().length < 2 ? undefined : { min: 0, max: heights().length - 1, now: current() }), onPress: cycle }, grabbed)),
        whileOpen(open, () => props.children),
        show(() => footer() != null, () => part({ ...look(props, 'footer'), __base: { marginTop: 'auto', flexShrink: 0 }, ...(stepped ? { __live: { translate: [0, footerUp] } } : {}) }, footer)),
      ),
    ]
  }
  return show(motion.shown, () => leaveBar(() => show(active, layers, layers)))
}
