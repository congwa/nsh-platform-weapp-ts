// 字数，和字数的上限。

import { Slice, type Node } from 'prosemirror-model'
import { Plugin, type EditorState } from 'prosemirror-state'
import { edit, register } from './commands.ts'

const KEY = 'characterCount'
type Mode = 'textSize' | 'nodeSize'
export interface CountOptions { limit?: number | null; mode?: string | null; autoTrim?: boolean | null }
const modeOf = (mode: string | null | undefined): Mode => {
  if (mode != null && mode !== 'textSize' && mode !== 'nodeSize') throw new TypeError(`no character count mode \`${mode}\` (textSize, nodeSize)`)
  return (mode as Mode) || 'textSize'
}
const sizeOf = (doc: Node, mode: Mode) => (mode === 'nodeSize' ? doc.nodeSize : doc.textBetween(0, doc.content.size, undefined, ' ').length)

const pluginOf = (state: EditorState) => state.plugins.find((p) => p.spec.count)
export const characters = (state: EditorState, mode?: string | null) => sizeOf(state.doc, modeOf(mode ?? pluginOf(state)?.spec.count.mode))
/** 一个个的词：连着的字母数字算一个，汉字和假名每个字算一个。 */
const WORDS = /[\p{Script=Han}\p{Script=Hiragana}]|[\p{Script=Katakana}ー]+|[\p{L}\p{M}\p{N}_]+(?:['’.:·][\p{L}\p{M}\p{N}_]+)*/gu
export const words = (state: EditorState) => state.doc.textBetween(0, state.doc.content.size, ' ', ' ').match(WORDS)?.length || 0
export const characterLimit = (state: EditorState): number | null => pluginOf(state)?.getState(state).limit || null

export function characterCount(options: CountOptions = {}): Plugin {
  const mode = modeOf(options.mode)
  const plugin: Plugin = new Plugin({
    count: { mode },
    state: {
      init: () => ({ limit: options.limit ?? null, ready: false }),
      apply: (tr, old: any) => ({ limit: tr.getMeta(KEY) ? tr.getMeta(KEY).limit ?? null : old.limit, ready: true }),
      toJSON: (s: any) => ({ limit: s.limit }),
      fromJSON: (_: any, json: any) => ({ limit: json.limit, ready: true }),
    },
    filterTransaction(tr, state) {
      const meta = tr.getMeta(KEY)
      const limit = meta ? meta.limit : characterLimit(state)
      if (!limit || !tr.docChanged) return true
      const [was, now] = [sizeOf(state.doc, mode), sizeOf(tr.doc, mode)]
      return now <= limit || (was > limit && now <= was)
    },
    appendTransaction(trs, old, state) {
      const limit = characterLimit(state)
      const over = limit ? sizeOf(state.doc, mode) - limit : 0
      if (plugin.getState(old)?.ready || options.autoTrim === false || over <= 0 || trs.some((tr) => tr.getMeta(KEY))) return null
      console.warn(`字数超过了 ${limit}，开头的内容被剪掉了。`)
      return state.tr.deleteRange(1, Math.min(1 + over, state.doc.content.size)).setMeta('origin', `plugin:${KEY}`)
    },
    props: {
      // 贴进来的只留放得下的那些。
      transformPasted(slice, view) {
        const limit = characterLimit(view.state)
        const fits = (s: Slice) => !limit || sizeOf(view.state.tr.replaceSelection(s).doc, mode) <= limit
        if (fits(slice)) return slice
        const cut = (end: number) => new Slice(slice.content.cut(0, end), slice.openStart, 0)
        let [low, high] = [0, slice.content.size]
        while (low < high) {
          const mid = Math.ceil((low + high) / 2)
          if (fits(cut(mid))) low = mid
          else high = mid - 1
        }
        // 不从表情中间断开。
        if (/[\ud800-\udbff]$/.test(slice.content.textBetween(0, low))) low--
        return fits(cut(low)) ? cut(low) : Slice.empty
      },
    },
  } as any)
  return plugin
}
register({
  setCharacterLimit(a) {
    const limit = a.get('limit') ?? null
    if (limit !== null && !(Number.isFinite(limit) && limit >= 0)) throw new TypeError('setCharacterLimit: `limit` is a number ≥ 0 or null')
    return edit((tr) => void tr.setMeta(KEY, { limit: limit && Math.trunc(limit) }))
  },
})
