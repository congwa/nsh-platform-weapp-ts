// 录快捷键的输入。小程序收不到键盘的按键：显示已有的值，不能录新的。

import { warnOnce } from '../core/tree.ts'
import { host, part, signal, untracked, valueOf, type Props } from './parts.ts'

const NAMES: Record<string, string> = { cmd: 'Win', meta: 'Win', super: 'Win', ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift', mod: 'Ctrl', enter: 'Enter', escape: 'Esc', space: 'Space', backspace: 'Backspace', delete: 'Del', up: '↑', down: '↓', left: '←', right: '→', pageup: 'Page Up', pagedown: 'Page Down', home: 'Home', end: 'End', tab: 'Tab' }
const labelOf = (value: string) => value.split(/\+(?=.)/).map((k) => NAMES[k.toLowerCase()] ?? (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1))).join('+')

export function ShortcutInput(props: Props) {
  const value = valueOf<string>(() => props.value ?? undefined, () => props.defaultValue ?? '')
  const focused = signal(false)
  return host(
    props,
    {
      role: 'button', 'data-empty': () => !value() || undefined,
      onPress() {
        warnOnce('ShortcutInput', '小程序收不到键盘的按键，ShortcutInput 不能录快捷键')
        if (!untracked(focused)) {
          focused.set(true)
          props.onFocus?.()
        } else {
          focused.set(false)
          props.onBlur?.()
        }
      },
    },
    part({ tag: 'text' }, () => (value() ? labelOf(value()) : props.placeholder ?? '')),
  )
}
