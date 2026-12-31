// 要比的内容：两段文字，或者一个补丁里的所有文件拼成的两段。

import { warnOnce } from '../../core/tree.ts'
import { languageOf } from '../code/index.ts'
import { DiffModel, lineIn } from './model.ts'
import { parsePatch, textsOf, type FilePatch } from './patch.ts'

export type Side = 'old' | 'new'
export const SIDES: Side[] = ['old', 'new']
type Both<T> = { old: T; new: T }

export interface Section {
  path: string; oldPath: string | null; status: string; binary: boolean
  /** 补丁里没有这个文件的行时，说明改了什么（`Renamed (100%)`、`Mode 100644 → 100755`）。 */
  summary: string | null
  model: DiffModel
  /** 每处改动开头那行（`@@`）：在这个文件的文字里从第几行开始。 */
  headers: { old: number; new: number; text: string }[]
  /** 这个文件从拼好的文字的第几行、第几处改动、第几个开头算起。 */
  at: Both<number>; hunkAt: number; headerAt: number
}
/** 一起着色的一段。 */
export interface Segment { at: number; text: string; language: string }

export interface Source {
  patch: boolean
  model: DiffModel
  sections: Section[]
  /** `[从第几行起, 这行的行号]`；没有时行号就是第几行。 */
  numbers: Both<[number, number][]>
  segments: Both<Segment[]>
}

const ends = (text: string) => (text && !text.endsWith('\n') ? text + '\n' : text)
const counts = (m: DiffModel, side: Side) => (side === 'old' ? m.oldStarts : m.newStarts).length

export function fromTexts(old: string, fresh: string, language: string | null | undefined, ignoreWhitespace: boolean): Source {
  const id = languageOf(language)
  const model = DiffModel.of(old, fresh, ignoreWhitespace)
  return { patch: false, model, sections: [], numbers: { old: [], new: [] }, segments: { old: [{ at: 0, text: old, language: id }], new: [{ at: 0, text: fresh, language: id }] } }
}

function summaryOf(file: FilePatch, status: string): string | null {
  if (file.hunks.length) return null
  const score = file.similarity === null ? '' : ` (${file.similarity}%)`
  const change = ({ added: 'Added', deleted: 'Deleted', renamed: `Renamed${score}`, copied: `Copied${score}` } as Record<string, string>)[status]
  const modes = [file.oldMode, file.newMode].filter((m) => m !== null)
  return [change, file.binary && 'Binary file', modes.length && `Mode ${modes.join(' → ')}`].filter(Boolean).join(' · ') || null
}

export function fromPatch(text: string, language: string | null | undefined, ignoreWhitespace: boolean): Source {
  let files: FilePatch[] = []
  try {
    files = parsePatch(text)
  } catch (error) {
    warnOnce(`diff.patch:${error.message}`, `DiffView：补丁不是统一格式：${error.message}`)
  }
  const out: Source = { patch: true, model: null, sections: [], numbers: { old: [], new: [] }, segments: { old: [], new: [] } }
  const texts: Both<string> = { old: '', new: '' }
  const at: Both<number> = { old: 0, new: 0 }
  const hunks: DiffModel['hunks'] = []
  let headerAt = 0
  for (const file of files) {
    const parts = textsOf(file)
    const model = DiffModel.within(parts.old, parts.new, ignoreWhitespace ? parts.runs : parts.blocks, ignoreWhitespace)
    const path = file.newPath ?? file.oldPath
    const id = languageOf(language || path)
    const status = file.oldPath === null && file.newPath !== null ? 'added' : file.oldPath !== null && file.newPath === null ? 'deleted' : file.renamed ? 'renamed' : file.copied ? 'copied' : 'modified'
    SIDES.forEach((side, k) => {
      const starts = side === 'old' ? model.oldStarts : model.newStarts
      parts.starts.forEach((start, i) => {
        out.numbers[side].push([at[side] + start[k], parts.firsts[i][k] + 1])
        const from = starts[start[k]] ?? parts[side].length
        const to = starts[parts.starts[i + 1]?.[k]] ?? parts[side].length
        if (to > from) out.segments[side].push({ at: at[side] + start[k], text: parts[side].slice(from, to), language: id })
      })
    })
    out.sections.push({
      path: path ?? '', oldPath: file.renamed || file.copied ? file.oldPath : null, binary: file.binary, status, summary: summaryOf(file, status),
      model, headers: file.hunks.map((h, i) => ({ old: parts.starts[i][0], new: parts.starts[i][1], text: h.header.trim() })),
      at: { ...at }, hunkAt: hunks.length, headerAt,
    })
    for (const h of model.hunks) hunks.push({ old: [h.old[0] + at.old, h.old[1] + at.old], new: [h.new[0] + at.new, h.new[1] + at.new] })
    for (const side of SIDES) {
      texts[side] += ends(parts[side])
      at[side] += counts(model, side)
    }
    headerAt += file.hunks.length
  }
  out.model = new DiffModel(texts.old, texts.new, hunks)
  return out
}

export const linesOf = (s: Source, side: Side) => counts(s.model, side)
export const lineOf = (s: Source, side: Side, line: number) => (side === 'old' ? lineIn(s.model.old, s.model.oldStarts, line) : lineIn(s.model.new, s.model.newStarts, line))

/** 最后一个不大于 `line` 的。 */
export function lastBefore<T>(list: T[], line: number, of: (item: T) => number) {
  let [low, high] = [0, list.length]
  while (low < high) {
    const mid = (low + high) >> 1
    if (of(list[mid]) <= line) low = mid + 1
    else high = mid
  }
  return low - 1
}
export function numberOf(s: Source, side: Side, line: number) {
  const run = s.numbers[side][lastBefore(s.numbers[side], line, (n) => n[0])]
  return run ? run[1] + line - run[0] : line + 1
}
export function lastNumber(s: Source, side: Side) {
  const runs = s.numbers[side]
  return runs.slice(1).reduce((n, run, i) => Math.max(n, runs[i][1] + run[0] - runs[i][0]), numberOf(s, side, linesOf(s, side)))
}
export const fileOf = (s: Source, side: Side, line: number) => lastBefore(s.sections, line, (f) => f.at[side])
export const fileOfHunk = (s: Source, hunk: number) => {
  const i = lastBefore(s.sections, hunk, (f) => f.hunkAt)
  return i >= 0 && hunk < s.sections[i].hunkAt + s.sections[i].model.hunks.length ? i : -1
}

/** 文件头上的名字；改名、复制时两个都写。 */
export const nameOf = (f: { path: string; oldPath: string | null }) => (f.oldPath ? `${f.oldPath} → ${f.path}` : f.path)

/** 一个文件连着的几段：`[拼好的文字里的行, 文件里的行, 行数]`。 */
export function runsOf(s: Source, side: Side, file: number): [number, number, number][] {
  if (!s.sections.length) return [[0, 0, linesOf(s, side)]]
  const from = s.sections[file].at[side]
  const to = s.sections[file + 1]?.at[side] ?? linesOf(s, side)
  const runs = s.numbers[side].filter(([at]) => at >= from && at < to)
  return runs.map(([at, number], i): [number, number, number] => [at, number - 1, Math.min(runs[i + 1]?.[0] ?? to, to) - at]).filter(([, , n]) => n > 0)
}

/** 文件里的第几行 → 拼好的文字里的第几行。 */
export function textLine(s: Source, side: Side, path: string | null | undefined, line: number): number {
  if (!s.sections.length) return line >= 0 && line < linesOf(s, side) ? line : -1
  const file = s.sections.findIndex((f) => f.path === path)
  if (file < 0) return -1
  for (const [at, first, n] of runsOf(s, side, file)) if (line >= first && line < first + n) return at + line - first
  return -1
}

export function hunkOf(s: Source, index: number) {
  const h = s.model.hunks[index]
  const file = fileOfHunk(s, index)
  const at = s.sections[file]?.at || { old: 0, new: 0 }
  return { index, oldStart: h.old[0] - at.old, oldLines: h.old[1] - h.old[0], newStart: h.new[0] - at.new, newLines: h.new[1] - h.new[0], file: Math.max(0, file) }
}
export function describe(s: Source, index: number, collapsed: ReadonlySet<string>) {
  const f = s.sections[index]
  const { added, deleted, hunks } = f.model.stats()
  return { index, path: f.path, oldPath: f.oldPath, status: f.status, binary: f.binary, added, deleted, hunks, firstHunk: f.hunkAt, collapsed: collapsed.has(f.path) }
}
