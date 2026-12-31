// `keymap`：快捷键和动作。只有电脑上的微信报告按键（`services/keyboard.ts`），手机上登记了也不会触发。
// 输入框有焦点时微信不报告按键，所以不用区分「正在输入」：`when` 只检查写法。

import { inWindow } from '../core/env.ts'
import { cleanup, getOwner, untracked } from '../core/reactive.ts'
import { keyboard } from '../core/focus.ts'
import { Node } from '../core/node.ts'
import { type } from '../services/check.ts'
import { device } from '../services/config.ts'
import { BASE, setBound, SHIFTED } from '../services/keyboard.ts'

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
  return MODIFIERS.filter(([name]) => mods.has(name)).map((m) => (m[0] === 'cmd' && device.platform === 'windows' ? 'Win+' : m[apple ? 1 : 2])).join('') + (LABEL[key]?.[apple ? 0 : 1] ?? key.toUpperCase())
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

/** 系统自己要用的，绑不了。 */
const RESERVED = [['cmd+q', 'cmd+h', 'alt+cmd+h', 'cmd+m', 'ctrl+cmd+f'], ['ctrl+q', 'alt+f4', 'f11']]

// 登记 ----------------------------------------------------------------------

interface Options { when?: string; scope?: string; repeat?: boolean; passThrough?: boolean; forFocus?: boolean; overFocused?: boolean | 'pointer' }
/** `born` 是登记时最新的节点编号：比它小的节点先有。 */
interface Binding { keys: string; run(): void; options: Options; born: number }
/** 从旧到新。 */
const bindings: Binding[] = []

interface Action { keys: string; name: string | null; args: any; context?: string }
/** 按键（带上生效的地方）→ 动作；`name` 为空是取消。 */
const table = new Map<string, Action>()
/** 第一次用到时先装上官方默认表里在根上的那一个。 */
function actions() {
  if (!table.size) {
    const keys = plain(parse('mod+shift+p'))
    table.set(`\n${keys}`, { keys, name: 'command::Toggle', args: null })
  }
  return table
}
const handlers: { name: string; run: (e: any) => void }[] = []

const NAME = /^\w+::[A-Z]\w*$/
function checkName(name: unknown) {
  if (typeof name !== 'string' || !NAME.test(name)) throw type(`${JSON.stringify(name)} 不是动作的名字：写成 namespace::Name，比如 "editor::Rename"`)
}
/** 动作生效的地方：名字、`==`、`!=`、`!`、`&&`、`||`、括号。元素还没有自己的地方，写了的都不触发，只检查写法。 */
function checkContext(text: unknown) {
  if (text === undefined || text === null) return
  let rest = String(text)
  // 从里到外把每一项换成 `x`，最后只剩一个。
  const reduce = (pattern: RegExp, to: string) => {
    for (let before = ''; before !== rest; ) rest = (before = rest).replace(pattern, to)
  }
  rest = rest.replace(/[\w.-]+(\s*[!=]=\s*[\w.-]+)?/g, 'x')
  reduce(/\s*(?:!\s*x|\(\s*x\s*\)|x\s*(?:&&|\|\|)\s*x)\s*/, 'x')
  if (typeof text !== 'string' || rest.trim() !== 'x') throw type(`${JSON.stringify(text)} 不是动作生效的地方`)
}
/** 检查好，返回登记它的函数。 */
function add(keystroke: string, action: any, where?: string) {
  const [name, args = null] = Array.isArray(action) ? action : [action]
  if (name !== null) checkName(name)
  checkContext(where)
  const keys = plain(parse(keystroke))
  return () => {
    const key = `${where ?? ''}\n${keys}`
    // 后登记的排在后面。
    actions().delete(key)
    table.set(key, { keys, name, args, context: where })
  }
}
const drop = <T>(list: T[], item: T) => {
  const off = () => {
    const at = list.indexOf(item)
    if (at >= 0) list.splice(at, 1)
  }
  // 组件里登记的跟着组件去掉。
  if (getOwner()) cleanup(off)
  return off
}

setBound(({ stroke, repeat }, { control, over, after }) => {
  for (const { keys, run, options, born } of [...bindings].reverse()) {
    if (keys !== stroke || born <= after || (options.overFocused === true) !== over) continue
    // 回车和空格归有焦点的控件；`forFocus` 是它自己的，`"pointer"` 能拿走点击给的焦点上的。
    if (control && !options.forFocus && !over && !(options.overFocused === 'pointer' && !keyboard.visible)) continue
    if (!repeat || options.repeat) run()
    if (!options.passThrough) return true
  }
  if (over || control || after) return null
  for (const { keys, name, args, context: where } of [...actions().values()].reverse()) {
    if (keys !== stroke || where != null) continue
    const handler = name && [...handlers].reverse().find((h) => h.name === name)
    if (!handler) return null
    if (!repeat) handler.run({ action: name, args, keystroke: keys })
    return true
  }
  return null
})

const plainObject = (value: any) => value === undefined || value === null || typeof value === 'object'
export const keymap = {
  bind(first: any, second?: any, third?: any): any {
    if (first === null || first === undefined) throw type('keymap.bind：要给按键，或者 { [按键]: 函数 }')
    const many = typeof first === 'object'
    const options = many ? second : third
    if (!plainObject(options)) throw type('keymap.bind：选项要是对象')
    if (!many && (typeof second === 'string' || second === null)) return add(String(first), second, options?.context)()
    if (![undefined, 'always', 'notEditing'].includes(options?.when)) throw type('keymap.bind：`when` 要是 "always" 或 "notEditing"')
    if (![undefined, 'app', 'window'].includes(options?.scope)) throw type('keymap.bind：`scope` 要是 "app" 或 "window"')
    if (typeof options?.overFocused === 'string' && options.overFocused !== 'pointer') throw type('keymap.bind：`overFocused` 要是布尔值或 "pointer"')
    if (options?.scope === 'window' && !inWindow()) throw type('keymap.bind：`scope: "window"` 要写在 <Window> 里面的组件里，或者用 "app"')
    const born = new Node('raw').id
    const ready = (many ? Object.entries(first) : [[String(first), second]]).map(([keystroke, handler]): Binding => {
      if (typeof handler !== 'function') throw type(`keymap.bind：${JSON.stringify(keystroke)} 要给函数`)
      const keys = plain(parse(keystroke))
      if (RESERVED[isApple() ? 0 : 1].includes(keys)) throw type(`keymap.bind：${JSON.stringify(keystroke)} 是系统自己要用的`)
      return { keys, run: () => untracked(() => handler({ keystroke })), options: options || {}, born }
    })
    bindings.push(...ready)
    const offs = ready.map((b) => drop(bindings, b))
    return () => offs.forEach((off) => off())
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
    checkName(name)
    if (typeof handler !== 'function') throw type('keymap.onAction：要给函数')
    const own = { name, run: (e: any) => untracked(() => handler(e)) }
    handlers.push(own)
    return drop(handlers, own)
  },
  keystrokesFor: (name: string) => [...actions().values()].filter((x) => x.name === name && x.context == null).map((x) => x.keys),
  label,
}
