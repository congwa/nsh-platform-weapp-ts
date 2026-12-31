// 差异 → 一行一行：左右并排或上下排，没改的地方收起来；每行多高、在哪里。

import { clusters } from '../editor/model.ts'
import type { DiffModel } from './model.ts'
import { nameOf, type Side, type Source } from './source.ts'

export type Kind = 'context' | 'added' | 'deleted' | 'modified'
export type Row =
  | { type: 'line'; old?: number; new?: number; kind: Kind; hunk?: number }
  | { type: 'gap'; gap: number; lines: number; first: boolean; last: boolean; header: string | null }
  | { type: 'file'; file: number }
  | { type: 'summary'; text: string }
/** 每处收起来的地方从上面、从下面各展开了多少行。 */
export type Expansions = ReadonlyMap<number, [number, number]>
type Options = { split: boolean; context: number; all: boolean; headers: { old: number; new: number; text: string }[]; expansions: Expansions }

export function rowsOf(model: DiffModel, o: Options): Row[] {
  const rows: Row[] = []
  let nextHeader = 0
  const header = () => rows.push({ type: 'gap', gap: nextHeader, lines: 0, first: nextHeader === 0, last: false, header: o.headers[nextHeader++].text })
  const line = (old: number | undefined, fresh: number | undefined, kind: Kind, hunk?: number) => {
    for (let h = o.headers[nextHeader]; h && (old >= h.old || fresh >= h.new); h = o.headers[nextHeader]) header()
    rows.push({ type: 'line', old, new: fresh, kind, hunk })
  }
  const context = (old: number, fresh: number, count: number) => {
    for (let i = 0; i < count; i++) line(old + i, fresh + i, 'context')
  }
  let [oldAt, newAt] = [0, 0]
  const { hunks } = model
  for (let gap = 0; gap <= hunks.length; gap++) {
    const hunk = hunks[gap]
    const count = Math.max(0, Math.min((hunk?.old[0] ?? model.oldStarts.length) - oldAt, (hunk?.new[0] ?? model.newStarts.length) - newAt))
    const [first, last] = [gap === 0, !hunk]
    const [down, up] = o.expansions.get(gap) || [0, 0]
    const top = o.all || o.headers.length ? count : (first ? 0 : o.context) + down
    const bottom = o.all || o.headers.length ? 0 : (last ? 0 : o.context) + up
    // 只收起一行不如直接画出来。
    if (top + bottom + 1 >= count) context(oldAt, newAt, count)
    else {
      context(oldAt, newAt, top)
      rows.push({ type: 'gap', gap, lines: count - top - bottom, first, last, header: null })
      context(oldAt + count - bottom, newAt + count - bottom, bottom)
    }
    if (!hunk) break
    if (o.split) for (const p of model.pairs(gap)) line(p.old, p.new, p.old === undefined ? 'added' : p.new === undefined ? 'deleted' : 'modified', gap)
    else {
      for (let i = hunk.old[0]; i < hunk.old[1]; i++) line(i, undefined, 'deleted', gap)
      for (let i = hunk.new[0]; i < hunk.new[1]; i++) line(undefined, i, 'added', gap)
    }
    ;[oldAt, newAt] = [hunk.old[1], hunk.new[1]]
  }
  while (nextHeader < o.headers.length) header()
  return rows
}

/** 补丁：每个文件一行文件头，后面是它的改动。`custom`：文件头由应用画，改了什么也由它说明。 */
export function fileRows(source: Source, split: boolean, custom: boolean, collapsed: ReadonlySet<string>): Row[] {
  const headers = source.sections.length > 1 || custom
  return source.sections.flatMap((f, file): Row[] => {
    const rows: Row[] = headers ? [{ type: 'file', file }] : []
    if (collapsed.has(f.path)) return rows
    if (f.summary) return custom ? rows : [...rows, { type: 'summary', text: headers ? f.summary : `${f.summary}  ${nameOf(f)}` }]
    for (const row of rowsOf(f.model, { split, context: 0, all: true, headers: f.headers, expansions: new Map() })) {
      if (row.type === 'line') rows.push({ ...row, old: row.old === undefined ? undefined : row.old + f.at.old, new: row.new === undefined ? undefined : row.new + f.at.new, hunk: row.hunk === undefined ? undefined : row.hunk + f.hunkAt })
      else if (row.type === 'gap') rows.push({ ...row, gap: row.gap + f.headerAt })
    }
    return rows
  })
}

export const lineAt = (row: Row | undefined, side: Side) => (row?.type === 'line' ? row[side] : undefined)

/** 每行的位置。`extra` 是一行下面批注占的高度。 */
export class Geometry {
  readonly tops: Float64Array
  readonly heights: number[]
  constructor(lines: number[], extra: Map<number, number>, lineHeight: number) {
    this.tops = new Float64Array(lines.length + 1)
    this.heights = lines.map((n) => Math.max(1, n) * lineHeight)
    this.heights.forEach((h, i) => (this.tops[i + 1] = this.tops[i] + h + (extra.get(i) || 0)))
  }
  get count() {
    return this.heights.length
  }
  get height() {
    return this.tops[this.count]
  }
  top(row: number) {
    return this.tops[Math.min(row, this.count)]
  }
  rowAt(y: number) {
    let [low, high] = [0, this.count]
    while (low < high) {
      const mid = (low + high) >> 1
      if (this.tops[mid] <= y) low = mid + 1
      else high = mid
    }
    return Math.max(0, low - 1)
  }
  /** 落在 `[y, y + height)` 里的行。 */
  within(y: number, height: number): [number, number] {
    if (!this.count || height <= 0 || y + height <= 0 || y >= this.height) return [0, 0]
    const first = this.rowAt(Math.max(0, y))
    let last = this.rowAt(y + height)
    if (last > first && this.top(last) >= y + height) last--
    return [first, last + 1]
  }
}

/** 一行里的记号比这还多（压缩过的代码）就不着色：每个都是一个节点，页面画不动。 */
export const MOST_TOKENS = 2000

const TAB = 4
const NONE = /^[\p{M}\u200b-\u200f\ufe00-\ufe0f]/u
const WIDE = /^[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f1e6}-\u{1f1ff}\u{1f300}-\u{1f64f}\u{1f680}-\u{1f6ff}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]/u
/** 一个看得见的字占几个 `0` 宽：汉字、全角、表情占两个，组合符号不占。 */
const columnsOf = (c: string) => (c < '\u0300' ? 1 : NONE.test(c) ? 0 : WIDE.test(c) ? 2 : 1)
const PLAIN = /^[\x20-\x7e]*$/
export function expandTabs(line: string, column = 0): string {
  if (!line.includes('\t')) return line
  let out = ''
  for (const c of clusters(line)) {
    const n = c === '\t' ? TAB - (column % TAB) : columnsOf(c)
    out += c === '\t' ? ' '.repeat(n) : c
    column += n
  }
  return out
}
export function widthOf(line: string, column = 0) {
  if (PLAIN.test(line)) return line.length
  const from = column
  for (const c of clusters(line)) column += c === '\t' ? TAB - (column % TAB) : columnsOf(c)
  return column - from
}

/** 一行折成几段，每段从第几个字符开始。在空白后面、汉字之间折；都没有就从中间断开。 */
export function wrapStarts(text: string, columns: number): number[] {
  const starts = [0]
  if (PLAIN.test(text) && text.length <= columns) return starts
  const lead = text.length - text.trimStart().length
  let [from, count, breakAt, at] = [0, 0, -1, 0]
  for (const c of clusters(text)) {
    const blank = /\s/.test(c)
    const width = columnsOf(c)
    if (width === 2 && at > lead) breakAt = at
    while (!blank && count > 0 && count + width > columns) {
      const start = breakAt > from ? breakAt : at
      if (start <= from) break
      starts.push(start)
      count = widthOf(text.slice(start, at))
      from = start
      breakAt = -1
    }
    count += width
    at += c.length
    if ((blank && at > lead) || width === 2) breakAt = at
  }
  return starts
}
