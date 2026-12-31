// Markdown 和文档互转。写出时的转义规则和官方一样，读回来是同一份文档。

import { decodeNamedCharacterReference } from 'decode-named-character-reference'
import { Fragment, type Mark, type Node, type Schema } from 'prosemirror-model'
import { gfmTree, plainText, walk } from '../document/markdown.ts'
import { runs } from './block-image.ts'
import { fits } from './grid.ts'
import { isComplete, mentions, openEnd, pair, splitLines } from './details.ts'
import { docFromHtml, nodeToHtml } from './html.ts'
import { ownAttrs } from './schema.ts'
import { roleOf } from './starter.ts'

const DEEP = 64
const hasTable = (schema: Schema) => Object.values(schema.nodes).some((t) => t.spec.tableRole === 'table')
const isTable = (html: string) => /^\s*<table/i.test(html)
/** 结构里有折叠块：标题、内容各一个，能开能关。 */
const hasDetails = ({ nodes: { details, detailsSummary, detailsContent } }: Schema) =>
  !!details && !!detailsSummary && !!detailsContent && ownAttrs(details).some(([name]) => name === 'open') && !!details.contentMatch.matchType(detailsSummary)?.matchType(detailsContent)?.validEnd
const isBlock = (node: any) => /^(paragraph|heading|blockquote|code|list|thematicBreak|table|tableRow|tableCell)$/.test(node.type)

export function docFromMarkdown(schema: Schema, source: string): Node {
  const root = gfmTree(source)
  const { nodes, marks } = schema
  const definitions = new Map<string, any>()
  walk([root], (node) => {
    if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node)
  })
  let depth = 0

  const make = (name: string, attrs: any, content: Node[]) => {
    if (!nodes[name]) throw new Error(`Unknown node or mark type ${name}`)
    return nodes[name].create(attrs, content)
  }
  const filled = (name: string, attrs: any, content: Node[]) => {
    const fragment = Fragment.from(content)
    const node = nodes[name].validContent(fragment) ? nodes[name].create(attrs, fragment) : nodes[name].createAndFill(attrs, fragment)
    if (!node) throw new Error(`cannot fill ${name}`)
    return node
  }
  const text = (value: string, set: readonly Mark[] = []) => (value ? [schema.text(value, set)] : [])
  const paragraph = (inline: Node[], attrs: any = null) => make('paragraph', attrs, inline)
  /** 成块的图片把文字拆开。 */
  const texts = (inline: Node[], one: (inline: Node[]) => Node = paragraph): Node[] => (inline.length ? runs(inline).flatMap((run) => (run[0].isInline ? [one(run)] : run)) : [one(inline)])
  const withMark = (set: readonly Mark[], name: string, attrs: any = null) => (marks[name] ? marks[name].create(attrs).addToSet(set) : set)

  const inlines = (list: any[], set: readonly Mark[] = []): Node[] => {
    if (depth >= DEEP) return text(plainText(list), set)
    depth++
    const out = list.flatMap((node) => inline(node, set))
    depth--
    return out
  }
  const image = (node: any, url: string, title: any, set: readonly Mark[]) => (nodes.image ? [nodes.image.create({ src: url, alt: node.alt ?? '', title: title ?? null }, null, nodes.image.isInline ? set : [])] : text(node.alt || '', set))
  const inline = (node: any, set: readonly Mark[]): Node[] => {
    const definition = definitions.get(node.identifier)
    switch (node.type) {
      case 'text': case 'html': return text(node.value, set)
      case 'inlineCode': return text(node.value, withMark(set, 'code'))
      case 'strong': return inlines(node.children, withMark(set, 'bold'))
      case 'emphasis': return inlines(node.children, withMark(set, 'italic'))
      case 'delete': return inlines(node.children, withMark(set, 'strike'))
      case 'link': return inlines(node.children, set.some((m) => m.type.name === 'link') ? set : withMark(set, 'link', { href: node.url, title: node.title ?? null }))
      case 'linkReference': return inlines(node.children, definition ? withMark(set, 'link', { href: definition.url, title: definition.title ?? null }) : set)
      case 'break': return nodes.hardBreak ? [nodes.hardBreak.create(null, null, set)] : text('\n', set)
      case 'image': return image(node, node.url, node.title, set)
      case 'imageReference': return definition ? image(node, definition.url, definition.title, set) : text(node.alt || '', set)
      case 'footnoteReference': case 'definition': return []
      default: return node.children ? inlines(node.children, set) : text(node.value || '', set)
    }
  }

  /** 一段 HTML 按结构里的规则读。 */
  const parsed = (html: string): Node[] => docFromHtml(schema, html).content.content.slice()
  const folds = hasDetails(schema)
  const tables = hasTable(schema)
  const blocks = (list: any[]): Node[] => {
    if (folds && list.some((n) => n.type === 'html' && mentions(n.value))) return folded(list)
    if (depth >= DEEP) return [paragraph(text(plainText(list).trim()))]
    depth++
    const out = list.flatMap(block)
    depth--
    return out
  }
  /** 里面有折叠块的一串：标签可能各是一段 HTML，也可能几个挤在一段里。 */
  const folded = (list: any[]): Node[] => {
    const items: { node: any; html: string | null; from: number; to: number }[] = list.flatMap((node) => {
      if (node.type !== 'html') return [{ node, html: null, from: 0, to: 0 }]
      const parts: [number, number][] = tables && isTable(node.value) ? [[0, node.value.length]] : splitLines(node.value)
      return parts.map(([from, to]) => ({ node, html: node.value.slice(from, to), from, to }))
    })
    const pairs = pair(items.map((i) => (i.html !== null && tables && isTable(i.html) ? null : i.html)))
    const whole = (html: string) => (tables && isTable(html)) || isComplete(html)
    const range = (from: number, to: number): Node[] => {
      if (depth >= DEEP) return [paragraph(text(items.slice(from, to).map((i) => i.html ?? plainText([i.node])).join('').trim()))]
      depth++
      const out: Node[] = []
      for (let i = from; i < to; i++) {
        const { node, html } = items[i]
        if (html === null) {
          out.push(...block(node))
          continue
        }
        const close = pairs.get(i)
        const made = close === undefined ? null : fold(i, close)
        if (made) {
          out.push(made)
          i = close
        } else if (whole(html)) out.push(...parsed(html))
        else {
          // 没有配上的标签是文字；同一段 HTML 里挨着的合在一起。
          let j = i
          while (j + 1 < to && items[j + 1].node === node && !pairs.has(j + 1) && !whole(items[j + 1].html)) j++
          out.push(paragraph(text(node.value.slice(items[i].from, items[j].to))))
          i = j
        }
      }
      depth--
      return out
    }
    const fold = (at: number, close: number): Node | null => {
      let head = items[at].html.trimStart()
      let from = at + 1
      const next = items[from].html
      if (from < close && next !== null && !head.slice(openEnd(head, 'details')).trim() && !pairs.has(from) && openEnd(next.trimStart(), 'summary') >= 0 && !mentions(next)) {
        head += `\n${next}`
        from++
      }
      const [first, ...after] = parsed(`${head}\n</details>`)
      if (first?.type !== nodes.details || first.childCount < 2) return null
      const empty = nodes.detailsContent.createAndFill()
      // 标题里放不下的块，解析时到了内容里或者折叠块的后面。
      const inner = [...(empty?.eq(first.child(1)) ? [] : first.child(1).content.content), ...after, ...range(from, close)]
      return nodes.details.create(first.attrs, [first.child(0), filled('detailsContent', null, inner)])
    }
    return range(0, items.length)
  }
  const block = (node: any): Node[] => {
    switch (node.type) {
      case 'paragraph': return texts(inlines(node.children))
      case 'heading': return texts(inlines(node.children), nodes.heading ? (run) => make('heading', { level: node.depth }, run) : undefined)
      case 'blockquote': {
        const inner = blocks(node.children)
        return nodes.blockquote ? [filled('blockquote', null, inner)] : inner
      }
      case 'code': return [nodes.codeBlock ? make('codeBlock', node.lang ? { language: node.lang } : null, text(node.value)) : paragraph(text(node.value))]
      case 'thematicBreak': return nodes.horizontalRule ? [make('horizontalRule', null, [])] : []
      case 'list': return list(node)
      case 'table': return tables ? [table(node)] : [paragraph(inlines([node]))]
      case 'html': return tables && isTable(node.value) ? parsed(node.value) : [paragraph(text(node.value))]
      default: {
        if (node.children?.some(isBlock)) return blocks(node.children)
        const inner = inlines([node])
        return inner.length ? texts(inner) : []
      }
    }
  }
  const list = (node: any): Node[] => {
    const name = node.ordered ? 'orderedList' : 'bulletList'
    const attrs = node.ordered ? { start: node.start ?? 1 } : null
    if (!nodes[name] || !nodes.listItem) return node.children.flatMap((i: any) => blocks(i.children))
    const tasks = !node.ordered && nodes.taskList && nodes.taskItem
    // 任务和普通的项混在一起时，拆成几个列表。
    const runs: { task: boolean; items: Node[] }[] = []
    for (const item of node.children) {
      const checked = tasks && typeof item.checked === 'boolean' ? item.checked : null
      const task = checked !== null
      if (runs[runs.length - 1]?.task !== task) runs.push({ task, items: [] })
      runs[runs.length - 1].items.push(task ? filled('taskItem', { checked }, blocks(item.children)) : filled('listItem', null, blocks(item.children)))
    }
    return runs.map((r) => make(r.task ? 'taskList' : name, r.task ? null : attrs, r.items))
  }
  const table = (node: any): Node => {
    const aligns = !!nodes.paragraph.spec.attrs?.textAlign
    const width = Math.max(1, node.align?.length || 0)
    // 表头很宽、行很多又很短的表格排不下，短的行就不补满。
    const filled = fits(width, node.children.length)
    const rows = node.children.map((row: any, i: number) => {
      const cells = Array.from({ length: filled ? width : Math.min(width, row.children.length) }, (_, j) => {
        const align = aligns && node.align[j]
        return make(i ? 'tableCell' : 'tableHeader', null, texts(inlines(row.children[j]?.children || []), (run) => paragraph(run, align ? { textAlign: align } : null)))
      })
      return make('tableRow', null, cells)
    })
    return make('table', null, rows)
  }

  const content = blocks(root.children)
  const doc = schema.topNodeType.create(null, content.length ? content : [paragraph([])])
  doc.check()
  return doc
}

// 写出 ----------------------------------------------------------------------

export function markdownOf(doc: Node): string {
  const out = fragmentToMarkdown(doc.content)
  return out && `${out}\n`
}
export const fragmentToMarkdown = (fragment: Fragment): string => (fragment.firstChild?.isInline ? inline(fragment, null) : blocksOut(fragment.content))

function blocksOut(nodes: readonly Node[]): string {
  let run = 0
  return nodes.map((node, i) => {
    run = i && nodes[i - 1].type === node.type ? run + 1 : 0
    return blockOut(node, run % 2 === 1)
  }).join('\n\n')
}
const longest = (text: string, c: string) => Math.max(0, ...(text.match(new RegExp(`${c}+`, 'g')) || []).map((r) => r.length))
const REFERENCE: Record<string, string> = { ' ': '&#32;', '\t': '&#9;', '\r': '&#13;', '\n': '&#10;' }

function blockOut(node: Node, alternate: boolean): string {
  switch (node.type.name) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, +node.attrs.level || 1))
      let title = inline(node.content, level)
      const setext = level <= 2 && title.includes('\n')
      if (!setext) title = title.replace(/([ \t])(#+)([ \t]*)$/, '$1\\$2$3')
      title = title.replace(/^[ \t]/, (c) => REFERENCE[c]).replace(/[ \t]$/, (c) => REFERENCE[c])
      return setext ? `${title}\n${level === 1 ? '===' : '---'}` : `${'#'.repeat(level)} ${title}`
    }
    case 'blockquote': return blocksOut(node.content.content).split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n')
    case 'codeBlock': {
      const text = node.textContent
      const fence = '`'.repeat(Math.max(2, longest(text, '`')) + 1)
      const lang = String(node.attrs.language || '')
      return `${fence}${/[`\s]/.test(lang) ? lang.replace(/[`\\&\s]/g, (c) => `&#${c.charCodeAt(0)};`) : lang}\n${text}\n${fence}`
    }
    case 'horizontalRule': return '---'
    case 'image': return imageOut(node)
    case 'bulletList': case 'orderedList': case 'taskList': return listOut(node, alternate)
  }
  if (hasDetails(node.type.schema) && node.type.name === 'details' && node.childCount === 2) {
    const summary = nodeToHtml(node.child(0)).replace(/[\r\n]/g, (c) => REFERENCE[c])
    const body = blocksOut(node.child(1).content.content)
    return `<details${node.attrs.open === false ? '' : ' open'}>\n${summary}\n\n${body && `${body}\n\n`}</details>`
  }
  if (roleOf(node) === 'table') return pipeTable(node) ?? nodeToHtml(node).replace(/\n/g, ' ')
  if (node.isTextblock) return inline(node.content, null)
  return node.isLeaf ? '' : fragmentToMarkdown(node.content)
}

/** 有合并的格子、格子里不止一段时没法用竖线写，返回 null。 */
function pipeTable(table: Node): string | null {
  const lines: string[] = []
  let width = -1
  for (let i = 0; i < table.childCount; i++) {
    const cells: string[] = []
    const aligns: string[] = []
    for (const cell of table.child(i).content.content) {
      const p = cell.firstChild
      if ((roleOf(cell) === 'header_cell') !== (i === 0) || cell.attrs.colspan !== 1 || cell.attrs.rowspan !== 1 || cell.childCount !== 1 || p.type.name !== 'paragraph' || p.content.content.some((n) => !n.isText)) return null
      const text = inline(p.content, null)
      if (text.includes('\n')) return null
      aligns.push(({ left: ':---', center: ':---:', right: '---:' } as Record<string, string>)[p.attrs.textAlign] || '---')
      cells.push(text.replace(/(\\*)\|/g, (all, slashes) => (slashes.length % 2 ? all : `${slashes}\\|`)))
    }
    if (width >= 0 && width !== cells.length) return null
    width = cells.length
    lines.push(`| ${cells.join(' | ')} |`)
    if (!i) lines.push(`| ${aligns.join(' | ')} |`)
  }
  return width > 0 ? lines.join('\n') : null
}

const imageOut = ({ attrs }: Node) => `![${escapeText(String(attrs.alt || ''), false, true)}](${destination(String(attrs.src || ''), String(attrs.title || ''))})`

function listOut(node: Node, alternate: boolean): string {
  const ordered = node.type.name === 'orderedList'
  const items = node.content.content.map((child, i) => {
    let marker = ordered ? `${(node.attrs.start ?? 1) + i}${alternate ? ')' : '.'} ` : alternate ? '+ ' : '- '
    const indent = ' '.repeat(marker.length)
    if (child.type.name === 'taskItem') marker += `[${child.attrs.checked === true ? 'x' : ' '}] `
    const [first, next] = child.content.content
    const plain = child.type.name === 'listItem'
    // 任务的勾选框后面要有字：图片跟在它后面。
    const skip = next && (plain || next.type.name === 'image') && first.type.name === 'paragraph' && !first.childCount && next.type.name !== 'paragraph'
    const lines = (skip ? blocksOut(child.content.content.slice(1)) : fragmentToMarkdown(child.content)).split('\n')
    const below = skip && plain
    const rest = (below ? lines : lines.slice(1)).map((line) => line && indent + line)
    return [below ? marker.trimEnd() : marker + lines[0], ...rest].join('\n')
  })
  return items.join(node.content.content.every((c) => c.childCount <= 1) ? '\n' : '\n\n')
}

const WORDY = /[\p{L}\p{N}]/u
const PUNCTUATION = /[\p{P}\p{S}]/u
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/
const UNICODE_SPACE = /[\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/
const SPACE = /\s/
const WRITTEN = new Set(['bold', 'italic', 'code', 'link', 'strike'])
const OPEN: Record<string, string> = { bold: '**', italic: '*', strike: '~~', link: '[' }
const isLink = (mark: Mark) => mark.type.name === 'link'
const isStar = (mark: Mark) => mark.type.name === 'bold' || mark.type.name === 'italic'
const closeMark = (mark: Mark) => (isLink(mark) ? `](${destination(String(mark.attrs.href || ''), String(mark.attrs.title || ''))})` : OPEN[mark.type.name])
const nested = (marks: readonly Mark[]) => marks.some((m) => m.type.name === 'bold') && marks.some((m) => m.type.name === 'italic')
const firstChar = (text: string) => (text ? String.fromCodePoint(text.codePointAt(0)!) : '')
const lastChar = (text: string) => {
  const low = text.charCodeAt(text.length - 1)
  return low >= 0xdc00 && low <= 0xdfff ? text.slice(-2) : text.slice(-1)
}
const reference = (c: string) => `&#${c.codePointAt(0)};`
/** 末尾的空格会被吃掉：写成字符引用。 */
const keepEnd = (out: string) => (/[ \t]/.test(lastChar(out)) ? out.slice(0, -1) + REFERENCE[lastChar(out)] : out)
/** 从 `end` 往前数，去掉合条件的字以后剩多长。 */
const endOf = (text: string, drop: (c: string) => boolean) => {
  let end = text.length
  while (end && drop(text[end - 1])) end--
  return end
}
const startOf = (text: string, drop: (c: string) => boolean) => {
  let at = 0
  while (at < text.length && drop(text[at])) at++
  return at
}
/** 全角空格这类空白旁边，强调和删除线的符号开不了、关不上；链接的文字里只是普通的字。 */
const edgeSpace = (c: string, marks: readonly Mark[]) => c === ' ' || c === '\t' || (UNICODE_SPACE.test(c) && marks.some((m) => !isLink(m)))
const touches = (node: Node | undefined) => !!node && !(node.isText && SPACE.test(node.text[0]))
// eslint-disable-next-line no-control-regex
const spaceLabel = (node: Node) => node.isText && /[^\0-\x7f]/.test(node.text) && [...node.text].every((c) => edgeSpace(c, node.marks))
/** 只有一个符号隔着：字符引用紧挨着它时，它可能开不了、关不上。 */
const lone = (closing: readonly Mark[], opening: readonly Mark[]) => {
  const all = [...closing, ...opening]
  return all.length === 1 ? !isLink(all[0]) : all.length === 2 && all.every(isStar)
}

function inline(block: Fragment, level: number | null): string {
  let out = ''
  let open: Mark[] = []
  let lineStart = true
  /** 还没有写出的换行，和要不要写成字符引用。 */
  let pending: [string, boolean] | null = null
  let wordStart = -1
  const children = block.content

  /** 在末尾的空白前面关上标记；返回后面有没有挪出来的空白。 */
  const shut = (marks: readonly Mark[], next?: Node) => {
    // 链接的方括号护着里面的空白；后面紧跟着字时，外层的符号要靠空白隔开。
    let at = marks.length && isLink(marks[marks.length - 1]) && !touches(next) ? endOf(out, (c) => c === ' ' || c === '\t') : endOf(out, (c) => edgeSpace(c, marks))
    // 换行后面不能直接关：把第一个空白写成引用留在里面。
    if (at < out.length && /[\r\n]/.test(out[at - 1] || '') && UNICODE_SPACE.test(out[at])) {
      const kept = reference(out[at])
      out = out.slice(0, at) + kept + out.slice(at + 1)
      at += kept.length
    }
    const space = at !== 0 && at < out.length
    out = out.slice(0, at) + [...marks].reverse().map(closeMark).join('') + out.slice(at)
    return space
  }
  /** 写出换行；空行会结束这一段，写成引用。返回后面是不是一行的开头。 */
  const softBreak = ([br, single]: [string, boolean]) => {
    if (single || /[\r\n]/.test(out.slice(-1)) || !/^(\n|\r\n?)$/.test(br)) {
      out += br.replace(/[\r\n]/g, (c) => REFERENCE[c])
      return false
    }
    out = keepEnd(out) + br
    return true
  }

  children.forEach((child, i) => {
    const next = children[i + 1]
    let marks = child.marks.filter((m) => WRITTEN.has(m.type.name) && m.type.name !== 'code')
    const code = child.marks.some((m) => m.type.name === 'code')
    const link = child.marks.find(isLink)
    // 只有空白的链接整个挪到外面；强调只留下已经开着、后面关得上的。
    if (link && !code && marks.length > 1 && spaceLabel(child)) marks = marks.filter((m) => isLink(m) || (m.isInSet(open) && (!touches(next) || m.isInSet(next.marks))))
    let keep = 0
    while (keep < open.length && marks.some((m) => m.eq(open[keep]))) keep++
    marks = [...open.slice(0, keep), ...marks.filter((m) => !open.slice(0, keep).some((o) => o.eq(m)))]
    const reopen = open[keep] && /^(link|strike)$/.test(open[keep].type.name) && nested(open.slice(keep + 1)) && marks.slice(keep).some((m) => isStar(m) && m.isInSet(open.slice(keep)))
    const referenced = !!link || level !== null
    const single = !code && lone(open.slice(keep), marks.slice(keep))
    let text = child.isText ? child.text : null
    const leadingBreak = keep < marks.length && i > 0 && text !== null && /^[\r\n]/.test(text) && (!referenced || (WORDY.test(lastChar(out)) && single))
    if (pending?.[1] && !single) {
      softBreak(pending)
      pending = null
    }
    let before = out.length
    // 挪出来的空白已经把符号隔开了。
    if (keep < open.length && shut(open.splice(keep), child)) before = out.length
    const between = out.length
    // 换行放在刚关上的和接着要开的标记中间。
    if (pending) {
      lineStart = softBreak(pending)
      pending = null
    }
    let labelMark = false
    let content = ''
    if (text !== null) {
      if (code) content = codeSpan(text)
      else {
        if (leadingBreak) {
          const [br] = /^[\r\n]+/.exec(text)
          lineStart = softBreak([br, referenced])
          text = text.slice(br.length)
        }
        const trailingBreak = marks.length > 0 && /[\r\n]/.test(text.slice(-1))
        if (trailingBreak && next && (marks.some((m) => !m.isInSet(next.marks)) || (next.marks.some(isLink) && spaceLabel(next) && text.trim())) && (!referenced || (next.isText && WORDY.test(firstChar(next.text)) && text.trim()))) {
          const body = text.slice(0, endOf(text, (c) => c === '\r' || c === '\n'))
          pending = [text.slice(body.length), referenced]
          text = body
        }
        // 段落两头的换行会被去掉。
        const label = !!link || (level !== null && /[\r\n]/.test(text) && (level > 2 || text.includes('\r') || text.split('\n').some((l) => !l || /^[ \t\f]|[ \t\f]$/.test(l))))
          || (!i && marks.length > 0 && /^[ \t]?[\r\n]/.test(text)) || (!next && trailingBreak)
        let start = lineStart
        if (start && level === null && /^[ \t]/.test(text) && (label || !/^[\r\n]/.test(text.slice(1))) && (children.length > 1 || /[^ \t]/.test(text))) {
          out += REFERENCE[text[0]]
          text = text.slice(1)
          start = false
        }
        // 网址会把后面的符号、字符引用一起认进去。
        const following = link && next && link.isInSet(next.marks) && !SPACE.test(text.slice(-1)) ? next : undefined
        const labelBreak = !!link && (trailingBreak || /[\r\n]/.test(text) || (!!following && ((i > 0 && start && marks.length > 1) || (following.isText && /^[\r\n]/.test(following.text)))))
        const opening = marks.slice(keep)
        const skip = opening.length || labelBreak ? startOf(text, (c) => edgeSpace(c, opening) || (labelBreak && UNICODE_SPACE.test(c))) : 0
        labelMark = touches(following)
        content = escapeText(text, start, label, skip, labelBreak)
      }
    } else if (child.type.name === 'hardBreak') content = level !== null && (level > 2 || !next) ? '&#10;' : '\\\n'
    else if (child.type.name === 'image') content = imageOut(child)
    if (i && level === null && /^[\r\n]/.test(content)) out = keepEnd(out)
    if (keep < marks.length) {
      if (reopen) content = content.replace(/^[ \t]/, (c) => REFERENCE[c])
      const space = startOf(content, (c) => edgeSpace(c, marks.slice(keep)))
      out += content.slice(0, space)
      content = content.slice(space)
      if (content) {
        nest(marks, keep, children.slice(i + 1), out)
        if (!keep && marks.length > 1 && isLink(marks[0]) && /[\r\n]/.test(out.slice(-1)) && next) {
          const end = outsideLink(content, marks, next)
          if (end >= 0) marks.unshift(marks.splice(end, 1)[0])
        }
        for (const mark of marks.slice(keep)) {
          if (isLink(mark) && out.endsWith('!')) out = `${out.slice(0, -1)}\\!`
          out += OPEN[mark.type.name]
        }
        open = marks
      }
    }
    // 空白已经在外面时不用管；链接的方括号可能夹在空白和符号中间。
    if (before > 0 && before < out.length && content && (before !== between || !SPACE.test(out[before - 1])) && (between !== out.length || !SPACE.test(content[0]))) {
      ;[out, content, wordStart] = protect(out, before, between, content, wordStart)
    } else wordStart = -1
    const at = out.length
    out += content
    if (labelMark) out = escapeLabelUrl(out, at)
    lineStart = /[\r\n]/.test(out.slice(-1))
  })
  const space = shut(open)
  return space && level === null ? keepEnd(out) : out
}

/**
 * 标点和字中间的符号只能开或者只能关：`**计划。**明天` 关不上。把挨着的那个字写成字符引用，
 * 符号两边就都是标点。`out` 从 `from` 到 `to` 是关上的，后面是打开的。
 */
function protect(out: string, from: number, to: number, text: string, previous: number): [string, string, number] {
  const before = out.slice(0, from)
  const closed = out.slice(from, to)
  const opened = out.slice(to)
  const word = (c: string) => !!c && !SPACE.test(c) && !CONTROL.test(c) && !PUNCTUATION.test(c)
  const punctuation = (marker: string, c: string) => !(marker === '*' && /[*_~]/.test(c)) && PUNCTUATION.test(c)
  const only = (marks: string, c: string) => [...marks].every((m) => m === c)
  const left = lastChar(before)
  const start = opened[0]
  if ((start === '*' || start === '~') && only(closed, start) && word(left)) {
    const at = previous < 0 ? from - left.length : previous
    const rest = opened.slice(startOf(opened, (c) => c === start))
    const c = firstChar(rest || text)
    if (punctuation(start, c)) out = before.slice(0, at) + [...before.slice(at)].map((b) => (b === '*' || b === '~' ? b : reference(b))).join('') + closed + opened
    // A**B*,C***：B 写成引用以后也是标点，前面的也要跟着写。
    else if (!rest && text.length === c.length && word(c)) return [out, text, at]
    return [out, text, -1]
  }
  const end = closed.slice(-1)
  const right = firstChar(text)
  if ((end === '*' || end === '~') && only(opened, end) && word(right)) {
    const inner = lastChar(before + closed.slice(0, endOf(closed, (c) => c === end)))
    if (inner && punctuation(end, inner)) return [out + reference(right), text.slice(right.length), -1]
  }
  return [out, text, -1]
}

/** 换行后面先开链接再开别的标记时，标记可能开不了：返回要放到链接外面的那一个。 */
function outsideLink(text: string, marks: readonly Mark[], next: Node): number {
  const after = next.isText ? firstChar(next.text) : ''
  if (!after || SPACE.test(after) || SPACE.test(text.slice(-1)) || WORDY.test(lastChar(text)) === WORDY.test(after) || !marks[0].isInSet(next.marks)) return -1
  if (next.marks.some((m) => !m.isInSet(marks))) {
    if ([...marks, ...next.marks].some((m) => /^(strike|code)$/.test(m.type.name))) return -1
  } else if (!WORDY.test(after)) return -1
  for (let i = marks.length - 1; i >= 0; i--) if (!marks[i].isInSet(next.marks)) return i
  return -1
}

/** 粗体和斜体套在一起时，先结束的放里面。 */
function nest(marks: Mark[], keep: number, rest: readonly Node[], before: string) {
  if (!nested(marks.slice(keep))) return
  let start = keep
  for (const name of ['link', 'strike']) {
    const i = marks.findIndex((m, at) => at >= start && m.type.name === name)
    if (i < 0) continue
    const [mark] = marks.splice(i, 1)
    if (name === 'strike' && !start && WORDY.test(lastChar(before))) marks.push(mark)
    else marks.splice(start++, 0, mark)
  }
  const outer = marks.slice(0, start)
  const [first, second] = marks.slice(start)
  if (!second) return
  for (const { marks: next } of rest) {
    if (!outer.every((m) => m.isInSet(next)) || !second.isInSet(next)) return
    if (first.isInSet(next)) continue
    if (!next.some((m) => isLink(m) && !m.isInSet(outer))) [marks[start], marks[start + 1]] = [second, first]
    return
  }
}

function codeSpan(text: string): string {
  const fence = '`'.repeat(longest(text, '`') + 1)
  const pad = /^`|`$/.test(text) || (/^ [^]* $/.test(text) && /[^ ]/.test(text)) ? ' ' : ''
  return fence + pad + text + pad + fence
}
const isReference = (rest: string) => {
  const m = /^(?:#[xX][\da-fA-F]{1,6}|#\d{1,7}|([a-zA-Z][a-zA-Z\d]{0,30}));/.exec(rest)
  return !!m && (!m[1] || decodeNamedCharacterReference(m[1]) !== false)
}
function destination(url: string, title: string): string {
  const push = (value: string, special: string) => value.replace(/[^]/g, (c, i) => (c === '\r' || c === '\n' ? REFERENCE[c] : c === '\\' || special.includes(c) || (c === '&' && isReference(value.slice(i + 1))) ? `\\${c}` : c))
  // eslint-disable-next-line no-control-regex
  const wrap = !url || /[ ()<>\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/.test(url)
  return `${wrap ? `<${push(url, '<>')}>` : push(url, '<>')}${title ? ` "${push(title, '"')}"` : ''}`
}

const LOCAL = /[a-zA-Z\d+.-]/
/** `c` 会不会让前后被认成链接：`https://`、`www.`、邮箱。 */
function autolinks(before: string, c: string, rest: string): boolean {
  if (c === ':') return rest.startsWith('//') && /(^|[^a-zA-Z])https?$/i.test(before) && /^\/\/[.-]*[^\s!-/:-@[-`{-~]/.test(rest)
  if (c === '.') return /(^|[ \t\r\n(*_[\]~])www$/i.test(before)
  let from = before.length
  while (from && LOCAL.test(before[from - 1])) from--
  if (from === before.length || before[from - 1] === '/') return false
  const xmpp = /xmpp:$/i.test(before.slice(0, from))
  let dot = false
  let letter = false
  for (let i = 0; i < rest.length; i++) {
    const d = rest[i]
    if (d === '.' && /[a-zA-Z\d]/.test(rest[i + 1] || '')) dot = true
    else if (!(d === '/' && xmpp) && !/[a-zA-Z\d-]/.test(d)) break
    letter = /[a-zA-Z]/.test(d)
  }
  return dot && letter
}
/** 链接的文字里，后面还有标记的网址会把那些符号认进去：拆开它。 */
function escapeLabelUrl(out: string, start: number): string {
  const at = Math.max(start, out.lastIndexOf(' ') + 1, out.lastIndexOf('\t') + 1)
  for (let i = at; i < out.length; i++) {
    if ((out[i] === ':' || out[i] === '.') && autolinks(out.slice(Math.max(0, i - 8), i), out[i], out.slice(i + 1))) return `${out.slice(0, i)}\\${out.slice(i)}`
  }
  return out
}

/** `skip` 是开头要放到标记外面的空白有几个字；`split` 是链接的文字里有换行，网址可能被隔开。 */
function escapeText(text: string, lineStart: boolean, label: boolean, skip = 0, split = false): string {
  const links = !label || split || /[\\*_`[\]<~|\r\n&]/.test(text)
  let done = ''
  /** 还没有写完的一段。认链接只看到空格、汉字为止，前面的不用留着。 */
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = String.fromCodePoint(text.codePointAt(i))
    i += c.length - 1
    const wrap = c === '\r' || c === '\n'
    if (out && !wrap && (c <= ' ' || c > '\x7f')) {
      done += out
      out = ''
    }
    if (lineStart) {
      if ((done || out) && (c === ' ' || c === '\t')) {
        out += REFERENCE[c]
        lineStart = false
        continue
      }
      if ('#>-+='.includes(c)) out += '\\'
      else if (/\d/.test(c)) {
        let end = i
        while (/^\d$/.test(text[end] || '')) end++
        if (text[end] === '.' || text[end] === ')') {
          out += `${text.slice(i, end)}\\${text[end]}`
          i = end
          lineStart = false
          continue
        }
      }
    }
    if (wrap && !label) {
      // 接着的换行会结束这一段：写成引用。`\r\n` 算一个。
      if (lineStart && (c !== '\n' || !out.endsWith('\r'))) {
        out += REFERENCE[c]
        continue
      }
      // 打开的符号不能紧挨着换行。
      out = done.length + out.length === skip && UNICODE_SPACE.test(lastChar(out)) ? out.slice(0, -1) + reference(lastChar(out)) : keepEnd(out)
      done += out
      out = ''
    } else if ('\\*_`[]<~|'.includes(c)) out += '\\'
    else if (c === '&' && /[a-zA-Z\d#]/.test(text[i + 1] || '')) out += '\\'
    else if (c === '!' && text[i + 1] === '[') out += '\\'
    else if (':.@'.includes(c) && links && autolinks(out.slice(Math.max(0, skip - done.length)), c, text.slice(i + 1))) out += '\\'
    out += label && wrap ? REFERENCE[c] : c
    lineStart = !label && wrap
  }
  return done + out
}
