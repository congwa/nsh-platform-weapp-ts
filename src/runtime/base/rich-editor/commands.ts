// 命令：在 ProseMirror 的基础上补官方有的那些，行为跟着 Tiptap。

import { chainCommands, createParagraphNear, deleteSelection, exitCode, joinBackward, joinDown, joinForward, joinTextblockBackward, joinTextblockForward, joinUp, lift, liftEmptyBlock, newlineInCode, selectAll, selectNodeBackward, selectNodeForward, selectParentNode, selectTextblockEnd, selectTextblockStart, setBlockType, splitBlockAs, wrapIn } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import { Fragment, type Attrs, type ContentMatch, type Mark, type MarkType, type Node, type NodeType, type ResolvedPos, type Schema } from 'prosemirror-model'
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { Mapping, ReplaceAroundStep, ReplaceStep, canJoin, canSplit, insertPoint, joinPoint, liftTarget } from 'prosemirror-transform'
import { splitFragment } from './block-image.ts'
import { insertFragment } from './html.ts'
import { liftListItem, sinkListItem, splitListItem as splitEmptyItem, wrapInList } from './lists.ts'
import { splitAttrs, splitMarks } from './schema.ts'

type AnyAttrs = Record<string, any>
export type Dispatch = ((tr: Transaction) => void) | undefined

/** 做一次改动；`change` 返回 false 是做不了。改动本身出错也算做不了。 */
export const edit = (change: (tr: Transaction, state: EditorState) => boolean | void): Command => (state, dispatch) => {
  const tr = state.tr
  try {
    if (change(tr, state) === false) return false
  } catch (error) {
    if (error instanceof RangeError) return false
    throw error
  }
  dispatch?.(tr)
  return true
}
export const never: Command = () => false

// 连着做 --------------------------------------------------------------------

/** 选区换到内容一样的另一个文档上。 */
export const onto = (selection: Selection, doc: Node): Selection => (selection.$anchor.doc === doc || selection.$anchor.node(0) === doc ? selection : selection.map(doc, new Mapping()))

/** 把后一次改动并进来。 */
export function merge(tr: Transaction, made: Transaction): Transaction {
  for (const step of made.steps) tr.step(step)
  if (made.selectionSet) tr.setSelection(onto(made.selection, tr.doc))
  if (made.storedMarksSet) tr.setStoredMarks(made.storedMarks)
  const from = (made as any).meta
  for (const key in from) if (key !== 'uiEvent') tr.setMeta(key, from[key])
  if (made.scrolledIntoView) tr.scrollIntoView()
  return tr
}
/** 改动做完以后的状态，插件的状态还是原来的。 */
export const after = (state: EditorState, tr: Transaction): EditorState => Object.create(state, { doc: { value: tr.doc }, selection: { value: tr.selection }, storedMarks: { value: tr.storedMarks } })

/** 一个接一个做，合成一次改动。`all` 是有一个做不了就都不做。 */
export const chain = (commands: readonly Command[], all = true): Command => (state, dispatch) => {
  const tr = state.tr
  let now = state
  let good = true
  for (const command of commands) {
    let made: Transaction | null = null
    if (!command(now, (t) => (made = t))) {
      if (all) return false
      good = false
      continue
    }
    if (!made) continue
    merge(tr, made)
    now = after(state, tr)
  }
  if (all || tr.docChanged || tr.selectionSet || tr.storedMarksSet) dispatch?.(tr)
  return good
}

// 查 ------------------------------------------------------------------------

const same = (a: any, b: any) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
export const includes = (object: AnyAttrs, wanted: AnyAttrs | null | undefined) => Object.entries(wanted || {}).every(([key, value]) => same(object[key], value))

export interface Found { pos: number; start: number; depth: number; node: Node }
export function parentOf($pos: ResolvedPos, test: (node: Node) => boolean): Found | null {
  for (let d = $pos.depth; d > 0; d--) if (test($pos.node(d))) return { pos: $pos.before(d), start: $pos.start(d), depth: d, node: $pos.node(d) }
  return null
}

const markIn = (marks: readonly Mark[], type: MarkType, attrs: AnyAttrs) => marks.find((m) => m.type === type && includes(m.attrs, attrs))
/** 这个位置上的标记从哪里到哪里。 */
export function markRange($pos: ResolvedPos, type: MarkType, wanted?: AnyAttrs | null): { from: number; to: number } | null {
  const parent = $pos.parent
  let at = parent.childAfter($pos.parentOffset)
  if (!at.node || !type.isInSet(at.node.marks)) at = parent.childBefore($pos.parentOffset)
  const mark = at.node && type.isInSet(at.node.marks)
  if (!mark) return null
  const attrs = wanted || mark.attrs
  if (!markIn(at.node!.marks, type, attrs)) return null
  let i = at.index
  let from = $pos.start() + at.offset
  let j = i + 1
  let to = from + at.node!.nodeSize
  while (i > 0 && markIn(parent.child(i - 1).marks, type, attrs)) from -= parent.child(--i).nodeSize
  while (j < parent.childCount && markIn(parent.child(j).marks, type, attrs)) to += parent.child(j++).nodeSize
  return { from, to }
}

export function markActive(state: EditorState, type: MarkType | null, attrs?: AnyAttrs | null): boolean {
  const { selection } = state
  if (selection.empty) return (state.storedMarks || selection.$from.marks()).some((m) => (!type || m.type === type) && includes(m.attrs, attrs))
  let size = 0
  let matched = 0
  let excluded = 0
  for (const { $from, $to } of selection.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (type && node.inlineContent && !node.type.allowsMarkType(type)) return false
      if (!node.isText && !node.marks.length) return true
      const n = Math.min($to.pos, pos + node.nodeSize) - Math.max($from.pos, pos)
      size += n
      for (const m of node.marks) {
        if ((!type || m.type === type) && includes(m.attrs, attrs)) matched += n
        if (!type || (m.type !== type && m.type.excludes(type))) excluded += n
      }
      return true
    })
  }
  return size > 0 && (matched > 0 ? matched + excluded : matched) >= size
}
export function nodeActive(state: EditorState, type: NodeType | null, attrs?: AnyAttrs | null): boolean {
  const { from, to, empty } = state.selection
  let matched = 0
  let any = false
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText && (!type || node.type === type) && includes(node.attrs, attrs)) {
      any = true
      matched += Math.min(to, pos + node.nodeSize) - Math.max(from, pos)
    }
  })
  return empty ? any : matched >= to - from
}
export function isActive(state: EditorState, name: string | null | undefined, attrs?: AnyAttrs | null): boolean {
  if (name == null) return nodeActive(state, null, attrs) || markActive(state, null, attrs)
  const { nodes, marks } = state.schema
  return nodes[name] ? nodeActive(state, nodes[name], attrs) : marks[name] ? markActive(state, marks[name], attrs) : false
}
function markAttrs(state: EditorState, type: MarkType): AnyAttrs {
  const { selection } = state
  let found: Mark | undefined
  if (selection.empty) found = [...(state.storedMarks || []), ...selection.$head.marks()].find((m) => m.type === type)
  else state.doc.nodesBetween(selection.from, selection.to, (node) => void (found ||= type.isInSet(node.marks) || undefined))
  return found?.attrs || {}
}
export function attributesOf(state: EditorState, name: string): AnyAttrs {
  const { nodes, marks } = state.schema
  if (marks[name] && !nodes[name]) return { ...markAttrs(state, marks[name]) }
  let found: AnyAttrs = {}
  if (nodes[name]) state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => void (node.type === nodes[name] && (found = node.attrs)))
  return { ...found }
}

/** 里面什么都没有。 */
export const isNodeEmpty = (node: Node): boolean => (node.isText ? !node.text : !(node.isAtom || node.isLeaf) && node.children.every(isNodeEmpty))

// 块 ------------------------------------------------------------------------

export function defaultBlock(match: ContentMatch | null): NodeType | null {
  if (match) for (let i = 0; i < match.edgeCount; i++) {
    const { type } = match.edge(i)
    if (type.isTextblock && !type.hasRequiredAttrs()) return type
  }
  return null
}

/** 拆成两段；新的一段带着该带的属性。 */
export const splitBlock = splitBlockAs((_, atEnd, $from) => {
  let d = $from.depth
  while (d > 0 && !$from.node(d).isBlock) d--
  const type = atEnd && d ? defaultBlock($from.node(d - 1).contentMatchAt($from.indexAfter(d - 1))) : null
  return type && { type, attrs: splitAttrs($from.node(d).type, $from.node(d).attrs) }
})
const marksToKeep = (state: EditorState) => state.storedMarks || (state.selection.$to.parentOffset ? state.selection.$from.marks() : null)
/** 改完以后接着写的字还带着原来的标记。 */
const keepingMarks = (command: Command): Command => (state, dispatch) => command(state, dispatch && ((tr) => {
  const marks = marksToKeep(state)
  dispatch(marks ? tr.ensureMarks(splitMarks(marks)) : tr)
}))
export const splitBlockKeepMarks = keepingMarks(splitBlock)

const splitListItem = (type: NodeType, attrs?: AnyAttrs | null): Command => (state, dispatch, view) => {
  const { $from, $to, node } = state.selection as NodeSelection
  if (node?.isBlock || $from.depth < 2 || !$from.sameParent($to)) return false
  const item = $from.node(-1)
  if (item.type !== type) return false
  if (!$from.parent.content.size && item.childCount === $from.indexAfter(-1)) return splitEmptyItem(type)(state, dispatch, view)
  const next = $to.pos === $from.end() ? item.contentMatchAt(0).defaultType : null
  const tr = state.tr.delete($from.pos, $to.pos)
  const types = [{ type, attrs: attrs || splitAttrs(type, item.attrs) }, next && { type: next, attrs: splitAttrs($from.parent.type, $from.parent.attrs) }]
  if (!canSplit(tr.doc, $from.pos, 2, types)) return false
  dispatch?.(tr.split($from.pos, 2, types).scrollIntoView())
  return true
}
export const splitListItemKeepMarks = (type: NodeType) => keepingMarks(splitListItem(type))

const blockAttrs = ({ selection: { $anchor, $head } }: EditorState): AnyAttrs => ($anchor.sameParent($head) ? $anchor.parent.attrs : {})

/** 都变回普通的一段，从列表、引用里出来。 */
export const clearNodes = edit((tr, state) => {
  for (const { $from, $to } of state.selection.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.isText) return
      const from = tr.doc.resolve(tr.mapping.map(pos))
      const range = from.blockRange(tr.doc.resolve(tr.mapping.map(pos + node.nodeSize)))
      if (!range) return
      const target = liftTarget(range)
      if (node.isTextblock) {
        const type = from.parent.contentMatchAt(from.index()).defaultType
        if (type) tr.setNodeMarkup(range.start, type)
      }
      if (target !== null) tr.lift(range, target)
    })
  }
})

export const setNode = (type: NodeType, attrs: AnyAttrs = {}): Command => (state, dispatch, view) => {
  if (!type.isTextblock) return false
  const set = setBlockType(type, { ...blockAttrs(state), ...attrs })
  return (set(state) ? set : chain([clearNodes, set]))(state, dispatch, view)
}
export const toggleNode = (type: NodeType, other: NodeType, attrs: AnyAttrs = {}): Command => (state, dispatch, view) => {
  const copy = blockAttrs(state)
  return (nodeActive(state, type, attrs) ? setNode(other, copy) : setNode(type, { ...copy, ...attrs }))(state, dispatch, view)
}
export const liftNode = (type: NodeType, attrs: AnyAttrs = {}): Command => (state, dispatch) => nodeActive(state, type, attrs) && lift(state, dispatch)
export const toggleWrap = (type: NodeType, attrs: AnyAttrs = {}): Command => (state, dispatch) => (nodeActive(state, type, attrs) ? lift : wrapIn(type, attrs))(state, dispatch)

export const setHardBreak = (type: NodeType, keepMarks: boolean): Command => (state, dispatch) => {
  if (exitCode(state, dispatch)) return true
  if (state.selection.$from.parent.type.spec.isolating) return false
  if (dispatch) {
    const tr = state.tr.replaceSelectionWith(type.create(), false)
    const marks = keepMarks && marksToKeep(state)
    if (marks) tr.ensureMarks(splitMarks(marks))
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** 选中的这几种块都设上一个属性。 */
export const setBlockAttr = (types: NodeType[], attr: string, value: any): Command => {
  const known = types.filter((t) => attr in (t.spec.attrs || {}))
  return known.length ? edit((tr, state) => {
    for (const { $from, $to } of state.selection.ranges) state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => void (known.includes(node.type) && tr.setNodeAttribute(pos, attr, value)))
  }) : never
}

const deleteDepth = (scroll: boolean, pick: (state: EditorState) => number): Command => (state, dispatch) => {
  const { $anchor } = state.selection
  const depth = pick(state)
  if (depth < 1) return false
  if (dispatch) {
    const tr = state.tr.delete($anchor.before(depth), $anchor.after(depth))
    dispatch(scroll ? tr.scrollIntoView() : tr)
  }
  return true
}
export const deleteNode = (type: NodeType) => deleteDepth(true, ({ selection: { $anchor } }) => {
  let d = $anchor.depth
  while (d > 0 && $anchor.node(d).type !== type) d--
  return d
})
/** 光标在的这一块是空的，就删掉。 */
export const deleteCurrentNode = deleteDepth(true, ({ selection: { $anchor } }) => ($anchor.parent.content.size ? 0 : $anchor.depth))

export function insertDefaultBlock(state: EditorState, pos: number, dispatch: Dispatch): boolean {
  const $pos = state.doc.resolve(pos)
  const type = $pos.parent.contentMatchAt($pos.index()).defaultType
  const node = type?.isTextblock && type.createAndFill()
  if (!node) return false
  if (dispatch) {
    const tr = state.tr.insert(pos, node)
    dispatch(tr.setSelection(Selection.near(tr.doc.resolve(pos + 1))).scrollIntoView())
  }
  return true
}

const joinItem = (dir: 1 | -1): Command => (state, dispatch) => {
  const point = joinPoint(state.doc, state.selection.from, dir)
  if (point == null) return false
  const { nodeBefore, nodeAfter } = state.doc.resolve(point)
  if (!nodeBefore || !nodeAfter || nodeBefore.type.spec.isolating || nodeAfter.type.spec.isolating) return false
  return edit((tr) => {
    try {
      tr.join(point, 2)
    } catch {
      // 里面没有两层可以并。
      return false
    }
  })(state, dispatch)
}
export const joinItemForward = joinItem(1)

// 标记 ----------------------------------------------------------------------

function canSetMark(state: EditorState, type: MarkType): boolean {
  const { $cursor } = state.selection as TextSelection
  const free = (marks: readonly Mark[]) => !!type.isInSet(marks) || !marks.some((m) => m.type.excludes(type))
  if ($cursor) return $cursor.parent.type.allowsMarkType(type) && free(state.storedMarks || $cursor.marks())
  return state.selection.ranges.some(({ $from, $to }) => {
    let good = $from.depth === 0 && state.doc.inlineContent && state.doc.type.allowsMarkType(type)
    state.doc.nodesBetween($from.pos, $to.pos, (node, _, parent) => {
      if (!good && node.isInline) good = (!parent || parent.type.allowsMarkType(type)) && free(node.marks)
      return !good
    })
    return good
  })
}
const blankStyle = (type: MarkType, attrs: AnyAttrs) => type.name === 'textStyle' && Object.values(attrs).every((v) => v == null || (typeof v === 'string' && !v.trim()))
const eachNode = (tr: Transaction, state: EditorState, visit: (node: Node, from: number, to: number) => void) => {
  for (const { $from, $to } of state.selection.ranges) state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => visit(node, Math.max(pos, $from.pos), Math.min(pos + node.nodeSize, $to.pos)))
}
export const setMark = (type: MarkType, attrs: AnyAttrs = {}): Command => (state, dispatch) => canSetMark(state, type) && edit((tr) => {
  if (state.selection.empty) {
    const next = { ...markAttrs(state, type), ...attrs }
    if (blankStyle(type, next)) tr.removeStoredMark(type)
    else tr.addStoredMark(type.create(next))
    return
  }
  eachNode(tr, state, (node, from, to) => {
    const now = node.marks.filter((m) => m.type === type)
    if (!now.length && !blankStyle(type, attrs)) tr.addMark(from, to, type.create(attrs))
    for (const mark of now) {
      const next = { ...mark.attrs, ...attrs }
      if (blankStyle(type, next)) tr.removeMark(from, to, type)
      else tr.addMark(from, to, type.create(next))
    }
  })
})(state, dispatch)
export const removeEmptyTextStyle = (type: MarkType) => edit((tr, state) => {
  if (state.selection.empty) {
    if (blankStyle(type, markAttrs(state, type))) tr.removeStoredMark(type)
    return
  }
  eachNode(tr, state, (node, from, to) => {
    const mark = type.isInSet(node.marks)
    if (mark && blankStyle(type, mark.attrs)) tr.removeMark(from, to, type)
  })
})
/** `extend`：没有选字时，光标在的那一整段标记都去掉。 */
export const unsetMark = (type: MarkType, extend = false) => edit((tr, { selection }) => {
  if (selection.empty && extend) {
    const range = markRange(selection.$from, type, type.isInSet(selection.$from.marks())?.attrs)
    if (range) tr.removeMark(range.from, range.to, type)
  } else for (const { $from, $to } of selection.ranges) tr.removeMark($from.pos, $to.pos, type)
  tr.removeStoredMark(type)
})
export const toggleMark = (type: MarkType, attrs: AnyAttrs = {}, extend = false): Command => (state, dispatch) => (markActive(state, type, attrs) ? unsetMark(type, extend) : setMark(type, attrs))(state, dispatch)
const unsetAllMarks: Command = (state, dispatch) => state.selection.empty || edit((tr) => {
  for (const { $from, $to } of state.selection.ranges) tr.removeMark($from.pos, $to.pos, null)
})(state, dispatch)
const extendMarkRange = (type: MarkType, attrs?: AnyAttrs | null) => edit((tr, { selection, doc }) => {
  const range = markRange(selection.$from, type, attrs)
  if (range && range.from <= selection.from && range.to >= selection.to) tr.setSelection(TextSelection.create(doc, range.from, range.to))
})

/** 选中的这种节点或标记，把属性换掉。光标没有选东西时只换最里面的那个节点。 */
const mapAttrs = (type: NodeType | MarkType, inner: boolean, next: (attrs: Attrs) => AnyAttrs): Command => (state, dispatch) => {
  const tr = state.tr
  let any = false
  const { empty } = state.selection
  for (const { $from, $to } of state.selection.ranges) {
    let last: [number, Node] | null = null
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.type === type) {
        any = true
        if (inner && (empty || pos < $from.pos)) last = [pos, node]
        else tr.setNodeMarkup(pos, undefined, next(node.attrs))
      }
      if (!empty || !inner) for (const m of node.marks) if (m.type === type) {
        any = true
        tr.addMark(Math.max(pos, inner ? $from.pos : pos), inner ? Math.min(pos + node.nodeSize, $to.pos) : pos + node.nodeSize, m.type.create(next(m.attrs)))
      }
    })
    if (last) tr.setNodeMarkup(last[0], undefined, next((last as [number, Node])[1].attrs))
  }
  if (any) dispatch?.(tr)
  return any
}
const updateAttributes = (type: NodeType | MarkType, attrs: AnyAttrs) => mapAttrs(type, true, (old) => ({ ...old, ...attrs }))
const resetAttributes = (type: NodeType | MarkType, names: string[]) => mapAttrs(type, false, (old) => Object.fromEntries(Object.entries(old).filter(([k]) => !names.includes(k))))

// 插内容 --------------------------------------------------------------------

/** `content` 写成的几个节点：HTML、JSON、JSON 的数组。 */
export function contentFragment(schema: Schema, content: any): Fragment {
  if (typeof content === 'string') return insertFragment(schema, content)
  if (Array.isArray(content)) return splitFragment(Fragment.fromJSON(schema, content))
  const node = schema.nodeFromJSON(content)
  return splitFragment(node.type === schema.topNodeType ? node.content : Fragment.from(node))
}
/** 从隔离的块里出来以后能放的位置；不在里面是 null。 */
function escapePoint(doc: Node, pos: number, type: NodeType): number | null {
  const $pos = doc.resolve(pos)
  let wall = 0
  let d = $pos.depth
  for (; !$pos.node(d).canReplaceWith($pos.index(d), $pos.index(d), type); d--) {
    if (d === 0) return null
    if ($pos.node(d).type.spec.isolating) wall = d
  }
  return wall ? insertPoint(doc, $pos.after(wall), type) : null
}
/** 选到刚插进去的内容后面。 */
function selectEnd(tr: Transaction) {
  const last = tr.steps.length - 1
  if (last < 0 || !(tr.steps[last] instanceof ReplaceStep || tr.steps[last] instanceof ReplaceAroundStep)) return
  let end = 0
  tr.mapping.maps[last].forEach((_f, _t, _n, to) => void (end ||= to))
  tr.setSelection(Selection.near(tr.doc.resolve(end), -1))
}
export function insertInto(tr: Transaction, from: number, to: number, content: Fragment, raw?: string | null, select = true): boolean {
  if (from > to || to > tr.doc.content.size) return false
  const nodes = content.content
  for (const node of nodes) node.check()
  const blocks = nodes.length > 0 && nodes.every((n) => n.isBlock)
  if (from === to && blocks) {
    const out = escapePoint(tr.doc, from, nodes[0].type)
    const { parent } = tr.doc.resolve(from)
    if (out !== null) from = to = out
    else if (parent.isTextblock && !parent.type.spec.code && !parent.childCount) {
      from--
      to++
    }
  }
  if (nodes.every((n) => n.isText && !n.marks.length)) tr.insertText(raw ?? nodes.map((n) => n.text).join(''), from, to)
  else {
    const $from = tr.doc.resolve(from)
    if (blocks && !$from.parentOffset && $from.parent.isTextblock && $from.parent.content.size) from = Math.max(0, from - 1)
    tr.replaceWith(from, to, content)
  }
  if (select) selectEnd(tr)
  return true
}
export const insertAt = (from: number, to: number, content: Fragment, raw?: string | null, select = true) => edit((tr) => from <= to && insertInto(tr, from, to, content, raw, select))
export const insertHere = (content: Fragment, raw?: string | null): Command => (state, dispatch) => insertAt(state.selection.from, state.selection.to, content, raw)(state, dispatch)

export const setHorizontalRule = (type: NodeType): Command => (state, dispatch) => {
  const { selection } = state
  const { $from } = selection
  let fits = false
  for (let d = $from.depth; d >= 0 && !fits; d--) fits = $from.node(d).canReplaceWith($from.index(d), $from.index(d), type)
  return fits && edit((tr) => {
    const at = selection instanceof NodeSelection ? selection.to : selection.from
    if (!insertInto(tr, at, selection.to, Fragment.from(type.create()))) return false
    const { $to } = tr.selection
    const next = $to.nodeAfter
    if (next) tr.setSelection(next.isTextblock ? TextSelection.create(tr.doc, $to.pos + 1) : next.isBlock ? NodeSelection.create(tr.doc, $to.pos) : TextSelection.create(tr.doc, $to.pos))
    else {
      const block = $to.parent.type.contentMatch.defaultType?.createAndFill()
      if (block) {
        const end = $to.end()
        tr.insert(end, block).setSelection(TextSelection.create(tr.doc, end + 1))
      }
    }
    tr.scrollIntoView()
  })(state, dispatch)
}

const clampTo = (doc: Node, pos: number) => {
  const min = Selection.atStart(doc).from
  return Math.min(Math.max(pos, min), Math.max(min, Selection.atEnd(doc).to))
}
export function focusSelection(doc: Node, position: any): Selection | null {
  if (position === 'start' || position === true) return Selection.atStart(doc)
  if (position === 'end') return Selection.atEnd(doc)
  if (position === 'all') return TextSelection.create(doc, clampTo(doc, 0), clampTo(doc, doc.content.size))
  if (typeof position === 'number') return TextSelection.create(doc, clampTo(doc, Math.max(0, Math.trunc(position))))
  if (position == null || position === false) return null
  throw new Error(`focus: unknown position ${JSON.stringify(position)}`)
}
const focus = (position: any) => edit((tr, state) => {
  const selection = focusSelection(state.doc, position)
  if (selection && !selection.eq(state.selection)) tr.setSelection(selection)
  tr.setMeta('focus', true).scrollIntoView()
})

// 列表 ----------------------------------------------------------------------

const isList = (node: Node, item: NodeType) => (node.type.spec.group || '').split(' ').includes('list') || (!node.isTextblock && node.childCount > 0 && node.children.every((c) => c.type === item))
const listKind = (node: Node) => (node.attrs.type == null || node.attrs.type === '1' ? null : node.attrs.type)
const alike = (a: Node | null, b: Node | null) => !!a && !!b && a.type === b.type && same(listKind(a), listKind(b))

const joinLists = (type: NodeType) => edit((tr, state) => {
  const list = parentOf(state.selection.$from, (n) => n.type === type)
  if (!list) return
  for (const at of [list.pos + list.node.nodeSize, list.pos]) {
    const $at = tr.doc.resolve(at)
    if (alike($at.nodeBefore, $at.nodeAfter) && canJoin(tr.doc, at)) tr.join(at)
  }
})

/** 列表连同里面的都换成另一种条目；装不下是 null。 */
function convertList(list: Node, type: NodeType, item: NodeType, attrs?: AnyAttrs): Node | null {
  const from = list.firstChild?.type
  if (!from) return null
  const items: Node[] = []
  for (const old of list.children) {
    const inside: Node[] = []
    for (const child of old.children) {
      const made = isList(child, from) ? convertList(child, type, item) : child
      if (!made) return null
      inside.push(made)
    }
    if (!item.validContent(Fragment.from(inside))) return null
    items.push(item.create(null, inside))
  }
  return type.validContent(Fragment.from(items)) ? type.create(attrs, items) : null
}

/** 每一段文字从哪里到哪里。 */
const textblocks = (doc: Node) => {
  const out: [number, number][] = []
  doc.descendants((node, pos) => (node.isTextblock ? (out.push([pos + 1, pos + 1 + node.content.size]), false) : true))
  return out
}
function adjacentLists(node: Node, start: number, item: NodeType): number | null {
  let at = start
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i)
    if (i > 0 && alike(node.child(i - 1), child) && isList(child, item)) return at
    const inside = child.isTextblock || child.isLeaf ? null : adjacentLists(child, at + 1, item)
    if (inside !== null) return inside
    at += child.nodeSize
  }
  return null
}
/** 选中的每一段都从所有的列表里出来，剩下挨着的列表接起来。 */
const liftOutOfLists = (item: NodeType): Command => (state, dispatch) => {
  if (!liftListItem(item)(state)) return false
  if (!dispatch) return true
  const { selection } = state
  const { from, to, anchor, head } = selection
  const before = textblocks(state.doc)
  // 选区碰到的那几段。整个选中的条目从第一段前面开始，到最后一段后面。
  const first = before.filter(([, end]) => end < from).length
  const last = before.filter(([start]) => start <= to).length - 1
  const place = (pos: number): [number, number] => {
    const i = Math.min(Math.max(before.filter(([start]) => start <= pos).length - 1, first), last)
    const [start, end] = before[i]
    return [i, Math.min(Math.max(pos, start), end) - start]
  }
  const tr = state.tr
  const liftOnce = (at: Selection) => {
    const here = Object.create(after(state, tr), { selection: { value: at } })
    let made: Transaction | null = null
    if (!liftListItem(item)(here, (t) => (made = t)) || !made) return false
    for (const step of (made as Transaction).steps) tr.step(step)
    return true
  }
  // 选中的分隔线、图片没有文字，照着它自己走。
  if (first > last) for (let n = 0; n < 64 && liftOnce(selection.map(tr.doc, tr.mapping)); n++);
  for (let i = first; i <= last; i++) {
    for (let n = 0; n < 64; n++) {
      const start = textblocks(tr.doc)[i]?.[0]
      if (start === undefined || !parentOf(tr.doc.resolve(start), (node) => node.type === item) || !liftOnce(TextSelection.create(tr.doc, start))) break
    }
  }
  for (let at = adjacentLists(tr.doc, 0, item); at !== null && canJoin(tr.doc, at); at = adjacentLists(tr.doc, 0, item)) tr.join(at)
  if (first <= last) {
    const now = textblocks(tr.doc)
    const back = ([i, offset]: [number, number]) => Math.min((now[i]?.[0] ?? 0) + offset, tr.doc.content.size)
    tr.setSelection(TextSelection.create(tr.doc, back(place(anchor)), back(place(head))))
  }
  dispatch(tr)
  return true
}
const posOf = (root: Node, target: Node): number | null => {
  let found: number | null = null
  root.descendants((node, pos) => (node === target && (found = pos), found === null))
  return found
}
export const toggleList = (type: NodeType, item: NodeType, keepMarks = false, attrs: AnyAttrs = {}): Command => (state, dispatch, view) => {
  const { selection, doc } = state
  const { $from, $to } = selection
  const range = $from.blockRange($to)
  if (!range) return false
  let list: Found | null = null
  for (let d = range.depth; d > 0 && !list; d--) if (isList($from.node(d), item)) list = { pos: $from.before(d), start: $from.start(d), depth: d, node: $from.node(d) }
  const all = selection.from === 0 && selection.to === doc.content.size
  const whole = all && doc.childCount === 1 && isList(doc.child(0), item) ? doc.child(0) : null
  const inside = list && range.depth >= 1 && range.depth <= list.depth + 1
  const current = list ? { pos: list.pos, node: list.node } : whole && { pos: 0, node: whole }
  if ((inside || whole) && current) {
    const { pos, node } = current
    if (node.type === type) {
      const out = liftOutOfLists(item)
      if (!whole) return out(state, dispatch)
      return chain([edit((tr) => void tr.setSelection(TextSelection.between(tr.doc.resolve(1), tr.doc.resolve(whole.nodeSize - 1)))), out])(state, dispatch)
    }
    if (type.validContent(node.content)) {
      // 里外几层一起换。
      let [rootPos, root] = [pos, node]
      if (list) {
        let d = list.depth
        while (d >= 3 && !isList($from.node(d - 1), item) && isList($from.node(d - 2), item)) d -= 2
        rootPos = $from.before(d)
        root = $from.node(d)
      }
      const targets = root.type === type ? [] : [rootPos]
      root.descendants((n, p) => void (isList(n, item) && n.type !== type && type.validContent(n.content) && targets.push(rootPos + 1 + p)))
      return chain([edit((tr) => targets.forEach((p) => tr.setNodeMarkup(p, type))), joinLists(type)])(state, dispatch)
    }
    if (node.firstChild && node.firstChild.type !== item) {
      const made = convertList(node, type, item, attrs)
      return !!made && chain([edit((tr) => {
        const { $anchor, $head } = selection
        tr.replaceWith(pos, pos + node.nodeSize, made)
        const [a, h] = [posOf(node, $anchor.parent), posOf(node, $head.parent)]
        if ($anchor.parent.inlineContent && $head.parent.inlineContent && a !== null && h !== null) {
          const at = (p: number, offset: number) => Math.min(pos + p + 2 + offset, tr.doc.content.size)
          tr.setSelection(TextSelection.create(tr.doc, at(a, $anchor.parentOffset), at(h, $head.parentOffset)))
        }
      }), joinLists(type)])(state, dispatch)
    }
  }
  const wrap = wrapInList(type, attrs)
  const steps: Command[] = wrap(state) ? [wrap, joinLists(type)] : [clearNodes, wrap, joinLists(type)]
  const marks = keepMarks && marksToKeep(state)
  if (marks) steps.push(edit((tr) => void tr.ensureMarks(splitMarks(marks))))
  return chain(steps)(state, dispatch, view)
}

// 按名字取命令 --------------------------------------------------------------

export type Factory = (args: any, schema: Schema) => Command
export type Registry = Map<string, Factory>

/** 读命令的参数，写错了说清楚是哪一个。 */
export class Args {
  readonly name: string
  readonly value: any
  readonly schema: Schema
  constructor(name: string, value: any, schema: Schema) {
    this.name = name
    this.value = value
    this.schema = schema
  }
  get(key: string): any {
    const v = this.value?.[key]
    return v === null ? undefined : v
  }
  string(key: string): string {
    const v = this.get(key)
    if (typeof v !== 'string') throw new TypeError(`${this.name} needs a string \`${key}\``)
    return v
  }
  maybePos(key: string): number | undefined {
    const v = this.get(key)
    if (v !== undefined && !(Number.isInteger(v) && v >= 0)) throw new TypeError(`${this.name}: \`${key}\` is a position, got ${JSON.stringify(v)}`)
    return v
  }
  pos(key: string): number {
    const v = this.maybePos(key)
    if (v === undefined) throw new TypeError(`${this.name} needs a position \`${key}\``)
    return v
  }
  attrs(key = 'attrs'): AnyAttrs {
    const v = this.get(key)
    if (v !== undefined && (typeof v !== 'object' || Array.isArray(v))) throw new TypeError(`${this.name}: \`${key}\` is an object, got ${JSON.stringify(v)}`)
    return v || {}
  }
  node = (key = 'name') => nodeType(this.schema, this.string(key))
  mark = (key = 'name') => markType(this.schema, this.string(key))
  type(): NodeType | MarkType {
    const name = this.string('name')
    const type = this.schema.nodes[name] || this.schema.marks[name]
    if (!type) throw new TypeError(`the schema has no node or mark type \`${name}\``)
    return type
  }
  range(key: string): [number, number] {
    const v = this.get(key)
    if (v === undefined) throw new TypeError(`${this.name} needs \`${key}\``)
    if (typeof v !== 'object') return [this.pos(key), v]
    const inner = new Args(this.name, v, this.schema)
    const from = inner.pos('from')
    return [from, inner.maybePos('to') ?? from]
  }
}
export function nodeType(schema: Schema, name: string): NodeType {
  if (!schema.nodes[name]) throw new TypeError(`the schema has no node type \`${name}\``)
  return schema.nodes[name]
}
export function markType(schema: Schema, name: string): MarkType {
  if (!schema.marks[name]) throw new TypeError(`the schema has no mark type \`${name}\``)
  return schema.marks[name]
}

const PLAIN: Record<string, Command> = {
  selectAll, deleteSelection, splitBlock, splitBlockKeepMarks, joinBackward, joinForward, joinTextblockBackward, joinTextblockForward, joinUp, joinDown,
  newlineInCode, exitCode, createParagraphNear, liftEmptyBlock, selectParentNode, selectNodeBackward, selectNodeForward, selectTextblockStart, selectTextblockEnd,
  undo, redo, joinItemBackward: joinItem(-1), joinItemForward, clearNodes, unsetAllMarks, deleteCurrentNode,
  scrollIntoView: edit((tr) => void tr.scrollIntoView()),
}
const WITH: Record<string, (a: Args) => Command> = {
  lift: (a) => (a.get('name') === undefined ? lift : liftNode(a.node(), a.attrs())),
  wrapIn: (a) => wrapIn(a.node(), a.get('attrs') && a.attrs()),
  setBlockType: (a) => setBlockType(a.node(), a.get('attrs') && a.attrs()),
  wrapInList: (a) => wrapInList(a.node(), a.get('attrs') && a.attrs()),
  liftListItem: (a) => liftListItem(a.node()),
  sinkListItem: (a) => sinkListItem(a.node()),
  splitListItem: (a) => splitListItem(a.node(), a.get('attrs') && a.attrs()),
  setNode: (a) => setNode(a.node(), a.attrs()),
  toggleNode: (a) => toggleNode(a.node(), a.node('toggleName'), a.attrs()),
  toggleWrap: (a) => toggleWrap(a.node(), a.attrs()),
  toggleList: (a) => toggleList(a.node('listName'), a.node('itemName'), a.get('keepMarks') === true, a.attrs()),
  setMark: (a) => setMark(a.mark(), a.attrs()),
  unsetMark: (a) => unsetMark(a.mark(), a.get('extendEmptyMarkRange') === true),
  toggleMark: (a) => toggleMark(a.mark(), a.attrs(), a.get('extendEmptyMarkRange') === true),
  extendMarkRange: (a) => extendMarkRange(a.mark(), a.get('attrs') && a.attrs()),
  updateAttributes: (a) => updateAttributes(a.type(), a.attrs()),
  resetAttributes(a) {
    const names = a.get('attrs')
    if (typeof names !== 'string' && !Array.isArray(names)) throw new TypeError('resetAttributes needs `attrs`: a name or names')
    return resetAttributes(a.type(), [names].flat())
  },
  deleteNode: (a) => deleteNode(a.node()),
  deleteRange(a) {
    const [from, to] = [a.pos('from'), a.pos('to')]
    return edit((tr) => (from <= to ? void tr.delete(from, to) : false))
  },
  insertContentAt(a) {
    const content = a.get('content') ?? null
    return insertAt(...a.range('position'), contentFragment(a.schema, content), typeof content === 'string' ? content : null, a.get('options')?.updateSelection !== false)
  },
  cut(a) {
    const [from, to] = a.range('range')
    const target = a.pos('targetPos')
    return edit((tr, state) => {
      if (from > to) return false
      const { content } = state.doc.slice(from, to)
      tr.deleteRange(from, to)
      const at = tr.mapping.map(target)
      tr.insert(at, content)
      tr.setSelection(TextSelection.create(tr.doc, Math.min(Math.max(at - 1, 0), tr.doc.content.size)))
    })
  },
  setMeta(a) {
    const key = a.string('key')
    return edit((tr) => void tr.setMeta(key, a.get('value') ?? null))
  },
  setTextSelection(a) {
    const [from, to] = a.range('position')
    return edit((tr, { doc }) => void tr.setSelection(TextSelection.create(doc, clampTo(doc, from), clampTo(doc, to))))
  },
  setNodeSelection(a) {
    const pos = a.pos('position')
    return edit((tr, { doc }) => (doc.resolve(Math.min(pos, doc.content.size)).nodeAfter ? void tr.setSelection(NodeSelection.create(doc, pos)) : false))
  },
  focus(a) {
    focusSelection(a.schema.topNodeType.createAndFill()!, a.get('position'))
    return focus(a.get('position'))
  },
}

/** 自带的命令；各个功能再加自己的。 */
export const builtin: Registry = new Map()
export const register = (commands: Record<string, (a: Args) => Command>) => {
  for (const name in commands) builtin.set(name, (args, schema) => commands[name](new Args(name, args, schema)))
}
export function make(registry: Registry, name: string, args: any, schema: Schema): Command {
  const factory = registry.get(name)
  if (!factory) throw new TypeError(`no command named \`${name}\``)
  return factory(args, schema)
}
for (const name in PLAIN) builtin.set(name, () => PLAIN[name])
register(WITH)
register({
  chain(a) {
    const list = a.get('commands')
    if (!Array.isArray(list)) throw new TypeError('chain needs `commands`')
    return chain(list.map((c) => make(builtin, new Args('chain', c, a.schema).string('name'), c.args, a.schema)))
  },
})
export { chainCommands as first, wrapIn }
