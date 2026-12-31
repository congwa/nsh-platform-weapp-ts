// HTML → 文档：片段和整页都行，像阅读模式那样只留内容。
//
// 先读成树（没有闭合、放错位置的标签也能读），再分两种情形走一遍：块里每个元素是一块，
// 或是装着块的容器，块之间的文字成为段落；行内的元素是行内内容。空白照浏览器的规则合并。

import { decodeNamedCharacterReference } from 'decode-named-character-reference'
import { decodeNumericCharacterReference } from 'micromark-util-decode-numeric-character-reference'

import { parseColor } from '../../style/color.ts'
import { alignAll, applyPatterns, inlineText, isWrap, pushText, Slugger, widthOfRow, withoutLinksAndImages, type Alert, type Align, type Block, type Cell, type Code, type Custom, type Extension, type Inline, type Item, type Length, type Reading } from './model.ts'

const words = (text: string) => new Set(text.split(/\s+/))
const BLOCKS = words('address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr legend li main menu nav ol p pre search section summary table ul')
/** 不显示的：元数据、脚本、表单、嵌入的对象。 */
const DROPPED = words('audio base canvas colgroup datalist embed head iframe input link meta noscript object option param script select source style svg template textarea title track video')
const INLINES = words('a abbr acronym area b bdi bdo big body br button caption cite code col data del dfn em font html i img ins kbd label map mark math meter nobr optgroup output picture progress q rp rt ruby s samp slot small span strike strong sub sup tbody td tfoot th thead time tr tt u var wbr')
const VOID = words('area base br col embed hr img input link meta param source track wbr')
/** 内容是原文，不再有标签。 */
const RAW = words('script style textarea title xmp iframe noembed noframes')
const FORMATS = words('a b big code em font i nobr s small strike strong tt u')
/** 开这些标签时，先关掉还开着的那些。 */
const CLOSES: Record<string, Set<string>> = {
  li: words('li'), dt: words('dt dd'), dd: words('dt dd'), option: words('option'), optgroup: words('option optgroup'), rt: words('rt rp'), rp: words('rt rp'),
  tr: words('tr td th'), td: words('td th'), th: words('td th'), thead: words('caption colgroup'), tbody: words('caption colgroup thead tbody tr td th'), tfoot: words('caption colgroup thead tbody tr td th'),
}
/** 关闭标签找不过这些元素。 */
const FENCES: Record<string, Set<string>> = {
  li: words('ul ol menu dir'), dt: words('dl'), dd: words('dl'), tr: words('table'), td: words('table'), th: words('table'), thead: words('table'), tbody: words('table'), tfoot: words('table'), p: words('button table td th caption'),
}
export const isElement = (name: string) => {
  const n = name.toLowerCase()
  return BLOCKS.has(n) || DROPPED.has(n) || INLINES.has(n)
}

export interface Node { name: string; text: string; attributes: Record<string, string>; children: Node[]; parent: Node | null; depth: number }
const node = (name: string, parent: Node | null, attributes: Record<string, string> = {}): Node => ({ name, text: '', attributes, children: [], parent, depth: parent ? parent.depth + 1 : 0 })
/** 树最多这么深，更深的内容平着放：后面都是递归着读的。 */
const DEEPEST = 256
/** 同样的格式元素最多接着用几个（HTML 规范的诺亚方舟条款）：一直不关的 `<b>` 不会越积越多。 */
const SAME_FORMATS = 3
const alike = (a: Node, b: Node) => a.name === b.name && JSON.stringify(a.attributes) === JSON.stringify(b.attributes)

const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([a-zA-Z][a-zA-Z\d]{1,31}))(;?)/g, (all, dec, hex, named, end) => {
    if (dec) return decodeNumericCharacterReference(dec, 10)
    if (hex) return decodeNumericCharacterReference(hex, 16)
    if (end) return decodeNamedCharacterReference(named) || all
    // 少写分号的老写法只有这几个。
    return /^(amp|lt|gt|quot|nbsp|copy|reg)$/.test(named) ? decodeNamedCharacterReference(named) || all : all
  })

/** 最后一种是没有写完的标签：一直吃到末尾，不然每个 `<` 都要往后找一遍 `>`。 */
const TAG = /<(?:!--[^]*?(?:-->|$)|[!?][^>]*(?:>|$)|\/([a-zA-Z][^\s/>]*)(?![^\s/>])[^>]*>|([a-zA-Z][^\s/>]*)(?![^\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>|\/?[a-zA-Z][^]*$)/g
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
/** 标签一层层读成树，返回 body。 */
export function parseTree(source: string): Node {
  const root = node('body', null)
  let at = root
  /** 随着块一起关掉、但自己没有写关闭标签的格式元素：后面的内容接着用。 */
  let formats: Node[] = []
  const resume = () => {
    for (const f of formats) {
      if (at.depth >= DEEPEST) break
      const again = node(f.name, at, f.attributes)
      at.children.push(again)
      at = again
    }
    formats = []
  }
  const text = (value: string) => {
    if (!value) return
    if (formats.length && value.trim()) resume()
    const child = node('', at)
    child.text = value
    at.children.push(child)
  }
  /** 关掉最里面叫 `names` 之一的元素，隔着 `fence` 就不管。 */
  const close = (names: Set<string>, fence?: Set<string>) => {
    for (let n = at; n !== root; n = n.parent) {
      if (names.has(n.name)) {
        for (let inner = at; inner !== n; inner = inner.parent) if (FORMATS.has(inner.name) && formats.filter((f) => alike(f, inner)).length < SAME_FORMATS) formats.unshift(inner)
        return void (at = n.parent)
      }
      if (fence?.has(n.name)) return
    }
  }
  let done = 0
  TAG.lastIndex = 0
  for (let m; (m = TAG.exec(source)); ) {
    if (!m[1] && !m[2] && /[a-zA-Z/]/.test(source[m.index + 1])) break
    text(decode(source.slice(done, m.index)))
    done = TAG.lastIndex
    if (m[1]) {
      const name = m[1].toLowerCase()
      if (name === 'br') at.children.push(node('br', at))
      else if (name === 'p' && !within(at, 'p')) at.children.push(node('p', at))
      else if (FORMATS.has(name) && formats.some((f) => f.name === name)) formats = formats.filter((f) => f.name !== name)
      else if (name !== 'html' && name !== 'body') close(new Set([name]), FENCES[name])
      continue
    }
    if (!m[2]) continue
    const name = m[2].toLowerCase()
    if (name === 'html' || name === 'body') continue
    // 块开始时，没有关的段落到此为止。
    if (BLOCKS.has(name)) close(words('p'), FENCES.p)
    if (/^h[1-6]$/.test(name) && /^h[1-6]$/.test(at.name)) at = at.parent
    if (CLOSES[name]) for (let n = at; n !== root && !FENCES[name]?.has(n.name); n = at) {
      const before = at
      close(CLOSES[name], FENCES[name])
      if (at === before) break
    }
    if ((name === 'td' || name === 'th') && /^(table|tbody|thead|tfoot)$/.test(at.name)) {
      at.children.push(node('tr', at))
      at = at.children[at.children.length - 1]
    }
    if (!BLOCKS.has(name) && formats.length) resume()
    const attributes: Record<string, string> = {}
    for (const [, key, a, b, c] of m[3].matchAll(ATTRIBUTE)) attributes[key.toLowerCase()] ??= decode(a ?? b ?? c ?? '')
    const child = node(name, at, attributes)
    at.children.push(child)
    if (VOID.has(name)) continue
    if (RAW.has(name)) {
      const end = source.slice(done).search(new RegExp(`</${name}[\\s/>]`, 'i'))
      const inner = node('', child)
      inner.text = end < 0 ? source.slice(done) : source.slice(done, done + end)
      child.children.push(inner)
      done = end < 0 ? source.length : done + end
      TAG.lastIndex = done
      if (end < 0) break
    }
    if (child.depth < DEEPEST) at = child
    // `<pre>` 后的第一个换行不算内容。
    if (name === 'pre' && source[done] === '\n') TAG.lastIndex = ++done
  }
  text(decode(source.slice(done)))
  return root
}
const within = (n: Node, name: string) => {
  for (; n; n = n.parent) if (n.name === name) return true
  return false
}

// 元素 ------------------------------------------------------------------------

const isSpace = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f'
const collapsed = (text: string) => text.replace(/[ \t\n\r\f]+/g, ' ')
/** 同一个属性写了几次：取看得懂的最后一个，`!important` 的优先。网页常把旧写法放在前面兜底。 */
function styleOf<T>(n: Node, property: string, parse: (value: string) => T | undefined): T | undefined {
  let last: T | undefined
  for (const part of (n.attributes.style || '').split(';').reverse()) {
    const at = part.indexOf(':')
    if (at <= 0 || part.slice(0, at).trim().toLowerCase() !== property) continue
    const value = part.slice(at + 1).trim()
    const strong = /^(.*?)\s*!\s*important$/is.exec(value)
    if (strong) {
      const parsed = parse(strong[1])
      if (parsed !== undefined) return parsed
    } else last ??= parse(value)
  }
  return last
}
const DISPLAYS = words(`block inline inline-block contents list-item flow flow-root flex inline-flex grid inline-grid table inline-table table-row-group table-header-group table-footer-group
  table-row table-cell table-column-group table-column table-caption ruby ruby-base ruby-text ruby-base-container ruby-text-container inherit initial unset revert revert-layer`)
const displayed = (value: string) => (value.toLowerCase() === 'none' ? false : DISPLAYS.has(value.toLowerCase()) ? true : undefined)
const isHidden = (n: Node) => 'hidden' in n.attributes || n.attributes['aria-hidden']?.trim() === 'true' || styleOf(n, 'display', displayed) === false
const isBlank = (n: Node) => !n.name && ![...n.text].some((c) => !isSpace(c))
const classes = (n: Node) => (n.attributes.class || '').split(/\s+/)
const containsBlock = (n: Node): boolean => n.children.some((c) => BLOCKS.has(c.name) || containsBlock(c))
/** 前后都是块（或没有东西）：自己也是一块。 */
function standalone(n: Node): boolean {
  if (!n.parent) return true
  const siblings = n.parent.children.filter((c) => c === n || !isBlank(c))
  const at = siblings.indexOf(n)
  const block = (s: Node | undefined) => !s || BLOCKS.has(s.name) || s.name === 'br'
  return block(siblings[at - 1]) && block(siblings[at + 1])
}
function textOf(n: Node, skip = false): string {
  return n.children.map((c) => (skip && c.name && isHidden(c) ? '' : !c.name ? c.text : c.name === 'br' ? '\n' : DROPPED.has(c.name) ? '' : textOf(c, skip))).join('')
}
function codeOf(n: Node): Code {
  const language = (e: Node) => classes(e).map((c) => /^lang(?:uage)?-(.*)$/.exec(c)?.[1]).find((l) => l !== undefined)
  let name: string | undefined
  for (const e of [...n.children.filter((c) => c.name === 'code'), n]) name ??= language(e)
  name ??= n.attributes.lang ?? n.attributes['data-lang']
  return { ...(name ? { language: name } : {}), code: textOf(n, true).replace(/\n$/, '') }
}
const TEX = /^\s*(application|text)\/x-(la)?tex\s*(;|$)/i
/** MathML 里带着的 TeX（KaTeX、MathJax 这样写）；LaTeXML 写在 `alttext` 里。 */
function texOf(n: Node): string | null {
  for (const c of n.children) {
    const found = (c.name === 'annotation' && TEX.test(c.attributes.encoding || '') && textOf(c).trim()) || texOf(c)
    if (found) return found
  }
  return (classes(n).includes('ltx_Math') && n.attributes.alttext?.trim()) || null
}
export function lengthOf(value: string | undefined): Length | undefined {
  const m = /^\s*(\d*\.?\d+)\s*(px|%)?\s*$/.exec(value || '')
  return m ? (m[2] === '%' ? `${+m[1]}%` : +m[1]) : undefined
}
const cssColor = (value: string | undefined) => (value && parseColor(value.trim()) ? value.trim() : undefined)
const MARKS: Record<string, string> = { black: '#000000', white: '#ffffff', blue: '#3b82f6', yellow: '#facc15' }
const markColor = (n: Node) => MARKS[(n.attributes.color || '').trim().toLowerCase()] ?? cssColor(n.attributes.color) ?? styleOf(n, 'background-color', cssColor)
/** 全透明的不算：会把字藏起来。 */
const textColor = (n: Node) => [styleOf(n, 'color', cssColor), n.name === 'font' ? cssColor(n.attributes.color) : undefined].find((c) => c && parseColor(c)[3] > 0)
const alignOf = (n: Node): Align => {
  if (n.name === 'center') return 'center'
  const read = (text: string): Align | undefined => {
    const value = text.trim().toLowerCase()
    return value === 'left' || value === 'start' ? 'left' : value === 'right' || value === 'end' ? 'right' : value === 'center' ? 'center' : undefined
  }
  return (n.attributes.align === undefined ? styleOf(n, 'text-align', read) : read(n.attributes.align)) ?? 'none'
}
const ALERTS = words('note tip important warning caution')
const alertOf = (n: Node) => classes(n).map((c) => /^markdown-alert-(.*)$/.exec(c)?.[1]).find((a) => ALERTS.has(a)) as Alert | undefined
/** 任务项开头的勾选框，直接放着或在第一段里。 */
function checkboxOf(li: Node): Node | null {
  const first = (n: Node | undefined) => n?.children.find((c) => !isBlank(c))
  let n = first(li)
  if (n?.name === 'p') n = first(n)
  return n?.name === 'input' && n.attributes.type?.toLowerCase() === 'checkbox' ? n : null
}
const aligned = (align: Align) => (align === 'none' ? {} : { align })

// 读 --------------------------------------------------------------------------

interface Flow { blocks: Block[]; run: Inline[] }
const WRAP_OF: Record<string, Inline['type']> = { strong: 'strong', b: 'strong', em: 'emphasis', i: 'emphasis', cite: 'emphasis', dfn: 'emphasis', var: 'emphasis', del: 'strikethrough', s: 'strikethrough', strike: 'strikethrough', u: 'underline', ins: 'underline', sup: 'superscript', sub: 'subscript', small: 'small' }

class Reader {
  reading: Reading
  slugger = new Slugger()
  /** 任务项的勾选框，不当内容读。 */
  checkbox: Node | null = null
  constructor(reading: Reading) {
    this.reading = reading
  }
  blocks(n: Node, skip?: Node): Block[] {
    const flow: Flow = { blocks: [], run: [] }
    for (const child of n.children) if (child !== skip) this.block(child, flow)
    this.flush(flow)
    return flow.blocks
  }
  flush(flow: Flow) {
    const content = this.finish(flow.run)
    flow.run = []
    if (content.length) flow.blocks.push({ type: 'paragraph', content })
  }
  push(flow: Flow, block: Block) {
    this.flush(flow)
    flow.blocks.push(block)
  }
  block(n: Node, flow: Flow) {
    if (!n.name) return pushText(flow.run, n.text)
    if (isHidden(n) || DROPPED.has(n.name)) return
    const ext = this.reading.by('tag', n.name)
    if (ext) {
      if (standalone(n)) this.push(flow, { type: 'custom', ...this.custom(n, ext), children: this.blocks(n) })
      else this.inline(n, flow.run)
      return
    }
    const alert = n.name === 'div' ? alertOf(n) : undefined
    if (/^h[1-6]$/.test(n.name)) {
      const content = this.content(n)
      return this.push(flow, { type: 'heading', level: +n.name[1], content, anchor: n.attributes.id || this.slugger.slug(inlineText(content)), ...aligned(alignOf(n)) })
    }
    switch (n.name) {
      case 'blockquote': return this.push(flow, { type: 'blockquote', children: this.blocks(n) })
      case 'ul': case 'ol': case 'menu': case 'dir': return this.push(flow, this.list(n))
      case 'pre': return this.push(flow, { type: 'codeBlock', ...codeOf(n) })
      case 'hr': return this.push(flow, { type: 'rule' })
      case 'table': return this.table(n, flow)
      case 'details': {
        const summary = n.children.find((c) => c.name === 'summary')
        return this.push(flow, { type: 'details', open: 'open' in n.attributes, summary: summary ? this.content(summary) : [], children: this.blocks(n, summary) })
      }
      case 'dt': {
        const content = this.content(n)
        if (content.length) this.push(flow, { type: 'paragraph', content: [{ type: 'strong', content }] })
        return
      }
    }
    if (n.name === 'math' && n.attributes.display === 'block') {
      const tex = texOf(n)
      return tex === null ? this.inline(n, flow.run) : this.push(flow, { type: 'math', tex })
    }
    if (alert) return this.push(flow, { type: 'blockquote', children: this.blocks(n, n.children.find((c) => classes(c).includes('markdown-alert-title'))), alert })
    if (!BLOCKS.has(n.name) && !containsBlock(n)) return this.inline(n, flow.run)
    this.flush(flow)
    const start = flow.blocks.length
    for (const child of n.children) this.block(child, flow)
    this.flush(flow)
    alignAll(flow.blocks.slice(start), alignOf(n))
  }
  list(n: Node): Block {
    const items: Item[] = []
    let loose = false
    let stray: Flow = { blocks: [], run: [] }
    const settle = () => {
      this.flush(stray)
      if (stray.blocks.length) items.push({ children: stray.blocks })
      stray = { blocks: [], run: [] }
    }
    for (const child of n.children) {
      if (child.name !== 'li') {
        this.block(child, stray)
        continue
      }
      settle()
      loose ||= child.children.some((c) => c.name === 'p')
      const [outer, own] = [this.checkbox, checkboxOf(child)]
      this.checkbox = own
      const children = this.blocks(child)
      this.checkbox = outer
      items.push({ ...(own ? { checked: 'checked' in own.attributes } : {}), children })
    }
    settle()
    const start = /^\s*-?\d+\s*$/.test(n.attributes.start || '') ? Math.max(0, +n.attributes.start) : 1
    return { type: 'list', ordered: n.name === 'ol', start, loose, items }
  }
  table(n: Node, flow: Flow) {
    const rowsIn = (part: Node) => part.children.filter((r) => r.name === 'tr')
    const [rows, foot]: Node[][] = [[], []]
    let headed = false
    for (const child of n.children) {
      if (child.name === 'caption') {
        const content = this.content(child)
        if (content.length) this.push(flow, { type: 'paragraph', content })
      } else if (child.name === 'thead' && !headed) {
        headed = true
        rows.unshift(...rowsIn(child))
      } else if (child.name === 'thead' || child.name === 'tbody') rows.push(...rowsIn(child))
      else if (child.name === 'tfoot') foot.push(...rowsIn(child))
      else if (child.name === 'tr') rows.push(child)
    }
    const cells = (rows[0]?.children || []).filter((c) => c.name === 'th' || c.name === 'td')
    headed ||= cells.length > 0 && cells.every((c) => c.name === 'th')
    const read = [...rows, ...foot].map((r) => this.row(r))
    const head = headed ? read.shift() : null
    if (headed && !head) return
    const columns = Math.max(0, ...[...(head ? [head] : []), ...read].map((r) => widthOfRow(r.cells)))
    if (!columns) return
    const pad = (row: Cell[]) => [...row, ...Array.from({ length: columns - widthOfRow(row) }, () => ({ content: [] }))]
    const align = Array.from({ length: columns }, (_, i): Align => {
      const own = head?.align[i] ?? 'none'
      return own === 'none' ? read[0]?.align[i] ?? 'none' : own
    })
    this.push(flow, { type: 'table', align, head: head?.cells.length ? pad(head.cells) : [], rows: read.map((r) => pad(r.cells)) })
  }
  row(n: Node): { cells: Cell[]; align: Align[] } {
    const out = { cells: [] as Cell[], align: [] as Align[] }
    for (const c of n.children) {
      if (c.name !== 'th' && c.name !== 'td') continue
      const span = Math.min(64, Math.max(1, parseInt(c.attributes.colspan, 10) || 1))
      out.cells.push({ content: this.content(c), ...(span > 1 ? { colspan: span } : {}) })
      for (let i = 0; i < span; i++) out.align.push(alignOf(c))
    }
    return out
  }
  content(n: Node): Inline[] {
    return this.finish(this.within(n))
  }
  within(n: Node, out: Inline[] = []): Inline[] {
    for (const child of n.children) this.inline(child, out)
    return out
  }
  inline(n: Node, out: Inline[]) {
    if (!n.name) return pushText(out, n.text)
    if (isHidden(n) || DROPPED.has(n.name) || n === this.checkbox) return
    const ext = this.reading.by('tag', n.name)
    if (ext) return void out.push({ type: 'custom', ...this.custom(n, ext), content: this.content(n) })
    if (WRAP_OF[n.name]) return void out.push({ type: WRAP_OF[n.name], content: this.within(n) } as Inline)
    switch (n.name) {
      case 'br': case 'hr': return void out.push({ type: 'break' })
      case 'mark': {
        const color = markColor(n)
        return void out.push({ type: 'highlight', content: this.within(n), ...(color ? { color } : {}) })
      }
      case 'span': case 'font': {
        const color = textColor(n)
        if (color) out.push({ type: 'textStyle', content: this.within(n), color })
        else this.within(n, out)
        return
      }
      case 'code': case 'tt': case 'samp': return void out.push({ type: 'code', code: collapsed(textOf(n)) })
      case 'kbd': return void out.push({ type: 'keyboard', text: collapsed(textOf(n)).trim() })
      case 'a': {
        const content = this.within(n)
        const url = n.attributes.href?.trim()
        if (url) out.push({ type: 'link', url, ...(n.attributes.title !== undefined ? { title: n.attributes.title } : {}), content })
        else out.push(...content)
        return
      }
      case 'img': {
        const { src, alt, title } = n.attributes
        if (!src?.trim()) return alt === undefined ? undefined : pushText(out, alt)
        const length = (name: string) => lengthOf(n.attributes[name]) ?? styleOf(n, name, lengthOf)
        const [width, height] = [length('width'), length('height')]
        return void out.push({ type: 'image', src: src.trim(), alt: alt || '', ...(title !== undefined ? { title } : {}), ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}) })
      }
      case 'q':
        pushText(out, '“')
        this.within(n, out)
        return pushText(out, '”')
      case 'math': {
        const tex = texOf(n)
        return tex === null ? pushText(out, textOf(n)) : void out.push({ type: 'math', tex })
      }
      case 'pre':
        return codeOf(n).code.split('\n').forEach((code, i) => {
          if (i) out.push({ type: 'break' })
          out.push({ type: 'code', code })
        })
    }
    if (!BLOCKS.has(n.name)) return void this.within(n, out)
    // 行内遇到块：自成几行。
    if (out.length && out[out.length - 1].type !== 'break') out.push({ type: 'break' })
    this.within(n, out)
    if (out.length && out[out.length - 1].type !== 'break') out.push({ type: 'break' })
  }
  finish(inlines: Inline[]): Inline[] {
    const out = collapse(inlines, { pending: false, lineStart: true })
    while (out[out.length - 1]?.type === 'break') out.pop()
    while (out[0]?.type === 'break') out.shift()
    return withoutLinksAndImages(this.reading, applyPatterns(this.reading.extensions, out))
  }
  custom(n: Node, ext: Extension): Custom {
    return { name: ext.name, attributes: { ...n.attributes }, text: collapsed(textOf(n)).trim() }
  }
}

/** 空白合并到哪里了：跳过了空白，下个内容前要补一个；正在行首，空白不要。 */
interface Space { pending: boolean; lineStart: boolean }
/** 跳过的空白写在下个内容前面，所以落在以它结尾的元素外面（`<a>link </a>next`）。 */
function collapse(inlines: Inline[], ws: Space): Inline[] {
  const out: Inline[] = []
  const start = () => {
    if (ws.pending) pushText(out, ' ')
    ws.pending = ws.lineStart = false
  }
  for (const i of inlines) {
    if (i.type === 'text') {
      let text = ''
      for (const c of i.text) {
        if (isSpace(c)) ws.pending ||= !ws.lineStart
        else {
          if (ws.pending) text += ' '
          ws.pending = ws.lineStart = false
          text += c
        }
      }
      pushText(out, text)
    } else if (i.type === 'break') {
      ws.pending = false
      ws.lineStart = true
      out.push(i)
    } else if (isWrap(i)) {
      const { pending } = ws
      const content = collapse(i.content, ws)
      const [first] = content
      // 前面跳过的空白放在元素外面（`a <b>bold</b>`：空格不加粗）。
      if (pending && first?.type === 'text' && first.text.startsWith(' ')) {
        if (first.text.length > 1) content[0] = { type: 'text', text: first.text.slice(1) }
        else content.shift()
        pushText(out, ' ')
      }
      if (content.length) out.push({ ...i, content } as Inline)
    } else if (i.type === 'link') {
      start()
      out.push({ ...i, content: collapse(i.content, ws) })
    } else if (i.type === 'custom') {
      start()
      out.push({ ...i, content: collapse(i.content || [], { pending: false, lineStart: true }) })
    } else if (i.type !== 'code' || i.code) {
      start()
      out.push(i)
    }
  }
  return out
}

/** 扩展的 `<tag … />` 写成 `<tag …></tag>`：HTML 不认这个斜杠，会把后面的都包进去。 */
function closeTags(reading: Reading, source: string): string {
  if (!source.includes('/>')) return source
  for (const { tag } of reading.extensions) {
    if (tag && /^[\w-]+$/.test(tag) && !VOID.has(tag.toLowerCase())) source = source.replace(new RegExp(`<(${tag})(\\s[^<>]*)?/>`, 'gi'), '<$1$2></$1>')
  }
  return source
}
const bodyOf = (reading: Reading, source: string) => parseTree(closeTags(reading, source))

export const htmlBlocks = (reading: Reading, source: string): Block[] => new Reader(reading).blocks(bodyOf(reading, source))
/** 一段文字中间的 HTML：两头的空白各留一个。 */
export function htmlInlines(reading: Reading, source: string): Inline[] {
  const body = bodyOf(reading, source)
  const read = new Reader(reading).within(body)
  const last = [...body.children].reverse().find((c) => !isBlank(c))
  if (last && BLOCKS.has(last.name) && read[read.length - 1]?.type === 'break') read.pop()
  const ws = { pending: isSpace(source[0] || ''), lineStart: false }
  const out = collapse(read, ws)
  if (ws.pending) pushText(out, ' ')
  return out
}
/** 开着的标签（`<div align="center">`）让里面的块怎么对齐。 */
export function openingAlign(reading: Reading, open: string): Align {
  const element = bodyOf(reading, open).children.find((c) => c.name)
  return element ? alignOf(element) : 'none'
}
