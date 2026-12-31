// 表格的大小有上限：合并的格子写几个字就能要出几十亿格，粘贴、打开这样的内容不能把应用卡死。

import type { Node, Slice } from 'prosemirror-model'
import { TableMap } from 'prosemirror-tables'

/** 一个表格最多排这么多格。 */
export const MAX_SLOTS = 1 << 20
/** HTML 给 `colspan`、`rowspan` 定的上限。 */
export const MAX_COLSPAN = 1000
export const MAX_ROWSPAN = 65534
/** 粘贴的格子往下合并时，最多比粘贴的多出这么多行。 */
const MAX_ROWS_ADDED = 1000

export const fits = (width: number, height: number) => width * height <= MAX_SLOTS
const spanOk = (n: any) => Number.isInteger(n) && n >= 1

/** 排得下是 true；从上往下走一遍，记着上面几行合并下来的列。 */
function measured(table: Node): boolean {
  const height = table.childCount
  const ending = new Map<number, number>()
  let carried = 0
  for (let i = 0; i < height; i++) {
    carried -= ending.get(i) || 0
    let width = carried
    for (const { attrs: { colspan, rowspan } } of table.child(i).children) {
      if (!spanOk(colspan) || !spanOk(rowspan)) return false
      width += colspan
      if (!fits(width, height)) return false
      if (rowspan === 1) continue
      carried += colspan
      ending.set(i + rowspan, (ending.get(i + rowspan) || 0) + colspan)
    }
  }
  return true
}
/** 合并的格子叠在一起时，要补多少格才能排整齐。 */
const toAdd = (map: TableMap, table: Node) => (map.problems || []).reduce((n, p) => n + (p.type === 'missing' ? p.n : p.type === 'collision' ? p.n * Math.min(table.nodeAt(p.pos)!.attrs.rowspan, map.height - p.row) : 0), 0)

/** 太大的表格不排，也不修：内容都留着，表格命令对它不起作用。 */
const FLAT = Object.assign(new TableMap(1, 1, [], null), {
  findCell: () => ({ left: 0, top: 0, right: 1, bottom: 1 }), rectBetween: () => ({ left: 0, top: 0, right: 1, bottom: 1 }), cellsInRect: () => [], colCount: () => 0,
}) as TableMap
const known = new WeakMap<Node, TableMap>()
const compute = TableMap.get
// `prosemirror-tables` 里面也从这里拿，换掉以后它的修正、选区、命令都不会去排太大的表格。
TableMap.get = (table) => {
  let map = known.get(table)
  if (!map) {
    map = table.type.spec.tableRole === 'table' && !measured(table) ? FLAT : compute(table)
    if (map.problems && toAdd(map, table) > MAX_SLOTS) map = FLAT
    known.set(table, map)
  }
  return map
}
export const isTooLarge = (table: Node) => TableMap.get(table) === FLAT

/** 粘贴的格子撑开以后排得下。走法和 `pastedCells` 一样，要在它之前问：它会先把格子都补出来。 */
export function pasteFits({ content, openStart, openEnd }: Slice): boolean {
  while (content.childCount === 1 && ((openStart > 0 && openEnd > 0) || content.child(0).type.spec.tableRole === 'table')) {
    openStart--
    openEnd--
    content = content.child(0).content
  }
  const rows = content.firstChild?.type.spec.tableRole === 'row' ? content.content.map((row) => row.content) : [content]
  const widths: number[] = []
  let slots = 0
  for (const [i, row] of rows.entries()) for (const { attrs: { colspan = 1, rowspan = 1 } } of row.content) {
    if (!spanOk(colspan) || !spanOk(rowspan)) return false
    slots += colspan * rowspan
    if (slots > MAX_SLOTS || i + rowspan > rows.length + MAX_ROWS_ADDED) return false
    for (let r = i; r < i + rowspan; r++) widths[r] = (widths[r] || 0) + colspan
  }
  return fits(Math.max(0, ...widths), Math.max(widths.length, rows.length))
}
