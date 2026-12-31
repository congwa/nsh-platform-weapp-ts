// `keymap`：小程序收不到按键。登记、查询和显示用的接口照官方的规则做，应用里共用的代码不用改。

import { context } from '../core/reactive.ts'
import { type } from '../services/check.ts'

interface Keystroke { mods: Set<string>; key: string }
const isApple = () => /ios|mac|devtools/i.test(wx.getDeviceInfo?.().platform || '')
/** 名字、苹果的写法、别处的写法；按显示的顺序排。 */
const MODIFIERS: [string, string, string][] = [['ctrl', '⌃', 'Ctrl+'], ['alt', '⌥', 'Alt+'], ['shift', '⇧', 'Shift+'], ['cmd', '⌘', 'Meta+']]
const MODIFIER: Record<string, string> = { __proto__: null, ctrl: 'ctrl', control: 'ctrl', alt: 'alt', option: 'alt', opt: 'alt', shift: 'shift', cmd: 'cmd', command: 'cmd', meta: 'cmd', super: 'cmd', win: 'cmd', mod: 'mod', cmdorctrl: 'mod', commandorcontrol: 'mod' }
const ALIAS: Record<string, string> = { __proto__: null, return: 'enter', esc: 'escape', del: 'delete', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', plus: '=', minus: '-' }
const LABEL: Record<string, [string, string]> = {
  __proto__: null,
  space: ['Space', 'Space'], enter: ['↩', 'Enter'], escape: ['⎋', 'Esc'], tab: ['⇥', 'Tab'], backspace: ['⌫', 'Backspace'], delete: ['⌦', 'Del'], insert: ['Help', 'Ins'],
  up: ['↑', '↑'], down: ['↓', '↓'], left: ['←', '←'], right: ['→', '→'], home: ['↖', 'Home'], end: ['↘', 'End'], pageup: ['⇞', 'PgUp'], pagedown: ['⇟', 'PgDn'],
}
/** 美式键盘上要按住 Shift 才能打出的字。 */
const SHIFTED = '~!@#$%^&*()_+{}|:"<>?'
const BASE = "`1234567890-=[]\\;',./"

function parse(text: string): Keystroke {
  const bad = (why: string) => type(`按键 ${JSON.stringify(text)} 不对：${why}`)
  const lower = text.toLowerCase()
  if (!text) throw bad('是空的')
  if (/\s/.test(text)) throw bad('一次只能登记一个按键')
  if (lower === '+' || lower.endsWith('++')) throw bad('加号键写成 "plus"')
  const parts = lower.split('+')
  const last = parts.pop()
  if (!last) throw bad('修饰键后面没有按键')
  const mods = new Set<string>()
  for (const part of parts) {
    let name = MODIFIER[part]
    if (!name) throw bad(`没有修饰键 ${JSON.stringify(part)}（ctrl、alt、shift、cmd 或 mod）`)
    if (name === 'mod') name = isApple() ? 'cmd' : 'ctrl'
    if (mods.has(name)) throw bad(`${part} 写了两次`)
    mods.add(name)
  }
  const key = ALIAS[last] || last
  if (LABEL[key] || /^f([1-9]|1\d|2[0-4])$/.test(key)) return { mods, key }
  if (key.length !== 1) throw bad(`没有按键 ${JSON.stringify(key)}${/^[a-z]+-./.test(key) ? '，修饰键和按键之间用 "+"' : ''}`)
  if (SHIFTED.includes(key)) throw bad(`写成 "shift+${BASE[SHIFTED.indexOf(key)]}"`)
  if (!/[!-~]/.test(key)) throw bad('要用美式键盘上的字')
  return { mods, key }
}
/** 统一的写法：`ctrl+alt+shift+cmd+k`。 */
const plain = ({ mods, key }: Keystroke) => MODIFIERS.filter(([name]) => mods.has(name)).map(([name]) => `${name}+`).join('') + key

/** `mod+shift+k` → 苹果设备上 `⇧⌘K`，别处 `Ctrl+Shift+K`。 */
const label = (keystroke: string): string => {
  const { mods, key } = parse(String(keystroke))
  const apple = isApple()
  return MODIFIERS.filter(([name]) => mods.has(name)).map((m) => m[apple ? 1 : 2]).join('') + (LABEL[key]?.[apple ? 0 : 1] ?? key.toUpperCase())
}
/** 组件里显示用：写错时不显示，写日志。 */
export function shortcutLabel(keystroke: string): string | null {
  try {
    return label(keystroke)
  } catch (error) {
    console.warn(`[nsh] ${(error as Error).message}`)
    return null
  }
}

/** 按键（带上生效的地方）→ 动作名；`null` 是取消。 */
const actions = new Map<string, { keys: string; name: string | null; context?: string }>()
/** 检查好，返回登记它的函数。 */
function add(keystroke: string, action: any, context?: string) {
  const name = Array.isArray(action) ? action[0] : action
  if (name !== null && (typeof name !== 'string' || !name)) throw type('keymap：动作的名字要是非空的字符串，或者是 null')
  const keys = plain(parse(keystroke))
  return () => void actions.set(`${context ?? ''}\n${keys}`, { keys, name, context })
}
/** 在 `<Window>` 里面。 */
export const inWindow = context(false)
const plainObject = (value: any) => value === undefined || value === null || typeof value === 'object'
export const keymap = {
  bind(first: any, second?: any, third?: any): any {
    if (first === null || first === undefined) throw type('keymap.bind：要给按键，或者 { [按键]: 函数 }')
    const table = typeof first === 'object'
    const options = table ? second : third
    if (!plainObject(options)) throw type('keymap.bind：选项要是对象')
    if (!table && (typeof second === 'string' || second === null)) return add(String(first), second, options?.context)()
    if (![undefined, 'always', 'notEditing'].includes(options?.when)) throw type('keymap.bind：`when` 要是 "always" 或 "notEditing"')
    if (![undefined, 'app', 'window'].includes(options?.scope)) throw type('keymap.bind：`scope` 要是 "app" 或 "window"')
    if (typeof options?.overFocused === 'string' && options.overFocused !== 'pointer') throw type('keymap.bind：`overFocused` 要是布尔值或 "pointer"')
    if (options?.scope === 'window' && !inWindow()) throw type('keymap.bind：`scope: "window"` 要写在 <Window> 里面的组件里，或者用 "app"')
    for (const [keystroke, handler] of table ? Object.entries(first) : [[String(first), second]]) {
      if (typeof handler !== 'function') throw type(`keymap.bind：${JSON.stringify(keystroke)} 要给函数`)
      parse(keystroke)
    }
    return () => {}
  },
  load(given: any) {
    let sections = given
    try {
      if (typeof given === 'string') sections = JSON.parse(given)
    } catch (error) {
      throw type(`keymap.load：不是 JSON：${(error as Error).message}`)
    }
    if (!Array.isArray(sections) || sections.some((s) => !s?.bindings || typeof s.bindings !== 'object')) throw type('keymap.load：要给数组，每一项有 `bindings`')
    // 有一处写错就都不登记。
    const ready = sections.flatMap((s) => Object.entries(s.bindings).map(([keystroke, action]) => add(keystroke, action, s.context)))
    ready.forEach((run) => run())
  },
  onAction(name: string, handler: unknown) {
    if (typeof name !== 'string' || !name) throw type('keymap.onAction：要给动作的名字')
    if (typeof handler !== 'function') throw type('keymap.onAction：要给函数')
    return () => {}
  },
  keystrokesFor: (name: string) => [...actions.values()].filter((x) => x.name === name && x.context == null).map((x) => x.keys),
  label,
}
