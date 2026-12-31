// 按键做什么。微信里能收到的是回车、退格和换行，别的键照官方的写法留着。

import { chainCommands, createParagraphNear, deleteSelection, exitCode, joinBackward, joinForward, joinTextblockBackward, joinTextblockForward, lift, liftEmptyBlock, newlineInCode, selectAll, selectNodeBackward, selectNodeForward } from 'prosemirror-commands'
import { history } from 'prosemirror-history'
import { keydownHandler } from 'prosemirror-keymap'
import type { NodeType } from 'prosemirror-model'
import { Plugin, PluginKey, Selection, TextSelection, type Command, type EditorState } from 'prosemirror-state'
import { chain, clearNodes, deleteCurrentNode, edit, insertDefaultBlock, isNodeEmpty, joinItemForward, nodeActive, parentOf, splitBlock, splitBlockKeepMarks, toggleNode, type Dispatch } from './commands.ts'
import { liftListItem } from './lists.ts'
import { undoInputRule } from './rules.ts'

export type Keys = Record<string, Command>
export const keymap = (keys: Keys) => new Plugin({ props: { handleKeyDown: keydownHandler(keys) } })
/** 几组按键并成一组，同一个键按顺序试。 */
export function mergeKeys(groups: Keys[]): Keys {
  const out: Record<string, Command[]> = {}
  for (const keys of groups) for (const key in keys) (out[key] ||= []).push(keys[key])
  return Object.fromEntries(Object.entries(out).map(([key, commands]) => [key, commands.length > 1 ? chainCommands(...commands) : commands[0]]))
}
/** `prosemirror-history` 攒到比 `depth` 多 20 次才丢旧的。`depth` 很小时它只改了数目，旧的步骤还留着，0 又被它当成 100。 */
export function historyPlugin(options: { depth?: number | null; newGroupDelay?: number | null } = {}) {
  const depth = options.depth ?? 100
  const plugin = history({ depth: depth || 1, newGroupDelay: options.newGroupDelay ?? 500 })
  const state = plugin.spec.state!
  const { apply } = state
  state.apply = function (tr, old, before, now) {
    const next = apply.call(this, tr, old, before, now)
    const { done } = next
    if (!depth && done.eventCount > 20) next.done = done.constructor.empty
    else if (done.eventCount < old.done.eventCount) {
      const starts: number[] = []
      done.items.forEach((item: any, i: number) => void (item.selection && starts.push(i)))
      if (starts.length > done.eventCount) next.done = new done.constructor(done.items.slice(done.eventCount ? starts[starts.length - done.eventCount] : done.items.length), done.eventCount)
    }
    return next
  }
  return plugin
}

/** 文档开头空着的标题、列表，退格先变回普通的一段。 */
const clearFirstTextblock: Command = (state, dispatch) => {
  const { empty, $anchor } = state.selection
  if (!empty || !$anchor.parent.isTextblock || $anchor.parent.textContent || !$anchor.depth) return false
  const $outer = $anchor.pos > 0 ? state.doc.resolve($anchor.pos - 1) : $anchor
  const alone = $outer.parent.type.spec.isolating && $outer.parent.childCount === 1
  if (alone ? $anchor.parentOffset !== 0 : Selection.atStart(state.doc).from !== $anchor.pos) return false
  return $anchor.node(-1).contentMatchAt($anchor.index(-1)).defaultType !== $anchor.parent.type && clearNodes(state, dispatch)
}
const both = (keys: string[], command: Command): Keys => Object.fromEntries(keys.map((key) => [key, command]))
export const coreKeys: Keys = {
  Enter: chainCommands(newlineInCode, createParagraphNear, liftEmptyBlock, splitBlockKeepMarks),
  'Mod-Enter': exitCode,
  ...both(['Backspace', 'Mod-Backspace', 'Shift-Backspace'], chainCommands(undoInputRule, clearFirstTextblock, deleteSelection, joinBackward, selectNodeBackward)),
  ...both(['Delete', 'Mod-Delete'], chainCommands(deleteSelection, deleteCurrentNode, joinForward, selectNodeForward)),
  'Mod-a': selectAll,
}
/** ProseMirror 自己的那一组。 */
export const baseKeys: Keys = {
  Enter: chainCommands(newlineInCode, createParagraphNear, liftEmptyBlock, splitBlock),
  'Mod-Enter': exitCode,
  ...both(['Backspace', 'Mod-Backspace', 'Shift-Backspace'], chainCommands(deleteSelection, joinBackward, selectNodeBackward)),
  ...both(['Delete', 'Mod-Delete'], chainCommands(deleteSelection, joinForward, selectNodeForward)),
  'Mod-a': selectAll,
}

/** 全选以后删空了，剩下的那一块变回普通的一段。 */
export const clearDocument = () => new Plugin({
  key: new PluginKey('clearDocument'),
  appendTransaction(trs, old, state) {
    if (!trs.some((tr) => tr.docChanged) || trs.some((tr) => tr.getMeta('composition') !== undefined || tr.getMeta('preventClearDocument') !== undefined) || old.doc.eq(state.doc)) return null
    const { from, to, empty } = old.selection
    if (empty || from !== Selection.atStart(old.doc).from || to !== Selection.atEnd(old.doc).to || !isNodeEmpty(state.doc)) return null
    let made: any = null
    clearNodes(state, (tr) => (made = tr))
    return made?.steps.length ? made : null
  },
})
/** 文档末尾总留着一段能写字的。 */
export function trailingNode(options: { node?: string | null; notAfter?: string[] | null } = {}): Plugin {
  const typeOf = ({ schema }: EditorState) => (options.node ? schema.nodes[options.node] : schema.topNodeType.contentMatch.defaultType || schema.nodes.paragraph)
  return new Plugin({
    key: new PluginKey('trailingNode'),
    appendTransaction(trs, _, state) {
      const type = typeOf(state)
      const last = state.doc.lastChild?.type
      if (trs.some((tr) => tr.getMeta('skipTrailingNode') !== undefined) || !type || last === type || (last && options.notAfter?.includes(last.name))) return null
      const node = type.createAndFill()
      return node ? state.tr.insert(state.doc.content.size, node) : null
    },
  })
}

// 代码块 --------------------------------------------------------------------

export interface CodeBlockOptions { exitOnTripleEnter?: boolean; exitOnArrowDown?: boolean; exitOnArrowUp?: boolean; enableTabIndentation?: boolean; tabSize?: number }
export function codeBlockKeys(type: NodeType, paragraph: NodeType | undefined, o: CodeBlockOptions): Keys {
  const size = o.tabSize ?? 4
  const inside = (state: EditorState) => (state.selection.empty && state.selection.$from.parent.type === type ? state.selection.$from : null)
  const lines = (state: EditorState) => {
    const { $from, from, to, empty } = state.selection
    return empty ? { start: $from.start(), text: $from.parent.textContent } : { start: from, text: state.doc.textBetween(from, to, '\n', '\n') }
  }
  const keys: Keys = {
    Backspace(state, dispatch) {
      const $at = inside(state)
      return !!$at && ($at.pos === 1 || !$at.parent.textContent) && clearNodes(state, dispatch)
    },
  }
  if (paragraph) keys['Mod-Alt-c'] = toggleNode(type, paragraph)
  if (o.enableTabIndentation) {
    const pad = ' '.repeat(size)
    keys.Tab = (state, dispatch) => state.selection.$from.parent.type === type && edit((tr) => {
      const { from, to, empty } = state.selection
      if (empty) tr.insertText(pad)
      else tr.replaceWith(from, to, state.schema.text(lines(state).text.split('\n').map((l) => pad + l).join('\n')))
    })(state, dispatch)
    keys['Shift-Tab'] = (state, dispatch) => state.selection.$from.parent.type === type && edit((tr) => {
      const { from, to, empty } = state.selection
      const { start, text } = lines(state)
      const cut = (line: string) => Math.min(/^ */.exec(line)![0].length, size)
      if (!empty) return void tr.replaceWith(from, to, state.schema.text(text.split('\n').map((l) => l.slice(cut(l))).join('\n')))
      const at = start + text.lastIndexOf('\n', from - start - 1) + 1
      const n = cut(text.slice(at - start))
      if (n) tr.delete(at, at + n)
      if (n && from - at <= n) tr.setSelection(TextSelection.create(tr.doc, at))
    })(state, dispatch)
  }
  if (o.exitOnTripleEnter !== false) keys.Enter = (state, dispatch) => {
    const $at = inside(state)
    if (!$at || $at.parentOffset !== $at.parent.content.size || !$at.parent.textContent.endsWith('\n\n')) return false
    return chain([edit((tr) => void tr.delete($at.pos - 2, $at.pos)), exitCode], false)(state, dispatch)
  }
  if (o.exitOnArrowUp !== false) keys.ArrowUp = (state, dispatch) => {
    const $at = inside(state)
    return !!$at && !$at.parentOffset && $at.before() === 0 && insertDefaultBlock(state, 0, dispatch)
  }
  if (o.exitOnArrowDown !== false) keys.ArrowDown = (state, dispatch) => {
    const $at = inside(state)
    if (!$at || $at.parentOffset !== $at.parent.content.size) return false
    if (!state.doc.nodeAt($at.after())) return exitCode(state, dispatch)
    dispatch?.(state.tr.setSelection(Selection.near(state.doc.resolve($at.after()))))
    return true
  }
  return keys
}

// 列表 ----------------------------------------------------------------------

const LISTS: [string, string[]][] = [['listItem', ['bulletList', 'orderedList']], ['taskItem', ['taskList']]]
const atStart = ({ selection: { $from, empty } }: EditorState) => empty && !$from.parentOffset
const inItem = (state: EditorState, item: NodeType) => parentOf(state.selection.$from, (n) => n.type === item)

function backspace(state: EditorState, dispatch: Dispatch, item: NodeType, lists: string[]): boolean {
  if (undoInputRule(state, dispatch)) return true
  const { empty, anchor, $anchor, $from } = state.selection
  if (!empty) return false
  if (!nodeActive(state, item) && anchor >= 2 && lists.includes(state.doc.resolve(anchor - 2).parent.type.name)) {
    // 列表后面的一段并进最后一条里。
    if (!$anchor.depth || !$anchor.before()) return false
    const $list = state.doc.resolve($anchor.before() - 1)
    let last = -1
    $list.parent.descendants((node, pos) => void (node.type === item && (last = pos)))
    if (last < 0) return false
    const target = state.doc.resolve($list.start() + last + 1).end()
    return chain([edit((tr) => {
      tr.delete($anchor.before(), $anchor.after()).insert(target, $anchor.parent)
      tr.setSelection(TextSelection.create(tr.doc, target + 1))
    }), (s, d) => (joinTextblockBackward(s, d), true)], false)(state, dispatch)
  }
  if (!nodeActive(state, item) || !atStart(state) || !$from.depth || $from.node(-1).type !== item || $from.index(-1)) return false
  return liftListItem(item)(state, dispatch)
}
/** 条目里还套着有几层的列表时，删除键先把里面的条目提出来。 */
function hoist(state: EditorState, dispatch: Dispatch, item: NodeType, lists: string[]): boolean {
  const { $from, empty } = state.selection
  const found = empty && $from.parent.isTextblock && $from.parentOffset === $from.parent.content.size ? inItem(state, item) : null
  const next = found && $from.index(found.depth) + 1 < found.node.childCount ? found.node.child($from.index(found.depth) + 1) : null
  if (!found || !next || !lists.includes(next.type.name) || !next.children.some((c) => c.type === item && c.childCount > 1)) return false
  const at = $from.after()
  if (state.doc.nodeAt(at) !== next) return false
  return edit((tr) => {
    tr.delete(at, at + next.nodeSize)
    tr.insert(tr.mapping.map($from.after(found.depth)), next.children as any)
    tr.setSelection(state.selection.map(tr.doc, tr.mapping))
  })(state, dispatch)
}
function remove(state: EditorState, dispatch: Dispatch, item: NodeType): boolean {
  const all = Object.values(state.schema.nodes).filter((t) => (t.spec.group || '').split(' ').includes('list')).map((t) => t.name)
  if (hoist(state, dispatch, item, all)) return true
  const { selection: { $from, from, empty } } = state
  const found = inItem(state, item)
  if (!found || !empty || state.selection.anchor + 1 !== state.doc.resolve(found.pos + 1).end()) return false
  const pos = from - ($from.depth - found.depth) + 4
  const $next = pos <= state.doc.content.size ? state.doc.resolve(pos) : null
  const next = $next && parentOf($next, (n) => n.type === item)?.depth
  if (next && next > found.depth) {
    return chain([edit((tr) => void tr.setSelection(Selection.near(tr.doc.resolve(from + 4)))), (s, d) => nodeActive(s, item) && lift(s, d), joinBackward], false)(state, dispatch)
  }
  return (next && next < found.depth ? joinTextblockForward : joinItemForward)(state, dispatch)
}
/** 紧跟在列表后面的一段，按 Tab 成为最后一条里的一段。 */
function tab(state: EditorState, dispatch: Dispatch, item: NodeType, lists: string[]): boolean {
  const { $from } = state.selection
  if (!atStart(state) || !$from.parent.isTextblock || !$from.depth || nodeActive(state, item) || !$from.index(-1)) return false
  const list = $from.node(-1).child($from.index(-1) - 1)
  const last = list.lastChild
  if (!lists.includes(list.type.name) || last?.type !== item || !last.canReplaceWith(last.childCount, last.childCount, $from.parent.type)) return false
  return edit((tr) => {
    const at = $from.before() - 2
    tr.delete($from.before(), $from.after()).insert(at, $from.parent)
    tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView()
  })(state, dispatch)
}
const eachList = (run: (state: EditorState, dispatch: Dispatch, item: NodeType, lists: string[]) => boolean): Command => (state, dispatch) => LISTS.some(([name, lists]) => !!state.schema.nodes[name] && run(state, dispatch, state.schema.nodes[name], lists))
export const listKeys: Keys = {
  ...both(['Delete', 'Mod-Delete'], eachList((state, dispatch, item, lists) => hoist(state, dispatch, item, lists) || remove(state, dispatch, item))),
  ...both(['Backspace', 'Mod-Backspace'], eachList(backspace)),
  Tab: eachList(tab),
}

/** 空的折叠块，退格整个删掉。 */
export const detailsKeys: Keys = {
  Backspace(state, dispatch) {
    const { $cursor } = state.selection as TextSelection
    if (!$cursor || $cursor.parentOffset) return false
    let depth = $cursor.depth
    while (depth > 0 && $cursor.node(depth).type.name !== 'details') depth--
    if (!depth) return false
    for (let d = depth + 1; d < $cursor.depth; d++) if (!/^details(Summary|Content)$/.test($cursor.node(d).type.name)) return false
    let blank = true
    $cursor.node(depth).descendants((node) => void (blank &&= node.isText ? !node.text : !node.isLeaf || node.isTextblock))
    if (!blank) return false
    const index = $cursor.index(depth - 1)
    let before = index ? $cursor.node(depth - 1).child(index - 1) : null
    while (before && !before.isTextblock) before = before.lastChild
    return edit((tr) => {
      const from = $cursor.before(depth)
      tr.delete(from, $cursor.after(depth))
      const at = tr.mapping.map(from, -1)
      const inside = tr.doc.resolve(Math.min(at + 1, tr.doc.content.size)).parent
      // 删掉折叠块后自动补出来的空段落也去掉，光标回到前面那一块的末尾。
      if (before && inside.isTextblock && !inside.content.size && tr.doc.childCount > 1) {
        tr.delete(at, at + inside.nodeSize)
        const back = Selection.findFrom(tr.doc.resolve(at), -1)
        if (back) tr.setSelection(back)
      } else tr.setSelection(before ? Selection.near(tr.doc.resolve(at), -1) : Selection.near(tr.doc.resolve(at)))
      tr.scrollIntoView()
    })(state, dispatch)
  },
}
