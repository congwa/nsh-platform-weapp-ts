// 电脑上微信的键盘：按下和抬起 → 快捷键、有焦点的视图、默认动作。手机上不监听。
//
// 微信只在窗口在前面、点过页面以后报告；`<input>`、`<textarea>` 有焦点时不报告，那里的按键归输入框。
// 事件有 `key`、`code`、`altKey`、`shiftKey`（文档写的类型是字符串），没有 Ctrl、Command 和「按住重复」：
// 由这两个键自己的按下和抬起、还没抬起又来一次按下得出。

import { batch } from '../core/reactive.ts'
import { chainOf, contains, emit, listens, walk, type Node } from '../core/node.ts'
import { asked, disabled, focused, input, keyboard, keysOf, pointed, recorders, resetFocus, settle, step, type Modifiers, type Press } from '../core/focus.ts'
import { pressHooks } from '../input/touch.ts'
import { device } from './config.ts'
import { dialogKey } from './dialogs.ts'
import { goBack, topModal, userBack } from './pages.ts'

const MODIFIERS: Record<string, keyof Modifiers> = { Control: 'control', Alt: 'alt', Shift: 'shift', Meta: 'platform', OS: 'platform', AltGraph: 'altGraph' }
export const NAMES: Record<string, string> = { ' ': 'space', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
/** 美式键盘上要按住 Shift 才能打出的字，和不按时的。 */
export const SHIFTED = '~!@#$%^&*()_+{}|:"<>?'
export const BASE = "`1234567890-=[]\\;',./"
export const CODES: Record<string, string> = { Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', Space: 'space' }

/** 统一的写法。别的布局打出的字（`л`、Option 加字母）按美式键盘上那个键算。 */
function strokeOf(key: string, code: string, m: Modifiers): string | null {
  let name: string
  if ([...key].length > 1 || key === ' ') name = NAMES[key] || key.toLowerCase()
  else {
    const low = key.toLowerCase()
    const at = SHIFTED.indexOf(low)
    const base = at >= 0 ? BASE[at] : low
    name = /^[!-~]$/.test(base) && !m.alt ? base : /^(?:Key|Digit|Numpad)(\w)$/.exec(code)?.[1].toLowerCase() || CODES[code] || (/^[!-~]$/.test(base) ? base : '')
  }
  return name && name !== 'dead' && name !== 'unidentified' ? `${m.control ? 'ctrl+' : ''}${m.alt ? 'alt+' : ''}${m.shift ? 'shift+' : ''}${m.platform ? 'cmd+' : ''}${name}` : null
}

export interface Where {
  /** 焦点所在能按的控件，按的是回车或空格：只有 `forFocus` 的绑定能接。 */
  control: boolean
  /** 只问 `overFocused: true` 的，或只问其余的。 */
  over: boolean
  /** 只问比这个节点新的绑定。 */
  after: number
}
/** `keymap` 的绑定：`true` 接了，`false` 运行了但按键继续（`passThrough`），`null` 没有。 */
let bound: (press: Press, where: Where) => boolean | null = () => null
export const setBound = (fn: typeof bound) => void (bound = fn)
/** 检查并统一按键的写法（`captureKeys` 的数组）。 */
const plain = (text: string) => {
  const parts = text.toLowerCase().split('+').map((x) => ({ mod: device.platform === 'mac' ? 'cmd' : 'ctrl', control: 'ctrl', option: 'alt', command: 'cmd', meta: 'cmd', esc: 'escape', return: 'enter', del: 'delete' })[x] || x.replace(/^arrow/, ''))
  const key = parts.pop()
  return ['ctrl', 'alt', 'shift', 'cmd'].filter((m) => parts.includes(m)).map((m) => `${m}+`).join('') + key
}

/** 有焦点的视图或外面启用的视图用 `captureKeys` 留下这个键。 */
function captured(stroke: string | null, text: string | null, upTo: Node | null = null): boolean {
  for (const node of chainOf(focused())) {
    const rule = node.props.captureKeys
    if (rule && !disabled(node)) {
      if (rule === 'all' || (Array.isArray(rule) && stroke && rule.some((x) => plain(String(x)) === stroke))) return true
      if (rule === 'text' && text && text !== ' ') {
        let field: Node = null
        walk(node, (n) => (field ? false : void (n.tag === 'input' && !disabled(n) && !n.props.readonly && (field = n))))
        if (field) return true
      }
    }
    if (node === upTo) break
  }
  return false
}
/** `captureKeys="text"`：打的字交给里面第一个输入框。 */
function handOver(text: string) {
  for (const node of chainOf(focused())) {
    if (node.props.captureKeys !== 'text' || disabled(node)) continue
    let field: Node = null
    walk(node, (n) => (field ? false : void (n.tag === 'input' && !disabled(n) && !n.props.readonly && (field = n))))
    if (!field) continue
    field.focus()
    field.insertText(text)
    return
  }
}

/** 问组件的按键。 */
const ask = (press: Press) => asked().some((node) => keysOf.get(node)?.some((fn) => fn(press)))

/** 键盘按下控件：没有指针，位置是原点，次数是 0。 */
function pressControl(node: Node) {
  const at = { x: 0, y: 0 }
  const event = { position: at, pagePosition: at, modifiers: { ...keyboard.modifiers }, clickCount: 0 }
  for (const name of ['onPressDown', 'onPressUp', 'onPress']) emit(node, name, event)
}
/** 弹出菜单的键：`onContextMenu`，和按住才出来的菜单。 */
function contextMenu() {
  const node = chainOf(focused()).find((n) => !disabled(n) && listens(n, 'onContextMenu', '__hold'))
  if (!node) return
  const { left = 0, top = 0, height = 0 } = node.rect || {}
  const page = { x: left, y: top + height }
  if (node.hears('__hold')) emit(node, '__hold', page)
  else emit(node, 'onContextMenu', { position: { x: 0, y: height }, pagePosition: page, modifiers: { ...keyboard.modifiers }, clickCount: 0 })
}

/** 按键走到哪里算完，照官方的顺序：快捷键、有焦点的视图、默认动作。 */
function down(stroke: string | null, event: any) {
  const m = keyboard.modifiers
  const held = m.control || m.alt || m.platform
  const text = !held && [...event.key].length === 1 ? event.key : null
  if (stroke && !held) input(true)
  if (stroke && dialogKey(stroke)) return
  const node = focused()
  const able = node && node.tag !== 'input' && !disabled(node) ? node : null
  const enter = !held && /^(shift\+)?(enter|space)$/.test(stroke)
  const control = able?.hears('onPress') && enter ? able : null
  if (stroke && !recorders.has(able)) {
    const press: Press = { stroke, repeat: event.repeat }
    const where = { control: !!control, over: true, after: 0 }
    if (bound(press, where)) return
    if (ask(press)) return
    where.over = false
    // 弹出层的 Escape 先关弹出层，除非里面的视图要留下它，或者应用在弹出层打开以后又绑了一个。
    const top = topModal()
    if (stroke === 'escape' && top?.tag === 'overlay' && !(contains(top, node) && captured(stroke, null, top))) {
      if (bound(press, { ...where, after: top.id })) return
      if (!event.repeat) goBack()
      return
    }
    if (bound(press, where)) return
    if (text && ask({ stroke: '', repeat: event.repeat, text })) return
  }
  if (able) {
    event.defaultPrevented = captured(stroke, text)
    for (const n of chainOf(able)) if (!disabled(n)) emit(n, 'onKeyDown', event)
    if (event.defaultPrevented) {
      if (text) handOver(text)
      return
    }
  }
  if (control) return event.repeat ? undefined : pressControl(control)
  if (stroke === 'tab' || stroke === 'shift+tab') return step(m.shift)
  if (event.repeat) return
  if (stroke === 'shift+f10' && device.platform !== 'mac') contextMenu()
  else if (stroke === 'escape') userBack()
}
function up(stroke: string | null, event: any) {
  const node = focused()
  if (!node || node.tag === 'input' || disabled(node)) return
  event.defaultPrevented = captured(stroke, null)
  for (const n of chainOf(node)) if (!disabled(n)) emit(n, 'onKeyUp', event)
}

// 监听 ----------------------------------------------------------------------

/** 没有抬起的键 → 最近一次按下的时间。 */
const holding = new Map<string, number>()
/** 按着 Command 时 macOS 不报告别的键抬起：隔得比自动重复久的，算又按了一次。 */
const REPEAT_MS = 120
const yes = (v: any) => v === true || v === 'true'

function handle(e: any, pressed: boolean) {
  const { key = '', code = '' } = e
  const now = Number(e.timeStamp) || Date.now()
  const m = keyboard.modifiers
  const own = MODIFIERS[key]
  // 漏掉过抬起（切走时松开）时，以事件里写的为准。
  if (e.altKey !== undefined && own !== 'alt') m.alt = yes(e.altKey)
  if (e.shiftKey !== undefined && own !== 'shift') m.shift = yes(e.shiftKey)
  if (own) m[own] = pressed
  const id = code || key.toLowerCase()
  const last = holding.get(id)
  if (pressed) holding.set(id, now)
  else holding.delete(id)
  if (own === 'platform' && !pressed) holding.clear()
  const event = {
    key: key || 'Unidentified', code, modifiers: { ...m }, repeat: pressed && last !== undefined && (!m.platform || !!own || now - last < REPEAT_MS), defaultPrevented: false,
    timestamp: now, cancelled: false, isComposing: false,
  }
  const stroke = own ? null : strokeOf(key, code, m)
  // 上一个键刚关上浮层、还没画完：先把焦点还回去，这个键才不会给错地方。
  settle()
  batch(() => (pressed ? down(stroke, event) : up(stroke, event)))
}
/** 切走以后收不到抬起：都当作松开了，不补报。 */
function letGo() {
  holding.clear()
  for (const name of Object.keys(keyboard.modifiers) as (keyof Modifiers)[]) keyboard.modifiers[name] = false
}

const listeners: [string, any][] = []
const on = (name: string, listener: any) => {
  wx[`on${name}`]?.(listener)
  listeners.push([`off${name}`, listener])
}
export function startKeyboard() {
  keyboard.on = (device.platform === 'windows' || device.platform === 'mac') && typeof wx.onKeyDown === 'function'
  if (!keyboard.on) return
  keyboard.clicks = device.platform === 'windows'
  on('KeyDown', (e: any) => handle(e, true))
  on('KeyUp', (e: any) => handle(e, false))
  on('AppHide', letGo)
}
export function stopKeyboard() {
  for (const [name, listener] of listeners.splice(0)) wx[name]?.(listener)
  letGo()
  resetFocus()
  keyboard.on = keyboard.visible = false
}
pressHooks.push(pointed)
