// 自带的节点和标记怎么写、怎么认。

import type { Mark, Node } from 'prosemirror-model'
import type { Dom } from './dom.ts'
import { MAX_COLSPAN, MAX_ROWSPAN } from './grid.ts'
import type { Attr, Spec } from './schema.ts'

/** 不从同名的 HTML 属性读写，由 `toDOM` 自己写。 */
const own = (value?: any): Attr => (value === undefined ? { rendered: false } : { default: value, rendered: false })
export const styled = (property: string): Attr => ({ default: null, parseHTML: { style: property }, renderHTML: { style: property } })

function codeLanguage(pre: Dom): string | null {
  const given = pre.getAttribute('data-language')
  if (given) return given
  for (const el of [pre, pre.querySelector('code')]) {
    const found = /(?:^|\s)lang(?:uage)?-(\S+)/.exec(el?.getAttribute('class') || '')
    if (found) return found[1]
  }
  return null
}

/** 默认是单独的一块；`inline: true` 时留在文字中间。 */
export const imageSpec = (inline: boolean): Spec => ({
  group: 'block', ...(inline ? { inline: true, group: 'inline' } : {}), draggable: true, render: 'image',
  attrs: { src: own(), alt: own(null), title: own(null), width: own(null), height: own(null) },
  toDOM: ['img', { src: { attr: 'src' }, alt: { attr: 'alt' }, title: { attr: 'title' }, width: { attr: 'width' }, height: { attr: 'height' } }],
  parseDOM: [{ tag: 'img[src]', getAttrs: (img: Dom) => Object.fromEntries(['src', 'alt', 'title', 'width', 'height'].map((k) => [k, img.getAttribute(k)])) }],
})

export const NODES: Record<string, Spec> = {
  doc: { content: 'block+' },
  paragraph: { content: 'inline*', group: 'block', toDOM: ['p', 0], parseDOM: [{ tag: 'p' }] },
  blockquote: { content: 'block+', group: 'block', defining: true, toDOM: ['blockquote', 0], parseDOM: [{ tag: 'blockquote' }] },
  horizontalRule: { group: 'block', toDOM: ['hr'], parseDOM: [{ tag: 'hr' }] },
  heading: {
    content: 'inline*', group: 'block', defining: true, attrs: { level: own(1) },
    toDOM: (n: Node) => [`h${Math.min(6, Math.max(1, +n.attrs.level || 1))}`, 0],
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
  },
  codeBlock: {
    content: 'text*', marks: '', group: 'block', code: true, defining: true, attrs: { language: own(null) },
    toDOM: (n: Node) => ['pre', ['code', n.attrs.language ? { class: `language-${n.attrs.language}` } : {}, 0]],
    parseDOM: [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: (pre: Dom) => ({ language: codeLanguage(pre) }) }],
  },
  text: { group: 'inline' },
  image: imageSpec(false),
  hardBreak: { inline: true, group: 'inline', selectable: false, leafText: '\n', renderText: '\n', linebreakReplacement: true, toDOM: ['br'], parseDOM: [{ tag: 'br' }] },
  orderedList: {
    content: 'listItem+', group: 'block list', attrs: { start: own(1) }, listMarker: 'ordered', listMarkerStart: 'start',
    toDOM: (n: Node) => ['ol', n.attrs.start === 1 ? {} : { start: n.attrs.start }, 0],
    parseDOM: [{ tag: 'ol', getAttrs: (ol: Dom) => ({ start: /^\s*[+-]?\d+\s*$/.test(ol.getAttribute('start') || '') ? +ol.getAttribute('start') : 1 }) }],
  },
  bulletList: { content: 'listItem+', group: 'block list', listMarker: 'bullet', toDOM: ['ul', 0], parseDOM: [{ tag: 'ul' }] },
  listItem: { content: 'paragraph block*', defining: true, toDOM: ['li', 0], parseDOM: [{ tag: 'li' }] },
  taskList: { content: 'taskItem+', group: 'block list', toDOM: ['ul', { 'data-type': 'taskList' }, 0], parseDOM: [{ tag: 'ul[data-type="taskList"]', priority: 51 }] },
  taskItem: {
    content: 'paragraph block*', defining: true, attrs: { checked: { ...own(false), keepOnSplit: false } }, render: 'task',
    toDOM: (n: Node) => ['li', { 'data-type': 'taskItem', 'data-checked': !!n.attrs.checked }, ['label', ['input', { type: 'checkbox', checked: n.attrs.checked ? 'checked' : null }], ['span']], ['div', 0]],
    parseDOM: [{ tag: 'li[data-type="taskItem"]', priority: 51, getAttrs: (li: Dom) => ({ checked: li.getAttribute('data-checked') === 'true' }) }],
  },
}

const styleRule = (style: string, test: (value: string) => boolean, more: object = {}) => ({ style, getAttrs: (value: string) => (test(value) ? null : false), ...more })
const isBold = (value: string) => /^\s*bold(er)?\s*$/.test(value) || +value >= 600
const lineRules = (word: string) => ['text-decoration', 'text-decoration-line'].map((p) => styleRule(p, (v) => v.includes(word)))
const SPACES = /[\u0000-\u0020\u00a0\u1680\u180e\u2000-\u2029\u205f\u3000]/g
export const allowedHref = (href: any) => typeof href === 'string' && !/^(javascript|vbscript|data):/i.test(href.replace(SPACES, ''))

export const MARKS: Record<string, Spec> = {
  link: {
    attrs: { href: own(), title: own(null) }, inclusive: false, exitable: true, keepOnSplit: false,
    toDOM: (m: Mark) => ['a', { href: allowedHref(m.attrs.href) ? m.attrs.href : null, title: m.attrs.title }, 0],
    parseDOM: [{ tag: 'a[href]', getAttrs: (a: Dom) => allowedHref(a.getAttribute('href')) && { href: a.getAttribute('href'), title: a.getAttribute('title') } }],
  },
  italic: { toDOM: ['em', 0], parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }, { style: 'font-style=normal', clearMark: (m: Mark) => m.type.name === 'italic' }] },
  bold: {
    toDOM: ['strong', 0],
    parseDOM: [
      { tag: 'strong' }, { tag: 'b', getAttrs: (b: Dom) => (b.style.getPropertyValue('font-weight') !== 'normal' ? null : false) },
      styleRule('font-weight', (v) => !isBold(v), { clearMark: (m: Mark) => m.type.name === 'bold' }), styleRule('font-weight', isBold),
    ],
  },
  code: { code: true, excludes: '_', exitable: true, toDOM: ['code', 0], parseDOM: [{ tag: 'code' }] },
  strike: { toDOM: ['s', 0], parseDOM: [{ tag: 's' }, { tag: 'del' }, { tag: 'strike' }, ...lineRules('line-through')] },
  underline: { toDOM: ['u', 0], parseDOM: [{ tag: 'u' }, ...lineRules('underline')] },
  highlight: { attrs: { color: styled('background-color') }, toDOM: ['mark', 0], parseDOM: [{ tag: 'mark' }] },
  subscript: { toDOM: ['sub', 0], parseDOM: [{ tag: 'sub' }, { style: 'vertical-align=sub' }] },
  superscript: { toDOM: ['sup', 0], parseDOM: [{ tag: 'sup' }, { style: 'vertical-align=super' }] },
  textStyle: {
    attrs: { color: styled('color'), fontFamily: styled('font-family'), fontSize: styled('font-size'), backgroundColor: styled('background-color') },
    toDOM: ['span', 0],
    parseDOM: [{ tag: 'span[style]', priority: 101, consuming: false, getAttrs: (el: Dom) => (['color', 'font-family', 'font-size', 'background-color'].some((p) => el.style.getPropertyValue(p)) ? null : false) }],
  },
}

// 折叠块 --------------------------------------------------------------------

const quiet = (value: any): Attr => ({ default: value, rendered: false, parseHTML: false })
export const DETAILS: Record<string, Spec> = {
  details: {
    content: 'detailsSummary detailsContent', group: 'block', defining: true, isolating: true, attrs: { open: quiet(true) }, render: 'details',
    toDOM: (n: Node) => ['details', n.attrs.open === false ? {} : { open: '' }, 0],
    parseDOM: [{ tag: 'details', getAttrs: (d: Dom) => ({ open: d.hasAttribute('open') }) }],
  },
  detailsSummary: { content: 'inline*', defining: true, toDOM: ['summary', 0], parseDOM: [{ tag: 'summary', context: 'details/', priority: 60 }] },
  detailsContent: { content: 'block+', defining: true, toDOM: ['div', 0], parseDOM: [{ tag: 'div', context: 'details/', priority: 60 }] },
}

// 表格 ----------------------------------------------------------------------

/** 每一列的宽；没有定的是 null。 */
export const firstRowWidths = (table: Node): (number | null)[] => {
  const out: (number | null)[] = []
  table.firstChild?.forEach((cell) => {
    for (let i = 0; i < Math.min(cell.attrs.colspan || 1, MAX_COLSPAN); i++) out.push(cell.attrs.colwidth?.[i] || null)
  })
  return out
}
export function tableSpec(options: any): Spec {
  const min = options.cellMinWidth ?? 25
  return {
    content: 'tableRow+', group: 'block', isolating: true, tableRole: 'table', render: 'table', cellMinWidth: min,
    resizable: options.resizable ?? true, lastColumnResizable: options.lastColumnResizable ?? true, fullWidth: options.fullWidth ?? false,
    toDOM: (node: Node) => {
      const widths = firstRowWidths(node)
      const total = widths.reduce((n, w) => n + (w || min), 0)
      const fixed = widths.length && widths.every(Boolean)
      return ['table', { ...(options.HTMLAttributes || {}), style: `${fixed ? 'width' : 'min-width'}: ${total}px` }, ['colgroup', {}, ...widths.map((w) => ['col', { style: w ? `width: ${w}px` : `min-width: ${min}px` }])], ['tbody', 0]]
    },
    parseDOM: [{ tag: 'table' }],
  }
}
const alignOf = (value: any) => (['left', 'right', 'center'].includes(String(value || '').trim().toLowerCase()) ? String(value).trim().toLowerCase() : null)
function cellAttrs(el: Dom) {
  const span = (name: string, most: number) => (/^\s*\d+\s*$/.test(el.getAttribute(name) || '') ? Math.min(Math.max(1, +el.getAttribute(name)), most) : 1)
  const raw = el.getAttribute('data-colwidth') ?? el.getAttribute('colwidth')
  const widths = raw === null ? [] : raw.split(',').map((w) => +w || 0)
  return { colspan: span('colspan', MAX_COLSPAN), rowspan: span('rowspan', MAX_ROWSPAN), colwidth: widths.some((w) => w > 0) ? widths : null, align: alignOf(el.style.getPropertyValue('text-align')) || alignOf(el.getAttribute('align')) }
}
const cell = (tag: string, role: string): Spec => ({
  content: 'block+', isolating: true, tableRole: role, attrs: { colspan: quiet(1), rowspan: quiet(1), colwidth: quiet(null), align: quiet(null) },
  toDOM: ({ attrs: a }: Node) => [tag, { colspan: a.colspan === 1 ? null : a.colspan, rowspan: a.rowspan === 1 ? null : a.rowspan, 'data-colwidth': a.colwidth ? a.colwidth.join(',') : null, style: alignOf(a.align) ? `text-align: ${alignOf(a.align)};` : null }, 0],
  parseDOM: [
    { tag, preserveWhitespace: false, getAttrs: (el: Dom) => (el.elements.length || el.textContent.trim() ? false : cellAttrs(el)) },
    { tag, getAttrs: cellAttrs },
  ],
})
export const TABLE: Record<string, Spec> = {
  tableRow: {
    content: '(tableCell | tableHeader)*', tableRole: 'row', attrs: { height: quiet(null) },
    toDOM: ({ attrs }: Node) => ['tr', attrs.height ? { style: `height: ${attrs.height}px` } : {}, 0],
    parseDOM: [{ tag: 'tr', getAttrs: (tr: Dom) => ({ height: parseFloat(tr.style.getPropertyValue('height')) > 0 ? parseFloat(tr.style.getPropertyValue('height')) : null }) }],
  },
  tableCell: cell('td', 'cell'),
  tableHeader: cell('th', 'header_cell'),
}
export const roleOf = (node: Node | null | undefined): string | undefined => node?.type.spec.tableRole
