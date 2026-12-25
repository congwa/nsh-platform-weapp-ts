// 系统对话框、菜单按钮、单独的输入框。

import { Node } from '../core/node.ts'
import { showDialog } from '../services/dialogs.ts'
import { barDisabled } from './controls.ts'
import { h, host, spread, untracked, type Props } from './parts.ts'

/** `nsh/base` 的 `Input` 就是 `input` 元素。 */
export function Input(props: Props): Node {
  const node = h('input')
  spread(node, props)
  return node
}

export const AlertDialog = {
  async show(options: Props): Promise<{ action?: string; value?: string }> {
    const { actions, title, description, presentation, input } = options
    if (!actions?.length) throw new TypeError('AlertDialog.show: `actions` is empty')
    const sheet = presentation === 'actionSheet'
    if (sheet && input) throw new TypeError('AlertDialog.show: `input` needs `presentation: "alert"`')
    const { index, value } = await showDialog({
      title: title ?? undefined, message: description ?? undefined, sheet, cancelable: !!(options.closeOnEscape ?? sheet) || !!(options.closeOnBackdropPress ?? sheet),
      buttons: actions.map((a: any) => ({ label: a.label, style: a.role || 'default' })),
      ...(input ? { input: input.defaultValue ?? '', placeholder: input.placeholder ?? '', selectAll: !!input.selectTextOnFocus, required: !!input.required } : {}),
    }).answer
    return { action: actions[index]?.id, value }
  },
}

interface Item { id: string; label: string; subtitle?: string; checked?: boolean; disabled?: boolean; destructive?: boolean; items?: Item[]; inline?: boolean }
/** 微信没有系统菜单，用动作列表；子菜单再开一层。 */
async function choose(items: Item[], title?: string): Promise<string | null> {
  const list: Item[] = []
  const add = (from: Item[]) => from.forEach((i) => (i.disabled ? 0 : i.items?.length && i.inline ? add(i.items) : list.push(i)))
  add(items)
  if (!list.length) return null
  const buttons = list.map((i) => ({ label: `${i.checked ? '✓ ' : ''}${i.label}${i.subtitle ? `（${i.subtitle}）` : ''}${i.items?.length ? ' ›' : ''}`, style: i.destructive ? 'destructive' : 'default' }))
  const { index } = await showDialog({ title, sheet: true, buttons: [...buttons, { label: '取消', style: 'cancel' }] }).answer
  const picked = list[index]
  if (!picked) return null
  return picked.items?.length ? choose(picked.items, picked.label) : picked.id
}
export { choose as chooseItem }

export function MenuButton(props: Props) {
  const disabled = barDisabled(props)
  return host(props, {
    disabled, role: 'button', accessibilityState: { hasPopup: true },
    onPress: () => {
      const items = untracked(() => props.items) || []
      if (items.length) void choose(items, untracked(() => props.title) ?? undefined).then((id) => id !== null && props.onSelect?.({ id }))
    },
  }, () => props.children)
}
