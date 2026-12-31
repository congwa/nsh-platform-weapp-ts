// ProseMirror 的解析器要读 DOM；小程序的逻辑层没有。
// 这里只有它用到的那几样：节点关系、属性、样式、选择器。

import { parseTree, type Node as Tree } from '../document/html.ts'
import { MAX_COLSPAN, MAX_SLOTS } from './grid.ts'

const DECLARATION = /([-\w]+)\s*:\s*((?:[^;"'(]|"[^"]*"|'[^']*'|\([^)]*\))+)/g

export class Dom {
  nodeType: 1 | 3
  nodeName: string
  nodeValue: string | null = null
  attributes: Record<string, string> = {}
  childNodes: Dom[] = []
  parentNode: Dom | null = null

  constructor(name: string, attributes: Record<string, string> = {}, text?: string) {
    this.nodeType = text === undefined ? 1 : 3
    this.nodeName = text === undefined ? name.toUpperCase() : '#text'
    this.attributes = attributes
    if (text !== undefined) this.nodeValue = text
  }

  get tagName() {
    return this.nodeName
  }
  get tag() {
    return this.nodeName.toLowerCase()
  }
  get ownerDocument() {
    return { createTextNode: (text: string) => new Dom('', {}, text) }
  }
  get firstChild(): Dom | null {
    return this.childNodes[0] || null
  }
  get nextSibling(): Dom | null {
    return this.sibling(1)
  }
  get previousSibling(): Dom | null {
    return this.sibling(-1)
  }
  private sibling(by: number) {
    const list = this.parentNode?.childNodes
    return list?.[list.indexOf(this) + by] || null
  }
  get elements() {
    return this.childNodes.filter((c) => c.nodeType === 1)
  }
  get textContent(): string {
    return this.nodeType === 3 ? this.nodeValue : this.childNodes.map((c) => c.textContent).join('')
  }
  getAttribute(name: string): string | null {
    return this.attributes[name.toLowerCase()] ?? null
  }
  hasAttribute(name: string) {
    return this.getAttribute(name) !== null
  }
  appendChild(child: Dom) {
    if (child.parentNode) child.parentNode.childNodes = child.parentNode.childNodes.filter((c) => c !== child)
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }
  contains(other: Dom | null): boolean {
    for (let n = other; n; n = n.parentNode) if (n === this) return true
    return false
  }
  get style() {
    const all = new Map<string, string>()
    for (const [, name, value] of (this.getAttribute('style') || '').matchAll(DECLARATION)) all.set(name.toLowerCase(), value.replace(/\s*!important\s*$/i, '').trim())
    return { length: all.size, whiteSpace: all.get('white-space') || '', getPropertyValue: (name: string) => all.get(name.toLowerCase()) || '' }
  }
  matches(selector: string): boolean {
    return selector.split(/,(?![^[]*\])/).some((one) => compound(this, one.trim()))
  }
  querySelector(selector: string): Dom | null {
    for (const child of this.elements) {
      if (child.matches(selector)) return child
      const inner = child.querySelector(selector)
      if (inner) return inner
    }
    return null
  }
}

const PIECE = /^(?:([a-zA-Z][\w-]*|\*)|#([\w-]+)|\.([\w-]+)|\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*)?\]|:not\(([^)]*)\))/
/** 后代、子代选择器从右往左对。 */
function compound(dom: Dom, selector: string): boolean {
  const [, ahead, joint, last] = /^(?:(.*?)(\s*>\s*|\s+))?((?:[^\s>[(]|\[[^\]]*\]|\([^)]*\))+)$/.exec(selector) || []
  if (last === undefined) return false
  let rest = last
  while (rest) {
    const m = PIECE.exec(rest)
    if (!m) return false
    rest = rest.slice(m[0].length)
    const [, tag, id, cls, attr, op, a, b, c, not] = m
    if (tag && tag !== '*' && dom.tag !== tag.toLowerCase()) return false
    if (id && dom.getAttribute('id') !== id) return false
    if (cls && !(dom.getAttribute('class') || '').split(/\s+/).includes(cls)) return false
    if (not !== undefined && dom.matches(not)) return false
    if (!attr) continue
    const value = dom.getAttribute(attr)
    if (value === null) return false
    const want = a ?? b ?? c ?? ''
    if (op === '=' ? value !== want : op === '~=' ? !value.split(/\s+/).includes(want) : op === '|=' ? value !== want && !value.startsWith(`${want}-`) : op === '^=' ? !value.startsWith(want) : op === '$=' ? !value.endsWith(want) : op === '*=' ? !value.includes(want) : false) return false
  }
  if (!ahead) return true
  if (joint.includes('>')) return !!dom.parentNode && compound(dom.parentNode, ahead)
  for (let n = dom.parentNode; n; n = n.parentNode) if (compound(n, ahead)) return true
  return false
}

export function readHtml(html: string): Dom {
  if (/^\s*Version:/.test(html)) html = html.slice(Math.max(0, html.indexOf('<')))
  const build = (tree: Tree): Dom => {
    if (!tree.name) return new Dom('', {}, tree.text)
    const dom = new Dom(tree.name, { ...tree.attributes })
    for (const child of tree.children) dom.appendChild(build(child))
    return dom
  }
  const body = build(parseTree(html))
  columnWidths(body)
  return body
}

/** 只认数字；最宽一百万，留两位小数。 */
function widthOf(text: string | null): number {
  const width = text?.trim() ? Number(text) : NaN
  return Number.isFinite(width) ? Math.max(0, Math.round(Math.min(width, 1e6) * 100) / 100) : 0
}
/** 表格的列宽写在 `<colgroup>` 上，格子只认自己的；跨几列的格子写上每一列的。`left` 是还能写多少个。 */
function columnWidths(dom: Dom, left = { slots: MAX_SLOTS }) {
  if (dom.tag === 'table') {
    const widths = dom.elements.filter((c) => c.tag === 'colgroup').flatMap((g) => g.elements.filter((c) => c.tag === 'col').map((c) => widthOf(c.getAttribute('width'))))
    const rows = (part: Dom): Dom[] => part.elements.flatMap((c) => (c.tag === 'tr' ? [c] : /^t(head|body|foot)$/.test(c.tag) ? rows(c) : []))
    if (widths.some(Boolean)) for (const row of rows(dom)) {
      let col = 0
      for (const cell of row.elements.filter((c) => c.tag === 'td' || c.tag === 'th')) {
        const text = cell.getAttribute('colspan') || ''
        const span = /^\s*\d+\s*$/.test(text) ? Math.min(Math.max(1, +text), MAX_COLSPAN) : 1
        if (span <= left.slots && !cell.hasAttribute('data-colwidth') && !cell.hasAttribute('colwidth')) {
          const own = Array.from({ length: span }, (_, i) => widths[col + i] || 0)
          if (own.some(Boolean)) {
            cell.attributes['data-colwidth'] = own.join(',')
            left.slots -= span
          }
        }
        col += span
      }
    }
  }
  for (const child of dom.elements) columnWidths(child, left)
}
