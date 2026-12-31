// 键盘焦点：现在在哪里，Tab 走到哪里，弹窗打开和关上时怎么换。
// 只有电脑上的微信报告按键（`services/keyboard.ts` 打开 `keyboard.on`）；手机上只有输入框得到焦点，这里只记着是哪个。

import { batch } from './reactive.ts'
import { chainOf, contains, defineCommands, elementOf, emit, isNode, type Node } from './node.ts'
import { afterCommit, root, rtlAbove, setStates } from './tree.ts'
import { STATE } from '../style/tailwind.ts'

export interface Modifiers { control: boolean; alt: boolean; shift: boolean; platform: boolean; altGraph: boolean }
export const keyboard = {
  /** 有键盘接口：视图能得到焦点。 */
  on: false,
  /** 最近一次输入来自键盘：焦点要显示出来（`focus-visible`）。 */
  visible: false,
  /** 点击把焦点交给按下的控件：Windows 是这样，macOS 不是。 */
  clicks: false,
  /** 按着的修饰键。 */
  modifiers: { control: false, alt: false, shift: false, platform: false, altGraph: false } as Modifiers,
}

/** 一次按键。`stroke` 是统一的写法（`ctrl+alt+shift+cmd+k`）。 */
export interface Press { stroke: string; repeat: boolean; /** 没有快捷键接的字，`stroke` 是空的。 */ text?: string }
/** 组件给一个节点登记的按键：焦点在它里面时先问它，返回 true 就到此为止。 */
export const keysOf = new WeakMap<Node, ((press: Press) => boolean)[]>()

/** 正在录快捷键的视图：有焦点时按键只归它，快捷键和别的组件都不接。 */
export const recorders = new WeakSet<Node>()

/** 组合件（标签页、工具栏……）里谁是停靠点、焦点丢了给谁，由组件回答。 */
export interface Stop { here(): boolean; heir?(): Node | null }
const rules = new WeakMap<Node, Stop>()
export const setStop = (node: Node, rule: Stop) => void rules.set(node, rule)

let current: Node | null = null
/** 有焦点的视图自己没了，不是应用或用户拿走的：它所在的浮层随后关上时，焦点照样还回去。 */
let lost = false
export const focused = () => current
export const focusIn = (node: Node | null) => !!node && !!current && contains(node, current)

/** 自己或外面的视图被禁用。弹窗里的不受下面的页面影响。 */
export function disabled(node: Node) {
  for (let n: Node | null = node; n; n = n.parent) {
    if (n.states & STATE.disabled || n.props.disabled) return true
    if (layer(n)) return false
  }
  return false
}
const layer = (node: Node) => node.tag === 'overlay' || node.tag === 'modal'

/** 书写方向：自己写了的，或者外面定下的。 */
export const rtlOf = (node: Node) => (node.sheet.direction === 'rtl' || (node.sheet.direction !== 'ltr' && rtlAbove(node)))

// 状态和事件 ----------------------------------------------------------------

/** 视图有提示时，焦点到了、离开了告诉它；`shown` 是键盘移过来的。 */
export const watching = new WeakMap<Node, (shown: boolean) => void>()
/** 得到或失去焦点：先改状态，再报 `onFocus` / `onBlur`。焦点在里面走动时，外面的不变，也不报 `onFocusIn` / `onFocusOut`。 */
export function mark(node: Node, on: boolean) {
  // 能输入的地方，焦点总是显示出来（和 CSS 的 `:focus-visible` 一样）。
  const show = !on || keyboard.visible || node.tag === 'input'
  setStates(node, STATE.focused | (show ? STATE.focusVisible : 0), on)
  const around = chainOf(node).filter((n) => !!(n.states & STATE.focusWithin) !== on && (on || !focusIn(n)))
  for (const n of around) setStates(n, STATE.focusWithin, on)
  emit(node, on ? 'onFocus' : 'onBlur')
  watching.get(node)?.(on && show)
  for (const n of around) emit(n, on ? 'onFocusIn' : 'onFocusOut')
}
/** 焦点到了 `next`，没有就是哪里都不在。输入框的焦点由微信来报，它自己调用 `mark`。 */
export function moved(next: Node | null) {
  const last = current
  if (next === last) return
  if (keyboard.on) note()
  current = next
  lost = false
  batch(() => {
    // 先报失去，再报得到。
    if (last && last.tag !== 'input') mark(last, false)
    else if (last?.own?.focus && next?.tag !== 'input') last.blur()
    if (next && next.tag !== 'input') mark(next, true)
  })
}
/** 最近一次输入来自键盘，还是指针。 */
export function input(byKeyboard: boolean) {
  if (keyboard.visible === byKeyboard) return
  keyboard.visible = byKeyboard
  if (current && current.tag !== 'input') setStates(current, STATE.focusVisible, byKeyboard)
}

/** 焦点给 `node`；给不了时不变。 */
export function focus(node: Node | null) {
  if (!node || node === current) return
  if (node.tag === 'input') return node.focus()
  if (keyboard.on && node.mounted && !disabled(node) && shown(node)) moved(node)
}
export function blur(node: Node | null = current) {
  if (!node || node !== current) return
  if (node.tag === 'input') node.blur()
  else moved(null)
}
defineCommands('*', { focus: (node) => focus(node), blur: (node) => blur(node) })

// 停靠点 --------------------------------------------------------------------

/**
 * 按键先问谁：打开着的、焦点不在里面的浮层（从上往下，到弹窗为止），再从有焦点的节点往外。
 * 列表、菜单打开时焦点留在触发器上，按键归它们。
 */
export function asked(): Node[] {
  const chain = chainOf(current)
  const out: Node[] = []
  for (const node of [...layers()].reverse()) {
    if (node.props.closing) continue
    if (chain.includes(node)) break
    out.push(node)
    if (traps(node)) return out
  }
  return [...out, ...chain]
}

/** 弹窗：打开着的时候焦点只在它里面。 */
export const traps = (node: Node) => !node.props.closing && (node.tag === 'modal' || !!node.props.__modal)
let layers: () => readonly Node[] = () => []
/** 浮层和弹层，按出现的先后。 */
export const setLayers = (fn: typeof layers) => void (layers = fn)
const trap = () => layers().filter(traps).pop() || null

const hides = (node: Node) => node.sheet.display === 'none' || node.sheet.visibility === 'hidden' || !!node.props.closing
/** 栈里只有最上面的一屏看得见。 */
const covered = (node: Node) => node.tag === 'screen' && node.parent?.tag === 'stack' && node.parent.children.filter((n) => n.tag === 'screen' && !n.own?.popped).pop() !== node
const shown = (node: Node) => node.mounted && !chainOf(node).some((n) => hides(n) || covered(n))

export function isStop(node: Node): boolean {
  const { focusable } = node.props
  if (node.tag === 'raw' || disabled(node)) return false
  if (node.tag === 'input') return focusable ?? !node.props.readonly
  return focusable !== false && (rules.get(node)?.here() ?? (focusable === true || node.hears('onPress')))
}
/** 停靠点的先后：跟着树走，浮层里的接在它的锚点后面。 */
export function stops(within: Node, also: Node | null = null): Node[] {
  const hung = new Map<Node, Node[]>()
  const out: Node[] = []
  for (const node of layers()) {
    const { anchor } = node.props
    if (node.tag !== 'overlay' || !isNode(anchor) || !anchor.mounted || contains(node, anchor)) continue
    hung.set(anchor, [...(hung.get(anchor) || []), node])
  }
  const placed = new Set([...hung.values()].flat())
  const visit = (node: Node, again = false) => {
    if ((placed.has(node) && !again) || hides(node) || covered(node) || !node.mounted) return
    if (node === also || isStop(node)) out.push(node)
    for (const child of elementOf(node).children?.(node) || node.children) visit(child)
    for (const float of hung.get(node) || []) visit(float, true)
  }
  visit(within, true)
  return out
}
/** Tab 的范围：最上面的弹窗，没有时是整个界面。 */
export const scope = () => trap() || root
/** 往后（往前）一个停靠点，到头绕回来。`without`：正在关的菜单，从它的触发器 `from` 接着走。 */
export function step(back: boolean, from = current, without: Node | null = null) {
  const list = stops(scope(), from).filter((n) => !without || !contains(without, n))
  const at = from ? list.indexOf(from) : -1
  const next = at < 0 ? list[back ? list.length - 1 : 0] : list[(at + (back ? -1 : 1) + list.length) % list.length]
  if (!next || next === current) return
  focus(next)
  if (next.tag !== 'raw') next.reveal({ vertical: 'nearest', animated: false })
}

// 跟着界面变 ----------------------------------------------------------------

/** 打开着的弹窗和浮层，和打开之前焦点在哪里。 */
let opened: { node: Node; modal: boolean; before: Node | null }[] = []
/** 点在哪里（`input/touch.ts`）：点击不给视图焦点，并且收回键盘给的；Windows 上给能按的那个。 */
export function pointed(chain: Node[]) {
  if (!keyboard.on) return
  lost = false
  input(false)
  if (chain[0]?.tag === 'input' || chain.some((n) => n.props.focusable === false)) return
  const target = keyboard.clicks ? chain.find(isStop) : null
  if (target) focus(target)
  else if (current && current.tag !== 'input') moved(null)
}

/** 记下新打开的，和这时焦点在哪里。 */
function note() {
  for (const node of layers()) {
    if (node.props.closing || opened.some((o) => o.node === node)) continue
    opened.push({ node, modal: traps(node), before: current && contains(node, current) ? null : current })
  }
}
/** 界面变了以后把焦点放到该在的地方。只看节点树：画完以后算一次，按键来得比画完早时先算（`services/keyboard.ts`）。 */
export function settle() {
  if (!keyboard.on) return
  const now = layers().filter((n) => !n.props.closing)
  let back: Node | null = null
  for (const { node, modal, before } of opened.filter((o) => !now.includes(o.node)).reverse()) {
    opened = opened.filter((o) => o.node !== node)
    // 上面还有弹窗：它要还给的在关掉的里面时，换成更早的。
    for (const above of opened) if (above.before && contains(node, above.before)) above.before = before
    // 浮层关上时焦点在里面才还；弹窗盖着全部，焦点没有去别处就还。
    if (current ? !current.mounted || contains(node, current) : modal || lost) back = before
  }
  note()
  const top = trap()
  if (current && (!shown(current) || disabled(current) || (top && !contains(top, current)))) {
    const heir = current.mounted && disabled(current) ? rules.get(current)?.heir?.() : null
    if (heir) return focus(heir)
    moved(null)
    lost = true
  }
  if (back && !current && isStop(back) && (!top || contains(top, back))) focus(back)
}
afterCommit.push(settle)

export function resetFocus() {
  current = null
  lost = false
  opened = []
}
