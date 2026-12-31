// 录快捷键的输入：有焦点时，按下的键连同修饰键就是它的值。没有键盘接口的手机上只显示已有的值。

import { shortcutLabel } from '../api/keymap.ts'
import { blur, focus, keyboard, recorders } from '../core/focus.ts'
import { warnOnce } from '../core/tree.ts'
import { BASE, CODES, NAMES, SHIFTED } from '../services/keyboard.ts'
import { host, part, signal, untracked, valueOf, type Node, type Props } from './parts.ts'

/** 按键的名字：字母按打出来的，别的按键盘上的位置（法语键盘的数字行也录成数字）。 */
function nameOf({ key, code }: { key: string; code: string }): string | null {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase()
  const at = /^(?:Key|Digit)(\w)$/.exec(code)?.[1].toLowerCase() || CODES[code]
  if (at) return at
  if (key.length > 1 || key === ' ') return NAMES[key] || (/^(Enter|Escape|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|F([1-9]|1\d|2[0-4]))$/.test(key) ? key.toLowerCase() : null)
  const low = key.toLowerCase()
  return /^[!-~]$/.test(low) ? (SHIFTED.includes(low) ? BASE[SHIFTED.indexOf(low)] : low) : null
}

export function ShortcutInput(props: Props) {
  const value = valueOf<string>(() => props.value ?? undefined, () => props.defaultValue ?? '')
  const touched = signal(false)
  const set = (next: string) => {
    value.keep(next)
    props.onChange?.({ value: next })
  }
  const node: Node = host(
    props,
    {
      role: 'button', focusable: true, captureKeys: 'all', 'data-empty': () => !value() || undefined,
      onFocus: () => props.onFocus?.(),
      onBlur: () => props.onBlur?.(),
      onKeyDown(e: any) {
        const name = !e.repeat && nameOf(e)
        if (!name) return
        const { control, alt, shift, platform } = e.modifiers
        const held = control || alt || platform
        if (!held && !shift && name === 'escape') return blur(node)
        if (!held && !shift && (name === 'backspace' || name === 'delete')) return set('')
        if (held || name !== 'tab') set(`${control ? 'ctrl+' : ''}${alt ? 'alt+' : ''}${shift ? 'shift+' : ''}${platform ? 'cmd+' : ''}${name}`)
      },
      onPress() {
        if (keyboard.on) return focus(node)
        warnOnce('ShortcutInput', '手机上收不到键盘的按键，ShortcutInput 不能录快捷键')
        touched.set(!untracked(touched))
        props[untracked(touched) ? 'onFocus' : 'onBlur']?.()
      },
    },
    part({ tag: 'text' }, () => (value() ? shortcutLabel(value()) ?? value() : props.placeholder ?? '')),
  )
  recorders.add(node)
  return node
}
