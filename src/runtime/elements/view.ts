// `view` 和 `text`。

import { defineElement, listens, Node, type Data } from '../core/node.ts'
import { beforeCommit, env, isText, onUnmount, touch, warnOnce } from '../core/tree.ts'
import { gestureOf, movers } from '../input/touch.ts'
import { STATE } from '../style/tailwind.ts'

const ROLES: Record<string, string> = { button: 'button', link: 'link', image: 'img', imagebutton: 'button', header: 'heading', checkbox: 'checkbox', radio: 'radio', switch: 'switch', adjustable: 'slider', search: 'searchbox', textbox: 'textbox', combobox: 'combobox', menu: 'menu', menuitem: 'menuitem', progressbar: 'progressbar', tab: 'tab', tablist: 'tablist', list: 'list', listitem: 'listitem', alert: 'alert', status: 'status', dialog: 'dialog', alertdialog: 'alertdialog', option: 'option', listbox: 'listbox', tree: 'tree', treeitem: 'treeitem', grid: 'grid', row: 'row', cell: 'gridcell', tooltip: 'tooltip', toolbar: 'toolbar', separator: 'separator', splitter: 'separator' }

/** 子树里的文字。 */
export const wordsIn = (node: Node): string =>
  node.tag === 'raw' ? String(node.props.text ?? '') : node.props.accessibilityLabel || node.children.map(wordsIn).filter((x) => x.trim()).join(isText(node) ? '' : ' ')

/** 读法跟着别处文字的元素（引用的说明、合成一个来读的），和已经发出去的读法：文字变了要重发。 */
const described = new Map<Node, string>()
onUnmount.push((node) => void described.delete(node))
beforeCommit.push(() => {
  for (const [node, was] of described) if (labelOf(node) !== was) touch(node)
})

/** 有取值范围的元素。 */
const RANGES = new Set(['adjustable', 'progressbar', 'spinbutton', 'scrollbar', 'separator', 'splitter'])
/**
 * 读出来的名字。小程序没有单独的说明，接在名字后面；取值文字只有滑块、进度条这类元素会读
 * （`aria-valuetext`），别的也接在后面。有说明、没有名字的用里面的文字；`accessible` 把里面的合成一个来读，也用里面的文字。
 */
export function labelOf(node: Node): string {
  const { accessible, accessibilityLabel, accessibilityValue, accessibilityDescribedBy: by, accessibilityDescription, accessibilityHint, placeholder } = node.props
  const more = [(by instanceof Node && by.mounted && wordsIn(by)) || accessibilityDescription, accessibilityHint].filter(Boolean)
  // 输入框里写着的、`aria-valuenow` 里有的，不用再读一遍。
  const said = node.tag === 'input' ? node.own?.typed : accessibilityValue?.now
  const value = accessibilityValue?.text === String(said) || RANGES.has(node.props.role) ? '' : accessibilityValue?.text
  const name = [accessibilityLabel, value].filter(Boolean)
  const whole = accessible === true && !accessibilityLabel && !isText(node)
  const label = [...(whole ? [wordsIn(node), value] : name.length || !more.length ? name : [wordsIn(node) || placeholder]), ...more].filter(Boolean).join('，')
  if (by || whole) described.set(node, label)
  else described.delete(node)
  return label
}

/** 无障碍属性；没有时返回 null，用不带这些属性的模板。 */
function aria(node: Node): Data | null {
  const p = node.props
  if (!p.role && p.accessible !== true && !p.accessibilityLabel && !p.accessibilityElementsHidden && !p.accessibilityState && p.importantForAccessibility === undefined && !p.accessibilityValue && p.__expanded === undefined && !p.accessibilityDescription && !p.accessibilityDescribedBy && !p.accessibilityHint) return null
  const s = node.states
  const flag = (bit: number) => (s & bit ? 'true' : 'false')
  const state = p.accessibilityState || {}
  const v = p.accessibilityValue
  return {
    r: ROLES[p.role] || (p.role && p.role !== 'none' ? p.role : node.tag === 'image' && p.accessibilityLabel ? 'img' : ''),
    l: labelOf(node),
    h: !!p.accessibilityElementsHidden || p.importantForAccessibility === 'no-hide-descendants',
    c: 'checked' in state ? (s & STATE.indeterminate ? 'mixed' : flag(STATE.checked)) : '',
    d: !!p.disabled || !!state.disabled,
    s: 'selected' in state ? flag(STATE.selected) : '',
    e: p.__expanded !== undefined ? String(!!p.__expanded) : 'expanded' in state && state.expanded != null ? flag(STATE.expanded) : '',
    p: !!state.hasPopup,
    n: v?.now ?? '',
    m: v?.min ?? '',
    x: v?.max ?? '',
    // 下面几个少见，没有就不发。
    ...(v?.text && RANGES.has(p.role) && { t: String(v.text) }),
    ...(state.pressed != null && { a: String(state.pressed) }),
    ...(state.current && { u: String(state.current) }),
    ...(state.busy && { b: true }),
    ...(state.invalid && { i: true }),
  }
}

function slopOf(node: Node): string {
  const slop = node.props.hitSlop
  if (!slop) return ''
  const side = (name: string) => Math.max(0, typeof slop === 'number' ? slop : slop[name] || 0)
  const [t, r, b, l] = ['top', 'right', 'bottom', 'left'].map(side)
  return t || r || b || l ? `top:${-t}px;right:${-r}px;bottom:${-b}px;left:${-l}px` : ''
}

/** 所有元素都有的字段：手势、扩大的点击区。 */
export function common(node: Node, out: Data) {
  const g = gestureOf(node)
  // 1：移动由页面收集，滚动照常；2：在这里接住，外面不滚。
  if (g === 1) movers.add(node)
  else movers.delete(node)
  if (g === 2) out.g = true
  const q = slopOf(node)
  if (q) out.q = q
  const y = aria(node)
  if (!y) return
  out.y = y
  // 弹层、浮层、一屏也是视图：换成带无障碍属性的模板。
  if (out.k === 'v') out.k = 'a'
}

defineElement('view', {
  kind: 'v',
  describe(node, out) {
    common(node, out)
  },
  prop(node, name) {
    if ((name === 'contextMenu' || name === 'selectionMenu') && node.props.selectable) warnOnce(`view.${name}`, `选中文字后的菜单由微信显示，不能加应用的项：<View selectable> 的 ${name} 不起作用`)
  },
})

/** 在 `<View selectable>` 里面：那里的文字都能选。 */
function inSelectable(node: Node): boolean {
  for (let n: Node | null = node; n && !n.away; n = n.parent) if (n.parent?.tag === 'view' && n.parent.props.selectable) return true
  return false
}

const DOWN: Record<string, string> = { center: 'center', bottom: 'flex-end' }

defineElement('text', {
  kind: 't',
  text: true,
  describe(node, out, sheet) {
    if (isText(node.parent) && !node.away) {
      // 段落里的一段：行内显示，没有自己的盒子。
      out.k = 'u'
      // 行高由段落定；小一号的字带着同样的行高会把这一行撑高。
      if (sheet.lineHeight === undefined) for (let n = node.parent; isText(n); n = n.parent) if (n.sheet.lineHeight !== undefined) {
        if (sheet.fontSize !== undefined && sheet.fontSize !== n.sheet.fontSize) out.s = 'line-height:0'
        break
      }
      return
    }
    common(node, out)
    // 微信的 `<text>` 里只能放文字：混着别的元素时换成视图。
    const mixed = node.children.some((c) => c.tag !== 'raw' && !isText(c) && !c.away)
    const down = sheet.display === 'none' ? undefined : DOWN[sheet.textAlignVertical as string]
    // 文字外面再包一层，才能在比它高的盒子里往下放。限了行数、混着别的元素时包不了，新的 WebView 用 `align-content` 也行。
    const wrapped = down && !mixed && !sheet.numberOfLines
    if (sheet.userSelect === 'text' || node.props.selectable || (sheet.userSelect !== 'none' && inSelectable(node))) out.z = true
    if (mixed) out.k = 'b'
    else if (out.z || wrapped) out.k = 'T'
    if (down) out.s += wrapped ? `display:flex;flex-direction:column;justify-content:${down};` : `align-content:${down};-webkit-box-pack:${down.replace('flex-', '')};`
    // 省略号要 `overflow: hidden`，它会让文字在矮的上级里被压扁。
    if (sheet.numberOfLines && sheet.minHeight === undefined && sheet.height === undefined) out.s += 'min-height:min-content;'
    const { fontSize } = sheet
    const p = node.props
    if (p.allowFontScaling === false || p.maxFontSizeMultiplier > 0) out.s += scaleLimit(node, fontSize, sheet.lineHeight)
    if (listens(node, 'onTextLayout')) warnOnce('onTextLayout', '小程序量不到每一行文字，onTextLayout 不会触发')
    if (p.adjustsFontSizeToFit) warnOnce('adjustsFontSizeToFit', '小程序平台不支持 adjustsFontSizeToFit')
    if (out.y && out.k === 't') out.k = 'A'
  },
})

function scaleLimit(node: Node, fontSize: any, lineHeight: any): string {
  const limit = node.props.allowFontScaling === false ? 1 : node.props.maxFontSizeMultiplier
  const { fontScale } = env
  if (fontScale <= limit) return ''
  return (typeof fontSize === 'number' ? `font-size:${fontSize * limit}px;` : '') + (typeof lineHeight === 'number' ? `line-height:${lineHeight * limit}px` : '')
}

defineElement('raw', { kind: 'x' })

onUnmount.push((node) => void movers.delete(node))
