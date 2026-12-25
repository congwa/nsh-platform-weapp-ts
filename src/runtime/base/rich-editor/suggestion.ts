// 提及：打了触发的字以后，记下后面打的查询词，由应用画出候选。

import type { Fragment, Node, ResolvedPos } from 'prosemirror-model'
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { contentFragment, edit, register } from './commands.ts'
import { Decoration, DecorationSet } from './decor.ts'
import type { Dom } from './dom.ts'
import { changedRange } from './link.ts'
import { textOf, type Spec } from './schema.ts'

interface Range { from: number; to: number }
interface State { active: boolean; range: Range; query: string | null; text: string | null; dismissed: Range | null; decorationId: string | null; lastKey: string | null; keyCount: number; open: boolean }
export interface SuggestionOptions { key?: string | null; char?: string | null; allowSpaces?: boolean | null; allowToIncludeChar?: boolean | null; allowedPrefixes?: string[] | null; anyPrefix?: boolean | null; startOfLine?: boolean | null; decorationClass?: string | null; decorationEmptyClass?: string | null; captureKeys?: string[] | null }

const escape = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
/** 光标前面最后一处触发。 */
export function findMatch(o: SuggestionOptions, $pos: ResolvedPos): { range: Range; query: string; text: string } | null {
  const text = $pos.nodeBefore?.text
  const char = o.char ?? '@'
  if (!text || !char) return null
  const line = o.startOfLine ? '^' : ''
  const pattern = o.allowSpaces && !o.allowToIncludeChar
    ? `${line}${escape(char)}(?:(?!\\s${escape(char)}).)*`
    : `${line}${escape(char)}[^\\s${o.allowToIncludeChar ? '' : escape(char).replace(/-/g, '\\-')}]*`
  const last = [...text.matchAll(new RegExp(pattern, 'gm'))].pop()
  if (!last) return null
  const before = last.index ? text[last.index - 1] : ''
  if (!o.anyPrefix && before && !(o.allowedPrefixes ?? [' ']).some((p) => p.includes(before))) return null
  const from = $pos.pos - text.length + last.index
  const to = from + last[0].length
  return from < $pos.pos && to >= $pos.pos ? { range: { from, to }, query: last[0].slice(char.length), text: last[0] } : null
}

const NONE: Range = { from: 0, to: 0 }
let ids = 0
const pluginOf = (state: EditorState, key?: string | null) => state.plugins.find((p) => p.spec.suggestion === (key || 'suggestion'))
export const suggestionState = (state: EditorState, key?: string | null): State | undefined => pluginOf(state, key)?.getState(state)
export function suggestionJson(state: EditorState, key?: string | null) {
  const s = suggestionState(state, key)
  if (!s) return null
  const { dismissed: _, ...rest } = s
  return Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null))
}
const quiet = (tr: Transaction, key: string, meta: object) => tr.setMeta(key, meta).setMeta('addToHistory', false).setMeta('origin', `plugin:${key}`)

export function suggestion(options: SuggestionOptions = {}): Plugin {
  const key = options.key || 'suggestion'
  const typedBlank = (tr: Transaction) => {
    const range = tr.docChanged && changedRange(tr)
    return !!range && range[1] > range[0] && /\s/.test(tr.doc.textBetween(range[0], range[1], '\n'))
  }
  return new Plugin<State>({
    suggestion: key,
    state: {
      init: () => ({ active: false, range: NONE, query: null, text: null, dismissed: null, decorationId: null, lastKey: null, keyCount: 0, open: false }),
      toJSON: ({ dismissed: _, ...s }: State) => s,
      fromJSON: (_: any, json: State) => ({ ...json, dismissed: null }),
      apply(tr, prev, _, state) {
        const meta = tr.getMeta(key)
        const off = { active: false, decorationId: null, range: NONE, query: null, text: null }
        if (meta?.exit) return { ...prev, ...off, open: false, dismissed: prev.active ? prev.range : prev.dismissed }
        const next = { ...prev, active: false }
        if (typeof meta?.key === 'string') {
          next.lastKey = meta.key
          next.keyCount++
        }
        if (tr.docChanged && next.dismissed) next.dismissed = { from: tr.mapping.map(next.dismissed.from), to: tr.mapping.map(next.dismissed.to) }
        if (state.selection.empty && !state.plugins.some((p) => p.props.editable?.call(p, state) === false)) {
          const found = findMatch(options, state.selection.$from)
          if (!found) next.dismissed = null
          else {
            const keep = next.dismissed && found.range.from === next.dismissed.from && ((options.allowSpaces && !options.allowToIncludeChar) || !typedBlank(tr))
            if (!keep) {
              next.dismissed = null
              Object.assign(next, found, { active: true, decorationId: prev.decorationId || `id_${++ids}` })
            }
          }
        }
        if (!next.active) Object.assign(next, off)
        if (next.decorationId !== prev.decorationId || next.query !== prev.query) next.open = next.active
        if (next.active && typeof meta?.open === 'boolean') next.open = meta.open
        return next
      },
    },
    props: {
      handleKeyDown(view: any, event: any) {
        const now = suggestionState(view.state, key)
        if (!now?.active) return false
        if (event.key === 'Escape') {
          view.dispatch(quiet(view.state.tr, key, { exit: true }))
          return true
        }
        if (!now.open || event.ctrlKey || event.altKey || event.metaKey || !options.captureKeys?.includes(event.key)) return false
        view.dispatch(quiet(view.state.tr, key, { key: event.key }))
        return true
      },
      decorations(state: EditorState) {
        const now = suggestionState(state, key)
        const names = now?.active ? [options.decorationClass, !now.query && options.decorationEmptyClass].filter(Boolean).join(' ') : ''
        return names ? DecorationSet.create(state.doc, [Decoration.inline(now!.range.from, now!.range.to, { class: names, 'data-decoration-id': now!.decorationId })]) : null
      },
    },
  } as any)
}

const act = (key: string | undefined, run: (s: State) => Command): Command => (state, dispatch, view) => {
  const s = suggestionState(state, key)
  return !!s?.active && run(s)(state, dispatch, view)
}
const replaceRange = ({ from, to }: Range, content: Fragment | Node[]) => edit((tr) => {
  if (!tr.replaceWith(from, to, content).docChanged) return false
  tr.setSelection(TextSelection.create(tr.doc, Math.min(tr.mapping.map(to), tr.doc.content.size))).scrollIntoView()
})
register({
  exitSuggestion: (a) => act(a.get('key'), () => edit((tr) => void quiet(tr, a.get('key') || 'suggestion', { exit: true }))),
  setSuggestionOpen(a) {
    const open = a.get('open')
    if (typeof open !== 'boolean') throw new TypeError('setSuggestionOpen: `open` is a boolean')
    return act(a.get('key'), (s) => (s.open === open ? () => true : edit((tr) => void quiet(tr, a.get('key') || 'suggestion', { open }))))
  },
  replaceSuggestion(a) {
    if (a.get('content') === undefined) throw new TypeError('replaceSuggestion needs `content`')
    const content = contentFragment(a.schema, a.get('content'))
    return act(a.get('key'), (s) => replaceRange(s.range, content))
  },
  insertMention(a) {
    const range = a.get('range')
    if (!range) throw new TypeError('insertMention needs `range`')
    for (const k of ['from', 'to']) if (!Number.isInteger(range[k])) throw new TypeError(`insertMention: \`range.${k}\` is a position`)
    const attrs: Record<string, any> = {}
    for (const [from, to] of [['id', 'id'], ['label', 'label'], ['char', 'mentionSuggestionChar']]) if (a.get(from) !== undefined) attrs[to] = a.get(from)
    return (state, dispatch, view) => {
      const type = state.schema.nodes[a.get('name') || 'mention']
      if (!type || range.to > state.doc.content.size) return false
      const more = state.doc.resolve(range.to).nodeAfter?.text?.startsWith(' ') ? 1 : 0
      return replaceRange({ from: range.from, to: range.to + more }, [type.create(attrs), state.schema.text(' ')])(state, dispatch, view)
    }
  },
})

/** 提及的节点。 */
export const mentionSpec = (name: string, char: string): Spec => {
  const quietAttr = (value: any) => ({ default: value, rendered: false })
  return {
    group: 'inline', inline: true, atom: true, selectable: false,
    attrs: { id: quietAttr(null), label: quietAttr(null), mentionSuggestionChar: quietAttr(char) },
    parseDOM: [{ tag: `span[data-type="${name}"]`, getAttrs: (el: Dom) => ({ id: el.getAttribute('data-id'), label: el.getAttribute('data-label'), mentionSuggestionChar: el.getAttribute('data-mention-suggestion-char') ?? char }) }],
    toDOM: ({ attrs: a }: Node) => ['span', { 'data-type': name, 'data-id': a.id, 'data-label': a.label, 'data-mention-suggestion-char': a.mentionSuggestionChar }, `${a.mentionSuggestionChar ?? ''}${a.label ?? ''}`],
    renderText: ({ attrs: a }: Node) => `${a.mentionSuggestionChar ?? char}${textOf(a.label ?? a.id ?? '')}`,
  }
}
