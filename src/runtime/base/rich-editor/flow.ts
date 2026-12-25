// 一段文字排成几行、每个位置画在哪里。
//
// 小程序量不到一行里某个字的位置，所以编辑中的文字由这里定在哪里换行，画的时候照着换，光标和选区才对得上。

import { textWidth } from '../../services/text.ts'
import { clusters, insideCluster } from '../editor/model.ts'
import type { Box } from './session.ts'

/** 算好的字体：都是像素。`lineHeight` 是 null 表示跟着字体走。 */
export interface Face { size: number; family: string | null; weight: any; spacing: number; lineHeight: number | null; align: string; transform: string | null }
/** 一小段：文字，或者占一个位置的东西（图片、应用画的节点、装饰）。 */
export interface Run {
  /** 在这段文档里的起点和长度。 */
  doc: number
  docSize: number
  text: string | null
  face: Face
  /** 两边的内边距和外边距。 */
  before: number
  after: number
  width: number
  height: number
}
export interface Line { from: number; to: number; /** 不算行尾空格。 */ shown: number; hard: boolean; y: number; height: number; width: number; x: number }

const HOLE = '\ufffc'
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\ufffc]|[\ud83c-\ud87e][\udc00-\udfff]/
/** 不能放在行首、行尾的标点。 */
const NOT_FIRST = /[!%),.:;?\]}¢°·’”…‰›℃、。〉》」』】〕〗〞︶︺︾﹀﹄﹚﹜﹞！＂％＇），．：；？］｝～]/
const NOT_LAST = /[$(£¥[{·‘“〈《「『【〔〖〝﹙﹛﹝＄（．［｛￡￥]/
const BLANK = /[ \t\u200b]/
const LETTER = /\p{L}/u

export class Flow {
  readonly lines: Line[] = []
  height: number
  readonly size: number
  readonly text: string
  readonly runs: readonly Run[]
  private readonly at: number[] = []

  /** `width` 是 0 时只在换行符处换行。 */
  constructor(runs: readonly Run[], base: Face, width: number) {
    this.runs = runs
    let text = ''
    for (const run of runs) {
      this.at.push(text.length)
      text += run.text ?? HOLE
    }
    this.text = text
    this.size = runs.reduce((n, r) => Math.max(n, r.doc + r.docSize), 0)
    const natural = base.lineHeight ?? Math.round(base.size * 1.2)
    let from = 0
    let y = 0
    const add = (to: number, hard: boolean) => {
      const shown = hard ? to : from + this.text.slice(from, to).trimEnd().length
      const w = this.span(from, shown)
      let height = natural
      for (let i = this.runAt(from); i < runs.length && this.at[i] < to; i++) {
        const r = runs[i]
        if (this.at[i] + (r.text ?? HOLE).length > from) height = Math.max(height, r.text === null ? r.height : base.lineHeight === null ? Math.round(r.face.size * 1.2) : 0)
      }
      const spare = Math.max(0, width - w)
      this.lines.push({ from, to, shown, hard, y, height, width: w, x: base.align === 'center' ? spare / 2 : base.align === 'right' || base.align === 'end' ? spare : 0 })
      y += height
      from = to
    }
    for (let start = 0; start <= text.length;) {
      const stop = text.indexOf('\n', start)
      const end = stop < 0 ? text.length : stop
      if (width) this.wrap(start, end, width, (at) => add(at, false))
      add(end, true)
      if (stop < 0) break
      from = start = stop + 1
    }
    this.height = y
  }
  /** 量到的高度和算的对不上：差的那些分给有图片的行，或者平分。 */
  settle(actual: number) {
    const by = actual - this.height
    if (Math.abs(by) < 0.5) return
    const tall = this.lines.filter((l) => /\ufffc/.test(this.text.slice(l.from, l.to)))
    const targets = tall.length ? tall : this.lines
    this.height = actual
    let y = 0
    for (const l of this.lines) {
      l.y = y
      if (targets.includes(l)) l.height += by / targets.length
      y += l.height
    }
  }
  private wrap(start: number, end: number, width: number, cut: (at: number) => void) {
    const { text } = this
    let from = start
    let x = 0
    let word = start
    const room = width + 0.5
    for (let i = start + 1; i <= end; i++) {
      if (i < end && !breaks(text, i)) continue
      const shown = word + text.slice(word, i).trimEnd().length
      const w = this.span(word, i)
      if (x + this.span(word, shown) > room) {
        if (word > from) {
          cut(word)
          from = word
          x = 0
        }
        // 一个词比一行还长：从中间断开。
        if (this.span(word, shown) > room) {
          let at = word
          for (const c of clusters(text.slice(word, i))) {
            const own = this.span(at, at + c.length)
            if (x + own > room && at > from && !BLANK.test(c)) {
              cut(at)
              from = at
              x = 0
            }
            x += own
            at += c.length
          }
          word = i
          continue
        }
      }
      x += w
      word = i
    }
  }
  /** 从哪个小段开始找；前面的都在 `at` 之前结束。 */
  private runAt(at: number): number {
    let [lo, hi] = [0, this.at.length]
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.at[mid] < at) lo = mid + 1
      else hi = mid
    }
    return Math.max(0, lo - 1)
  }
  /** `[from, to)` 多宽。 */
  private span(from: number, to: number): number {
    let out = 0
    for (let i = this.runAt(from); i < this.runs.length; i++) {
      const [r, start] = [this.runs[i], this.at[i]]
      const length = r.text === null ? 1 : r.text.length
      if (start >= to) break
      const [a, b] = [Math.max(from, start), Math.min(to, start + length)]
      if (a >= b) continue
      if (a === start) out += r.before
      if (b === start + length) out += r.after
      out += r.text === null ? r.width : widthOf(r.text.slice(a - start, b - start), r.face)
    }
    return out
  }
  private lineOf(at: number, up: boolean): number {
    for (let i = 0; i < this.lines.length; i++) {
      const l = this.lines[i]
      if (at < l.to || (at === l.to && (l.hard || up)) || i === this.lines.length - 1) return i
    }
    return 0
  }
  /** 文档里的位置 → 文字里的位置。 */
  toText(doc: number): number {
    let out = 0
    for (let i = 0; i < this.runs.length; i++) {
      const r = this.runs[i]
      const length = r.text === null ? 1 : r.text.length
      if (r.docSize ? doc >= r.doc + r.docSize : r.doc < doc) out = this.at[i] + length
      else if (r.docSize && doc >= r.doc) return this.at[i] + (length === r.docSize ? doc - r.doc : 0)
      else if (doc < r.doc) break
    }
    return out
  }
  toDoc(at: number): number {
    for (let i = 0; i < this.runs.length; i++) {
      const r = this.runs[i]
      const length = r.text === null ? 1 : r.text.length
      if (at >= this.at[i] + length) continue
      const by = at - this.at[i]
      return r.docSize === length ? r.doc + by : r.docSize && by * 2 >= length ? r.doc + r.docSize : r.doc
    }
    return this.size
  }
  /** 光标的位置；高是整行的高。 */
  caret(doc: number, up = false): Box {
    const at = this.toText(doc)
    const l = this.lines[this.lineOf(at, up)]
    return { x: l.x + this.span(l.from, Math.min(at, l.to)), y: l.y, width: 0, height: l.height }
  }
  /** 一段范围占的方块，一行一个。 */
  rects(from: number, to: number): Box[] {
    const [a, b] = [this.toText(from), this.toText(to)]
    return this.lines.flatMap((l) => {
      const [s, e] = [Math.max(a, l.from), Math.min(b, l.shown)]
      if (s >= e) return []
      const x = l.x + this.span(l.from, s)
      return [{ x, y: l.y, width: this.span(s, e), height: l.height }]
    })
  }
  /** 离这一点最近的位置；`up` 表示停在上一行的末尾。 */
  hit(x: number, y: number): { pos: number; up: boolean } {
    const l = this.lines.find((line) => y < line.y + line.height) || this.lines[this.lines.length - 1]
    let left = l.x
    let at = l.from
    for (const c of this.stops(l)) {
      const w = this.span(at, at + c.length)
      if (x < left + w / 2) break
      left += w
      at += c.length
    }
    return { pos: this.toDoc(at), up: !l.hard && at === l.to }
  }
  private stops(l: Line): string[] {
    const out: string[] = []
    this.runs.forEach((r, i) => {
      const [a, b] = [Math.max(l.from, this.at[i]), Math.min(l.shown, this.at[i] + (r.text === null ? 1 : r.text.length))]
      if (a >= b) return
      // 整个算一个位置的（提到某人），不能停在中间。
      if (r.text === null || r.docSize !== r.text.length) out.push(this.text.slice(a, b))
      else out.push(...clusters(this.text.slice(a, b)))
    })
    return out
  }
  /** 每个小段画出来的文字：在换行处加上换行符。没有文字能放换行符时，落在 `breaks` 里，画在那个小段前面。 */
  drawn(): { texts: (string | null)[]; breaks: Set<number> } {
    const cuts = new Map(this.lines.filter((l) => !l.hard).map((l) => [l.to, l.shown]))
    const ends = [...cuts]
    let next = 0
    const breaks = new Set<number>()
    const texts = this.runs.map((r, i) => {
      const start = this.at[i]
      if (r.text === null) {
        if (cuts.has(start)) breaks.add(i)
        return null
      }
      let out = ''
      for (let k = 0; k <= r.text.length; k++) {
        const at = start + k
        if (cuts.has(at) && k < r.text.length) out += '\n'
        if (k === r.text.length) break
        // 换行处的空格不画。
        while (next < ends.length && ends[next][0] <= at) next++
        if (!(at >= ends[next]?.[1])) out += r.text[k]
      }
      return out
    })
    return { texts, breaks }
  }
}

function breaks(text: string, i: number): boolean {
  const [a, b] = [text[i - 1], text[i]]
  if (BLANK.test(b) || insideCluster(text, i)) return false
  if (BLANK.test(a)) return true
  const [left, right] = [/[\udc00-\udfff]/.test(a) ? text.slice(i - 2, i) : a, /[\ud800-\udbff]/.test(b) ? text.slice(i, i + 2) : b]
  if (WIDE.test(left) || WIDE.test(right)) return !NOT_FIRST.test(right) && !NOT_LAST.test(left)
  return (a === '-' || a === '–' || a === '—' || a === '/') && LETTER.test(right) && !/\s/.test(text[i - 2] || ' ')
}

const widths = new Map<string, number>()
export function widthOf(text: string, f: Face): number {
  if (!text || text === '\u200b') return 0
  if (f.transform) text = f.transform === 'uppercase' ? text.toUpperCase() : f.transform === 'lowercase' ? text.toLowerCase() : text.replace(/(^|\s)\S/g, (c) => c.toUpperCase())
  const key = `${f.size}|${f.weight}|${f.family}|${text}`
  let width = widths.get(key)
  if (width === undefined) {
    if (widths.size > 20000) widths.clear()
    widths.set(key, (width = textWidth(text, { fontSize: f.size, fontFamily: f.family, fontWeight: f.weight })))
  }
  return width + f.spacing * [...text].length
}
