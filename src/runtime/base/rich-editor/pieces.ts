// 一段文字拆成画法相同的小段，并算出每一小段的字体。

import type { Mark, Node } from 'prosemirror-model'
import { env, warnOnce } from '../../core/tree.ts'
import { applyStyle, familyOf, type Sheet } from '../../style/css.ts'
import { applyRules, parseClasses, type Scope } from '../../style/tailwind.ts'
import { tokenStyle, type Token } from '../code/index.ts'
import type { Decoration } from './decor.ts'
import type { Face, Run } from './flow.ts'
import { renderText } from './schema.ts'

/** 应用给的外观：一种节点、一种标记各自的类名和样式。 */
export type Looks = { classes?: any; styles?: any }

export type Piece =
  | { kind: 'text'; doc: number; text: string; marks: readonly Mark[]; classes: string[]; styles: any[]; token: Token | null }
  | { kind: 'leaf'; doc: number; node: Node; text: string | null }
  | { kind: 'widget'; doc: number; name: string; side: number; view: Decoration | null }
  | { kind: 'fill'; doc: number }
  /** 藏起来的字：不画，光标一步跨过去。 */
  | { kind: 'hidden'; doc: number; size: number }
export type Colored = [from: number, to: number, token: Token][]

/** `name` 和 `name[属性=值]` 都算。 */
function named(map: any, type: string, attrs: Record<string, any>): any[] {
  if (!map) return []
  const names = [type, ...Object.keys(attrs).filter((k) => ['string', 'number', 'boolean'].includes(typeof attrs[k])).map((k) => `${type}[${k}=${attrs[k]}]`)]
  return names.map((n) => map[n]).filter(Boolean)
}
export const nodeLook = (o: Looks, n: Node) => ({ cls: named(o.classes?.nodes, n.type.name, n.attrs) as string[], style: named(o.styles?.nodes, n.type.name, n.attrs) })
export const markLook = (o: Looks, marks: readonly Mark[]) => ({
  cls: marks.flatMap((m) => named(o.classes?.marks, m.type.name, m.attrs)) as string[],
  style: marks.flatMap((m) => named(o.styles?.marks, m.type.name, m.attrs)),
})

const hides = (d: Decoration) => d.kind === 'inline' && cssStyle(d.attrs.style)?.display?.toLowerCase() === 'none'
/** 一段里 `display: none` 藏起来的字，从前往后，不重叠；位置从这段内容的开头数。图片这样的节点不藏。 */
export function hiddenIn(node: Node, start: number, decorations: readonly Decoration[]): [from: number, to: number][] {
  const ranges = decorations.filter((d) => hides(d) && d.from < start + node.content.size && d.to > start).sort((a, b) => a.from - b.from)
  const out: [number, number][] = []
  if (ranges.length) node.forEach((child, offset) => {
    if (!child.isText) return
    const text = child.text!
    const inside = (at: number) => /[\ud800-\udbff]/.test(text[at - 1] || '') && /[\udc00-\udfff]/.test(text[at] || '')
    for (const d of ranges) {
      const [from, to] = [Math.max(0, d.from - start - offset), Math.min(text.length, d.to - start - offset)]
      if (from >= to) continue
      if (inside(from) || inside(to)) {
        warnOnce('decoration.hidden', `装饰的范围 ${d.from} 到 ${d.to} 把一个表情切成了两半，没有藏起来`)
        continue
      }
      const last = out[out.length - 1]
      if (last && offset + from <= last[1]) last[1] = Math.max(last[1], offset + to)
      else out.push([offset + from, offset + to])
    }
  })
  return out
}

/** `start` 是这段内容在文档里的起点；装饰给的是文档里的位置。 */
export function piecesOf(node: Node, start: number, decorations: readonly Decoration[], colors: Colored, viewed: (n: Node) => boolean): Piece[] {
  const size = node.content.size
  const inline = decorations.filter((d) => d.kind === 'inline' && d.from < start + size && d.to > start && d.from < d.to && !hides(d))
  const hidden = hiddenIn(node, start, decorations)
  const widgets = decorations.filter((d) => (d.kind === 'widget' || d.kind === 'view') && d.from >= start && d.from <= start + size).sort((a, b) => a.from - b.from || a.side - b.side)
  const cuts = new Set<number>()
  for (const d of inline) cuts.add(d.from - start).add(d.to - start)
  for (const d of widgets) cuts.add(d.from - start)
  for (const [a, b] of hidden) cuts.add(a).add(b)
  for (const [a, b] of colors) cuts.add(a).add(b)
  const sorted = [...cuts].sort((a, b) => a - b)
  const out: Piece[] = []
  const widgetsUpTo = (at: number) => {
    while (widgets.length && widgets[0].from - start <= at) {
      const d = widgets.shift()
      out.push({ kind: 'widget', doc: d.from - start, name: d.spec.class || d.attrs.class || '', side: d.side, view: d.view ? d : null })
    }
  }
  let color = 0
  node.forEach((child, offset) => {
    if (!child.isText) {
      widgetsUpTo(offset)
      const leaf: any = child.type.spec.leafText
      const text = viewed(child) || child.type.spec.render === 'image' ? null : typeof leaf === 'string' && leaf.length === 1 ? leaf : renderText(child) || null
      out.push({ kind: 'leaf', doc: offset, node: child, text })
      return
    }
    const end = offset + child.nodeSize
    const stops = [...sorted.filter((c) => c > offset && c < end), end]
    let from = offset
    for (const to of stops) {
      widgetsUpTo(from)
      if (hidden.some(([a, b]) => a <= from && b >= to)) {
        out.push({ kind: 'hidden', doc: from, size: to - from })
        from = to
        continue
      }
      while (color < colors.length && colors[color][1] <= from) color++
      const c = colors[color]
      const over = inline.filter((d) => d.from - start <= from && d.to - start >= to)
      out.push({
        kind: 'text', doc: from, text: child.text.slice(from - offset, to - offset), marks: child.marks, token: c && c[0] <= from && c[1] >= to ? c[2] : null,
        classes: over.map((d) => d.attrs.class).filter(Boolean), styles: over.map((d) => cssStyle(d.attrs.style)).filter(Boolean),
      })
      from = to
    }
  })
  widgetsUpTo(size)
  // 空的一段、以换行结尾的一段，末尾要有一个能放光标的地方。
  const last = [...out].reverse().find((p) => p.kind !== 'widget' && p.kind !== 'hidden')
  if (!last || ((last.kind === 'text' || last.kind === 'leaf') && last.text?.endsWith('\n'))) out.push({ kind: 'fill', doc: size })
  return out
}
export const samePieces = (a: Piece[] | undefined, b: Piece[]) => a?.length === b.length && a.every((p, i) => samePiece(p, b[i]))
function samePiece(a: any, b: any) {
  if (a.kind !== b.kind || a.doc !== b.doc || a.text !== b.text || a.size !== b.size || a.node !== b.node || a.token !== b.token || a.name !== b.name || a.view?.id !== b.view?.id) return false
  if (a.kind !== 'text') return true
  return a.marks.length === b.marks.length && a.marks.every((m: Mark, i: number) => m.eq(b.marks[i])) && a.classes.join(' ') === b.classes.join(' ') && a.styles.length === b.styles.length && a.styles.every((s: any, i: number) => s === b.styles[i])
}

const sheets = new Map<string, Record<string, string> | null>()
/** 装饰的 `style`：一串 CSS 声明，盖在类名上面。同样的写法只解析一次。 */
export function cssStyle(css: any): Record<string, string> | null {
  if (css == null || css === '') return null
  if (typeof css !== 'string') {
    warnOnce('decoration.style', '装饰的 `style` 是一串 CSS 声明，例如 "color: #f00"')
    return null
  }
  const known = sheets.get(css)
  if (known !== undefined) return known
  const out: Record<string, string> = {}
  for (const one of css.split(';')) {
    const at = one.indexOf(':')
    const name = one.slice(0, Math.max(0, at)).trim().toLowerCase()
    const value = one.slice(at + 1).replace(/!important\s*$/, '').trim()
    if (!name || !value) continue
    if (name === 'background') out.backgroundColor = value
    else if (name === 'text-decoration') {
      const [lines, color]: string[][] = [[], []]
      for (const word of value.split(/\s+/)) {
        if (/^(none|underline|line-through)$/.test(word)) lines.push(word)
        else if (/^(solid|double|dotted|dashed|wavy)$/.test(word)) out.textDecorationStyle = word
        else color.push(word)
      }
      if (lines.length) out.textDecorationLine = lines.join(' ')
      if (color.length) out.textDecorationColor = color.join(' ')
    } else out[name.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value
  }
  const made = Object.keys(out).length ? out : null
  if (sheets.size > 500) sheets.clear()
  sheets.set(css, made)
  return made
}

// 字体 ----------------------------------------------------------------------

const FONT = ['fontSize', 'fontWeight', 'fontFamily', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform'] as const
export type Font = Partial<Record<(typeof FONT)[number], any>>
const SCOPE = { states: 0, place: 0, data: null, group: () => null, container: () => null }
export function sheetFor(cls: string, style: any): Sheet {
  const sheet: Sheet = {}
  const rules = parseClasses(cls)
  const scope: Scope = { env, ...SCOPE }
  applyRules(sheet, rules, scope, false)
  applyStyle(sheet, style, env)
  applyRules(sheet, rules, scope, true)
  return sheet
}
const pixels = (v: any, size: number): number | null => {
  if (typeof v === 'number') return v * env.fontScale
  const m = /^(-?[\d.]+)(px|em|rem|%)?$/.exec(String(v ?? ''))
  if (!m) return null
  return m[2] === 'em' ? +m[1] * size : m[2] === 'rem' ? +m[1] * 16 : m[2] === '%' ? (+m[1] / 100) * size : +m[1]
}
/** 往里一层：没写的沿用外面的，字号和字距先算成像素。 */
export function within(font: Font, sheet: Sheet): Font {
  const out: Font = { ...font }
  for (const key of FONT) if (sheet[key] !== undefined && sheet[key] !== null) out[key] = sheet[key]
  const outer = pixels(font.fontSize, 16) ?? 14
  if (sheet.fontSize !== undefined) out.fontSize = `${pixels(sheet.fontSize, outer) ?? outer}px`
  if (sheet.letterSpacing !== undefined) out.letterSpacing = `${pixels(sheet.letterSpacing, pixels(out.fontSize, 16)) ?? 0}px`
  return out
}
export function faceOf(font: Font): Face {
  const size = pixels(font.fontSize, 16) ?? 14
  const { lineHeight: l } = font
  const leading = typeof l === 'string' && /^[\d.]+$/.test(l) ? +l * size : l === undefined || l === 'normal' ? null : pixels(l, size)
  return {
    size, family: font.fontFamily ? familyOf(String(font.fontFamily)) : null, weight: font.fontWeight === 'normal' ? undefined : font.fontWeight,
    spacing: pixels(font.letterSpacing ?? 0, size) || 0, lineHeight: leading, align: font.textAlign || 'left', transform: font.textTransform && font.textTransform !== 'none' ? font.textTransform : null,
  }
}
const side = (sheet: Sheet, name: 'Left' | 'Right') => ['padding', 'margin'].reduce((n, k) => n + (pixels(sheet[`${k}${name}`], 16) || 0), 0) + (Number(sheet[`border${name}Width`]) || 0)

/** 每一小段的字体和两边的留白。`boxes` 是量到的图片、节点的大小。 */
export function runsOf(pieces: Piece[], font: Font, looks: Looks, boxOf: (i: number) => { width: number; height: number } | undefined): Run[] {
  const base = faceOf(font)
  const known = new Map<string, { face: Face; before: number; after: number }>()
  const styled = (cls: string, style: any[], token: Token | null) => {
    if (!cls && !style.length && !token) return { face: base, before: 0, after: 0 }
    const key = `${cls}|${token}|${style.length ? JSON.stringify(style) : ''}`
    let found = known.get(key)
    if (!found) {
      const sheet = { ...(token ? tokenStyle(token) : {}), ...sheetFor(cls, style) }
      known.set(key, (found = { face: faceOf(within(font, sheet)), before: side(sheet, 'Left'), after: side(sheet, 'Right') }))
    }
    return found
  }
  return pieces.map((p, i): Run => {
    if (p.kind === 'fill') return { doc: p.doc, docSize: 0, text: '\u200b', face: base, before: 0, after: 0, width: 0, height: 0 }
    if (p.kind === 'hidden') return { doc: p.doc, docSize: p.size, text: '', face: base, before: 0, after: 0, width: 0, height: 0 }
    if (p.kind === 'text') {
      const look = markLook(looks, p.marks)
      return { doc: p.doc, docSize: p.text.length, text: p.text, ...styled([...look.cls, ...p.classes].join(' '), [...look.style, ...p.styles], p.token), width: 0, height: 0 }
    }
    const box = boxOf(i) || { width: 0, height: 0 }
    if (p.kind === 'widget') return { doc: p.doc, docSize: 0, text: null, face: base, before: 0, after: 0, ...box }
    const look = nodeLook(looks, p.node)
    const own = styled(look.cls.join(' '), look.style, null)
    if (p.text !== null) return { doc: p.doc, docSize: p.node.nodeSize, text: p.text, ...own, width: 0, height: 0 }
    // 量到的大小包括内边距，不包括外边距。
    const sheet = sheetFor(look.cls.join(' '), look.style)
    const outer = (name: string) => pixels(sheet[`margin${name}`], 16) || 0
    return { doc: p.doc, docSize: p.node.nodeSize, text: null, face: base, before: outer('Left'), after: outer('Right'), width: box.width, height: box.height + outer('Top') + outer('Bottom') }
  })
}
/** 有自己类名的那几个部件之外，标题、列表符号用得上的那一行字的类名。 */
export const firstLine = (cls: string) => cls.split(/\s+/).filter((c) => {
  const name = c.slice(c.lastIndexOf(':') + 1)
  return (/^(text|leading|font|tracking|pt|py|p|mt|my)-/.test(name) && !/^text-(left|center|right|justify|start|end)$/.test(name)) || name === 'italic' || name === 'not-italic'
}).join(' ')
