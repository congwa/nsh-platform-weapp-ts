// `prosemirror-schema-list` 的几条命令，补上它没有想到的结构：条目直接放在文档下面，
// 列表里还有条目以外的节点。这时它会出错，或者说能做又做不了。

import type { Attrs, NodeType } from 'prosemirror-model'
import * as base from 'prosemirror-schema-list'
import type { Command, EditorState } from 'prosemirror-state'

/** 选区所在的那几条，和放它们的节点。 */
const itemsOf = ({ selection: { $from, $to } }: EditorState, item: NodeType) => $from.blockRange($to, (node) => node.firstChild?.type === item)

/** 前一个节点和这一条接不起来（比如分隔线）时不做。 */
export const wrapInList = (list: NodeType, attrs?: Attrs | null): Command => (state, dispatch) => {
  const { $from, $to } = state.selection
  const range = $from.blockRange($to)
  if (range && range.depth >= 2 && !range.startIndex && $from.node(range.depth - 1).type.compatibleContent(list)) {
    const index = $from.index(range.depth - 1)
    if (!index || !$from.node(range.depth - 1).child(index - 1).type.compatibleContent(range.parent.type)) return false
  }
  return base.wrapInList(list, attrs)(state, dispatch)
}
/** 直接放在文档下面的条目，外面没有地方可以提。 */
export const liftListItem = (item: NodeType): Command => (state, dispatch) => !!itemsOf(state, item)?.depth && base.liftListItem(item)(state, dispatch)
export const sinkListItem = (item: NodeType): Command => (state, dispatch) => {
  const range = itemsOf(state, item)
  if (range && !range.depth && range.startIndex) {
    const before = range.parent.child(range.startIndex - 1)
    if (before.lastChild?.type !== range.parent.type && !before.canReplaceWith(before.childCount, before.childCount, range.parent.type)) return false
  }
  return base.sinkListItem(item)(state, dispatch)
}
export const splitListItem = (item: NodeType, attrs?: Attrs): Command => (state, dispatch) => {
  const { $from } = state.selection
  if ($from.depth === 2 && !$from.parent.content.size && $from.node(1).childCount === $from.indexAfter(1)) return false
  return base.splitListItem(item, attrs)(state, dispatch)
}
