// Markdown 和文档互转。写出时的转义规则和官方一样，读回来是同一份文档。

import { decodeNamedCharacterReference } from 'decode-named-character-reference'
import { Fragment, type Mark, type Node, type Schema } from 'prosemirror-model'
import { gfmTree, plainText, walk } from '../document/markdown.ts'
import { runs } from './block-image.ts'
import { docFromHtml, nodeToHtml } from './html.ts'
import { roleOf } from './starter.ts'

const DEEP = 64
const hasTable = (schema: Schema) => Object.values(schema.nodes).some((t) => t.spec.tableRole === 'table')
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

  const blocks = (list: any[]): Node[] => {
    if (depth >= DEEP) return [paragraph(text(plainText(list).trim()))]
    depth++
    const out = list.flatMap(block)
    depth--
    return out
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
      case 'table': return hasTable(schema) ? [table(node)] : [paragraph(inlines([node]))]
      case 'html': return /^\s*<table/i.test(node.value) && hasTable(schema) ? docFromHtml(schema, node.value).content.content.slice() : [paragraph(text(node.value))]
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
    const rows = node.children.map((row: any, i: number) => {
      const cells = Array.from({ length: width }, (_, j) => {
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

const ENDS_WORD = /[\p{L}\p{N}]$/u
const WRITTEN = new Set(['bold', 'italic', 'code', 'link', 'strike'])
const OPEN: Record<string, string> = { bold: '**', italic: '*', strike: '~~', link: '[' }
const closeMark = (mark: Mark) => (mark.type.name === 'link' ? `](${destination(String(mark.attrs.href || ''), String(mark.attrs.title || ''))})` : OPEN[mark.type.name])
const nested = (marks: readonly Mark[]) => marks.some((m) => m.type.name === 'bold') && marks.some((m) => m.type.name === 'italic')
/** 末尾的空格会被吃掉：写成字符引用。 */
const keepEnd = (out: string) => out.replace(/[ \t]$/, (c) => REFERENCE[c])

function inline(block: Fragment, level: number | null): string {
  let out = ''
  let open: Mark[] = []
  let lineStart = true
  const children = block.content
  const shut = (from: number) => {
    const [, body, space] = /^([^]*?)([ \t]*)$/.exec(out)
    out = body + open.splice(from).reverse().map(closeMark).join('') + space
    return space
  }
  children.forEach((child, i) => {
    let marks = child.marks.filter((m) => WRITTEN.has(m.type.name) && m.type.name !== 'code')
    const code = child.marks.some((m) => m.type.name === 'code')
    let keep = 0
    while (keep < open.length && marks.some((m) => m.eq(open[keep]))) keep++
    marks = [...open.slice(0, keep), ...marks.filter((m) => !open.slice(0, keep).some((o) => o.eq(m)))]
    const reopen = open[keep] && /^(link|strike)$/.test(open[keep].type.name) && nested(open.slice(keep + 1)) && marks.slice(keep).some((m) => /^(bold|italic)$/.test(m.type.name) && m.isInSet(open.slice(keep)))
    if (keep < open.length) shut(keep)
    let content = ''
    if (child.isText) {
      let { text } = child
      if (code) content = codeSpan(text)
      else {
        let start = lineStart
        if (start && level === null && /^[ \t]/.test(text) && (children.length > 1 || text.trim())) {
          out += REFERENCE[text[0]]
          text = text.slice(1)
          start = false
        }
        const single = level !== null && /[\r\n]/.test(text) && (level > 2 || text.includes('\r') || text.split('\n').some((l) => !l || l.trim() !== l))
        content = escapeText(text, start, marks.some((m) => m.type.name === 'link') || single)
      }
    } else if (child.type.name === 'hardBreak') content = level !== null && (level > 2 || i === children.length - 1) ? '&#10;' : '\\\n'
    else if (child.type.name === 'image') content = imageOut(child)
    if (i && level === null && /^[\r\n]/.test(content)) out = keepEnd(out)
    if (keep < marks.length) {
      if (reopen) content = content.replace(/^[ \t]/, (c) => REFERENCE[c])
      const trimmed = content.replace(/^[ \t]+/, '')
      out += content.slice(0, content.length - trimmed.length)
      if (trimmed) {
        nest(marks, keep, children.slice(i + 1), out)
        for (const mark of marks.slice(keep)) {
          if (mark.type.name === 'link' && out.endsWith('!')) out = `${out.slice(0, -1)}\\!`
          out += OPEN[mark.type.name]
        }
        open = marks.slice()
        out += trimmed
      }
    } else out += content
    lineStart = out.endsWith('\n')
  })
  const space = shut(0)
  return space && space.length < out.length && level === null ? keepEnd(out) : out
}

/** 粗体和斜体套在一起时，先结束的放里面。 */
function nest(marks: Mark[], keep: number, rest: readonly Node[], before: string) {
  if (!nested(marks.slice(keep))) return
  let start = keep
  for (const name of ['link', 'strike']) {
    const i = marks.findIndex((m, at) => at >= start && m.type.name === name)
    if (i < 0) continue
    const [mark] = marks.splice(i, 1)
    if (name === 'strike' && !start && ENDS_WORD.test(before)) marks.push(mark)
    else marks.splice(start++, 0, mark)
  }
  const outer = marks.slice(0, start)
  const [first, second] = marks.slice(start)
  if (!second) return
  for (const { marks: next } of rest) {
    if (!outer.every((m) => m.isInSet(next)) || !second.isInSet(next)) return
    if (first.isInSet(next)) continue
    if (!next.some((m) => m.type.name === 'link' && !m.isInSet(outer))) [marks[start], marks[start + 1]] = [second, first]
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
/** `chars[at]` 是会让前后被认成链接的那个字：`https://`、`www.`、邮箱。 */
function autolinks(before: string, chars: string[], at: number): boolean {
  if (chars[at] === ':') {
    if (chars[at + 1] !== '/' || chars[at + 2] !== '/' || !/(^|[^a-zA-Z])https?$/i.test(before)) return false
    let i = at + 3
    while (chars[i] === '.' || chars[i] === '-') i++
    return /^[^\s!-/:-@[-`{-~]/.test(chars[i] || ' ')
  }
  if (chars[at] === '.') return /(^|[ \t\n(*_[\]~])www$/i.test(before)
  let from = before.length
  while (from && LOCAL.test(before[from - 1])) from--
  if (from === before.length || before[from - 1] === '/') return false
  const xmpp = /xmpp:$/i.test(before.slice(0, from))
  let dot = false
  let letter = false
  for (let i = at + 1; i < chars.length; i++) {
    const c = chars[i]
    if (c === '.' && /[a-zA-Z\d]/.test(chars[i + 1] || '')) dot = true
    else if (!(c === '/' && xmpp) && !/[a-zA-Z\d-]/.test(c)) break
    letter = /[a-zA-Z]/.test(c)
  }
  return dot && letter
}

function escapeText(text: string, lineStart: boolean, label: boolean): string {
  const links = !label || /[\\*_`[\]<~|\r\n&]/.test(text)
  let done = ''
  /** 还没有写完的一段。认链接只看到空格、汉字为止，前面的不用留着。 */
  let out = ''
  const chars = [...text]
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    if (out && (c <= ' ' || c > '\x7f')) {
      if (c === '\r' || c === '\n') out = label ? out : keepEnd(out)
      done += out
      out = ''
    }
    if (lineStart) {
      if (i && (c === ' ' || c === '\t')) {
        out += REFERENCE[c]
        lineStart = false
        continue
      }
      if ('#>-+='.includes(c)) out += '\\'
      else if (/\d/.test(c)) {
        let end = i
        while (/^\d$/.test(chars[end] || '')) end++
        if (chars[end] === '.' || chars[end] === ')') {
          out += `${chars.slice(i, end).join('')}\\${chars[end]}`
          i = end
          lineStart = false
          continue
        }
      }
    }
    if ('\\*_`[]<~|'.includes(c)) out += '\\'
    else if (c === '&' && /[a-zA-Z\d#]/.test(chars[i + 1] || '')) out += '\\'
    else if (c === '!' && chars[i + 1] === '[') out += '\\'
    else if (':.@'.includes(c) && links && autolinks(out, chars, i)) out += '\\'
    out += label && (c === '\r' || c === '\n') ? REFERENCE[c] : c
    lineStart = !label && c === '\n'
  }
  return done + out
}
