// 两段文字的差异：改了哪些行、改掉的行和新的行怎么配对、一行里改了哪些字。

import { diffLines, diffTokens, type Hunk } from './algorithm.ts'
export type { Hunk }

export type Inline = 'word-alt' | 'word' | 'char' | 'none'
export interface Pair { old?: number; new?: number }
type Span = [number, number]

const PAIR_CAP = 64
const SIMILAR = 0.4
const MOSTLY_CHANGED = 0.7
const INLINE_MAX = 10_000

export function lineStarts(text: string): number[] {
  if (!text) return []
  const starts = [0]
  for (let at = text.indexOf('\n'); at >= 0 && at + 1 < text.length; at = text.indexOf('\n', at + 1)) starts.push(at + 1)
  return starts
}
/** 每行带着自己的换行符。 */
const withBreaks = (text: string, starts: number[]) => starts.map((start, i) => text.slice(start, starts[i + 1] ?? text.length))
export const lineIn = (text: string, starts: number[], line: number) => {
  if (line >= starts.length) return ''
  const end = starts[line + 1] ?? text.length
  return text.slice(starts[line], text[end - 1] === '\n' && end > starts[line] ? end - 1 : end)
}

const comparable = (ignoreWhitespace: boolean) => (line: string) => (ignoreWhitespace ? line.replace(/[ \t\r\f]+/g, '') : line)

export class DiffModel {
  readonly oldStarts: number[]
  readonly newStarts: number[]
  readonly old: string
  readonly new: string
  hunks: Hunk[]
  constructor(before: string, after: string, hunks: Hunk[] = []) {
    this.old = before
    this.new = after
    this.oldStarts = lineStarts(before)
    this.newStarts = lineStarts(after)
    this.hunks = hunks
  }

  static of(before: string, after: string, ignoreWhitespace = false) {
    const model = new DiffModel(before, after)
    const plain = comparable(ignoreWhitespace)
    model.hunks = diffLines(withBreaks(before, model.oldStarts).map(plain), withBreaks(after, model.newStarts).map(plain))
    return model
  }

  /** 只在补丁自己标出的范围里比：跳过的行不能互相抵消。 */
  static within(before: string, after: string, blocks: Hunk[], ignoreWhitespace = false) {
    const model = new DiffModel(before, after)
    const plain = comparable(ignoreWhitespace)
    const [a, b] = [withBreaks(before, model.oldStarts).map(plain), withBreaks(after, model.newStarts).map(plain)]
    for (const block of blocks) {
      const span = (range: Span, most: number): Span => [Math.min(range[0], most), Math.min(range[1], most)]
      const [x, y] = [span(block.old, a.length), span(block.new, b.length)]
      if (x[0] === x[1] && y[0] === y[1]) continue
      if (x[0] === x[1] || y[0] === y[1]) {
        model.hunks.push({ old: x, new: y })
        continue
      }
      for (const h of diffLines(a.slice(...x), b.slice(...y))) model.hunks.push({ old: [h.old[0] + x[0], h.old[1] + x[0]], new: [h.new[0] + y[0], h.new[1] + y[0]] })
    }
    return model
  }

  stats() {
    return { added: this.hunks.reduce((n, h) => n + h.new[1] - h.new[0], 0), deleted: this.hunks.reduce((n, h) => n + h.old[1] - h.old[0], 0), hunks: this.hunks.length }
  }

  /** 一处改动里旧行和新行怎么并排：像的配在一起，其余依次填。 */
  pairs(index: number): Pair[] {
    const hunk = this.hunks[index]
    if (!hunk) return []
    const [n, m] = [hunk.old[1] - hunk.old[0], hunk.new[1] - hunk.new[0]]
    const anchors: [number, number][] = !n || !m || Math.max(n, m) > PAIR_CAP || (n === 1 && m === 1)
      ? []
      : align(
          Array.from({ length: n }, (_, i) => lineIn(this.old, this.oldStarts, hunk.old[0] + i)),
          Array.from({ length: m }, (_, i) => lineIn(this.new, this.newStarts, hunk.new[0] + i)),
        )
    const out: Pair[] = []
    let [i, j] = [0, 0]
    for (const [x, y, anchor] of [...anchors.map(([x, y]) => [x, y, true] as const), [n, m, false] as const]) {
      const both = Math.min(x - i, y - j)
      for (let k = 0; k < both; k++) out.push({ old: hunk.old[0] + i + k, new: hunk.new[0] + j + k })
      for (let k = i + both; k < x; k++) out.push({ old: hunk.old[0] + k })
      for (let k = j + both; k < y; k++) out.push({ new: hunk.new[0] + k })
      if (anchor) out.push({ old: hunk.old[0] + x, new: hunk.new[0] + y })
      ;[i, j] = [x + 1, y + 1]
    }
    return out
  }
}

const span = (starts: number[], text: string, [from, to]: Span): Span => {
  const start = starts[from] ?? text.length
  return [start, Math.max(start, starts[to] ?? text.length)]
}
function splice(into: string, lines: Span, from: string, fromLines: Span) {
  const [start, end] = span(lineStarts(into), into, lines)
  return into.slice(0, start) + from.slice(...span(lineStarts(from), from, fromLines)) + into.slice(end)
}
export const revertHunk = (m: DiffModel, h: Hunk) => splice(m.new, h.new, m.old, h.old)
export const acceptHunk = (m: DiffModel, h: Hunk) => splice(m.old, h.old, m.new, h.new)

function align(a: string[], b: string[]): [number, number][] {
  const [n, m] = [a.length, b.length]
  const [ta, tb] = [a.map(contentTokens), b.map(contentTokens)]
  const width = m + 1
  const score = new Float32Array((n + 1) * width)
  /** 0 配对，1 跳过旧行，2 跳过新行。 */
  const step = new Uint8Array((n + 1) * width)
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let best = -Infinity
      let choice = 1
      const alike = similarity(a[i - 1], b[j - 1], ta[i - 1], tb[j - 1])
      if (alike >= SIMILAR) {
        best = Math.fround(score[(i - 1) * width + j - 1] + alike)
        choice = 0
      }
      if (score[(i - 1) * width + j] > best) {
        best = score[(i - 1) * width + j]
        choice = 1
      }
      if (score[i * width + j - 1] > best) {
        best = score[i * width + j - 1]
        choice = 2
      }
      score[i * width + j] = best
      step[i * width + j] = choice
    }
  }
  const pairs: [number, number][] = []
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const s = step[i * width + j]
    if (s === 0) pairs.push([--i, --j])
    else if (s === 1) i--
    else j--
  }
  return pairs.reverse()
}

function similarity(a: string, b: string, ta: string[], tb: string[]) {
  ;[a, b] = [a.trim(), b.trim()]
  if (a === b) return 1
  if (!a || !b) return 0
  const least = Math.min(a.length, b.length)
  let prefix = 0
  while (prefix < least && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (suffix < least - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++
  const affix = (prefix + suffix) / Math.max(a.length, b.length)
  if (!ta.length || !tb.length) return affix
  let [i, j, common] = [0, 0, 0]
  while (i < ta.length && j < tb.length) {
    if (ta[i] < tb[j]) i++
    else if (ta[i] > tb[j]) j++
    else i++, j++, common++
  }
  return Math.max(affix, (2 * common) / (ta.length + tb.length))
}
const contentTokens = (line: string) => wordTokens(line).map(([a, b]) => line.slice(a, b)).filter((t) => t.trim()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

/** 一个用户看到的字：带着后面的组合符号、变体选择符和零宽连接的部分。 */
const GRAPHEME = /\r\n|(?:[\u{1F1E6}-\u{1F1FF}]{2}|[^])(?:[\p{M}\ufe0e\ufe0f\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]|\u200d[^]?)*/gu
const WORD = /[\p{Alphabetic}\p{N}_]/u
/** 逐个汉字比，不把整句当一个词。 */
const WIDE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\u{20000}-\u{3ffff}]/u
export function graphemes(line: string): Span[] {
  const out: Span[] = []
  // 只有常见字符时一个就是一个字。
  if (/^[\x20-\x7e\t]*$/.test(line)) for (let i = 0; i < line.length; i++) out.push([i, i + 1])
  else for (const m of line.matchAll(GRAPHEME)) out.push([m.index, m.index + m[0].length])
  return out
}
function wordTokens(line: string): Span[] {
  const out: Span[] = []
  let last = ''
  for (const [a, b] of graphemes(line)) {
    const c = String.fromCodePoint(line.codePointAt(a))
    const kind = /\s/.test(c) ? 'space' : WORD.test(c) && !WIDE.test(c) ? 'word' : 'other'
    if (out.length && kind === last && kind !== 'other') out[out.length - 1][1] = b
    else out.push([a, b])
    last = kind
  }
  return out
}

/** 一行里改掉的和新加的各是哪几段。改得太多时不标。 */
export function inlineOf(before: string, after: string, mode: Inline): [Span[], Span[]] {
  if (mode === 'none' || before === after || !before || !after || before.length > INLINE_MAX || after.length > INLINE_MAX) return [[], []]
  const tokens = mode === 'char' ? graphemes : wordTokens
  const [ta, tb] = [tokens(before), tokens(after)]
  let [ra, rb]: [Span[], Span[]] = [[], []]
  for (const h of diffTokens(ta.map((t) => before.slice(...t)), tb.map((t) => after.slice(...t)))) {
    if (h.old[1] > h.old[0]) ra.push([ta[h.old[0]][0], ta[h.old[1] - 1][1]])
    if (h.new[1] > h.new[0]) rb.push([tb[h.new[0]][0], tb[h.new[1] - 1][1]])
  }
  if (mode === 'word-alt') [ra, rb] = [joinClose(ra), joinClose(rb)]
  const mostly = (ranges: Span[], line: string) => ranges.reduce((n, [a, b]) => n + b - a, 0) > MOSTLY_CHANGED * line.length
  return mostly(ra, before) || mostly(rb, after) ? [[], []] : [ra, rb]
}
/** 中间只隔一个字的两段连成一段。 */
function joinClose(ranges: Span[]) {
  const out: Span[] = []
  for (const r of ranges) {
    const last = out[out.length - 1]
    if (last && r[0] - last[1] <= 1) last[1] = r[1]
    else out.push(r)
  }
  return out
}
