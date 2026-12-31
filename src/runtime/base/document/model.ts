// 文档：Markdown、HTML 读成的块和行内内容，与官方 `TextViewDocument` 相同。

export type Align = 'none' | 'left' | 'center' | 'right'
export type Alert = 'note' | 'tip' | 'important' | 'warning' | 'caution'
export type Length = number | string

export interface Custom { name: string; attributes?: Record<string, string>; text?: string; data?: unknown; children?: Block[]; content?: Inline[] }
export interface Picture { src: string; alt?: string; title?: string; width?: Length; height?: Length }
export interface Code { id?: string; language?: string; meta?: string; code: string; content?: Inline[]; wrap?: boolean }
export interface Cell { content: Inline[]; colspan?: number }
export interface Table { align?: Align[]; head: Cell[]; rows?: Cell[][] }
export interface Item { checked?: boolean; children: Block[] }
export interface Footnote { label: string; index: number; children: Block[] }
export interface Document { blocks: Block[]; footnotes?: Footnote[] }

export type Block =
  | { type: 'paragraph'; content: Inline[]; align?: Align }
  | { type: 'heading'; level: number; content: Inline[]; anchor?: string; align?: Align }
  | { type: 'blockquote'; children: Block[]; alert?: Alert }
  | { type: 'list'; ordered?: boolean; start?: number; loose?: boolean; items: Item[] }
  | ({ type: 'codeBlock' } & Code)
  | { type: 'math'; tex: string }
  | ({ type: 'table' } & Table)
  | { type: 'rule' }
  | { type: 'details'; open?: boolean; summary: Inline[]; children: Block[] }
  | ({ type: 'custom' } & Custom)

export type Wrap = 'strong' | 'emphasis' | 'strikethrough' | 'underline' | 'superscript' | 'subscript' | 'small'
export type Inline =
  | { type: 'text'; text: string }
  | { type: Wrap; content: Inline[] }
  | { type: 'highlight' | 'textStyle'; content: Inline[]; color?: string }
  /** 只在显示时有：第几处查找结果。 */
  | { type: 'searchMatch'; index: number; current: boolean; content: Inline[] }
  | { type: 'code'; code: string }
  | { type: 'keyboard'; text: string }
  | { type: 'link'; url: string; title?: string; content: Inline[] }
  | ({ type: 'image' } & Picture)
  | { type: 'math'; tex: string }
  | { type: 'break' }
  | { type: 'footnoteReference'; label: string; index: number }
  | ({ type: 'custom' } & Custom)

export interface Extension { name: string; pattern?: string | null; tag?: string | null; container?: string | null; language?: string | null }
export interface Options { math?: boolean; html?: boolean; alerts?: boolean; links?: boolean; images?: boolean; frontmatter?: boolean; mdx?: boolean; preserveLineBreaks?: boolean; streaming?: boolean }
/** 读的时候用的选项和扩展。 */
export class Reading {
  options: Required<Options>
  extensions: Extension[]
  constructor(options?: Options | null, extensions?: Extension[] | null) {
    this.options = { math: true, html: true, alerts: true, links: true, images: true, frontmatter: false, mdx: false, preserveLineBreaks: false, streaming: false }
    for (const key of Object.keys(this.options) as (keyof Options)[]) if (options?.[key] != null) this.options[key] = !!options[key]
    this.extensions = extensions || []
  }
  by(key: 'tag' | 'container' | 'language', name: string): Extension | undefined {
    return this.extensions.find((e) => e[key] && e[key].toLowerCase() === name.toLowerCase())
  }
}

/** 套着别的行内内容、自己不是节点的那些。 */
const WRAPS = new Set(['strong', 'emphasis', 'strikethrough', 'underline', 'highlight', 'searchMatch', 'textStyle', 'superscript', 'subscript', 'small'])
export const isWrap = (i: Inline): i is Extract<Inline, { content: Inline[] }> & { type: Wrap } => WRAPS.has(i.type)

const customText = (n: Custom): string => (n.content?.length ? inlineText(n.content) : n.children?.length ? blocksText(n.children) : n.text || '')
export function inlineText(inlines: Inline[]): string {
  let out = ''
  for (const i of inlines) {
    if (i.type === 'text' || i.type === 'keyboard') out += i.text
    else if (i.type === 'code') out += i.code
    else if (i.type === 'math') out += i.tex
    else if (i.type === 'image') out += i.alt || ''
    else if (i.type === 'break') out += '\n'
    else if (i.type === 'footnoteReference') out += `[${i.index}]`
    else if (i.type === 'custom') out += customText(i)
    else out += inlineText(i.content)
  }
  return out
}
export const rowsOf = (t: Table): Cell[][] => [...(t.head.length ? [t.head] : []), ...(t.rows || [])]
export function blockText(b: Block): string {
  switch (b.type) {
    case 'paragraph': case 'heading': return inlineText(b.content)
    case 'blockquote': return blocksText(b.children)
    case 'list': return b.items.map((i) => blocksText(i.children, '\n')).join('\n')
    case 'codeBlock': return b.code.replace(/\n+$/, '')
    case 'math': return b.tex
    case 'table': return rowsOf(b).map((r) => r.map((c) => inlineText(c.content)).join('\t')).join('\n')
    case 'details': return inlineText(b.summary) + (b.children.length ? '\n\n' + blocksText(b.children) : '')
    case 'custom': return customText(b)
    default: return ''
  }
}
export const blocksText = (blocks: Block[], between = '\n\n'): string => blocks.map(blockText).join(between)
export function plainText(document: Document): string {
  let out = ''
  for (const b of [...(document.blocks || []), ...(document.footnotes || []).flatMap((f) => f.children)]) out += (out ? '\n\n' : '') + blockText(b)
  return out
}

export const spanOf = (cell: Cell) => Math.max(1, cell.colspan ?? 1)
export const widthOfRow = (row: Cell[]) => row.reduce((n, c) => n + spanOf(c), 0)
/** 嵌套最多读这么多层，再深的当文字。 */
export const DEPTH = 32
/** 短的一行最多补这么多个空格子。有一行很宽时，不让别的行都补到一样宽；缺得更多的留着，显示成一个空格子。 */
export const MAX_FILLED_CELLS = 64
export function fillRow(row: Cell[], columns: number): Cell[] {
  const missing = columns - widthOfRow(row)
  return missing > MAX_FILLED_CELLS ? row : [...row, ...Array.from({ length: Math.max(0, missing) }, (): Cell => ({ content: [] }))]
}
export const columnsOf = (t: Table) => Math.max(0, (t.align || []).length, widthOfRow(t.head), ...(t.rows || []).map(widthOfRow))
/** 块里有几个任务项。 */
export function tasksIn(b: Block): number {
  const within = (blocks: Block[]) => blocks.reduce((n, c) => n + tasksIn(c), 0)
  if (b.type === 'list') return b.items.reduce((n, i) => n + (i.checked != null ? 1 : 0) + within(i.children), 0)
  return b.type === 'blockquote' || b.type === 'details' ? within(b.children) : 0
}
/** 没有自己对齐方式的段落和标题用 `align`。 */
export function alignAll(blocks: Block[], align: Align) {
  if (align === 'none') return
  for (const b of blocks) {
    if (b.type === 'paragraph' || b.type === 'heading') b.align ||= align
    else if (b.type === 'blockquote' || b.type === 'details') alignAll(b.children, align)
    else if (b.type === 'list') for (const i of b.items) alignAll(i.children, align)
  }
}

// 拼接 ------------------------------------------------------------------------

export function pushText(out: Inline[], text: string) {
  if (!text) return
  const last = out[out.length - 1]
  if (last?.type === 'text') out[out.length - 1] = { type: 'text', text: last.text + text }
  else out.push({ type: 'text', text })
}
export function append(out: Inline[], inlines: Inline[]) {
  for (const i of inlines) {
    if (i.type === 'text') pushText(out, i.text)
    else out.push(i)
  }
}

/** `links`、`images` 关掉时，链接换成它的文字，图片换成 `alt`。 */
export function withoutLinksAndImages({ options }: Reading, inlines: Inline[]): Inline[] {
  if (options.links && options.images) return inlines
  const plain = (list: Inline[]): Inline[] => {
    const out: Inline[] = []
    for (const i of list) {
      if (i.type === 'link') append(out, options.links ? [{ ...i, content: plain(i.content) }] : plain(i.content))
      else if (i.type === 'image' && !options.images) pushText(out, i.alt || '')
      else if (isWrap(i) || (i.type === 'custom' && i.content)) out.push({ ...i, content: plain(i.content) } as Inline)
      else append(out, [i])
    }
    return out
  }
  return plain(inlines)
}

// 自定义语法 --------------------------------------------------------------------

const compiled = new Map<string, RegExp | null>()
const WORD = '\\p{Alphabetic}\\p{M}\\p{Nd}\\p{Pc}'
/** Rust 的正则 → JS：`\w`、`\d` 认所有文字，命名分组和行首的开关换写法。 */
function compile(pattern: string): RegExp | null {
  if (compiled.has(pattern)) return compiled.get(pattern)
  let flags = 'gu'
  let source = pattern.replace(/^\(\?([ims]+)\)/, (_, given) => ((flags += given), '')).replace(/\(\?P</g, '(?<')
  let inClass = false
  source = source.replace(/\\[^]|[[\]]/g, (at) => {
    if (at === '[') inClass = true
    else if (at === ']') inClass = false
    if (at === '\\w') return inClass ? WORD : `[${WORD}]`
    if (at === '\\W') return inClass ? at : `[^${WORD}]`
    if (at === '\\d') return '\\p{Nd}'
    // JS 的 `u` 模式不许转义这些字符。
    return /^\\[#@!"%&',:;<=>`~ _-]$/.test(at) && !(inClass && at === '\\-') ? at[1] : at
  })
  let made: RegExp | null = null
  try {
    made = new RegExp(source, flags)
  } catch (error) {
    console.warn(`[nsh] TextView：不认识的 pattern ${JSON.stringify(pattern)}：${(error as Error).message}`)
  }
  compiled.set(pattern, made)
  return made
}
export function applyPatterns(extensions: Extension[], inlines: Inline[]): Inline[] {
  const patterns = extensions.map((e) => ({ name: e.name, regex: e.pattern ? compile(e.pattern) : null })).filter((p) => p.regex)
  if (!patterns.length) return inlines
  const find = (regex: RegExp, text: string, from: number) => {
    regex.lastIndex = from
    // 按码点前进：带 `u` 的正则停在代理对中间会退回开头，永远走不完。
    for (let m; (m = regex.exec(text)); regex.lastIndex += text.codePointAt(m.index) > 0xffff ? 2 : 1) if (m[0]) return m
    return null
  }
  const split = (text: string, out: Inline[]) => {
    const next = patterns.map((p) => find(p.regex, text, 0))
    let start = 0
    for (;;) {
      let best = -1
      next.forEach((m, i) => {
        if (m && m.index < start) m = next[i] = find(patterns[i].regex, text, start)
        if (m && (best < 0 || m.index < next[best].index)) best = i
      })
      if (best < 0) break
      const m = next[best]
      if (m.index > start) out.push({ type: 'text', text: text.slice(start, m.index) })
      const attributes: Record<string, string> = {}
      m.forEach((group, i) => i && group !== undefined && (attributes[i] = group))
      for (const [name, group] of Object.entries((m.groups || {}) as Record<string, string>)) if (group !== undefined) attributes[name] = group
      out.push({ type: 'custom', name: patterns[best].name, attributes, text: m[0] })
      start = m.index + m[0].length
    }
    if (start < text.length) out.push({ type: 'text', text: text.slice(start) })
  }
  const apply = (list: Inline[]): Inline[] => {
    const out: Inline[] = []
    for (const i of list) {
      if (i.type === 'text') split(i.text, out)
      else out.push(isWrap(i) ? ({ ...i, content: apply(i.content) } as Inline) : i)
    }
    return out
  }
  return apply(inlines)
}

/** 标题的锚点，重名的加序号。 */
export class Slugger {
  seen = new Map<string, number>()
  slug(text: string): string {
    const base = text.trim().replace(/ /g, '-').replace(/[^\p{Alphabetic}\p{N}_-]/gu, '').toLowerCase()
    let name = base
    while (this.seen.has(name)) {
      const n = (this.seen.get(base) || 0) + 1
      this.seen.set(base, n)
      name = `${base}-${n}`
    }
    this.seen.set(name, 0)
    return name
  }
}

// 查找结果 ----------------------------------------------------------------------

export interface Range { start: number; end: number }
/** 把 `ranges`（全文里的位置）标在文字上。先给出的压住后面重叠的部分。 */
export function markMatches(document: Document, ranges: Range[], current: number | null | undefined): Document {
  const list = ranges.map((r, index) => ({ start: r.start, end: r.end, index })).filter((r) => r.start < r.end).sort((a, b) => a.start - b.start || a.end - b.end)
  const apart: typeof list = []
  for (const r of list) {
    const start = Math.max(r.start, apart[apart.length - 1]?.end ?? 0)
    if (start < r.end) apart.push({ ...r, start })
  }
  if (!apart.length) return document
  let cursor = 0
  let next = 0
  /** 从现在的位置起 `length` 长里有没有结果。 */
  const touched = (length: number) => {
    while (next < apart.length && apart[next].end <= cursor) next++
    return next < apart.length && apart[next].start < cursor + length
  }
  const text = (value: string): Inline[] => {
    const [from, to] = [cursor, cursor + value.length]
    if (!touched(value.length)) return (cursor = to), [{ type: 'text', text: value }]
    const out: Inline[] = []
    let done = 0
    for (; next < apart.length && apart[next].start < to; next++) {
      const { start, end, index } = apart[next]
      const [a, b] = [Math.max(done, start - from), Math.min(value.length, end - from)]
      if (a > done) out.push({ type: 'text', text: value.slice(done, a) })
      if (a < b) out.push({ type: 'searchMatch', index, current: current === index, content: [{ type: 'text', text: value.slice(a, b) }] })
      done = Math.max(done, b)
      if (end > to) break
    }
    if (done < value.length) out.push({ type: 'text', text: value.slice(done) })
    cursor = to
    return out
  }
  const inlines = (content: Inline[]): Inline[] => content.flatMap((i): Inline[] => {
    if (i.type === 'text') return i.text ? text(i.text) : []
    if (isWrap(i) || i.type === 'link') return [{ ...i, content: inlines(i.content) } as Inline]
    cursor += inlineText([i]).length
    return [i]
  })
  const blocks = (all: Block[], between: number) => all.map((b, i) => {
    if (i) cursor += between
    return block(b)
  })
  const block = (b: Block): Block => {
    const { length } = blockText(b)
    if (!touched(length)) return (cursor += length), b
    switch (b.type) {
      case 'paragraph': case 'heading': return { ...b, content: inlines(b.content) }
      case 'blockquote': return { ...b, children: blocks(b.children, 2) }
      case 'list': return { ...b, items: b.items.map((item, i) => ((cursor += i ? 1 : 0), { ...item, children: blocks(item.children, 1) })) }
      case 'table': {
        let row = 0
        const cells = (list: Cell[]) => ((cursor += row++ ? 1 : 0), list.map((c, i) => ((cursor += i ? 1 : 0), { ...c, content: inlines(c.content) })))
        return { ...b, head: b.head.length ? cells(b.head) : b.head, rows: (b.rows || []).map(cells) }
      }
      case 'details': {
        const summary = inlines(b.summary)
        if (b.children.length) cursor += 2
        return { ...b, summary, children: blocks(b.children, 2) }
      }
      default: return (cursor += length), b
    }
  }
  return { ...document, blocks: document.blocks.map((b) => ((cursor += cursor ? 2 : 0), block(b))) }
}
/** 全文的这个位置在第几块。 */
export function blockAt(document: Document, at: number): number {
  let cursor = 0
  for (const [i, b] of document.blocks.entries()) {
    cursor += (cursor ? 2 : 0) + blockText(b).length
    if (at < cursor) return i
  }
  return document.blocks.length - 1
}
