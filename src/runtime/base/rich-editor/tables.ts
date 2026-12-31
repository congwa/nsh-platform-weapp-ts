// 表格：格子的选区和大多数命令来自 `prosemirror-tables`，移动行列、定列宽行高是官方多出来的。

import { Fragment, type Node, type ResolvedPos, type Schema, type Slice } from 'prosemirror-model'
import { Plugin, PluginKey, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { CellSelection, TableMap, __pastedCells as pastedCells, addColumnAfter, addColumnBefore, addRow, addRowAfter, addRowBefore, cellAround, deleteCellSelection, deleteColumn, deleteRow, fixTables, goToNextCell, inSameTable, isInTable, mergeCells, removeColSpan, selectedRect, setCellAttr, splitCell, tableEditing, tableNodeTypes, toggleHeader, toggleHeaderCell } from 'prosemirror-tables'
import { Transform } from 'prosemirror-transform'
import { Args, chain, edit, parentOf, register, type Found } from './commands.ts'
import { fits, isTooLarge, pasteFits } from './grid.ts'
import { roleOf } from './starter.ts'

export { CellSelection, TableMap, cellAround, deleteCellSelection }

type Axis = 'row' | 'column'
const selectedTable = (state: EditorState) => tableAt(state)!.node
export const tableAround = ($pos: ResolvedPos): Found | null => parentOf($pos, (n) => roleOf(n) === 'table')
/** 这个位置的表格，没有给位置时是选区所在的。 */
export function tableAt(state: EditorState, pos?: number | null): Found | null {
  if (pos == null) return tableAround(state.selection.$head)
  const node = pos <= state.doc.content.size ? state.doc.nodeAt(pos) : null
  return node && roleOf(node) === 'table' ? { pos, start: pos + 1, depth: state.doc.resolve(pos).depth + 1, node } : null
}

/** 太大的表格什么都不做；要多出几列、几行的，放不下也不做。 */
const within = (command: Command, more: [number, number] = [0, 0]): Command => (state, dispatch, view) => {
  const table = tableAt(state)
  if (table && isTooLarge(table.node)) return false
  if (table && (more[0] || more[1])) {
    const { width, height } = TableMap.get(table.node)
    if (!fits(width + more[0], height + more[1])) return false
  }
  return command(state, dispatch, view)
}

/** 删掉一行一列以后，光标还留在表格里。选中了所有的行（列）时不能删。 */
const staying = (command: Command, from: 'left' | 'top', to: 'right' | 'bottom', size: 'width' | 'height'): Command => (state, dispatch) => {
  if (!isInTable(state)) return false
  const rect = selectedRect(state)
  if (!rect[from] && rect[to] === rect.map[size]) return false
  const table = tableAt(state)
  return command(state, dispatch && ((tr) => {
    const pos = table && tr.mapping.map(table.pos)
    const node = pos !== null && tr.doc.nodeAt(pos)
    if (node && tableAround(tr.selection.$from)?.pos !== pos) tr.setSelection(Selection.near(tr.doc.resolve(pos + node.nodeSize - 1), -1))
    dispatch(tr)
  }))
}

function createTable(schema: Schema, rows: number, cols: number, header: boolean): Node | null {
  const types = tableNodeTypes(schema)
  if (!types.table || !types.row || !types.cell || !rows || !cols || !fits(cols, rows)) return null
  const row = (type: any) => {
    const cells = Array.from({ length: cols }, () => type?.createAndFill())
    return cells.every(Boolean) ? types.row.createChecked(null, cells) : null
  }
  const made = Array.from({ length: rows }, (_, i) => row(header && !i ? types.header_cell : types.cell))
  return made.every(Boolean) ? types.table.createChecked(null, made as Node[]) : null
}
const insertTable = (rows: number, cols: number, header: boolean) => edit((tr, state) => {
  const table = createTable(state.schema, rows, cols, header)
  if (!table || !tr.replaceSelectionWith(table, false).docChanged) return false
  let at = -1
  tr.doc.nodesBetween(tr.mapping.map(state.selection.from, -1), tr.doc.content.size, (node, pos) => (node === table && (at = pos), at < 0))
  if (at >= 0) tr.setSelection(Selection.near(tr.doc.resolve(at + 1))).scrollIntoView()
})
export const deleteTable: Command = (state, dispatch) => {
  const table = tableAround(state.selection.$anchor)
  if (table) dispatch?.(state.tr.delete(table.pos, table.pos + table.node.nodeSize).scrollIntoView())
  return !!table
}
/** 格子全选中时删掉整个表格。 */
export const deleteWholeTable: Command = (state, dispatch) => {
  const { selection } = state
  return selection instanceof CellSelection && selection.isColSelection() && selection.isRowSelection() && deleteTable(state, dispatch)
}

/** 下一格；到头了添一行。 */
export const nextCellOrRow: Command = (state, dispatch) => {
  if (goToNextCell(1)(state, dispatch)) return true
  return isInTable(state) && within((s, d) => {
    const rect = selectedRect(s)
    return chain([edit((tr) => void addRow(tr, rect, rect.bottom)), goToNextCell(1)])(s, d)
  }, [0, 1])(state, dispatch)
}

// 粘贴 ----------------------------------------------------------------------

interface Piece { top: number; left: number; cell: Node }
const piecesOf = (table: Node): Piece[] => {
  const map = TableMap.get(table)
  return [...new Set(map.map)].map((pos) => ({ ...map.findCell(pos), cell: table.nodeAt(pos)! }))
}
const widthOf = (p: Piece): number => p.cell.attrs.colspan
const heightOf = (p: Piece): number => p.cell.attrs.rowspan
const shorter = ({ attrs }: Node, rowspan: number) => ({ ...attrs, rowspan })
/** 跨过第 `line` 行（列）的格子从那里切成两个，内容留在前一个。 */
const cut = (pieces: Piece[], axis: Axis, line: number, from: number, to: number): Piece[] =>
  pieces.flatMap((p) => {
    const { top, left, cell } = p
    const [start, size, side, across] = axis === 'row' ? [top, heightOf(p), left, widthOf(p)] : [left, widthOf(p), top, heightOf(p)]
    if (start >= line || start + size <= line || side >= to || side + across <= from) return [p]
    const kept = line - start
    if (axis === 'row') return [{ ...p, cell: cell.type.create(shorter(cell, kept), cell.content) }, { top: line, left, cell: cell.type.createAndFill(shorter(cell, size - kept))! }]
    return [{ ...p, cell: cell.type.create(removeColSpan(cell.attrs as any, kept, size - kept), cell.content) }, { top, left: line, cell: cell.type.createAndFill(removeColSpan(cell.attrs as any, 0, kept))! }]
  })

/** 粘贴进表格：从光标所在的格子起放进去，放不下就加行加列；选中了几格时重复着填满。`prosemirror-tables` 的那个遇到合并的格子会放错位置或者出错。 */
function pasteCells(state: EditorState, dispatch: (tr: Transaction) => void, slice: Slice): boolean {
  if (!slice.content.size || !isInTable(state) || isTooLarge(selectedTable(state)) || !pasteFits(slice)) return false
  const { schema, selection } = state
  const types = tableNodeTypes(schema)
  const filled = selection instanceof CellSelection
  let area = pastedCells(slice)
  if (!area) {
    if (!filled) return false
    const cell = types.cell.createAndFill()!
    area = { width: 1, height: 1, rows: [Fragment.from(new Transform(cell).replace(0, cell.content.size, slice).doc)] }
  }
  const { map, table, tableStart, top, left, ...rect } = selectedRect(state)
  const [right, bottom] = filled ? [rect.right, rect.bottom] : [left + area.width, top + area.height]
  if (!fits(Math.max(map.width, right), Math.max(map.height, bottom))) return false
  const fresh = piecesOf(types.table.create(null, area.rows.map((row) => types.row.create(null, row))))

  let pieces = piecesOf(table)
  const heads = (row: Node) => row.lastChild?.type === types.header_cell
  const [cell, head] = [types.cell.createAndFill()!, types.header_cell.createAndFill()!]
  for (let y = 0; y < Math.max(map.height, bottom); y++) for (let x = y < map.height ? map.width : 0; x < Math.max(map.width, right); x++) {
    const header = y < map.height ? heads(table.child(y)) : x < map.width && table.nodeAt(map.map[(map.height - 1) * map.width + x])!.type === types.header_cell
    pieces.push({ top: y, left: x, cell: header ? head : cell })
  }
  for (const line of [top, bottom]) pieces = cut(pieces, 'row', line, left, right)
  for (const line of [left, right]) pieces = cut(pieces, 'column', line, top, bottom)
  pieces = pieces.filter((p) => p.top < top || p.top >= bottom || p.left < left || p.left >= right)
  for (let y = top; y < bottom; y += area.height) for (let x = left; x < right; x += area.width) for (const p of fresh) {
    const [atY, atX] = [y + p.top, x + p.left]
    if (atY >= bottom || atX >= right) continue
    const over = Math.max(0, atX + widthOf(p) - right)
    const attrs = { ...(over ? removeColSpan(p.cell.attrs as any, widthOf(p) - over, over) : p.cell.attrs), rowspan: Math.min(heightOf(p), bottom - atY) }
    pieces.push({ top: atY, left: atX, cell: p.cell.type.create(attrs, p.cell.content) })
  }

  const rows = Array.from({ length: Math.max(map.height, bottom) }, (_, y) => {
    const cells = Fragment.from(pieces.filter((p) => p.top === y).sort((a, b) => a.left - b.left).map((p) => p.cell))
    return y < map.height ? table.child(y).copy(cells) : types.row.create(null, cells)
  })
  const tr = state.tr.replaceWith(tableStart, tableStart + table.content.size, rows)
  const made = TableMap.get(table.copy(Fragment.from(rows)))
  const corner = (y: number, x: number) => tr.doc.resolve(tableStart + made.map[y * made.width + x])
  dispatch(tr.setSelection(new CellSelection(corner(top, left), corner(bottom - 1, right - 1)) as any))
  return true
}

/** 和第 `index` 行（列）连着合并的那几行（列）。 */
function closedSpan(map: TableMap, index: number, axis: Axis): [number, number] | null {
  const [length, across] = axis === 'row' ? [map.height, map.width] : [map.width, map.height]
  if (index >= length) return null
  let [start, end] = [index, index + 1]
  for (;;) {
    let [a, b] = [start, end]
    for (let line = start; line < end; line++) for (let other = 0; other < across; other++) {
      const r = map.findCell(map.map[axis === 'row' ? line * map.width + other : other * map.width + line])
      a = Math.min(a, axis === 'row' ? r.top : r.left)
      b = Math.max(b, axis === 'row' ? r.bottom : r.right)
    }
    if (a === start && b === end) return [start, end]
    ;[start, end] = [a, b]
  }
}
const moveTable = (axis: Axis, pos: number | undefined, from: number, to: number, select: boolean): Command => (state, dispatch) => {
  const table = tableAt(state, pos)
  if (!table) return false
  const map = TableMap.get(table.node)
  const origin = closedSpan(map, from, axis)
  const target = closedSpan(map, to, axis)
  if (map.problems?.length || !origin || !target || (to >= origin[0] && to < origin[1])) return false
  const length = axis === 'row' ? map.height : map.width
  const rest = Array.from({ length }, (_, i) => i).filter((i) => i < origin[0] || i >= origin[1])
  const at = rest.indexOf(target[0] >= origin[1] ? target[1] - 1 : target[0]) + (target[0] >= origin[1] ? 1 : 0)
  const order = [...rest.slice(0, at), ...Array.from({ length: origin[1] - origin[0] }, (_, i) => origin[0] + i), ...rest.slice(at)]
  let rows: Node[]
  if (axis === 'row') rows = order.map((i) => table.node.child(i))
  else {
    const cells: [number, Node][][] = Array.from({ length: map.height }, () => [])
    for (const cell of new Set(map.map)) {
      const r = map.findCell(cell)
      cells[r.top].push([order.indexOf(r.left), table.node.nodeAt(cell)!])
    }
    rows = cells.map((row, i) => table.node.child(i).copy(Fragment.from(row.sort((a, b) => a[0] - b[0]).map(([, c]) => c))))
  }
  return edit((tr) => {
    const made = table.node.copy(Fragment.from(rows))
    tr.replaceWith(table.pos, table.pos + table.node.nodeSize, made)
    if (!select) return
    const now = TableMap.get(made)
    const first = order.indexOf(origin[0])
    const last = first + origin[1] - origin[0] - 1
    const cell = (i: number) => tr.doc.resolve(table.start + now.map[i])
    tr.setSelection(axis === 'row' ? CellSelection.rowSelection(cell(first * now.width), cell(last * now.width + now.width - 1)) : CellSelection.colSelection(cell(first), cell((now.height - 1) * now.width + last)))
  })(state, dispatch)
}

/** `width` 是 null 时回到自动。 */
export const setColumnWidth = (pos: number | null | undefined, col: number, width: number | null): Command => (state, dispatch) => {
  const table = tableAt(state, pos)
  const map = table && TableMap.get(table.node)
  if (!table || !map || col >= map.width || isTooLarge(table.node)) return false
  return edit((tr) => {
    const cells = new Set(Array.from({ length: map.height }, (_, row) => map.map[row * map.width + col]))
    for (const at of cells) {
      const cell = table.node.nodeAt(at)!
      const widths = Array.from({ length: cell.attrs.colspan }, (_, i) => cell.attrs.colwidth?.[i] || 0)
      widths[col - map.colCount(at)] = width ?? 0
      const value = widths.some(Boolean) ? widths : null
      if (JSON.stringify(value) !== JSON.stringify(cell.attrs.colwidth ?? null)) tr.setNodeAttribute(table.start + at, 'colwidth', value)
    }
    return tr.docChanged
  })(state, dispatch)
}
export const setRowHeight = (pos: number | null | undefined, row: number, height: number | null): Command => (state, dispatch) => {
  const table = tableAt(state, pos)
  if (!table || row >= table.node.childCount || table.node.child(row).attrs.height === height) return false
  let at = table.start
  for (let i = 0; i < row; i++) at += table.node.child(i).nodeSize
  return edit((tr) => void tr.setNodeAttribute(at, 'height', height))(state, dispatch)
}

const setCellSelection = (anchor: number, head: number) => edit((tr, { doc }) => {
  const [$a, $h] = [doc.resolve(anchor), doc.resolve(head)]
  const isCell = ($p: ResolvedPos) => roleOf($p.parent) === 'row' && !!$p.nodeAfter
  if (!isCell($a) || !isCell($h) || !inSameTable($a, $h)) return false
  tr.setSelection(new CellSelection($a, $h))
})
const fix: Command = (state, dispatch) => {
  const tr = fixTables(state)
  if (tr) dispatch?.(tr)
  return !!tr
}

const number = (a: Args, key: string) => {
  const v = a.get(key)
  if (v !== undefined && !(typeof v === 'number' && v >= 0)) throw new TypeError(`\`${key}\` is a length in points, got ${JSON.stringify(v)}`)
  return v ?? null
}
const plain = (command: Command) => () => command
const sized = (command: Command, more?: [number, number]) => plain(within(command, more))
register({
  insertTable: (a) => insertTable(a.maybePos('rows') ?? 3, a.maybePos('cols') ?? 3, a.get('withHeaderRow') !== false),
  addColumnBefore: sized(addColumnBefore, [1, 0]), addColumnAfter: sized(addColumnAfter, [1, 0]), deleteColumn: sized(staying(deleteColumn, 'left', 'right', 'width')),
  addRowBefore: sized(addRowBefore, [0, 1]), addRowAfter: sized(addRowAfter, [0, 1]), deleteRow: sized(staying(deleteRow, 'top', 'bottom', 'height')), deleteTable: plain(deleteTable),
  mergeCells: sized(mergeCells), splitCell: sized(splitCell), mergeOrSplit: sized((state, dispatch) => mergeCells(state, dispatch) || splitCell(state, dispatch)),
  toggleHeaderColumn: sized(toggleHeader('column')), toggleHeaderRow: sized(toggleHeader('row')), toggleHeaderCell: sized(toggleHeaderCell),
  setCellAttribute: (a) => within(setCellAttr(a.string('name'), a.get('value') ?? null)),
  goToNextCell: plain(goToNextCell(1)), goToPreviousCell: plain(goToNextCell(-1)), fixTables: plain(fix),
  setCellSelection: (a) => setCellSelection(a.pos('anchorCell'), a.maybePos('headCell') ?? a.pos('anchorCell')),
  moveTableRow: (a) => moveTable('row', a.maybePos('table'), a.pos('from'), a.pos('to'), a.get('select') !== false),
  moveTableColumn: (a) => moveTable('column', a.maybePos('table'), a.pos('from'), a.pos('to'), a.get('select') !== false),
  setColumnWidth: (a) => setColumnWidth(a.maybePos('table'), a.pos('col'), number(a, 'width')),
  setRowHeight: (a) => setRowHeight(a.maybePos('table'), a.pos('row'), number(a, 'height')),
})

export const tableKeys: Record<string, Command> = {
  Tab: nextCellOrRow, 'Shift-Tab': goToNextCell(-1),
  Backspace: deleteWholeTable, 'Mod-Backspace': deleteWholeTable, Delete: deleteWholeTable, 'Mod-Delete': deleteWholeTable,
}
export const tablePlugins = (allowTableNodeSelection: boolean): Plugin[] => {
  const editing = tableEditing({ allowTableNodeSelection })
  // 方向键和鼠标用不到，留下粘贴、清空格子和选区的修正。
  const { handleKeyDown, createSelectionBetween } = editing.spec.props as any
  return [new Plugin({
    key: new PluginKey('tableEditing'),
    props: { handleKeyDown, handlePaste: (view, _, slice) => pasteCells(view.state, (tr) => view.dispatch(tr), slice), createSelectionBetween },
    appendTransaction(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
      const fixed = (editing.spec.appendTransaction as any)(trs, old, state) as Transaction | null
      const { selection } = fixed || state
      if (!(selection instanceof TextSelection)) return fixed
      // 从一格拖到另一格，选中的是格子。
      const [anchor, head] = [cellAround(selection.$anchor), cellAround(selection.$head)]
      return anchor && head && anchor.pos !== head.pos && inSameTable(anchor, head) ? (fixed || state.tr).setSelection(new CellSelection(anchor, head) as any) : fixed
    },
  })]
}
