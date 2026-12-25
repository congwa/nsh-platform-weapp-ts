// `view` 和 `text`。

import { defineElement, listens, type Data, type Node } from '../core/node.ts'
import { env, isText, onUnmount, warnOnce } from '../core/tree.ts'
import { gestureOf, movers } from '../input/touch.ts'
import { STATE } from '../style/tailwind.ts'

const ROLES: Record<string, string> = { button: 'button', link: 'link', image: 'img', imagebutton: 'button', header: 'heading', checkbox: 'checkbox', radio: 'radio', switch: 'switch', adjustable: 'slider', search: 'searchbox', textbox: 'textbox', combobox: 'combobox', menu: 'menu', menuitem: 'menuitem', progressbar: 'progressbar', tab: 'tab', tablist: 'tablist', list: 'list', listitem: 'listitem', alert: 'alert', status: 'status', dialog: 'dialog', alertdialog: 'alertdialog', option: 'option', listbox: 'listbox', tree: 'tree', treeitem: 'treeitem', grid: 'grid', row: 'row', cell: 'gridcell', tooltip: 'tooltip', toolbar: 'toolbar', separator: 'separator' }

/** 无障碍属性；没有时返回 null，用不带这些属性的模板。 */
function aria(node: Node): Data | null {
  const p = node.props
  if (!p.role && !p.accessibilityLabel && !p.accessibilityElementsHidden && !p.accessibilityState && p.importantForAccessibility === undefined && !p.accessibilityValue && p.__expanded === undefined) return null
  const s = node.states
  const flag = (bit: number) => (s & bit ? 'true' : 'false')
  const state = p.accessibilityState || {}
  const v = p.accessibilityValue
  return {
    r: ROLES[p.role] || (p.role && p.role !== 'none' ? p.role : ''),
    l: p.accessibilityLabel || v?.text || '',
    h: !!p.accessibilityElementsHidden || p.importantForAccessibility === 'no-hide-descendants',
    c: 'checked' in state ? (s & STATE.indeterminate ? 'mixed' : flag(STATE.checked)) : '',
    d: !!p.disabled || !!state.disabled,
    s: 'selected' in state ? flag(STATE.selected) : '',
    e: p.__expanded !== undefined ? String(!!p.__expanded) : 'expanded' in state && state.expanded != null ? flag(STATE.expanded) : '',
    n: v?.now ?? '',
    m: v?.min ?? '',
    x: v?.max ?? '',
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
}

defineElement('view', {
  kind: 'v',
  describe(node, out) {
    common(node, out)
    const y = aria(node)
    if (y) {
      out.k = 'a'
      out.y = y
    }
  },
})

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
    if (node.children.some((c) => c.tag !== 'raw' && !isText(c) && !c.away)) {
      out.k = 'b'
      if (sheet.userSelect === 'text' || node.props.selectable) out.z = true
    } else if (sheet.userSelect === 'text' || node.props.selectable) out.k = 'T'
    // 省略号要 `overflow: hidden`，它会让文字在矮的上级里被压扁。
    if (sheet.numberOfLines && sheet.minHeight === undefined && sheet.height === undefined) out.s += 'min-height:min-content;'
    const { fontSize } = sheet
    const p = node.props
    if (p.allowFontScaling === false || p.maxFontSizeMultiplier > 0) out.s += scaleLimit(node, fontSize, sheet.lineHeight)
    if (listens(node, 'onTextLayout')) warnOnce('onTextLayout', '小程序量不到每一行文字，onTextLayout 不会触发')
    if (p.adjustsFontSizeToFit) warnOnce('adjustsFontSizeToFit', '小程序平台不支持 adjustsFontSizeToFit')
    if (p.role || p.accessibilityLabel || p.accessibilityElementsHidden) {
      const y = aria(node)
      if (y) {
        out.y = y
        if (out.k === 't') out.k = 'A'
      }
    }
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
