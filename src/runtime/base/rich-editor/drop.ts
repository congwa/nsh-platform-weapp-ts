// 拖动一块：放在哪里、放下以后的文档。

import type { Node, Slice } from 'prosemirror-model'
import { NodeSelection, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { dropPoint } from 'prosemirror-transform'
import type { Blocks } from './blocks.ts'
import type { Box, Point } from './session.ts'

/** 直接放得下的地方，比要多包一层的近这么多也优先。 */
const DIRECT = 24

/** 选区盖着几个并列的块、`pos` 在其中时，一起拖。 */
export function draggedRange(state: EditorState, pos: number): [number, number] {
  const { doc, selection } = state
  const own: [number, number] = [pos, pos + doc.nodeAt(pos)!.nodeSize]
  if (selection.empty) return own
  const range = selection.$from.blockRange(selection.$to)
  return range && range.depth === doc.resolve(pos).depth && range.endIndex - range.startIndex > 1 && range.start <= pos && pos < range.end ? [range.start, range.end] : own
}

/** 手指在这一点时，`slice` 落在哪个位置。 */
export function dropTarget(state: EditorState, tree: Blocks, boxOf: (id: number) => Box | undefined, at: Point, slice: Slice): number | null {
  const node = slice.content.firstChild
  if (!node || slice.openStart || slice.openEnd) return null
  const { doc } = state
  let inside: { depth: number; pos: number } | null = null
  let nearest: { rank: number; pos: number } | null = null
  for (const b of tree.all()) {
    const box = boxOf(b.id)
    if (!box) continue
    const start = tree.pos(b.id)
    const $at = doc.resolve(start)
    const index = $at.index()
    const direct = $at.parent.canReplaceWith(index, index, node.type)
    if (!direct && !$at.parent.contentMatchAt(index).findWrapping(node.type)) continue
    const pos = at.y < box.y + box.height / 2 ? start : start + b.node.nodeSize
    if (at.y >= box.y && at.y < box.y + box.height && (at.x >= box.x || !inside)) {
      if (!inside || $at.depth > inside.depth) inside = { depth: $at.depth, pos }
    } else {
      const rank = (at.y < box.y ? box.y - at.y : at.y - box.y - box.height) - (direct ? DIRECT : 0)
      if (!nearest || rank < nearest.rank) nearest = { rank, pos }
    }
  }
  const pos = (inside || nearest)?.pos
  if (pos === undefined) return null
  const $at = doc.resolve(pos)
  if ($at.parent.canReplaceWith($at.index(), $at.index(), node.type)) return dropPoint(doc, pos, slice)
  const takes = (n: Node | null | undefined, i: number) => !!n && n.canReplaceWith(i, i, node.type)
  if (takes($at.nodeAfter, 0)) return pos + 1
  return takes($at.nodeBefore, $at.nodeBefore?.childCount || 0) ? pos - 1 : pos
}

export function dropped(state: EditorState, slice: Slice, pos: number, source: [number, number]): Transaction | null {
  if (pos >= source[0] && pos <= source[1]) return null
  const $from = state.doc.resolve(source[0])
  const home = $from.depth ? $from.parent : null
  // 上级只剩这一个时一起搬走，不留下空的列表。
  let [from, to] = source
  for (let $at = $from; $at.depth && $at.start() === from && $at.end() === to; $at = state.doc.resolve(from)) [from, to] = [$at.before(), $at.after()]
  const tr = state.tr.delete(from, to)
  const at = tr.mapping.map(pos)
  const before = tr.doc
  const only = !slice.openStart && !slice.openEnd && slice.content.childCount === 1 ? wrapped(tr.doc, at, slice.content.firstChild!, home) : null
  if (only) tr.replaceRangeWith(at, at, only)
  else tr.replaceRange(at, at, slice)
  if (tr.doc.eq(before)) return null
  const $at = tr.doc.resolve(at)
  if (only && NodeSelection.isSelectable(only) && $at.nodeAfter?.sameMarkup(only)) tr.setSelection(new NodeSelection($at))
  else {
    let end = tr.mapping.map(pos)
    tr.mapping.maps[tr.mapping.maps.length - 1].forEach((_from, _to, _start, stop) => void (end = stop))
    tr.setSelection(TextSelection.between($at, tr.doc.resolve(end)))
  }
  return tr.setMeta('uiEvent', 'drop').setMeta('origin', 'drop').scrollIntoView()
}
/** 这里放不下它自己，但放得下原来那种上级时，带着上级一起放。 */
function wrapped(doc: Node, pos: number, node: Node, home: Node | null): Node {
  const $at = doc.resolve(pos)
  const fits = (n: Node) => $at.parent.canReplaceWith($at.index(), $at.index(), n.type)
  if (fits(node)) return node
  if (home?.type.contentMatch.matchType(node.type) && fits(home)) return home.type.create(home.attrs, node)
  return ($at.parent.contentMatchAt($at.index()).findWrapping(node.type) || []).reduceRight((inner, type) => type.create(null, inner), node)
}
