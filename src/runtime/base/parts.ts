// 组件库共用的部分：根视图、部件的外观、受控的值、插槽。
//
// 每个组件的根视图接受 `class`、`style`、`testID`、无障碍属性等；`trackClass`/`trackStyle` 这类属性落在部件上。
// 组件自己的布局在 `__base` 里，类名和 `style` 都盖得过它。

import { batch, context, cleanup, computed, effect, getOwner, listen, runWithOwner, signal, untracked, type Accessor, type Signal } from '../core/reactive.ts'
import { isNode, Node } from '../core/node.ts'
import { append, bindProp, h, hear, insert, prop, ref, share, spread } from '../core/rt.ts'
import type { Sheet } from '../style/css.ts'
import { STATE } from '../style/tailwind.ts'

export { append, batch, bindProp, cleanup, computed, context, effect, getOwner, h, hear, insert, isNode, listen, Node, prop, runWithOwner, signal, spread, STATE, untracked }
export type { Accessor, Sheet, Signal }
export type Props = Record<string, any>
export type Slot = any

/** 根视图接受的属性。 */
const HOST = new Set([
  'class', 'classList', 'style', 'activeStyle', 'hoverStyle', 'focusStyle', 'focusWithinStyle', 'focusVisibleStyle', 'disabledStyle', 'testID',
  'accessible', 'accessibilityLabel', 'accessibilityHint', 'accessibilityDescription', 'role', 'accessibilityState', 'accessibilityValue', 'accessibilityElementsHidden', 'importantForAccessibility', 'accessibilityLiveRegion', 'accessibilityActions', 'accessibilityLevel',
  'accessibilityActiveDescendant', 'accessibilityControls', 'accessibilityDescribedBy', 'tooltip', 'focusable', 'hitSlop', 'disabled',
  'onLayout', 'onMouseEnter', 'onMouseMove', 'onMouseLeave', 'onMouseUp', 'onContextMenu', 'onFocusIn', 'onFocusOut', 'onAccessibilityAction', 'ref',
])
const HANDLER = /^(on[A-Z]|__hold$)/

const read = (value: any) => (typeof value === 'function' ? value() : value)

/** 给已有的节点加上属性和处理函数。函数属性会跟踪。`pointerEvents` 是样式，写在这里的放进 `__base`。 */
export function dress(node: Node, own: Props) {
  if ('pointerEvents' in own) {
    const { pointerEvents, __base, ...rest } = own
    own = { ...rest, __base: () => ({ ...read(__base), pointerEvents: read(pointerEvents) }) }
  }
  for (const name of Object.keys(own)) {
    const value = own[name]
    if (HANDLER.test(name)) hear(node, name, value)
    else if (name === 'ref') ref(value, node)
    else if (typeof value === 'function' && name !== '__ready' && name !== '__fade') bindProp(node, name, value)
    else prop(node, name, value)
  }
}

/** 组件的根视图。`own` 是组件自己的，`props` 里应用给的盖在上面。 */
export function host(props: Props, own: Props, ...children: any[]): Node {
  const node = h(own.tag || 'view')
  const { tag, skip, ...rest } = own
  const given: Record<string, any> = { ...skip }
  // 组件算好的无障碍状态和禁用不让应用的原样盖掉。
  for (const name of ['accessibilityState', 'disabled', 'accessibilityLabel', 'accessibilityValue', 'accessibilityDescribedBy', 'role']) if (name in rest) given[name] = 1
  dress(node, rest)
  spread(node, props, given, HOST)
  put(node, children)
  return node
}

function put(node: Node, children: any[]) {
  if (children.length === 1) append(node, children[0])
  else if (children.length) insert(node, children)
}

/** `look(props, 'track')` → 部件的 `class` 和 `style`。 */
export const look = (props: Props, name: string) => ({ class: () => props[`${name}Class`], style: () => props[`${name}Style`] })

/** 部件：组件自己的属性加上应用给的外观。 */
export function part(own: Props, ...children: any[]): Node {
  const node = h(own.tag || 'view')
  const { tag, ...rest } = own
  dress(node, rest)
  put(node, children)
  return node
}

/** 接收焦点的部件替整个组件报名字和说明；根视图用 `UNNAMED` 不再重复。 */
export const UNNAMED = { accessibilityLabel: 1, accessibilityDescribedBy: 1, accessibilityDescription: 1, accessibilityHint: 1 }
export const named = (props: Props): Props => Object.fromEntries(Object.keys(UNNAMED).map((name) => [name, () => props[name]]))

/** 投到部件上的状态。 */
export const bits = (flags: { checked?: any; indeterminate?: any; disabled?: any; selected?: any; expanded?: any; focused?: any; pressed?: any }) => {
  let out = 0
  for (const name of Object.keys(flags) as (keyof typeof flags)[]) if (flags[name]) out |= STATE[name]
  return out
}

/** 直接放在视图里的文字包成 `text`。 */
export const texts = (read: () => any) => () => wrap(read())
function wrap(value: any): any {
  if (typeof value === 'string' || typeof value === 'number') return h('text', null, String(value))
  if (Array.isArray(value)) return value.map(wrap)
  if (typeof value === 'function') return () => wrap(value())
  return value
}

/** 应用给的元素（触发器、按钮）上加组件的属性和处理函数。别的组件传下来的插槽也一样：都落在应用的元素上。 */
export function wire(slot: () => any, own: (node: Node) => Props) {
  const visit = (value: any): any => {
    if (isNode(value)) {
      if (value.tag !== 'raw') untracked(() => share(value, own(value)))
      return value
    }
    if (Array.isArray(value)) return value.map(visit)
    if (typeof value === 'function') return () => visit(value())
    return value
  }
  return () => visit(slot())
}

/** `render(value)` 画的内容；`value` 变了重画。 */
export const drawn = (render: () => ((value: any) => any) | undefined | null, value: () => any, fallback: () => any) => {
  const custom = computed(() => !!render())
  return () => {
    if (!custom()) return untracked(fallback)
    const v = value()
    const fn = render()
    return v === undefined || !fn ? null : untracked(() => fn(v))
  }
}

export const show = (when: () => any, render: () => any, otherwise?: () => any) => {
  const on = computed(() => !!when())
  return computed(() => (on() ? untracked(render) : otherwise ? untracked(otherwise) : null))
}

/** 弹窗里应用给的一块，外面包一层：和弹窗里面一样宽，但不撑宽弹窗，弹窗的宽度由各项决定。`off` 时照常。 */
export const fitted = (slot: () => any, off = false) => show(() => slot() != null, () => part({ __base: off ? {} : { width: 0, minWidth: '100%' } }, slot))

/**
 * 应用给的一块内容（`footer`、`empty` 这样的属性）：第一次用到时建，留到组件销毁，
 * 藏起来再显示还是同一份。有没有给也从这里读：直接读 `props` 会多建一份。
 */
export function kept(read: () => any): () => any {
  const owner = getOwner()
  let made: Accessor<any> | null = null
  return () => (made ||= runWithOwner(owner, () => computed(read)))()
}

/** 事件处理完、应用的更新生效之后。 */
export const afterAnswer = (fn: () => void) => void Promise.resolve().then(() => batch(fn))

/** `value` / `defaultValue` 这样的一对。`get(props)` 返回 undefined 表示不受控。 */
export function valueOf<T>(given: () => T | undefined, initial: () => T) {
  const own = signal<T>(untracked(initial), { equals: false })
  const read = () => {
    const v = given()
    return v === undefined ? own() : v
  }
  return Object.assign(read, {
    /** 不受控时自己记下。 */
    keep(next: T) {
      if (untracked(given) === undefined) own.set(next)
    },
    controlled: () => untracked(given) !== undefined,
  })
}

/** 组件的 `ref`：带方法的对象，`node` 是根视图。 */
export function api(props: Props, node: Node, methods: Props) {
  if (props.ref == null) return
  ref(props.ref, Object.defineProperties({ ...methods }, { node: { get: () => node, enumerable: true } }))
}
export const NO_REF = { ref: 1 }

/** 状态变了才运行（第一次不算）。 */
export function changes(read: () => boolean, on: () => void, off: () => void) {
  let was = false
  effect(() => {
    const now = !!read()
    if (now === was) return
    was = now
    untracked(now ? on : off)
  })
}

/** 打开、关上之后各通知一次。 */
export function lifecycle(shown: () => boolean, open: () => void, close: () => void) {
  let turn = 0
  let opened = false
  changes(
    shown,
    () => {
      const mine = ++turn
      afterAnswer(() => {
        if (turn !== mine) return
        opened = true
        open()
      })
    },
    () => {
      turn++
      if (!opened) return
      opened = false
      close()
    },
  )
}

export const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max))
export const FILL: Sheet = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }
