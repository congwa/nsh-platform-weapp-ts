// 按钮、链接、开关、勾选、单选、工具栏、进度、表格、标签页、分页。

import { openUrl } from '../services/device.ts'
import { follower } from './follow.ts'
import { bits, computed, context, drawn, effect, getOwner, host, look, part, runWithOwner, signal, texts, untracked, type Accessor, type Node, type Props } from './parts.ts'

// 工具栏把禁用传给里面的按钮。
interface Bar { disabled: () => boolean; axis?: string }
const BarContext = context<Bar | null>(null)
/** 自己禁用，或所在的工具栏禁用。 */
export const barDisabled = (props: Props): Accessor<boolean> => {
  const bar = BarContext()
  return computed(() => !!props.disabled || !!bar?.disabled())
}
const inBar = (bar: Bar, render: () => any) => BarContext.Provider({ value: bar, get children() { return render() } })
/** 弹出的内容不在工具栏里。 */
export const leaveBar = (render: () => any) => inBar(null, render)

export function Button(props: Props) {
  const disabled = barDisabled(props)
  return host(props, {
    disabled,
    role: () => props.role ?? 'button',
    accessibilityState: () => {
      const app = props.accessibilityState || {}
      const expanded = props.expanded ?? app.expanded
      return { ...app, selected: !!props.selected || !!app.selected, busy: !!props.busy || !!app.busy, ...(expanded == null ? {} : { expanded }), ...(props.hasPopup == null ? {} : { hasPopup: !!props.hasPopup }) }
    },
    selectedStyle: () => props.selectedStyle,
    onPress: () => props.onPress?.(),
    onPressDown: () => props.onPressDown?.(),
    onPressUp: () => props.onPressUp?.(),
  }, texts(() => props.children))
}

export function Link(props: Props) {
  const disabled = barDisabled(props)
  return host(props, {
    disabled,
    role: 'link',
    accessibilityState: () => ({ current: props.current ? 'page' : undefined }),
    onPress: () => {
      const { href } = props
      if (href != null) {
        props.onOpen?.({ href })
        if ((props.openWith ?? 'system') === 'system') openUrl(href).catch((error: any) => console.warn(`[nsh] ${error.message}`))
      }
      props.onPress?.()
    },
  }, texts(() => props.children))
}

export function Toggle(props: Props) {
  const disabled = barDisabled(props)
  return host(props, {
    disabled,
    role: 'button',
    accessibilityState: () => ({ pressed: !!props.pressed }),
    pressedStyle: () => props.pressedStyle,
    onPress: () => props.onChange?.({ pressed: !props.pressed }),
    onPressDown: () => props.onPressDown?.(),
    onPressUp: () => props.onPressUp?.(),
  }, texts(() => props.children))
}

export function ToggleGroup(props: Props) {
  const outer = BarContext()
  const bar = { axis: outer?.axis, disabled: () => !!props.disabled || !!outer?.disabled() }
  return host(props, { role: outer ? 'group' : 'toolbar', skip: { disabled: 1 } }, inBar(bar, () => props.children))
}

export function Toolbar(props: Props) {
  const axis = untracked(() => props.axis) ?? 'horizontal'
  return host(props, { role: 'toolbar', skip: { disabled: 1 }, ...(axis === 'horizontal' ? { __base: { flexDirection: 'row' } } : {}) }, inBar({ axis, disabled: () => !!props.disabled }, () => props.children))
}
export function ToolbarGroup(props: Props) {
  const outer = BarContext()
  const bar = { axis: outer?.axis, disabled: () => !!props.disabled || !!outer?.disabled() }
  return host(props, { role: 'group', skip: { disabled: 1 }, ...(bar.axis === 'horizontal' ? { __base: { flexDirection: 'row' } } : {}) }, inBar(bar, () => props.children))
}
export const ToolbarSeparator = (props: Props) => host(props, { role: 'separator' })

export function Switch(props: Props) {
  const pressing = signal(false)
  const states = () => bits({ checked: props.checked, disabled: props.disabled, pressed: pressing() && !props.disabled })
  return host(
    props,
    {
      role: 'switch',
      accessibilityState: () => ({ checked: !!props.checked, invalid: !!props.invalid }),
      checkedStyle: () => props.checkedStyle,
      onPress: () => props.onChange?.({ checked: !props.checked }),
      onPressDown: () => pressing.set(true),
      onPressUp: () => pressing.set(false),
    },
    part({ ...look(props, 'track'), __states: states }, part({ ...look(props, 'thumb'), __states: states }, () => props.thumb)),
    texts(() => props.children),
  )
}

export function Checkbox(props: Props) {
  return host(
    props,
    {
      role: () => props.role ?? 'checkbox',
      accessibilityState: () => ({ checked: props.indeterminate ? 'mixed' : !!props.checked, invalid: !!props.invalid }),
      checkedStyle: () => props.checkedStyle,
      indeterminateStyle: () => props.indeterminateStyle,
      onPress: () => props.onChange?.({ checked: !!props.indeterminate || !props.checked }),
    },
    part({ ...look(props, 'indicator'), __states: () => bits({ checked: props.checked && !props.indeterminate, indeterminate: props.indeterminate, disabled: props.disabled }) }, () => props.indicator),
    texts(() => props.children),
  )
}

const RadioContext = context<{ invalid: () => boolean; describedBy: () => any } | null>(null)
export function Radio(props: Props) {
  const group = RadioContext()
  return host(
    props,
    {
      role: 'radio', accessibilityDescribedBy: () => props.accessibilityDescribedBy ?? group?.describedBy(),
      accessibilityState: () => ({ checked: !!props.checked, selected: !!props.checked, invalid: !!props.invalid || !!group?.invalid() }),
      checkedStyle: () => props.checkedStyle,
      onPress: () => void (props.checked || props.onChange?.({ checked: true })),
    },
    texts(() => props.children),
  )
}
export const RadioGroup = (props: Props) => host(props, { role: 'radiogroup', skip: { accessibilityDescribedBy: 1 } }, RadioContext.Provider({ value: { invalid: () => !!props.invalid, describedBy: () => props.accessibilityDescribedBy }, get children() { return props.children } }))

export function Progress(props: Props) {
  const now = () => Math.min(100, Math.max(0, Number(props.value) || 0))
  return host(
    props,
    { role: 'progressbar', accessibilityValue: () => ({ min: 0, max: 100, ...(props.indeterminate ? {} : { now: now() }), ...props.accessibilityValue }) },
    part(look(props, 'track'), part({ ...look(props, 'indicator'), __base: () => (props.indeterminate ? {} : { width: `${now()}%` }) })),
    () => props.children,
  )
}

// 表格 ----------------------------------------------------------------------

const plain = (role?: string, base?: Props) => (props: Props) => host(props, { ...(role ? { role } : {}), ...(base ? { __base: base } : {}) }, texts(() => props.children))
export const Table = plain('table')
export const TableHeader = plain('rowgroup')
export const TableBody = plain('rowgroup')
export const TableFooter = plain('rowgroup')
export const TableRow = plain('row', { flexDirection: 'row' })
export const TableHead = plain('columnheader')
export const TableCell = plain('cell')
export const TableCaption = plain()

// 标签页 --------------------------------------------------------------------

interface Tabs_ { add(node: Node, selected: () => boolean): void }
const TabsContext = context<Tabs_ | null>(null)

export function Tab(props: Props) {
  const list = TabsContext()
  const node = host(
    props,
    {
      role: 'tab',
      accessibilityState: () => ({ selected: !!props.selected }),
      selectedStyle: () => props.selectedStyle,
      onPress: () => props.onPress?.(),
    },
    texts(() => props.children),
  )
  list?.add(node, () => !!props.selected)
  return node
}

export function Tabs(props: Props) {
  const current = signal<Node | null>(null)
  const owner = getOwner()
  const list: Tabs_ = {
    add(node, selected) {
      runWithOwner(owner, () =>
        effect(() => {
          if (selected()) current.set(node)
          else if (untracked(current) === node) current.set(null)
        }),
      )
    },
  }
  const { slider, watch } = follower(props, current)
  return watch(host(props, { role: 'tablist' }, slider, TabsContext.Provider({ value: list, get children() { return props.children } })))
}

// 分页 ----------------------------------------------------------------------

type PageItem = number | [number, number]
/** 总显示第一页、最后一页和当前页附近；省略的一段是 `[起, 止)`。 */
function pageItems(page: number, totalPages: number, visiblePages = 5): PageItem[] {
  const total = Math.max(1, totalPages)
  const current = Math.min(total, Math.max(1, page))
  if (total <= 1) return []
  const visible = Math.max(5, visiblePages)
  if (total <= visible) return Array.from({ length: total }, (_, i) => i + 1)
  const side = Math.floor((visible - 3) / 2)
  const run = side * 2
  const start = current <= side + 1 ? 2 : current >= total - side ? total - 1 - run : current - side
  const end = current >= total - side ? total - 1 : current <= side + 1 ? 2 + run : current + side
  const out: PageItem[] = [1]
  if (start > 2) out.push([2, start])
  for (let i = start; i <= end; i++) out.push(i)
  if (end < total - 1) out.push([end + 1, total])
  out.push(total)
  return out
}

export function Pagination(props: Props) {
  const total = computed(() => Math.max(1, props.totalPages || 1))
  const current = computed(() => Math.min(total(), Math.max(1, props.page || 1)))
  const go = (page: number) => {
    if (!props.disabled && page !== untracked(current) && page >= 1 && page <= untracked(total)) props.onChange?.({ page })
  }
  const look_ = look(props, 'item')
  const step = (previous: boolean) => {
    const end = () => (previous ? current() <= 1 : current() >= total())
    const disabled = computed(() => !!props.disabled || end())
    const target = () => (end() ? current() : current() + (previous ? -1 : 1))
    const label = () => (previous ? props.previousAccessibilityLabel : props.nextAccessibilityLabel)
    const draw = drawn(() => props.renderItem, () => ({ kind: previous ? 'previous' : 'next', page: target(), current: false, disabled: disabled() }), () => part({ tag: 'text' }, () => label() ?? (previous ? '‹' : '›')))
    return part({ ...look_, role: 'button', disabled, accessibilityLabel: label, onPress: () => go(untracked(target)) }, draw)
  }
  const items = computed(() => (props.compact ? [] : pageItems(current(), total(), props.visiblePages)))
  const pages = () => {
    const list = items()
    return untracked(() =>
      list.map((item) => {
        if (typeof item === 'number') {
          const on = computed(() => current() === item)
          return part(
            { ...look_, role: 'button', disabled: () => !!props.disabled, accessibilityState: () => ({ selected: on(), current: on() ? 'page' : undefined }), onPress: () => go(item) },
            drawn(() => props.renderItem, () => ({ kind: 'page', page: item, current: on(), disabled: !!props.disabled }), () => part({ tag: 'text' }, String(item))),
          )
        }
        return part({ ...look_, __states: () => bits({ disabled: props.disabled }) }, drawn(() => props.renderItem, () => ({ kind: 'ellipsis', page: item[0], start: item[0], end: item[1], current: false, disabled: !!props.disabled }), () => part({ tag: 'text' }, '…')))
      }),
    )
  }
  return host(props, { role: 'navigation', skip: { disabled: 1 }, __base: { flexDirection: 'row' } }, step(true), pages, () => props.children, step(false))
}

