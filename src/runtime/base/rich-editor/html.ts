// HTML 和文档互转。

import { DOMParser, Fragment, Slice, type ContentMatch, type Mark, type Node, type NodeType, type ResolvedPos, type Schema } from 'prosemirror-model'
import { splitHtml } from './block-image.ts'
import { Dom, readHtml } from './dom.ts'
import { ownAttrs, textOf, type Attr, type Output } from './schema.ts'

/** `white-space: pre-wrap` 里的块保留空白，只有空白的也留着；写在行内元素上的只管它自己。 */
class Parser extends DOMParser {
  matchTag(dom: any, context: any, after?: any) {
    const rule = (DOMParser.prototype as any).matchTag.call(this, dom, context, after)
    const type = rule?.node && this.schema.nodes[rule.node]
    // 已经连换行都保留的（`options` 里的 2）照旧。
    if (!type || type.isInline || !context.localPreserveWS || rule.preserveWhitespace != null || rule.consuming === false || type.whitespace === 'pre' || context.top.options & 2) return rule
    return { ...rule, preserveWhitespace: true }
  }
}
const parsers = new WeakMap<Schema, Parser>()
const parserOf = (schema: Schema) => {
  if (!parsers.has(schema)) parsers.set(schema, new Parser(schema, (DOMParser as any).schemaRules(schema)))
  return parsers.get(schema)
}

export function docFromHtml(schema: Schema, html: string): Node {
  return parserOf(schema).parse(splitHtml(schema, readHtml(html)) as any)
}

/** `insertContent(html, 'html')`：标签之间的换行去掉，文字里的空白留着。 */
export function insertFragment(schema: Schema, html: string): Fragment {
  const body = splitHtml(schema, readHtml(html))
  const strip = (dom: Dom) => {
    dom.childNodes = dom.childNodes.filter((c) => c.nodeType !== 3 || !/^\n(\s\s)?$/.test(c.nodeValue))
    dom.elements.forEach(strip)
  }
  strip(body)
  return parserOf(schema).parseSlice(body as any, { preserveWhitespace: 'full' }).content
}

// 粘贴 ----------------------------------------------------------------------

/** 按光标所在的地方读粘贴的 HTML。复制时记下的开口（`data-pm-slice`）照着还原。 */
export function pastedSlice(schema: Schema, html: string, context: ResolvedPos): Slice {
  let dom = splitHtml(schema, readHtml(html))
  const marked = dom.querySelector('[data-pm-slice]')
  const data = marked && /^(\d+) (\d+)(?: -(\d+))? (.*)/.exec(marked.getAttribute('data-pm-slice'))
  if (data) for (let i = +(data[3] || 0); i > 0 && dom.elements.length; i--) dom = dom.elements[0]
  const parser = parserOf(schema)
  const slice = parser.parseSlice(dom as any, {
    preserveWhitespace: !!data, context,
    ...(data ? {} : { ruleFromNode: (d: any) => (d.nodeName === 'BR' && !d.nextSibling && d.parentNode && !INLINE.has(d.parentNode.tag) ? { ignore: true } : null) }),
  } as any)
  if (data) return addContext(closeSlice(slice, +data[1], +data[2]), data[4], schema)
  const max = Slice.maxOpen(normalizeSiblings(slice.content, context), true)
  if (!max.openStart && !max.openEnd) return max
  let openStart = 0
  let openEnd = 0
  for (let n = max.content.firstChild; openStart < max.openStart && n && !n.type.spec.isolating; openStart++, n = n.firstChild);
  for (let n = max.content.lastChild; openEnd < max.openEnd && n && !n.type.spec.isolating; openEnd++, n = n.lastChild);
  return closeSlice(max, openStart, openEnd)
}
const INLINE = new Set('a abbr acronym b cite code del em i ins kbd label output q ruby s samp span strong sub sup time u tt var'.split(' '))

function normalizeSiblings(fragment: Fragment, context: ResolvedPos): Fragment {
  if (fragment.childCount < 2) return fragment
  for (let d = context.depth; d >= 0; d--) {
    let match: ContentMatch | null = context.node(d).contentMatchAt(context.index(d))
    let last: readonly NodeType[] | undefined
    let result: Node[] | null = []
    fragment.forEach((node) => {
      if (!result) return
      const wrap = match.findWrapping(node.type)
      if (!wrap) return void (result = null)
      const joined = result.length && last?.length ? addToSibling(wrap, last, node, result[result.length - 1], 0) : null
      if (joined) return void (result[result.length - 1] = joined)
      if (result.length) result[result.length - 1] = closeRight(result[result.length - 1], last.length)
      const wrapped = withWrappers(node, wrap)
      result.push(wrapped)
      match = match.matchType(wrapped.type)
      last = wrap
      if (!match) result = null
    })
    if (result) return Fragment.from(result)
  }
  return fragment
}
function withWrappers(node: Node, wrap: readonly NodeType[], from = 0) {
  for (let i = wrap.length - 1; i >= from; i--) node = wrap[i].create(null, Fragment.from(node))
  return node
}
function addToSibling(wrap: readonly NodeType[], last: readonly NodeType[], node: Node, sibling: Node, depth: number): Node | null {
  if (depth >= wrap.length || depth >= last.length || wrap[depth] !== last[depth]) return null
  const inner = sibling.lastChild && addToSibling(wrap, last, node, sibling.lastChild, depth + 1)
  if (inner) return sibling.copy(sibling.content.replaceChild(sibling.childCount - 1, inner))
  const match = sibling.contentMatchAt(sibling.childCount)
  return match.matchType(depth === wrap.length - 1 ? node.type : wrap[depth + 1]) ? sibling.copy(sibling.content.append(Fragment.from(withWrappers(node, wrap, depth + 1)))) : null
}
function closeRight(node: Node, depth: number): Node {
  if (!depth || !node.lastChild) return node
  const inner = node.content.replaceChild(node.childCount - 1, closeRight(node.lastChild, depth - 1))
  return node.copy(inner.append(node.contentMatchAt(node.childCount).fillBefore(Fragment.empty, true) || Fragment.empty))
}
function closeRange(fragment: Fragment, side: number, from: number, to: number, depth: number, openEnd: number): Fragment {
  const node = side < 0 ? fragment.firstChild : fragment.lastChild
  let inner = node.content
  if (fragment.childCount > 1) openEnd = 0
  if (depth < to - 1) inner = closeRange(inner, side, from, to, depth + 1, openEnd)
  if (depth >= from) inner = side < 0 ? (node.contentMatchAt(0).fillBefore(inner, openEnd <= depth) || Fragment.empty).append(inner) : inner.append(node.contentMatchAt(node.childCount).fillBefore(Fragment.empty, true) || Fragment.empty)
  return fragment.replaceChild(side < 0 ? 0 : fragment.childCount - 1, node.copy(inner))
}
function closeSlice(slice: Slice, openStart: number, openEnd: number): Slice {
  if (openStart < slice.openStart) slice = new Slice(closeRange(slice.content, -1, openStart, slice.openStart, 0, slice.openEnd), openStart, slice.openEnd)
  if (openEnd < slice.openEnd) slice = new Slice(closeRange(slice.content, 1, openEnd, slice.openEnd, 0, 0), slice.openStart, openEnd)
  return slice
}
function addContext(slice: Slice, context: string, schema: Schema): Slice {
  if (!slice.size) return slice
  let list: any[]
  try {
    list = JSON.parse(context)
  } catch {
    return slice
  }
  let { content, openStart, openEnd } = slice
  // 剪贴板里写什么都行：套得太深就到此为止。
  for (let i = list.length - 2; i >= 0 && Math.max(openStart, openEnd) < 256; i -= 2) {
    const type = schema.nodes[list[i]]
    if (!type || type.hasRequiredAttrs()) break
    content = Fragment.from(type.create(list[i + 1], content))
    openStart++
    openEnd++
  }
  return new Slice(content, openStart, openEnd)
}

// 写出 ----------------------------------------------------------------------

const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))
const nameOk = (name: string) => /^[a-zA-Z][\w:.-]*$/.test(name)
const escape = (text: string, attr = false) => text.replace(/[&\u00a0"<>]/g, (c) => (c === '&' ? '&amp;' : c === '\u00a0' ? '&nbsp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : attr ? '&quot;' : c))

class El {
  tag: string
  attrs = new Map<string, string>()
  children: (El | string)[] = []
  constructor(tag: string) {
    this.tag = tag
  }
  set(name: string, value: string) {
    if (name === 'class') this.attrs.set('class', [...new Set(`${this.attrs.get('class') || ''} ${value}`.split(/\s+/).filter(Boolean))].join(' '))
    else if (name === 'style') for (const d of value.split(';')) this.style(d.slice(0, d.indexOf(':')), d.includes(':') ? d.slice(d.indexOf(':') + 1) : '')
    else this.attrs.set(name, value)
  }
  style(prop: string, value: string) {
    prop = prop.trim()
    value = value.trim()
    if (!prop || !value || /[;{}]/.test(value)) return
    const all = new Map((this.attrs.get('style') || '').split(';').filter((d) => d.includes(':')).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()] as [string, string]))
    all.set([...all.keys()].find((k) => k.toLowerCase() === prop.toLowerCase()) || prop, value)
    this.attrs.set('style', [...all].map(([k, v]) => `${k}: ${v};`).join(' '))
  }
  html(): string {
    const open = `<${this.tag}${[...this.attrs].map(([k, v]) => ` ${k}="${escape(v, true)}"`).join('')}>`
    return VOID.has(this.tag) ? open : `${open}${this.children.map((c) => (typeof c === 'string' ? escape(c) : c.html())).join('')}</${this.tag}>`
  }
}

/** @returns 根，和放内容的地方 */
function build(spec: Output, attrs: Record<string, any>, source: any, inline: boolean, depth = 0): { out: El | string; hole: El | null } | null {
  if (typeof spec === 'function') return depth < 8 ? build(spec(source, inline), attrs, source, inline, depth + 1) : null
  if (typeof spec === 'string') return { out: spec, hole: null }
  if (!spec) return null
  if (!Array.isArray(spec)) return { out: attrs[spec.attr] == null ? '' : textOf(attrs[spec.attr]), hole: null }
  const [tag, ...rest] = spec
  const el = new El(nameOk(tag) ? tag.toLowerCase() : 'span')
  let hole: El | null = null
  if (rest[0] && typeof rest[0] === 'object' && !Array.isArray(rest[0]) && !(Object.keys(rest[0]).length === 1 && typeof rest[0].attr === 'string')) {
    for (const [name, v] of Object.entries(rest.shift() as Record<string, any>)) {
      const value = v && typeof v === 'object' ? attrs[v.attr] : v
      if (nameOk(name) && value != null) el.set(name, textOf(value))
    }
  }
  for (const child of rest) {
    if (child === 0) {
      hole = el
      continue
    }
    const built = build(child, attrs, source, inline, depth)
    if (!built) continue
    if (built.hole) hole = built.hole
    el.children.push(built.out)
  }
  return { out: el, hole }
}

function renderAttrs(el: El, specs: [string, Attr][], attrs: Record<string, any>) {
  for (const [name, a] of specs) {
    const value = attrs[name]
    if (a?.rendered === false || value == null || (a?.allowed && !a.allowed.includes(textOf(value).trim()))) continue
    const place = a?.renderHTML
    if (place === false) continue
    const style = place && typeof place === 'object' ? place.style : undefined
    if (style) el.style(style, textOf(value))
    else {
      const to = (place && (typeof place === 'string' ? place : (place as any).attribute)) || name
      if (nameOk(to)) el.set(to, textOf(value))
    }
  }
}

function markEl(mark: Mark, inline: boolean) {
  const built = build(mark.type.spec.toDOM, mark.attrs, mark, inline)
  let el = built?.out
  if (!(el instanceof El)) {
    el = new El('span')
    el.set('data-mark', mark.type.name)
  }
  renderAttrs(el, ownAttrs(mark.type), mark.attrs)
  return { el, hole: built?.hole || el }
}
function nodeOut(node: Node): El | string {
  if (node.isText) return node.text
  const built = build(node.type.spec.toDOM, node.attrs, node, node.isInline)
  if (built && typeof built.out === 'string') return built.out
  let el = built?.out as El
  let hole = built?.hole
  if (!el) {
    el = new El(node.isInline ? 'span' : 'div')
    el.set('data-type', node.type.name)
    hole = el
  }
  renderAttrs(el, ownAttrs(node.type), node.attrs)
  if (hole && !node.isLeaf) hole.children.push(...fragmentOut(node.content))
  return el
}
function fragmentOut(fragment: Fragment): (El | string)[] {
  const out: (El | string)[] = []
  const open: { mark: Mark; hole: El }[] = []
  fragment.forEach((node) => {
    let keep = 0
    while (keep < open.length && keep < node.marks.length && node.marks[keep].eq(open[keep].mark) && node.marks[keep].type.spec.spanning !== false) keep++
    open.length = keep
    for (const mark of node.marks.slice(keep)) {
      const { el, hole } = markEl(mark, node.isInline)
      ;(open[open.length - 1]?.hole.children || out).push(el)
      open.push({ mark, hole })
    }
    ;(open[open.length - 1]?.hole.children || out).push(nodeOut(node))
  })
  return out
}
const write = (items: (El | string)[]) => items.map((i) => (typeof i === 'string' ? escape(i) : i.html())).join('')
export const fragmentToHtml = (fragment: Fragment) => write(fragmentOut(fragment))
export const nodeToHtml = (node: Node) => {
  let item = nodeOut(node)
  for (const mark of [...node.marks].reverse()) {
    const { el, hole } = markEl(mark, node.isInline)
    hole.children.push(item)
    item = el
  }
  return write([item])
}
