// 查找和替换。

import type { Node } from 'prosemirror-model'
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { edit, register } from './commands.ts'
import { Decoration, DecorationSet } from './decor.ts'

export interface Query { search: string; caseSensitive: boolean; literal: boolean; regexp: boolean; replace: string; wholeWord: boolean }
interface Range { from: number; to: number }
interface Match extends Range { groups: (string | undefined)[] }

export function queryOf(value: any): Query {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`setSearchState: a search query is an object, got ${JSON.stringify(value ?? null)}`)
  const text = (key: string) => {
    if (value[key] != null && typeof value[key] !== 'string') throw new TypeError(`setSearchState: search query: \`${key}\` is a string, got ${JSON.stringify(value[key])}`)
    return value[key] ?? ''
  }
  const on = (key: string) => value[key] === true
  return { search: text('search'), caseSensitive: on('caseSensitive'), literal: on('literal'), regexp: on('regexp'), replace: text('replace'), wholeWord: on('wholeWord') }
}
const unquote = (text: string) => text.replace(/\\([nrt\\])/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c as 'n'] || '\\')
function compile(q: Query): RegExp | null {
  if (!q.search) return null
  const source = q.regexp ? q.search : (q.literal ? q.search : unquote(q.search)).replace(/\r\n?/g, '\n').replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
  try {
    return new RegExp(source, q.caseSensitive ? 'gmu' : 'gimu')
  } catch {
    return null
  }
}
const WORD = /[\p{L}\p{N}_]/u
const wordAt = (text: string, at: number) => at >= 0 && at < text.length && WORD.test(String.fromCodePoint(text.codePointAt(at)!))
const wordBefore = (text: string, at: number) => at > 0 && (wordAt(text, at - 1) || (at > 1 && /[\udc00-\udfff]/.test(text[at - 1]) && wordAt(text, at - 2)))

/** 一段里连着的字，和它们在文档里的位置；中间有别的节点就断开。 */
function runs(doc: Node, from: number, to: number, visit: (text: string, start: number) => void) {
  doc.nodesBetween(from, Math.min(to, doc.content.size), (node, pos) => {
    if (!node.isTextblock) return true
    let text = ''
    let at = pos + 1
    node.forEach((child, offset) => {
      if (child.isText) {
        if (!text) at = pos + 1 + offset
        text += child.text
      } else if (text) {
        visit(text, at)
        text = ''
      }
    })
    if (text) visit(text, at)
    return false
  })
}
export function findAll(q: Query, doc: Node, from = 0, to = doc.content.size): Match[] {
  const found: Match[] = []
  const pattern = from <= to ? compile(q) : null
  if (pattern) runs(doc, from, to, (text, start) => {
    pattern.lastIndex = Math.max(0, from - start)
    let last = -1
    for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
      const end = m.index + m[0].length
      const good = (m[0] || last !== m.index) && (!q.wholeWord || ((!wordBefore(text, m.index) || !wordAt(text, m.index)) && (!wordAt(text, end) || !wordBefore(text, end))))
      if (good) {
        last = end
        if (start + end <= to) found.push({ from: start + m.index, to: start + end, groups: [...m] })
      }
      if (!good || !m[0]) pattern.lastIndex = (good ? end : m.index) + ((text.codePointAt(good ? end : m.index) || 0) > 0xffff ? 2 : 1)
    }
  })
  return found
}
export const replacement = (q: Query, match: Match) => (q.literal ? q.replace : unquote(q.replace)).replace(/\$([$&1-9])/g, (all, key) => (key === '$' ? '$' : key === '&' ? match.groups[0] || '' : +key < match.groups.length ? match.groups[+key] || '' : all))

interface State { query: Query; range: Range | null; matches: Match[]; deco: DecorationSet; at: string }
export interface SearchOptions { initialQuery?: any; initialRange?: Range | null; matchClass?: string | null; activeMatchClass?: string | null }
const KEY = 'search'
const pluginOf = (state: EditorState) => state.plugins.find((p) => p.spec.search)
export const searchState = (state: EditorState): State | undefined => pluginOf(state)?.getState(state)

export function search(options: SearchOptions = {}): Plugin {
  const build = (query: Query, range: Range | null, state: EditorState, matches = findAll(query, state.doc, range?.from, range?.to)): State => {
    const { from, to } = state.selection
    return {
      query, range, matches, at: `${from}:${to}`,
      deco: DecorationSet.create(state.doc, matches.filter((m) => m.from < m.to).map((m) => Decoration.inline(m.from, m.to, { class: m.from === from && m.to === to ? options.activeMatchClass ?? 'bg-amber-400/70' : options.matchClass ?? 'bg-amber-400/30' }))),
    }
  }
  const plugin: Plugin<State> = new Plugin<State>({
    search: true,
    state: {
      init: (_, state) => build(queryOf(options.initialQuery ?? { search: '' }), options.initialRange ?? null, state),
      apply(tr, old, _, state) {
        const meta = tr.getMeta(KEY)
        if (meta?.query) return build(queryOf(meta.query), meta.range ?? null, state)
        const range = old.range && { from: tr.mapping.map(old.range.from, -1), to: tr.mapping.map(old.range.to) }
        if (tr.docChanged) return build(old.query, range, state)
        const active = (at: string) => old.matches.some((m) => m.from < m.to && `${m.from}:${m.to}` === at)
        const at = `${state.selection.from}:${state.selection.to}`
        return at !== old.at && (active(at) || active(old.at)) ? build(old.query, range, state, old.matches) : at === old.at ? old : { ...old, at }
      },
      toJSON: (s) => ({ query: s.query, range: s.range }),
      fromJSON: (_, json, state) => build(queryOf(json.query), json.range, state),
    },
    props: { decorations: (state) => plugin.getState(state)!.deco as any },
  } as any)
  return plugin
}

const select = (tr: Transaction, from: number, to: number) => void tr.setSelection(TextSelection.create(tr.doc, from, to)).scrollIntoView()
const active = (state: EditorState) => {
  const s = searchState(state)
  return s && compile(s.query) ? { q: s.query, from: s.range?.from ?? 0, to: s.range?.to ?? state.doc.content.size } : null
}
const next = (doc: Node, q: Query, start: number, from: number, end: number, to: number, wrap: boolean) => findAll(q, doc, start, to)[0] || (wrap ? findAll(q, doc, from, end)[0] : undefined)
const find = (forward: boolean, wrap: boolean): Command => edit((tr, state) => {
  const s = active(state)
  if (!s) return false
  const { from, to } = state.selection
  const found = forward
    ? next(state.doc, s.q, Math.max(to, s.from), s.from, Math.min(from, s.to), s.to, wrap)
    : findAll(s.q, state.doc, s.from, Math.min(from, s.to)).pop() || (wrap ? findAll(s.q, state.doc, Math.max(to, s.from), s.to).pop() : undefined)
  if (!found) return false
  select(tr, found.from, found.to)
})
const replace = (wrap: boolean, go: boolean): Command => (state, dispatch, view) => {
  const s = active(state)
  if (!s) return false
  const { from, to, empty } = state.selection
  // 选区不全在查找的范围里，就不算选中了一处。
  const found = empty || from < s.from || to > s.to ? undefined : findAll(s.q, state.doc, from, to).find((m) => m.from === from && m.to === to)
  if (!found) return go && find(true, wrap)(state, dispatch, view)
  return edit((tr) => {
    const text = replacement(s.q, found)
    const after = go ? next(state.doc, s.q, found.to, s.from, found.from, s.to, wrap) : undefined
    tr.insertText(text, found.from, found.to)
    if (after) select(tr, tr.mapping.map(after.from), tr.mapping.map(after.to, -1))
    else select(tr, found.from, found.from + text.length)
  })(state, dispatch)
}
const replaceAll: Command = edit((tr, state) => {
  const s = active(state)
  const all = s ? findAll(s.q, state.doc, s.from, s.to) : []
  if (!s || !all.length) return false
  for (const m of all.reverse()) tr.insertText(replacement(s.q, m), m.from, m.to)
  tr.scrollIntoView()
})
register({
  setSearchState(a) {
    const query = queryOf(a.get('query'))
    const range = a.get('range')
    if (range && !(Number.isInteger(range.from) && Number.isInteger(range.to))) throw new TypeError(`setSearchState: \`range.${Number.isInteger(range.from) ? 'to' : 'from'}\` is a position`)
    return edit((tr) => void tr.setMeta(KEY, { query, range: range || null }))
  },
  findNext: () => find(true, true), findNextNoWrap: () => find(true, false), findPrev: () => find(false, true), findPrevNoWrap: () => find(false, false),
  replaceNext: () => replace(true, true), replaceNextNoWrap: () => replace(false, true), replaceCurrent: () => replace(false, false), replaceAll: () => replaceAll,
})
