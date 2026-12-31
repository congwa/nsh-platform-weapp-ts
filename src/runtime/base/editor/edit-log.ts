// `onChange` 的 `edits`：应用知道的文本（报告过的，或它自己设的）到现在的文本，分开的各处改动。
//
// 改动是一个接一个做的，每一个的位置都在前面做完以后的文本里；撤销一串打字，一个字就是一个。
// 应用自己留着一份文本时，要的是它那份文本里互不重叠的范围。

import type { Position } from './model.ts'

/** 一个改动：`[from, to)` 换成了 `len` 个字。 */
export interface Change { from: number; to: number; len: number }
interface Text { text: string; starts: number[] }
export interface TextEdit { range: { start: Position; end: Position }; text: string }

function position(starts: number[], pos: number): Position {
  let [lo, hi] = [0, starts.length]
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (starts[mid] <= pos) lo = mid
    else hi = mid
  }
  return { line: lo, column: pos - starts[lo] }
}

export class EditLog {
  private known: Text
  changes: Change[] = []
  constructor(now: Text) {
    this.known = { text: now.text, starts: now.starts }
  }
  /** 应用已经知道这份文本。 */
  reset(now: Text) {
    this.known = { text: now.text, starts: now.starts }
    this.changes = []
  }
  /** 应用知道的文本变成 `now` 的各处改动，靠后的在前；此后应用知道的就是 `now`。 */
  take(now: Text): TextEdit[] {
    const { text, starts } = this.known
    const out = merge(this.changes).reverse().flatMap(({ from, to, start, end }): TextEdit[] => {
      const next = now.text.slice(start, end)
      // 改过去又改回来的不算。
      return next === text.slice(from, to) ? [] : [{ range: { start: position(starts, from), end: position(starts, to) }, text: next }]
    })
    this.reset(now)
    return out
  }
}

/** 换掉的一段，用离前一段的距离定位：前面改了，后面的不用跟着挪。 */
interface Hunk { gap: number; old: number; len: number }
/**
 * 按顺序做的改动合成原文里的范围：`[from, to)` 在做之前的文本里，`[start, end)` 在做完以后的文本里。
 * 从前往后，挨着的并成一处。
 *
 * 分界停在上一个改动的地方。改动总是一串一串地经过文本（全部替换往后走，撤销往前走），
 * 分界每次只挪一两段，整个列表是线性的。
 */
export function merge(changes: Change[]): { from: number; to: number; start: number; end: number }[] {
  // 分界前面的按顺序放；后面的倒着放，最近的在末尾。
  const before: Hunk[] = []
  const after: Hunk[] = []
  /** `before` 的最后一段在当时的文本里到哪里为止。 */
  let at = 0
  for (const { from: start, to: end, len } of changes) {
    while (at >= start && before.length) {
      const h = before.pop()
      at -= h.gap + h.len
      after.push(h)
    }
    for (let h = after[after.length - 1]; h && at + h.gap + h.len < start; h = after[after.length - 1]) {
      at += h.gap + h.len
      before.push(after.pop())
    }
    // 碰到的各段和这个改动并成一段：当时文本的 `[low, high)`，原来是 `old` 个字。
    let [low, high, old, from] = [start, start, 0, at]
    const near = after[after.length - 1]
    if (near && at + near.gap <= end) {
      after.pop()
      const first = at + near.gap
      low = Math.min(low, first)
      high = first + near.len
      old = first - low + near.old
      for (let next = after[after.length - 1]; next && high + next.gap <= end; next = after[after.length - 1]) {
        after.pop()
        high += next.gap + next.len
        old += next.gap + next.old
      }
      from = high
    }
    if (high < end) {
      old += end - high
      high = end
    }
    if (after.length) after[after.length - 1] = { ...after[after.length - 1], gap: after[after.length - 1].gap - (high - from) }
    const own = start - low + len + high - end
    before.push({ gap: low - at, old, len: own })
    at = low + own
  }
  let [was, now] = [0, 0]
  return [...before, ...after.reverse()].map((h) => {
    const [from, start] = [was + h.gap, now + h.gap]
    was = from + h.old
    now = start + h.len
    return { from, to: was, start, end: now }
  })
}
