// 输入规则和粘贴规则：打出 `# `、`**粗**` 这样的写法就换成对应的格式。

import { closeHistory } from 'prosemirror-history'
import { Fragment, Slice, type Attrs, type Mark, type MarkType, type Node, type NodeType, type ResolvedPos, type Schema } from 'prosemirror-model'
import { wrapInList } from 'prosemirror-schema-list'
import { Plugin, PluginKey, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { canJoin, findWrapping, type Step } from 'prosemirror-transform'
import { builtin, onto } from './commands.ts'
import { docFromMarkdown, fragmentToMarkdown } from './markdown.ts'

/** 编辑器给插件看的样子，和 ProseMirror 的 `EditorView` 对得上的那一小部分。 */
export interface View { state: EditorState; dispatch(tr: Transaction): void; editable: boolean; direct: boolean }

export interface Match {
  text: string
  groups: (string | undefined)[]
  /** 各个分组从匹配到的开头数起在哪里。 */
  offsets: number[]
  /** 匹配到的字里，文档里已经有的那些。 */
  prefix?: number
}
export interface Rule { find(text: string): Match | null; apply(state: EditorState, match: Match, from: number, to: number): Transaction | null; undoable?: boolean }

// 老系统的 JSCore 没有 `d` 标志，用分组的字去找。
const INDICES = (() => {
  try {
    return new RegExp('', 'd') && 'd'
  } catch {
    return ''
  }
})()
/** 官方用的是 Rust 的正则，写在开头的标志换成 JS 的。 */
export function patternOf(source: string, flags = ''): RegExp {
  const inline = /^\(\?([a-z]+)\)/.exec(source)
  const body = inline ? source.slice(inline[0].length) : source
  const all = [...new Set([...flags, ...INDICES, ...(inline ? [...inline[1]].filter((c) => 'ims'.includes(c)) : [])])].join('')
  try {
    return new RegExp(body, `${all}u`)
  } catch {
    try {
      return new RegExp(body, all)
    } catch (error) {
      throw new TypeError(`input rule \`${source}\`: ${(error as Error).message}`)
    }
  }
}
export function matchOf(m: RegExpExecArray): Match {
  const at = (m as any).indices as ([number, number] | undefined)[] | undefined
  return { text: m[0], groups: m.slice(1), offsets: m.slice(1).map((g, i) => (g === undefined ? 0 : at ? at[i + 1]![0] - m.index : m[0].lastIndexOf(g))) }
}
const finder = (source: string, accept: (match: Match) => boolean = () => true) => {
  const pattern = patternOf(source)
  return (text: string) => {
    const m = pattern.exec(text)
    const match = m && matchOf(m)
    return match && accept(match) ? match : null
  }
}

type GetAttrs = ((match: Match) => Attrs | null) | null
export const textRule = (source: string, replacement: string): Rule => ({
  find: finder(source),
  apply(state, { text, groups: [group], offsets: [offset] }, from, to) {
    let insert = replacement
    if (group !== undefined) {
      insert += text.slice(offset + group.length)
      from += offset
      if (from > to) {
        insert = text.slice(offset - (from - to), offset) + insert
        from = to
      }
    }
    return state.tr.insertText(insert, from, to)
  },
})
export const wrappingRule = (source: string, type: NodeType, attrs: GetAttrs = null, join: (match: Match, before: Node) => boolean = () => true): Rule => ({
  find: finder(source),
  apply(state, match, from, to) {
    const tr = state.tr.delete(from, to)
    const range = tr.doc.resolve(from).blockRange()
    const wrapping = range && findWrapping(range, type, attrs?.(match))
    if (!wrapping) return null
    tr.wrap(range, wrapping)
    const before = tr.doc.resolve(from - 1).nodeBefore
    if (before?.type === type && canJoin(tr.doc, from - 1) && join(match, before)) tr.join(from - 1)
    return tr
  },
})
export const textblockRule = (source: string, type: NodeType, attrs: GetAttrs = null): Rule => ({
  find: finder(source),
  apply(state, match, from, to) {
    const $from = state.doc.resolve(from)
    if (!$from.depth || !$from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), type)) return null
    return state.tr.delete(from, to).setBlockType(from, from, type, attrs?.(match))
  },
})
export const markRule = (source: string, type: MarkType, attrs: GetAttrs = null, accept?: (match: Match) => boolean): Rule => ({
  find: finder(source, accept),
  apply(state, match, from, to) {
    const tr = state.tr
    return markMatch(tr, state.doc, match, from, to, type.create(attrs?.(match))) ? tr.removeStoredMark(type) : null
  },
})
/** 去掉两头的符号，中间加上标记。还没有进文档的字补进去。 */
function markMatch(tr: Transaction, doc: Node, match: Match, from: number, to: number, mark: Mark): boolean {
  const last = match.groups.length - 1
  const inner = match.groups[last]
  if (!inner || to < from) return false
  const offset = match.offsets[last]
  const spaces = Math.min(/^\s*/.exec(match.text)![0].length, offset)
  const start = from + spaces
  const [textStart, textEnd] = [from + offset, from + offset + inner.length]
  const committed = Math.min(from + (match.prefix ?? to - from), to)
  let excluded = false
  if (Math.min(textStart, committed) < Math.min(textEnd, committed)) {
    doc.nodesBetween(Math.min(textStart, committed), Math.min(textEnd, committed), (node) => void (node.isText && node.marks.some((m) => m.type !== mark.type && m.type.excludes(mark.type)) && (excluded = true)))
  }
  if (excluded) return false
  if (Math.min(textEnd, committed) < to) tr.delete(Math.min(textEnd, committed), to)
  if (Math.min(textStart, committed) > start) tr.delete(start, Math.min(textStart, committed))
  if (start > committed) tr.insertText(match.text.slice(committed - from, spaces), committed)
  const have = Math.min(Math.max(committed - textStart, 0), inner.length)
  if (have < inner.length) tr.insertText(inner.slice(have), start + have)
  tr.addMark(start, start + inner.length, mark)
  return true
}
export const nodeRule = (source: string, type: NodeType, attrs: GetAttrs = null): Rule => ({
  find: finder(source),
  apply(state, match, from, to) {
    const node = type.create(attrs?.(match))
    const tr = state.tr
    const [group] = match.groups
    if (group) {
      const start = Math.min(from + match.offsets[0], to)
      const end = from + match.offsets[0] > to ? to : start + group.length
      const last = [...match.text].pop()!
      tr.insertText(last, from + match.text.length - last.length).replaceWith(start, end, node)
    } else {
      tr.insert(type.isInline ? from : from - 1, node)
      tr.delete(tr.mapping.map(from), tr.mapping.map(to))
    }
    return tr.scrollIntoView()
  },
})

// 执行 ----------------------------------------------------------------------

const META = 'inputRule$'
interface Undo { steps: [Step, Node][]; from: number; to: number; text: string; typed: boolean }
/** 能用退格撤回上一次替换的插件都记着这个。 */
const undoState = (key: PluginKey) => ({
  init: () => null,
  apply(tr: Transaction, old: Undo | null): Undo | null {
    const meta = tr.getMeta(META)
    if (meta?.key === key) return { ...meta, steps: tr.steps.map((step, i) => [step, tr.docs[i]]) }
    return tr.selectionSet || tr.docChanged ? null : old
  },
})
export const undoInputRule: Command = (state, dispatch) => {
  for (const plugin of state.plugins) {
    const undo: Undo | null = plugin.spec.undoable ? plugin.getState(state) : null
    if (!undo) continue
    if (dispatch) {
      const tr = state.tr
      for (const [step, doc] of [...undo.steps].reverse()) tr.step(step.invert(doc))
      if (!undo.typed) {
        if (undo.text) tr.replaceWith(undo.from, undo.to, state.schema.text(undo.text, tr.doc.resolve(undo.from).marks()))
        else tr.delete(undo.from, undo.to)
      }
      dispatch(tr)
    }
    return true
  }
  return false
}
builtin.set('undoInputRule', () => undoInputRule)

const attempt = (rule: Rule, state: EditorState, match: Match, from: number, to: number) => {
  try {
    return rule.apply(state, match, from, to)
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}
function run(view: View, rules: Rule[], key: PluginKey, from: number, to: number, text: string, split: boolean): boolean {
  const { state } = view
  const $from = state.doc.resolve(from)
  if ($from.parent.type.spec.code || $from.marks().some((m) => m.type.spec.code)) return false
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 500), $from.parentOffset, null, '\ufffc') + text
  for (const rule of rules) {
    const match = rule.find(before)
    if (!match || match.text.length < text.length) continue
    match.prefix = match.text.length - text.length
    const made = attempt(rule, state, match, from - match.prefix, to)
    if (!made) continue
    const mark = (tr: Transaction, typed: boolean) => {
      closeHistory(tr)
      if (rule.undoable !== false) tr.setMeta(META, { key, from, to: typed ? from + text.length : to, text: split ? text : '', typed })
      return tr
    }
    if (split && text && view.direct) {
      // 打的字先单独进去，撤销一次就回到刚打完的样子。
      const input = state.tr.insertText(text, from, to).setMeta('origin', 'input')
      view.dispatch(input)
      if (!view.state.doc.eq(input.doc)) return true
      const tr = view.state.tr
      for (let i = input.steps.length - 1; i >= 0; i--) tr.step(input.steps[i].invert(input.docs[i]))
      for (const step of made.steps) tr.step(step)
      if (made.selectionSet) tr.setSelection(onto(made.selection, tr.doc))
      if (made.storedMarksSet) tr.setStoredMarks(made.storedMarks)
      if (made.scrolledIntoView) tr.scrollIntoView()
      view.dispatch(mark(tr, true))
    } else view.dispatch(mark(made, false))
    return true
  }
  return false
}
export function inputRules(rules: Rule[]): Plugin {
  const key = new PluginKey('inputRules')
  return new Plugin({
    key, undoable: true, state: undoState(key),
    props: {
      handleTextInput: (view: any, from: number, to: number, text: string) => run(view, rules, key, from, to, text, true),
      handleKeyDown(view: any, event: any) {
        const { $cursor } = view.state.selection
        return event.key === 'Enter' && !!$cursor && run(view, rules, key, $cursor.pos, $cursor.pos, '\n', false)
      },
    },
  } as any)
}

// 粘贴规则 ------------------------------------------------------------------

export interface PasteRule { find(text: string): [number, Match][]; type?: MarkType; attrs?: Attrs | null; text?: string }
export const pasteRule = (source: string, action: Omit<PasteRule, 'find'>, accept: (text: string, start: number, match: Match) => boolean = () => true): PasteRule => {
  const pattern = patternOf(source, 'g')
  return { ...action, find: (text) => [...text.matchAll(pattern)].map((m): [number, Match] => [m.index, matchOf(m)]).filter(([start, match]) => accept(text, start, match)) }
}
function pasteText(node: Node, rule: PasteRule): Node[] {
  const text = node.text!
  const out: Node[] = []
  let last = 0
  const push = (value: string, marks = node.marks) => void (value && out.push(node.type.schema.text(value, marks)))
  for (const [start, match] of rule.find(text)) {
    if (start < last) continue
    if (rule.type) {
      const inner = match.groups[match.groups.length - 1]
      if (!inner || node.marks.some((m) => m.type !== rule.type && m.type.excludes(rule.type!))) continue
      push(text.slice(last, start + /^\s*/.exec(match.text)![0].length))
      push(inner, rule.type.create(rule.attrs).addToSet(node.marks))
    } else {
      const group = match.groups[0]
      push(text.slice(last, start))
      push(group ? match.text.slice(0, match.offsets[0]) + rule.text + match.text.slice(match.offsets[0] + group.length) : rule.text!)
    }
    last = start + match.text.length
  }
  if (!last) return [node]
  push(text.slice(last))
  return out
}
export function pasteRules(rules: PasteRule[]): Plugin {
  const through = (fragment: Fragment, rule: PasteRule, code: boolean): Fragment => Fragment.from(fragment.content.flatMap((node) => (node.isText ? (code ? [node] : pasteText(node, rule)) : [node.childCount ? node.copy(through(node.content, rule, code || !!node.type.spec.code)) : node])))
  return new Plugin({
    props: {
      transformPasted: (slice, view) => (view.state.selection.$from.parent.type.spec.code ? slice : new Slice(rules.reduce((content, rule) => through(content, rule, false), slice.content), slice.openStart, slice.openEnd)),
    },
  })
}

// 排版 ----------------------------------------------------------------------

const TYPOGRAPHY: [string, string, string][] = [
  ['emDash', '--$', '—'], ['ellipsis', '\\.\\.\\.$', '…'],
  ['openDoubleQuote', '(?:^|[\\s{\\[(<\'"‘“])(")$', '“'], ['closeDoubleQuote', '"$', '”'],
  ['openSingleQuote', '(?:^|[\\s{\\[(<\'"‘“])(\')$', '‘'], ['closeSingleQuote', "'$", '’'],
  ['leftArrow', '<-$', '←'], ['rightArrow', '->$', '→'], ['copyright', '\\(c\\)$', '©'], ['trademark', '\\(tm\\)$', '™'], ['servicemark', '\\(sm\\)$', '℠'],
  ['registeredTrademark', '\\(r\\)$', '®'], ['oneHalf', '(?:^|\\s)(1/2)\\s$', '½'], ['plusMinus', '\\+/-$', '±'], ['notEqual', '!=$', '≠'], ['laquo', '<<$', '«'], ['raquo', '>>$', '»'],
  ['multiplication', '\\d+\\s?([*x])\\s?\\d+$', '×'], ['superscriptTwo', '\\^2$', '²'], ['superscriptThree', '\\^3$', '³'], ['oneQuarter', '(?:^|\\s)(1/4)\\s$', '¼'], ['threeQuarters', '(?:^|\\s)(3/4)\\s$', '¾'],
]
export const typography = (options: Record<string, any> = {}, only?: string[]): Rule[] => TYPOGRAPHY.filter(([name]) => options[name] !== false && (!only || only.includes(name))).map(([name, source, to]) => textRule(source, typeof options[name] === 'string' ? options[name] : to))
export const smartQuotes = () => typography({}, ['openDoubleQuote', 'closeDoubleQuote', 'openSingleQuote', 'closeSingleQuote'])

// Markdown ------------------------------------------------------------------

const LOOKS = /^(?:#{1,6}\s|>\s|[-*+]\s|\d+[.)]\s|```|---\s*$|\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$)|\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|~~[^~\n]+~~|\[[^\]\n]+\]\([^)\s]+\)|(?:^|\s)[*_][^*_\s][^*_\n]*[*_](?:\s|$)/m
const LINK = /\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/
const INLINE: [RegExp, string][] = [
  [/(?:^|[^*])(\*\*([^*\s](?:[^*]*[^*\s])?)\*\*)$/, 'bold'], [/(?:^|[^_\w])(__([^_\s](?:[^_]*[^_\s])?)__)$/, 'bold'],
  [/(?:^|[^*])(\*([^*\s](?:[^*]*[^*\s])?)\*)$/, 'italic'], [/(?:^|[^_\w])(_([^_\s](?:[^_]*[^_\s])?)_)$/, 'italic'],
  [/(?:^|[^`])(`([^`]+)`)$/, 'code'], [/(?:^|[^~])(~~([^~\s](?:[^~]*[^~\s])?)~~)$/, 'strike'],
]
function blockRule(state: EditorState, $from: ResolvedPos, text: string, to: number): Transaction | null {
  const { nodes } = state.schema
  const start = $from.start()
  const typed = () => state.tr.delete(start, to)
  const wrap = (type: NodeType | undefined, attrs?: Attrs) => {
    if (!type || !nodes.listItem) return null
    const tr = typed()
    let made: Transaction | null = null
    const here = Object.create(state, { doc: { value: tr.doc }, selection: { value: TextSelection.create(tr.doc, start) }, storedMarks: { value: null } })
    if (!wrapInList(type, attrs)(here, (t) => (made = t))) return null
    for (const step of (made as unknown as Transaction).steps) tr.step(step)
    return tr
  }
  let m = /^(#{1,6})\s$/.exec(text)
  if (m) return nodes.heading ? typed().setBlockType(start, start, nodes.heading, { level: m[1].length }) : null
  m = /^```([\w+#.-]*)\s$/.exec(text)
  if (m) return nodes.codeBlock ? typed().setBlockType(start, start, nodes.codeBlock, m[1] ? { language: m[1] } : null) : null
  if (/^>\s$/.test(text)) {
    const tr = typed()
    const range = tr.doc.resolve(start).blockRange()
    const wrapping = range && nodes.blockquote && findWrapping(range, nodes.blockquote)
    return wrapping ? tr.wrap(range, wrapping) : null
  }
  m = /^(\d+)\.\s$/.exec(text)
  if (m) return wrap(nodes.orderedList, { start: +m[1] })
  if (/^[-+*]\s$/.test(text)) return wrap(nodes.bulletList)
  if (/^(?:---|\*\*\*|___)$/.test(text) && nodes.horizontalRule && to === $from.end()) {
    const rule = nodes.horizontalRule.create()
    const tr = state.tr.replaceWith($from.before(), $from.after(), [rule, $from.parent.type.create()])
    return tr.setSelection(TextSelection.create(tr.doc, $from.before() + rule.nodeSize + 1))
  }
  return null
}
function inlineRule(state: EditorState, base: number, text: string, from: number, to: number, typed: string): Transaction | null {
  const { marks } = state.schema
  let found: [string, Attrs | null, number, number, string] | null = null
  const l = LINK.exec(text)
  if (l) found = ['link', { href: l[2], title: l[3] ?? null }, l.index, l.index + 1, l[1]]
  else for (const [pattern, name] of INLINE) {
    const m = pattern.exec(text)
    if (!m) continue
    const start = text.length - m[1].length
    found = [name, null, start, start + (m[1].length - m[2].length) / 2, m[2]]
    break
  }
  if (!found) return null
  const [name, attrs, start, inner, content] = found
  const type = marks[name]
  if (!type || !state.doc.resolve(from).parent.type.allowsMarkType(type) || content.includes('\ufffc')) return null
  const mark = type.create(attrs)
  return state.tr.insertText(typed, from, to).delete(base + inner + content.length, base + text.length).delete(base + start, base + inner).addMark(base + start, base + start + content.length, mark).removeStoredMark(mark)
}
export interface MarkdownOptions { blockRules?: boolean | null; inlineRules?: boolean | null; paste?: boolean | null; copyAsMarkdown?: boolean | null }
export function markdown(options: MarkdownOptions = {}): Plugin {
  const key = new PluginKey('markdown')
  return new Plugin({
    key, undoable: true, state: undoState(key),
    props: {
      handleTextInput(view: any, from: number, to: number, text: string) {
        const { state } = view
        const $from = state.doc.resolve(from) as ResolvedPos
        if (!$from.parent.isTextblock || $from.parent.type.spec.code || to > $from.end()) return false
        const skip = Math.max(0, $from.parentOffset - 500)
        const before = $from.parent.textBetween(skip, $from.parentOffset, null, '\ufffc') + text
        let tr = options.blockRules !== false && !skip ? blockRule(state, $from, before, to) : null
        if (!tr && options.inlineRules !== false) tr = inlineRule(state, $from.start() + skip, before, from, to, text)
        if (tr) view.dispatch(tr.setMeta('origin', 'input').setMeta(META, { key, from, to, text, typed: false }))
        return !!tr
      },
      clipboardTextParser(text: string, $context: ResolvedPos, plain: boolean, view: any) {
        if (options.paste === false || plain || $context.parent.type.spec.code || !LOOKS.test(text)) return null
        const { content } = docFromMarkdown(view.state.schema as Schema, text)
        return new Slice(content, content.firstChild?.isTextblock ? 1 : 0, content.lastChild?.isTextblock ? 1 : 0)
      },
      ...(options.copyAsMarkdown === false ? {} : { clipboardTextSerializer: (slice: Slice) => fragmentToMarkdown(slice.content) }),
    },
  } as any)
}
