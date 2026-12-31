// 菜单、上下文菜单、子菜单。

import { leaveBar } from './controls.ts'
import { chooseItem } from './dialogs.ts'
import { asSheet, bottomPanel, floating, FROM_START, looksOf, openState, presence, sheetMotion, shield, triggerRef, whileOpen, type Open, type Reason } from './popup.ts'
import { trigger } from './overlays.ts'
import { bits, computed, context, effect, fitted, host, lifecycle, look, kept, part, show, signal, texts, untracked, wire, type Accessor, type Node, type Props, type Signal } from './parts.ts'

interface Menu_ {
  open: () => boolean
  sheet: boolean
  /** 面板里一层一层进去的子菜单。 */
  path: Signal<number[]>
  level: number
  /** 这一层打开着的子菜单（浮出来的）。 */
  sub: Signal<number | null>
  close(reason: Reason): void
  props: Props
  /** 用户这一次关闭的原因。 */ why: { reason: Reason | null } }
const MenuContext = context<Menu_ | null>(null)
/** `Submenu` 的触发器所在的层：里面的 `MenuItem` 只是样子。 */
const TriggerContext = context<number | null>(null)
let serial = 0
/** 有标题的菜单至少这么宽：各项很窄时，标题不会挤成几行。 */
const HEADER_FLOOR = 128

const scroller = (...children: any[]) => part({ tag: 'scroll', bounces: false, scrollbar: false, __base: { flexShrink: 1, minHeight: 0 } }, ...children)
const grabber = (props: Props) => show(() => props.grabber, () => part({ ...look(props, 'grabber'), __base: { flexShrink: 0 }, accessibilityLabel: () => props.grabberAccessibilityLabel }, () => props.grabberContent))

/** 记下用户关闭的原因：里面开着的子菜单用它通知应用。只管这一次事件。 */
function because(why: Menu_['why'], reason: Reason) {
  why.reason = reason
  void Promise.resolve().then(() => (why.reason = null))
}

/** 菜单本体。`anchor` 是节点，或按住的位置。 */
function surface(props: Props, open: Open, anchor: () => any, own: Props) {
  const outside = () => props.closeOnPressOutside ?? true
  const why: Menu_['why'] = { reason: null }
  const dismiss = (reason: Reason) => {
    if (!untracked(open)) return
    because(why, reason)
    props.onCancel?.()
    open.request(false, reason)
  }
  const sheet = computed(() => asSheet(props.presentation))
  const header = kept(() => props.header)
  return () => {
    const is = sheet()
    return untracked(() => {
      const path = signal<number[]>([])
      const menu: Menu_ = { open, sheet: is, path, level: 0, sub: signal(null), close: (reason) => (because(why, reason), open.request(false, reason)), props, why }
      const items = () => scroller(MenuContext.Provider({ value: menu, get children() { return whileOpen(open, () => props.children) } }))
      const cancel = () => (untracked(path).length ? path.update((p) => p.slice(0, -1)) : dismiss('cancel'))
      const lived = (there: () => boolean) => lifecycle(there, () => props.onOpen?.(), () => props.onClose?.())
      if (is) {
        const motion = sheetMotion(open, () => 'bottom')
        lived(motion.there)
        return show(motion.shown, () => leaveBar(() => {
          path.set([])
          return bottomPanel(props, motion, { open, dismiss, cancel, pan: true, role: 'menu' }, grabber(props), fitted(header, true), items())
        }))
      }
      const popup = presence(open, looksOf(props))
      lived(popup.mounted)
      return show(popup.mounted, () =>
        leaveBar(() => {
          const room = signal<number | null>(null)
          menu.sub.set(null)
          return [
            shield(() => open() && outside(), () => dismiss('pressOutside')),
            popup.part(
              {
                ...floating(props, anchor, FROM_START), role: 'menu', ...own,
                __base: () => (room() === null ? {} : { maxHeight: room() }),
                onPosition: ({ placement, bounds, available }: any) => {
                  room.set(available.height)
                  props.onPosition?.({ placement, bounds, available })
                },
                onRequestClose: cancel,
              },
              fitted(header), show(() => header() != null, () => part({ accessibilityElementsHidden: true, __base: { width: HEADER_FLOOR, height: 0, pointerEvents: 'none' } })), items(),
            ),
          ]
        }),
      )
    })
  }
}

export function Menu(props: Props) {
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }))
  const ref = triggerRef()
  return host(props, {}, trigger(props, open, ref.node, { onPress: () => open.request(!untracked(open), 'triggerPress') }), surface(props, open, () => ref.node(), {}))
}

export function ContextMenu(props: Props) {
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }))
  const node = signal<Node | null>(null)
  const point = signal<{ x: number; y: number } | null>(null)
  const listed = computed(() => (props.items || []).length > 0)
  const hold = (at: { x: number; y: number }) => {
    if (untracked(() => props.disabled)) return
    point.set(at)
    open.request(true, 'longPress')
  }
  // 给了 `items` 时用系统的动作列表。
  let shown = false
  effect(() => {
    const now = open() && listed()
    if (now === shown) return
    shown = now
    if (!now) return
    untracked(() => {
      props.onOpen?.()
      void chooseItem(() => props.items, (id) => props.onSelect?.({ id }), props.title ?? undefined).then((chosen) => {
        if (!chosen) props.onCancel?.()
        open.request(false, chosen ? 'select' : 'cancel')
        props.onClose?.()
      })
    })
  })
  return host(
    props, { skip: { disabled: 1 } },
    wire(() => props.trigger, (n) => {
      node.set(n)
      return { __hold: (at: any) => hold(at) }
    }),
    show(() => !listed(), () => surface(props, open, () => point() ?? node(), { placement: 'bottom', align: 'start' })),
  )
}

export function MenuItem(props: Props) {
  const menu = MenuContext()
  const inTrigger = menu !== null && TriggerContext() === menu.level
  const disabled = () => !!props.disabled
  const checked = () => (props.checked === undefined || props.checked === null ? undefined : !!props.checked)
  const indicator = kept(() => props.indicator)
  const shown = () => !menu?.sheet || inTrigger || (menu.path().at(-1) ?? 0) === menu.level
  return host(
    props,
    {
      disabled,
      role: () => props.role ?? (checked() === undefined ? 'menuitem' : 'menuitemcheckbox'),
      accessibilityState: () => (checked() === undefined ? {} : { checked: checked() }),
      checkedStyle: () => props.checkedStyle,
      'data-destructive': () => props.destructive || undefined,
      __base: () => (shown() ? {} : { display: 'none' }),
      ...(inTrigger
        ? {}
        : {
            onPress: () => {
              if (menu && !untracked(menu.open)) return
              props.onSelect?.()
              if (untracked(() => props.closeOnSelect ?? true)) menu?.close('select')
            },
          }),
    },
    show(() => indicator() != null, () => part({ ...look(props, 'indicator'), __states: () => bits({ checked: checked(), disabled: disabled() }) }, indicator)),
    texts(() => props.children),
  )
}
export const MenuSeparator = (props: Props) => {
  const menu = MenuContext()
  return host(props, { role: 'separator', __base: () => (menu?.sheet && (menu.path().at(-1) ?? 0) !== menu.level ? { display: 'none' } : {}) })
}

export function Submenu(props: Props) {
  const menu = MenuContext()
  if (!menu) return host(props, { skip: { disabled: 1 } }, () => props.trigger)
  const id = ++serial
  const given = () => (props.open === undefined || props.open === null ? undefined : !!props.open)
  const own: Accessor<boolean> = menu.sheet ? () => menu.path().includes(id) : () => menu.sub() === id
  const open = computed(() => menu.open() && (menu.sheet ? own() : given() ?? own()))
  const put = (next: boolean) => {
    if (menu.sheet) {
      const path = untracked(menu.path)
      const at = path.indexOf(id)
      if (next === at >= 0) return
      menu.path.set(next ? [...path, id] : path.slice(0, at))
    } else if (next || untracked(menu.sub) === id) menu.sub.set(next ? id : null)
  }
  const request = (next: boolean, reason: Reason) => {
    if (untracked(open) === next) return
    props.onOpenChange?.({ open: next, reason })
    if (untracked(given) !== undefined) return
    if (!next) {
      told = true
      because(menu.why, reason)
    }
    put(next)
  }
  // 跟着外面的菜单一起关掉时也要通知。
  let [was, told] = [false, false]
  effect(() => {
    const now = open()
    const { reason } = menu.why
    if (was && !now && !told && reason) untracked(() => props.onOpenChange?.({ open: false, reason }))
    was = now
    told = false
  })
  if (menu.sheet) effect(() => {
    const want = given()
    if (want !== undefined) untracked(() => put(want))
  })
  const inner: Menu_ = { ...menu, level: id, sub: signal(null), open }
  const content = () => MenuContext.Provider({ value: inner, get children() { return whileOpen(open, () => props.children) } })
  const node = signal<Node | null>(null)
  const into = wire(() => TriggerContext.Provider({ value: menu.level, get children() { return props.trigger } }), (n) => {
    node.set(n)
    return {
      __expanded: () => open(), accessibilityState: () => ({ expanded: open(), hasPopup: true }),
      onPress: () => void (untracked(() => props.disabled) || request(menu.sheet || !untracked(open), 'triggerPress')),
    }
  })
  const here = () => (menu.path().at(-1) ?? 0) === menu.level
  if (menu.sheet) {
    const back = wire(() => props.back, () => ({ onPress: () => request(false, 'cancel') }))
    return host(props, { skip: { disabled: 1 }, __base: () => (here() || open() ? {} : { display: 'none' }) },
      show(here, () => into),
      show(open, () => [show(() => menu.path().at(-1) === id, () => back), content]))
  }
  const popup = presence(open, looksOf(menu.props))
  return host(props, { skip: { disabled: 1 } }, into, show(popup.mounted, () =>
    popup.part({ anchor: () => node(), placement: 'right', align: 'start', offset: () => props.offset, margin: () => menu.props.margin, role: 'menu', onRequestClose: () => request(false, 'cancel') }, scroller(content()))))
}

/** 应用菜单的菜单栏。官方只在 Windows 和 Linux 上画，别的平台是空的。 */
export const MenuBar = (_props: Props) => null
