// 编辑器的排版：文本 → 一行行画在哪里。折起来的行不占地方，长行可以折行，行之间可以留出块。

import { textWidth } from '../../services/text.ts'
import { wrapStarts } from '../diff/layout.ts'
import { clusters, type Fold, type Model } from './model.ts'

export interface Font { fontFamily?: string | null; fontSize?: number | null; fontWeight?: any }
/** 应用给的标记落在一行里的一段；`from`、`to` 是列。 */
export interface Piece { from: number; to: number; index: number; font: Font | null; label: string | null }
export interface Row { line: number; from: number; to: number; top: number; height: number; first: boolean; last: boolean; folded: boolean; cut?: number }
export interface Room { index: number; top: number; height: number }
export interface Input {
  model: Model
  font: Required<Font>
  scale: number
  lineHeight: number
  /** 折行的宽度；0 是不折。 */
  width: number
  /** 折起来的范围，外层的在前。 */
  folded: Fold[]
  pieces: Map<number, Piece[]>
  blocks: { index: number; line: number; above: boolean; height: number }[]
  /** 标签画出来有多宽；没画过的是估的。 */
  labels: ReadonlyMap<number, number>
  /** 有光标的标签显示原文。 */
  open: ReadonlySet<number>
}

const PLAIN = /^[\x20-\x7e]*$/
/** 不换行时一行最多画这么多字，后面画一个 `⋯`。选中、复制、查找、编辑还是整行。 */
export const DRAWN = 10000
/** 画到第几列为止。 */
const shownTo = (row: Row) => row.cut ?? row.to

export class Layout {
  rows: Row[] = []
  rooms: Room[] = []
  height = 0
  /** 一个 `0` 多宽。 */
  readonly cell: number
  private mono: boolean
  private firstRow = new Map<number, number>()
  private widths = new Map<string, number>()
  readonly o: Input

  constructor(o: Input) {
    this.o = o
    this.cell = this.width('0'.repeat(20), o.font) / 20
    this.mono = Math.abs(this.width('iiii', o.font) - this.width('WWWW', o.font)) < 0.01
    const { model: m } = o
    const hidden = new Map<number, number>()
    for (const f of o.folded) if (!hidden.has(f.startLine)) hidden.set(f.startLine, Math.min(f.endLine, m.lines - 1))
    const blocks = new Map<number, Input['blocks']>()
    for (const b of o.blocks) blocks.set(b.line, [...(blocks.get(b.line) || []), b])
    let y = 0
    const room = (b: Input['blocks'][number]) => {
      this.rooms.push({ index: b.index, top: y, height: b.height })
      y += b.height
    }
    for (let line = 0; line < m.lines; line++) {
      const own = blocks.get(line)
      const folded = hidden.has(line) && hidden.get(line) > line
      if (own) for (const b of own) if (b.above) room(b)
      this.firstRow.set(line, this.rows.length)
      const most = (o.pieces.get(line) || []).reduce((n, p) => Math.max(n, p.font?.fontSize || 0), o.font.fontSize)
      const height = Math.max(o.lineHeight, (o.lineHeight * most) / o.font.fontSize)
      const starts = o.width ? this.wrap(line, most / o.font.fontSize) : [0]
      const length = m.end(line) - m.starts[line]
      const cut = !o.width && length > DRAWN ? DRAWN - (/[\ud800-\udbff]/.test(m.line(line)[DRAWN - 1]) ? 1 : 0) : undefined
      starts.forEach((from, i) => {
        this.rows.push({ line, from, to: starts[i + 1] ?? length, top: y, height, first: !i, last: i === starts.length - 1, folded: folded && i === starts.length - 1, ...(cut && { cut }) })
        y += height
      })
      if (own && !folded) for (const b of own) if (!b.above) room(b)
      if (folded) line = hidden.get(line)
    }
    this.height = y
  }
  private wrap(line: number, scale: number) {
    const text = this.o.model.line(line)
    if (text.length * this.cell * scale <= this.o.width && PLAIN.test(text)) return [0]
    return wrapStarts(text, Math.max(1, Math.floor(this.o.width / this.cell / scale + 0.01)))
  }
  width(text: string, font: Font) {
    const f = this.o.font
    const [size, family, weight] = [font.fontSize || f.fontSize, font.fontFamily || f.fontFamily, font.fontWeight || f.fontWeight]
    if (this.mono && family === f.fontFamily && PLAIN.test(text)) return (text.length * this.cell * size) / f.fontSize
    const key = `${size}|${family}|${weight}|${text}`
    let width = this.widths.get(key)
    if (width === undefined) this.widths.set(key, (width = textWidth(text, { fontSize: size * this.o.scale, fontFamily: family, fontWeight: weight === 'normal' ? undefined : weight })))
    return width
  }
  /** 最靠里的标记给的字体。 */
  private fontAt(pieces: Piece[], column: number): Font {
    const out: Font = {}
    for (const p of pieces) if (p.font && p.from <= column && p.to > column) for (const key of ['fontFamily', 'fontSize', 'fontWeight'] as const) if (p.font[key] != null) (out as any)[key] = p.font[key]
    return out
  }
  labelWidth(p: Piece) { return this.o.labels.get(p.index) ?? this.width(p.label, {}) }
  /** 制表符换成空格，从行首数列。 */
  expand(line: string, from: number, to: number) {
    const text = line.slice(from, to)
    if (!text.includes('\t')) return text
    const { model: m } = this.o
    let [out, column] = ['', m.columns(line.slice(0, from))]
    for (const c of text) {
      const n = c === '\t' ? m.tab - (column % m.tab) : 1
      out += c === '\t' ? ' '.repeat(n) : c
      column += n
    }
    return out
  }
  /** 一行里从 `row.from` 到 `column` 多宽。 */
  xOf(row: Row, column: number): number {
    const line = this.o.model.line(row.line)
    const end = shownTo(row)
    const to = Math.min(Math.max(column, row.from), end)
    const pieces = this.o.pieces.get(row.line)
    if (!pieces?.some((p) => p.font || p.label)) return this.width(this.expand(line, row.from, to), {})
    let x = 0
    for (const c of this.segments(row.line, row.from, end)) {
      if (c.label) {
        if (column > c.from || (c.from === c.to && column === c.from)) x += this.labelWidth(c.label)
      } else if (to > c.from) x += this.width(this.expand(line, c.from, Math.min(to, c.to)), this.fontAt(pieces, c.from))
    }
    return x
  }
  /** 按标签和字体切开。 */
  segments(line: number, from: number, to: number): { from: number; to: number; label?: Piece }[] {
    const pieces = this.o.pieces.get(line) || []
    const labels = pieces.filter((p) => p.label && p.from >= from && p.to <= to && (p.from === p.to || !this.o.open.has(p.index))).sort((a, b) => a.from - b.from || a.to - b.to)
    const cuts = [...new Set([from, to, ...pieces.filter((p) => p.font).flatMap((p) => [p.from, p.to])])].filter((c) => c >= from && c <= to).sort((a, b) => a - b)
    const out: { from: number; to: number; label?: Piece }[] = []
    let at = from
    const plain = (end: number) => {
      for (const c of cuts) if (c > at && c < end) {
        out.push({ from: at, to: c })
        at = c
      }
      if (end > at) out.push({ from: at, to: end })
      at = Math.max(at, end)
    }
    for (const l of labels) {
      if (l.from < at) continue
      plain(l.from)
      out.push({ from: l.from, to: l.to, label: l })
      at = l.to
    }
    plain(to)
    return out
  }
  rowAt(y: number) {
    let [lo, hi] = [0, this.rows.length]
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.rows[mid].top <= y) lo = mid
      else hi = mid
    }
    // 落在上方的块里：算下面那一行。
    const row = this.rows[lo]
    const room = this.rooms.find((r) => y >= r.top && y < r.top + r.height)
    return room && row && y >= row.top + row.height && this.o.blocks.find((b) => b.index === room.index)?.above ? Math.min(lo + 1, this.rows.length - 1) : lo
  }
  /** 位置在哪一行；折起来的算在折叠的首行。行尾和下一段的开头是同一处时算下一段。 */
  rowOf(line: number, column: number): number {
    let l = line
    while (l > 0 && !this.firstRow.has(l)) l--
    let row = this.firstRow.get(l) || 0
    if (l !== line) return this.lastOf(row)
    while (this.rows[row + 1]?.line === line && this.rows[row + 1].from <= column) row++
    return row
  }
  private lastOf(row: number) {
    while (this.rows[row + 1]?.line === this.rows[row].line) row++
    return row
  }
  shows(line: number) { return this.firstRow.has(line) }
  /** 离 `x` 最近的字的边界。 */
  columnAt(row: Row, x: number): number {
    const line = this.o.model.line(row.line)
    let [lo, hi] = [row.from, shownTo(row)]
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.xOf(row, mid) <= x) lo = mid
      else hi = mid - 1
    }
    if (lo < row.to) {
      // 不停在一个字的中间。
      let [start, next] = [lo, lo + 1]
      if (!PLAIN.test(line)) {
        next = Math.max(row.from, lo - 64)
        for (const c of clusters(line.slice(next, lo + 64))) {
          start = next
          if ((next += c.length) > lo) break
        }
      }
      lo = x - this.xOf(row, start) > this.xOf(row, next) - x ? next : start
    }
    // 折行后的行尾就是下一段的开头，留在这一行。
    return !row.last && lo >= row.to ? Math.max(row.from, row.to - 1) : lo
  }
}
