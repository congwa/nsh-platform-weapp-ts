// 表格怎么排：每列多宽、每格占哪几行几列，以及选中那一格的行、列把手。

import type { Node } from 'prosemirror-model'
import { TextSelection, type Selection } from 'prosemirror-state'
import { token } from '../../core/env.ts'
import { each } from '../../core/rt.ts'
import { colorAlpha } from './paint.ts'
import { computed, part, untracked, type Accessor, type Props, type Sheet } from '../parts.ts'
import type { Block, Blocks } from './blocks.ts'
import type { Box, Core } from './session.ts'
import { CellSelection, TableMap, cellAround, tableAround } from './tables.ts'

const LONG = 24
const THICK = 12

const px = (n: number) => `${Math.round(n * 10) / 10}px`
function widthsOf(table: Node): (number | null)[] {
  const map = TableMap.get(table)
  const out: (number | null)[] = Array(map.width).fill(null)
  for (let col = 0; col < map.width; col++) for (let row = 0; row < map.height && out[col] === null; row++) {
    const pos = map.map[row * map.width + col]
    const cell = table.nodeAt(pos)
    if (cell) out[col] = cell.attrs.colwidth?.[col - map.colCount(pos)] || null
  }
  return out
}
export function gridOf(table: Node): Sheet {
  const { cellMinWidth: min = 25, fullWidth: full } = table.type.spec
  const widths = widthsOf(table)
  const all = widths.every((w) => w !== null)
  return {
    display: 'grid', alignSelf: 'flex-start', ...(full ? { width: '100%' } : {}), flexShrink: 0,
    gridTemplateColumns: widths.map((w, i) => (w === null ? (full ? 'minmax(min-content,auto)' : 'fit-content(20rem)') : full && all && i === widths.length - 1 ? `minmax(${px(Math.max(w, min))},auto)` : px(Math.max(w, min)))).join(' '),
    gridTemplateRows: table.children.map((row) => (row.attrs.height > 0 ? `minmax(${px(row.attrs.height)},auto)` : 'auto')).join(' '),
    borderTopWidth: 1, borderLeftWidth: 1, borderColor: token('border'),
  }
}
/** `pos` 是格子在表格内容里的位置。 */
export function cellSheet(table: Node, pos: number, header: boolean): Sheet {
  const map = TableMap.get(table)
  // 太大的表格没有排过，一格就是一格。
  const plain = () => {
    const $at = table.resolve(pos)
    return { left: $at.index(1), right: $at.index(1) + 1, top: $at.index(0), bottom: $at.index(0) + 1 }
  }
  const at = map.map.includes(pos) ? map.findCell(pos) : plain()
  return {
    position: 'relative', minWidth: (table.type.spec.cellMinWidth ?? 25) * (at.right - at.left),
    gridColumnStart: at.left + 1, gridColumnEnd: at.right + 1, gridRowStart: at.top + 1, gridRowEnd: at.bottom + 1,
    paddingLeft: 8, paddingRight: 8, paddingTop: 4, paddingBottom: 4, borderRightWidth: 1, borderBottomWidth: 1, borderColor: token('border'),
    ...(header ? { backgroundColor: token('muted') } : {}),
  }
}
/** 选中的格子。 */
export const selectedCells = (selection: Selection): Set<number> => {
  const out = new Set<number>()
  if (selection instanceof CellSelection) selection.forEachCell((_, pos) => void out.add(pos))
  return out
}

interface Grips { table: number; pos: number; row: number; col: number; column: Box | null; line: Box }
/** 光标所在的格子上方和左边各有一个把手：点一下选中整列、整行，并告诉应用。 */
export function grips(core: Core, tree: Blocks, boxOf: (id: number) => Box | undefined, viewOf: (id: number) => Box | undefined, look: Props, changed: () => void, enabled: () => boolean, press: (menu: { table: number; row: number | null; column: number | null; box: Box }) => void) {
  const spots = computed<(Grips & { way: 'row' | 'column' })[]>(() => {
    changed()
    if (!enabled()) return []
    const { selection } = core.state
    const found = tableAround(selection.$head)
    const $cell = selection instanceof CellSelection ? selection.$headCell : cellAround(selection.$head)
    if (!found || !$cell) return []
    const id = tree.idAt(found.pos)
    const box = id === undefined ? undefined : boxOf(id)
    if (!box) return []
    const rect = TableMap.get(found.node).findCell($cell.pos - found.start)
    const own = boxOf(tree.idAt($cell.pos)!)
    if (!own) return []
    const view = viewOf(id!) || box
    const left = Math.max(view.x, own.x + own.width / 2 - LONG / 2)
    const right = Math.min(view.x + view.width, own.x + own.width / 2 + LONG / 2)
    const base = { table: id!, pos: found.pos, row: rect.top, col: rect.left, column: right > left ? { x: left, y: box.y - THICK / 2, width: right - left, height: THICK } : null, line: { x: view.x - THICK / 2, y: own.y + own.height / 2 - LONG / 2, width: THICK, height: LONG } }
    return [...(base.column ? [{ ...base, way: 'column' as const }] : []), { ...base, way: 'row' as const }]
  }, { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) })
  return each(spots, (spot: Accessor<Grips & { way: 'row' | 'column' }>) => {
    const box = () => (spot().way === 'column' ? spot().column! : spot().line)
    return part(
      {
        // 把手很小，按的范围大一圈。
        hitSlop: 10, __base: () => ({ position: 'absolute', left: box().x, top: box().y, width: box().width, height: box().height, alignItems: 'center', justifyContent: 'center', zIndex: 2 }),
        focusable: false,
        onPress() {
          const { pos, row, col, way } = untracked(spot)
          const table = core.state.doc.nodeAt(pos)
          if (!table) return
          const map = TableMap.get(table)
          const cell = (r: number, c: number) => core.state.doc.resolve(pos + 1 + map.map[r * map.width + c])
          const selection = way === 'column' ? CellSelection.colSelection(cell(0, col), cell(map.height - 1, col)) : CellSelection.rowSelection(cell(row, 0), cell(row, map.width - 1))
          core.dispatch(core.state.tr.setSelection(selection as any))
          press({ table: pos, row: way === 'row' ? row : null, column: way === 'column' ? col : null, box: untracked(box) })
        },
      },
      part({
        ...look, pointerEvents: 'none',
        __base: () => ({ ...(spot().way === 'column' ? { width: Math.min(16, box().width), height: 4 } : { width: 4, height: 16 }), borderRadius: 2, backgroundColor: colorAlpha(token('muted-foreground'), 0.6) }),
      }),
    )
  }, (s: any) => s.way)
}
export const isCellSelection = (s: Selection) => s instanceof CellSelection
export const isText = (s: Selection): s is TextSelection => s instanceof TextSelection
export type { Block }
