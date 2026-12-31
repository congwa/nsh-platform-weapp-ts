// Markdown → 文档：CommonMark、GitHub 的扩展、公式、MDX。
//
// 源码依次经过：补上没写完的结尾（streaming）、TeX 分隔符改写（latex）、切出容器
// （container）；每段 Markdown 由 micromark 解析成 mdast，再转成文档。

import { fromMarkdown, type CompileContext, type Extension as FromMarkdown, type Token } from 'mdast-util-from-markdown'
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote'
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table'
import { mdxExpressionFromMarkdown } from 'mdast-util-mdx-expression'
import { mdxJsxFromMarkdown } from 'mdast-util-mdx-jsx'
import { frontmatter } from 'micromark-extension-frontmatter'
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal'
import { gfmFootnote } from 'micromark-extension-gfm-footnote'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { gfmTable } from 'micromark-extension-gfm-table'
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item'
import { math } from 'micromark-extension-math'
import { mdxExpression } from 'micromark-extension-mdx-expression'
import { mdxJsx } from 'micromark-extension-mdx-jsx'

import { besideCjk, stripMarks } from './cjk.ts'
import { isContainer, splitContainers, type Segment } from './container.ts'
import { htmlBlocks, htmlInlines, isElement, openingAlign } from './html.ts'
import { rewriteTex } from './latex.ts'
import { alignAll, append, applyPatterns, blocksText, DEPTH, fillRow, inlineText, isWrap, pushText, Slugger, withoutLinksAndImages, type Alert, type Align, type Block, type Cell, type Custom, type Document, type Footnote, type Inline, type Item, type Reading } from './model.ts'
import { repairStreaming } from './streaming.ts'

// 语法 ------------------------------------------------------------------------

/**
 * 公式照 Pandoc 的规则：单个 `$` 后面是空白、或右边的 `$` 前面是空白或后面是数字时，是普通的美元符号。
 * （“$5 和 $10”不是公式。）
 */
function mathSyntax(): any {
  const syntax: any = math()
  const text = syntax.text[36]
  syntax.text[36] = {
    ...text,
    tokenize(this: any, effects: any, ok: any, nok: any) {
      return text.tokenize.call(this, effects, (code: number | null) => {
        const raw: string = this.sliceSerialize(this.events[this.events.length - 1][1])
        const prose = !raw.startsWith('$$') && (/^\$\s|\s\$$/.test(raw) || (code >= 48 && code <= 57))
        return prose ? nok(code) : ok(code)
      }, nok)
    },
  }
  return syntax
}

const NEWLINES = /^(\r?\n|\r)|(\r?\n|\r)$/g
type Handle = (this: CompileContext, token: Token) => undefined
const data: Handle = function (token) {
  this.config.enter.data.call(this, token)
  this.config.exit.data.call(this, token)
}
const enter = (make: () => any, buffer = false): Handle => function (token) {
  this.enter(make(), token)
  if (buffer) this.buffer()
}
const exit: Handle = function (token) {
  this.exit(token)
}
const exitValue = (trim: boolean): Handle => function (token) {
  const value = this.resume()
  const node: any = this.stack[this.stack.length - 1]
  this.exit(token)
  node.value = trim ? value.replace(NEWLINES, '') : value
}
const checked = (value: boolean): Handle => function () {
  ;(this.stack[this.stack.length - 2] as any).checked = value
}
const TREE: FromMarkdown = {
  canContainEols: ['delete'],
  enter: {
    strikethrough: enter(() => ({ type: 'delete', children: [] })),
    literalAutolink: enter(() => ({ type: 'link', title: null, url: '', children: [] })),
    ...Object.fromEntries(['Email', 'Http', 'Www'].map((k) => [`literalAutolink${k}`, function (token) { this.config.enter.autolinkProtocol.call(this, token) } as Handle])),
    mathFlow: enter(() => ({ type: 'math', value: '' })),
    mathFlowFenceMeta() { this.buffer() },
    mathText: enter(() => ({ type: 'inlineMath', value: '' }), true),
    yaml: enter(() => ({ type: 'yaml', value: '' }), true),
    toml: enter(() => ({ type: 'toml', value: '' }), true),
  },
  exit: {
    strikethrough: exit,
    literalAutolink: exit,
    literalAutolinkEmail(token) { this.config.exit.autolinkEmail.call(this, token) },
    literalAutolinkHttp(token) { this.config.exit.autolinkProtocol.call(this, token) },
    literalAutolinkWww(token) {
      this.config.exit.data.call(this, token)
      ;(this.stack[this.stack.length - 1] as any).url = 'http://' + this.sliceSerialize(token)
    },
    mathFlowFenceMeta() { this.resume() },
    mathFlowFence() {
      if ((this.data as any).inMath) return
      this.buffer()
      ;(this.data as any).inMath = true
    },
    mathFlow(token) {
      exitValue(true).call(this, token)
      ;(this.data as any).inMath = false
    },
    mathFlowValue: data, mathTextData: data, mathText: exitValue(false),
    yaml: exitValue(true), yamlValue: data, toml: exitValue(true), tomlValue: data,
    taskListCheckValueChecked: checked(true), taskListCheckValueUnchecked: checked(false),
    paragraph(token) {
      const [parent, node] = this.stack.slice(-2) as any[]
      const [head] = node.children
      if (typeof parent?.checked === 'boolean' && head?.type === 'text' && parent.children.find((c: any) => c.type === 'paragraph') === node) {
        head.value = head.value.slice(1)
        if (!head.value) node.children.shift()
      }
      this.exit(token)
    },
  },
} as FromMarkdown

/** 开头的 `---` 或 `+++` 后面有没有同样的一行收尾。没有时它只是一条分隔线，解析库会把后面的列表读成文字。 */
const hasFront = (source: string) => {
  const [first, ...rest] = source.replace(/^\ufeff/, '').split(/\r\n?|\n/)
  const fence = first.trimEnd()
  return (fence === '---' || fence === '+++') && rest.some((line) => line.trimEnd() === fence)
}

function tree(reading: Reading, source: string, first: boolean, mdx = reading.options.mdx): any {
  const { options } = reading
  try {
    return fromMarkdown(source, {
      extensions: [
        gfmAutolinkLiteral(), gfmFootnote(), gfmStrikethrough({ singleTilde: false }), gfmTable(), gfmTaskListItem(),
        ...(options.math ? [mathSyntax()] : []),
        ...(options.frontmatter && first && hasFront(source) ? [frontmatter(['yaml', 'toml'])] : []),
        ...(mdx ? [mdxJsx(), mdxExpression(), { disable: { null: ['autolink', 'codeIndented', 'htmlFlow', 'htmlText'] } }] : []),
      ],
      mdastExtensions: [gfmFootnoteFromMarkdown(), gfmTableFromMarkdown(), ...(mdx ? [mdxJsxFromMarkdown(), mdxExpressionFromMarkdown()] : []), TREE],
    })
  } catch (error) {
    // MDX 写错了：当普通的 Markdown 读。
    if (mdx) return tree(reading, source, first, false)
    throw error
  }
}
/** GitHub 的 Markdown 语法树；中文旁边的强调和网址、单个波浪线和上面读得一样。富文本编辑器用。 */
export function gfmTree(text: string): any {
  const source = besideCjk(text)
  const root = fromMarkdown(source, { extensions: [gfmAutolinkLiteral(), gfmFootnote(), gfmStrikethrough({ singleTilde: false }), gfmTable(), gfmTaskListItem()], mdastExtensions: [gfmFootnoteFromMarkdown(), gfmTableFromMarkdown(), TREE] })
  if (source !== text) clean(root)
  return root
}

/** 从前往后走一遍。不用递归：嵌套几千层也不会爆栈。 */
export function walk(nodes: any[], visit: (node: any) => void) {
  const left = [...nodes].reverse()
  while (left.length) {
    const node = left.pop()
    visit(node)
    for (let i = (node.children?.length || 0) - 1; i >= 0; i--) left.push(node.children[i])
  }
}
export const plainText = (nodes: any[]) => {
  let out = ''
  walk(nodes, (n) => (out += n.value ?? n.alt ?? ''))
  return out
}

/** 去掉解析前放进去的记号。 */
const clean = (root: any) => walk([root], (node) => {
  for (const key of ['value', 'url', 'title', 'alt', 'lang', 'meta', 'identifier', 'label']) if (typeof node[key] === 'string') node[key] = stripMarks(node[key])
  for (const a of node.attributes || []) if (typeof a.value === 'string') a.value = stripMarks(a.value)
  // 只有记号的文字去掉记号后是空的。
  if (node.children) node.children = node.children.filter((n: any) => n.type !== 'text' || stripMarks(n.value))
})

interface Tree { source: string; root: any }
function parseTree(reading: Reading, text: string, first: boolean): Tree {
  const source = besideCjk(text, !reading.options.mdx)
  const root = tree(reading, source, first)
  if (source !== text) clean(root)
  return { source, root }
}

// 转换 ------------------------------------------------------------------------

const ALERT = /^\[!(note|tip|important|warning|caution)\][ \t]*/i
/** 引用第一段的第一行是 `[!NOTE]` 这样的：提示。返回种类和去掉那一行的第一段。 */
function alertOf(children: any[]): { alert: Alert; first: any | null } | null {
  const paragraph = children[0]
  const text = paragraph?.type === 'paragraph' ? paragraph.children[0] : null
  const m = text?.type === 'text' && ALERT.exec(text.value)
  if (!m) return null
  const rest = text.value.slice(m[0].length)
  let inner = paragraph.children
  if (rest) {
    if (rest[0] !== '\n') return null
    inner = [{ ...text, value: rest.slice(1) }, ...inner.slice(1)]
  } else if (inner.length === 1) inner = []
  else if (inner[1].type === 'break') inner = inner.slice(2)
  else return null
  return { alert: m[1].toLowerCase() as Alert, first: inner.length ? { ...paragraph, children: inner } : null }
}
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i
/** 这段 HTML 开了没有关的元素。 */
function unclosed(html: string): string | null {
  const name = /^\s*<([a-zA-Z][a-zA-Z\d-]*)/.exec(html)?.[1]
  if (!name || VOID.test(name)) return null
  const end = html.indexOf('>')
  if (end < 0 || html[end - 1] === '/') return null
  return html.toLowerCase().includes(`</${name.toLowerCase()}`) ? null : name
}
const closes = (html: string, name: string) => /^<\/([^>]*)>$/.exec(html.trim())?.[1].trim().toLowerCase() === name.toLowerCase()
/** 关上 `nodes[open]` 的那个兄弟节点。 */
function matchingClose(nodes: any[], open: number, name: string): number {
  let depth = 0
  for (let i = open + 1; i < nodes.length; i++) {
    if (nodes[i].type !== 'html') continue
    if (unclosed(nodes[i].value)?.toLowerCase() === name.toLowerCase()) depth++
    else if (closes(nodes[i].value, name) && depth-- === 0) return i
  }
  return -1
}
const literalLines = (text: string): Inline[] => text.split('\n').flatMap((line, i): Inline[] => [...(i ? [{ type: 'break' } as const] : []), ...(line ? [{ type: 'text', text: line } as const] : [])])
const isBlank = (content: Inline[]) => content.every((i) => i.type === 'text' && !i.text.trim())
/** 链接里不能再有链接。 */
function unlink(content: Inline[]): Inline[] {
  const out: Inline[] = []
  for (const i of content) append(out, i.type === 'link' ? unlink(i.content) : isWrap(i) ? [{ ...i, content: unlink(i.content) } as Inline] : [i])
  return out
}
const FORMATTING = /^(a|b|cite|del|dfn|em|font|i|ins|mark|s|small|span|strike|strong|sub|sup|u|var)$/i
/** 读标签时先占住内容的位置。 */
const CONTENT = '\ue000'

class Converter {
  reading: Reading
  source = ''
  depth = 0
  breaks: boolean
  slugger = new Slugger()
  definitions = new Map<string, any>()
  notes = new Map<string, { source: string; node: any }>()
  /** 脚注按第一次提到的顺序编号。 */
  order: string[] = []
  constructor(reading: Reading, trees: Tree[]) {
    this.reading = reading
    this.breaks = reading.options.preserveLineBreaks
    for (const { source, root } of trees) this.collect(source, root)
  }
  collect(source: string, node: any, depth = 0) {
    if (depth >= DEPTH) return
    if (node.type === 'definition' && !this.definitions.has(node.identifier)) this.definitions.set(node.identifier, node)
    if (node.type === 'footnoteDefinition' && !this.notes.has(node.identifier)) this.notes.set(node.identifier, { source, node })
    if (/^(root|blockquote|list|listItem|mdxJsxFlowElement|footnoteDefinition)$/.test(node.type)) for (const child of node.children) this.collect(source, child, depth + 1)
  }
  segments(segments: Segment[], trees: Tree[]): Block[] {
    const out: Block[] = []
    for (const s of segments) {
      if (isContainer(s)) {
        this.depth++
        const children = this.segments(s.children, trees)
        this.depth--
        out.push({ type: 'custom', name: s.name, attributes: s.attributes, text: '', children })
      } else {
        const { source, root } = trees.shift()
        this.source = source
        out.push(...this.blocks(root.children))
      }
    }
    return out
  }
  footnotes(): Footnote[] {
    const out: Footnote[] = []
    // 脚注自己提到的脚注接在后面。
    for (let i = 0; i < this.order.length; i++) {
      const { source, node } = this.notes.get(this.order[i])
      this.source = source
      out.push({ label: node.label || node.identifier, index: i + 1, children: this.blocks(node.children) })
    }
    return out
  }

  blocks(nodes: any[]): Block[] {
    if (this.depth >= DEPTH) {
      const text = plainText(nodes)
      return text.trim() ? [{ type: 'paragraph', content: [{ type: 'text', text }] }] : []
    }
    this.depth++
    const out: Block[] = []
    for (let i = 0; i < nodes.length; i++) {
      const close = this.element(nodes, i, out)
      if (close >= 0) i = close
      else this.block(nodes[i], out)
    }
    this.depth--
    return out
  }
  /** 开、关标签各是一块，中间是 Markdown（`<details>`、空行、内容、`</details>`）。返回关标签的位置。 */
  element(nodes: any[], at: number, out: Block[]): number {
    const { reading } = this
    const open = nodes[at]
    if (!reading.options.html || open.type !== 'html') return -1
    const name = unclosed(open.value)
    if (!name) return -1
    if (this.known(name)) {
      const close = matchingClose(nodes, at, name)
      if (close >= 0) {
        const made = htmlBlocks(reading, `${open.value}\n${nodes[close].value.trim()}`)
        const last = made[made.length - 1]
        if (last && (last.type === 'details' || last.type === 'blockquote' || last.type === 'custom')) {
          last.children = [...(last.children || []), ...this.blocks(nodes.slice(at + 1, close))]
          if (last.type === 'custom' && !last.content?.length) last.text = blocksText(last.children)
          out.push(...made)
          return close
        }
      }
    }
    if (!isElement(name)) return -1
    const align = openingAlign(reading, open.value)
    const close = align === 'none' ? -1 : matchingClose(nodes, at, name)
    if (close < 0) return -1
    out.push(...htmlBlocks(reading, `${open.value}\n</${name}>`))
    const inner = this.blocks(nodes.slice(at + 1, close))
    alignAll(inner, align)
    out.push(...inner, ...htmlBlocks(reading, nodes[close].value))
    return close
  }
  known(name: string) {
    return isElement(name) || !!this.reading.by('tag', name)
  }
  /** 是标签、注释或声明，不是 `<US tech>` 这样的文字。 */
  isTag(html: string) {
    const name = /^\s*<\/?([a-zA-Z\d-]*)/.exec(html)?.[1]
    return !name || this.known(name)
  }

  block(node: any, out: Block[]) {
    const { options } = this.reading
    switch (node.type) {
      case 'paragraph': {
        const content = this.content(node.children)
        if (!isBlank(content)) out.push({ type: 'paragraph', content })
        return
      }
      case 'heading': {
        const { breaks } = this
        this.breaks = false
        const content = this.content(node.children)
        this.breaks = breaks
        const anchor = this.slugger.slug(inlineText(content))
        return void out.push({ type: 'heading', level: node.depth, content, ...(anchor ? { anchor } : {}) })
      }
      case 'blockquote': {
        const alert = options.alerts ? alertOf(node.children) : null
        const children = this.blocks(alert ? [...(alert.first ? [alert.first] : []), ...node.children.slice(1)] : node.children)
        return void out.push({ type: 'blockquote', children, ...(alert ? { alert: alert.alert } : {}) })
      }
      case 'list': {
        let loose = !!node.spread
        const items = node.children.map((item: any): Item => {
          loose ||= !!item.spread
          return { ...(typeof item.checked === 'boolean' ? { checked: item.checked } : {}), children: this.blocks(item.children) }
        })
        return void out.push({ type: 'list', ordered: !!node.ordered, start: node.start ?? 1, loose, items })
      }
      case 'code': return void out.push(this.code(node))
      case 'math': return void out.push({ type: 'math', tex: node.value })
      case 'html':
        if (options.html && this.isTag(node.value)) out.push(...htmlBlocks(this.reading, node.value))
        // 它后面的行按 Markdown 读，里面可能又有这样的一行：层数接着算。
        else if (options.html && this.depth < DEPTH) out.push(...readMarkdown(this.reading, '\\' + node.value.trimStart(), this.depth).blocks)
        else out.push({ type: 'paragraph', content: literalLines(node.value) })
        return
      case 'thematicBreak': return void out.push({ type: 'rule' })
      case 'table': return void out.push(this.table(node))
      case 'yaml': return void out.push({ type: 'custom', name: 'frontmatter', text: node.value })
      case 'toml': return void out.push({ type: 'custom', name: 'frontmatter', text: node.value, attributes: { format: 'toml' } })
      case 'mdxJsxFlowElement': {
        const children = this.blocks(node.children)
        if (node.name) out.push({ type: 'custom', ...this.jsx(node), text: blocksText(children), children })
        else out.push(...children)
        return
      }
      case 'mdxFlowExpression': return void out.push({ type: 'custom', name: 'expression', text: node.value })
      case 'definition': case 'footnoteDefinition': return
      default: {
        const content = this.content([node])
        if (!isBlank(content)) out.push({ type: 'paragraph', content })
      }
    }
  }
  code({ lang, meta, value }: any): Block {
    if (lang) {
      const ext = this.reading.by('language', lang)
      if (ext) return { type: 'custom', name: ext.name, text: value, ...(meta ? { attributes: { meta } } : {}) }
      if (this.reading.options.math && lang.toLowerCase() === 'math') return { type: 'math', tex: value }
    }
    return { type: 'codeBlock', ...(lang ? { language: lang } : {}), ...(meta ? { meta } : {}), code: value }
  }
  table(node: any): Block {
    const row = (r: any): Cell[] => r.children.map((c: any) => ({ content: this.content(c.children) }))
    const [head = [], ...rows]: Cell[][] = node.children.map(row)
    return {
      type: 'table', align: (node.align || []).map((a: Align | null) => a || 'none'), head,
      rows: rows.map((r) => fillRow(r.slice(0, head.length), head.length)),
    }
  }
  jsx(node: any): Custom {
    const attributes: Record<string, string> = {}
    for (const a of node.attributes) if (a.type === 'mdxJsxAttribute') attributes[a.name] = a.value == null ? 'true' : typeof a.value === 'string' ? a.value : a.value.value
    return { name: this.reading.by('tag', node.name)?.name ?? node.name, attributes }
  }

  content(nodes: any[]): Inline[] {
    return applyPatterns(this.reading.extensions, this.inlines(nodes))
  }
  inlines(nodes: any[]): Inline[] {
    if (this.depth >= DEPTH) return [{ type: 'text', text: plainText(nodes) }]
    this.depth++
    const out: Inline[] = []
    for (let i = 0; i < nodes.length; i++) {
      const name = this.reading.options.html && nodes[i].type === 'html' ? unclosed(nodes[i].value) : null
      const close = name && this.known(name) ? matchingClose(nodes, i, name) : -1
      if (close < 0) {
        this.inline(nodes[i], out)
        continue
      }
      const formatted = FORMATTING.test(name) ? this.formatting(nodes, i, close, name.toLowerCase()) : null
      if (formatted) out.push(formatted)
      else append(out, htmlInlines(this.reading, stripMarks(this.source.slice(nodes[i].position.start.offset, nodes[close].position.end.offset))))
      i = close
    }
    this.depth--
    return withoutLinksAndImages(this.reading, out)
  }
  /** 格式标签里是 Markdown（`<strong>b *c*</strong>`）：标签按 HTML 读，内容按 Markdown 读。 */
  formatting(nodes: any[], open: number, close: number, name: string): Inline | null {
    const [element, ...rest] = htmlInlines(this.reading, `${nodes[open].value}${CONTENT}</${name}>`)
    if (rest.length || !element || !(isWrap(element) || element.type === 'link')) return null
    if (inlineText(element.content) !== CONTENT || element.content[0].type !== 'text') return null
    const content = this.inlines(nodes.slice(open + 1, close))
    return { ...element, content: element.type === 'link' ? unlink(content) : content } as Inline
  }
  text(out: Inline[], text: string) {
    if (this.breaks) append(out, literalLines(text))
    else pushText(out, text.replace(/\n/g, ' '))
  }
  inline(node: any, out: Inline[]) {
    const { options } = this.reading
    const link = (target: any) => out.push({ type: 'link', url: target.url, ...(target.title ? { title: target.title } : {}), content: unlink(this.inlines(node.children)) })
    const image = (target: any) => out.push({ type: 'image', src: target.url, alt: node.alt || '', ...(target.title ? { title: target.title } : {}) })
    const literal = () => this.text(out, stripMarks(this.source.slice(node.position.start.offset, node.position.end.offset)))
    switch (node.type) {
      case 'text': return this.text(out, node.value)
      case 'emphasis': return void out.push({ type: 'emphasis', content: this.inlines(node.children) })
      case 'strong': return void out.push({ type: 'strong', content: this.inlines(node.children) })
      case 'delete': return void out.push({ type: 'strikethrough', content: this.inlines(node.children) })
      case 'inlineCode': return void out.push({ type: 'code', code: node.value })
      case 'inlineMath': return void out.push({ type: 'math', tex: node.value })
      case 'break': return void out.push({ type: 'break' })
      case 'link': {
        // `mailto:` 写在邮箱前面时，属于同一个链接。
        const last = out[out.length - 1]
        const scheme = /^mailto:/.test(node.url) && last?.type === 'text' && /(?:^|[^a-z\d])(mailto:|xmpp:)$/i.exec(last.text)?.[1]
        if (!scheme || node.children[0]?.value !== node.url.slice(7)) return void link(node)
        if (last.text.length > scheme.length) last.text = last.text.slice(0, -scheme.length)
        else out.pop()
        return void out.push({ type: 'link', url: scheme + node.url.slice(7), content: [{ type: 'text', text: scheme + node.url.slice(7) }] })
      }
      case 'image': return void image(node)
      case 'linkReference': case 'imageReference': {
        const target = this.definitions.get(node.identifier)
        if (!target) literal()
        else if (node.type === 'linkReference') link(target)
        else image(target)
        return
      }
      case 'footnoteReference': {
        if (!this.notes.has(node.identifier)) return literal()
        if (!this.order.includes(node.identifier)) this.order.push(node.identifier)
        return void out.push({ type: 'footnoteReference', label: node.label || node.identifier, index: this.order.indexOf(node.identifier) + 1 })
      }
      case 'html':
        if (options.html && this.isTag(node.value)) append(out, htmlInlines(this.reading, node.value))
        else this.text(out, node.value)
        return
      case 'mdxJsxTextElement': {
        const content = this.inlines(node.children)
        if (node.name) out.push({ type: 'custom', ...this.jsx(node), text: inlineText(content), content })
        else append(out, content)
        return
      }
      case 'mdxTextExpression': return void out.push({ type: 'custom', name: 'expression', text: node.value })
      default: if (node.children) append(out, this.inlines(node.children))
    }
  }
}

/** @param depth 这段源码自己在第几层 */
export function readMarkdown(reading: Reading, source: string, depth = 0): Document {
  source = source.replace(/\r\n?/g, '\n')
  if (reading.options.streaming) source = repairStreaming(source)
  if (reading.options.math) source = rewriteTex(source)
  const segments = reading.extensions.some((e) => e.container) ? splitContainers(source, reading, depth) : [{ from: 0, to: source.length }]
  const ranges: { from: number; to: number }[] = []
  const flat = (list: Segment[]) => list.forEach((s) => (isContainer(s) ? flat(s.children) : ranges.push(s)))
  flat(segments)
  let trees = ranges.map((r) => parseTree(reading, source.slice(r.from, r.to), r.from === 0))
  if (trees.length > 1) {
    // 链接和脚注的定义写在哪一段都能用。
    const definitions = trees.flatMap(({ source: text, root }) => root.children.filter((n: any) => /^(d|footnoteD)efinition$/.test(n.type)).map((n: any) => stripMarks(text.slice(n.position.start.offset, n.position.end.offset)) + '\n\n')).join('')
    if (definitions) trees = ranges.map((r) => parseTree(reading, `${source.slice(r.from, r.to)}\n\n${definitions}`, r.from === 0))
  }
  const converter = new Converter(reading, trees)
  converter.depth = depth
  const blocks = converter.segments(segments, trees)
  return { blocks, footnotes: converter.footnotes() }
}
