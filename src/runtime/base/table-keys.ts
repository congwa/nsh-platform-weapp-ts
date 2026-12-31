// 数据表的键盘：选中的行、列、格子怎么走。和官方的 `data_table/selection` 一致。

import { stepIn } from './keys.ts'

export type Position = { row: number; column: number }
export type Selection = { row?: number | null; column?: number | null; range?: { start: Position; end: Position; active?: Position | null } | null } | null

export interface Nav {
  rows: number
  /** 能选的列，按显示的先后。 */
  columns: number[]
  /** 哪些能选。 */
  row: boolean
  column: boolean
  cell: boolean
  /** 翻页走几行。 */
  page: number
  /** 到头了绕回去。 */
  wrap: boolean
}

const VERTICAL = /^(up|down|pageup|pagedown)$/
/** 范围按它的活动格子走。 */
const at = (s: Selection): [number | null, number | null] => (s?.range ? [(s.range.active || s.range.start).row, (s.range.active || s.range.start).column] : [s?.row ?? null, s?.column ?? null])

/** 在 `count` 项里走一步；还没有时除了 End 都从头来。 */
function along(count: number, from: number, by: string, page: number, wrap: boolean): number {
  if (from < 0) return by === 'end' ? count - 1 : 0
  if (!wrap && ((by === 'up' && !from) || (by === 'down' && from === count - 1))) return from
  return stepIn(count, from, by, page)
}
const DOWN: Record<string, string> = { left: 'up', right: 'down' }

function stepCell(nav: Nav, from: Selection, by: string): Selection {
  const { rows, columns } = nav
  if (!rows || !columns.length) return null
  if (!from) return { row: 0, column: columns[0] }
  const [r, c] = at(from)
  const row = r === null ? -1 : Math.min(r, rows - 1)
  const i = columns.indexOf(c)
  if (VERTICAL.test(by)) return { row: along(rows, row, by, nav.page, nav.wrap), column: columns[Math.max(0, i)] }
  return { row: Math.max(0, row), column: columns[along(columns.length, i, DOWN[by] || by, 1, nav.wrap)] }
}
/** 方向键、Home、End、翻页走到哪里；没有能走的是 `null`。 */
export function stepSelection(nav: Nav, from: Selection, by: string): Selection {
  const [r, c] = at(from)
  const [up, side] = [VERTICAL.test(by), by === 'left' || by === 'right']
  const row = (): Selection => (nav.rows ? { row: along(nav.rows, r === null || c !== null ? -1 : Math.min(r, nav.rows - 1), by, nav.page, nav.wrap) } : null)
  const column = (): Selection => (nav.columns.length ? { column: nav.columns[along(nav.columns.length, r === null ? nav.columns.indexOf(c) : -1, DOWN[by] || by, 1, nav.wrap)] } : null)
  if (r !== null && c === null && nav.row && !side) return row()
  if (r === null && c !== null && nav.column && !up) return column()
  if (nav.cell) return stepCell(nav, from, by)
  if (nav.row && !side) return row()
  return nav.column && !up ? column() : null
}
/** 按着 Shift：移动范围的另一头。不是从格子开始时是 `null`。 */
export function extendSelection(nav: Nav, from: Selection, by: string): Selection {
  if (!nav.cell || !from || (!from.range && (from.row == null || from.column == null))) return null
  const { start, end, active = null } = from.range || { start: { row: from.row, column: from.column }, end: { row: from.row, column: from.column } }
  const next = stepCell({ ...nav, wrap: false }, { row: end.row, column: end.column }, by)
  if (!next) return null
  const to = { row: next.row, column: next.column }
  const same = (p: Position) => p.row === start.row && p.column === start.column
  return same(to) && (!active || same(active)) ? next : { range: { start, end: to, active } }
}
/** Tab 在格子里走，一行走完接下一行；走出去了是 `null`。 */
export function tabSelection(nav: Nav, from: Selection, back: boolean): Selection {
  const { rows, columns } = nav
  if (!nav.cell || !rows || !columns.length) return null
  const last = columns.length - 1
  const cell = (row: number, i: number) => ({ row, column: columns[i] })
  if (!from) return back ? cell(rows - 1, last) : cell(0, 0)
  const [r, c] = at(from)
  const row = Math.min(r ?? 0, rows - 1)
  const i = columns.indexOf(c)
  if (i < 0) return cell(row, back ? last : 0)
  if (back) return i ? cell(row, i - 1) : row ? cell(row - 1, last) : null
  return i < last ? cell(row, i + 1) : row < rows - 1 ? cell(row + 1, 0) : null
}
