// 编辑器的文本、选区、撤销，和不依赖界面的命令。位置都是 UTF-16 偏移。

import { BRACKETS, CLOSERS, closing, indentsAfter, outdents, type Rules } from './rules.ts'

export interface Sel { a: number; h: number }
export interface Edit { from: number; to: number; text: string }
export interface Position { line: number; column: number }
type Kind = 'type' | 'delete' | 'other'
interface Step { edits: Edit[]; before: Sel[]; after: Sel[]; kind: Kind }

export const low = (s: Sel) => Math.min(s.a, s.h)
export const high = (s: Sel) => Math.max(s.a, s.h)
const at = (n: number): Sel => ({ a: n, h: n })
const WORD = /[\p{L}\p{N}_]/u
const isLow = (c: string) => c >= '\udc00' && c <= '\udfff'
/** 一个字的 UTF-8 长度。 */
const wide = (char: string) => (char.length > 1 ? 4 : char < '\u0080' ? 1 : char < '\u0800' ? 2 : 3)

/** 编辑之后一个位置到了哪里。`after`：正好在这里插入时，跟着到插入内容的后面。 */
export function mapped(pos: number, edits: Edit[], after: boolean): number {
  let delta = 0
  for (const e of edits) {
    if (pos < e.from || (pos === e.from && (e.from < e.to || !after))) break
    if (pos >= e.to) delta += e.text.length - (e.to - e.from)
    else return e.from + delta + (after ? e.text.length : 0)
  }
  return pos + delta
}

export class Model {
  text = ''
  starts: number[] = [0]
  sels: Sel[] = [at(0)]
  rules: Rules
  tab = 4
  hard = false
  autoClose = true
  autoIndent = true
  /** 每次编辑后调用：标记、折叠、块跟着文本走。 */
  onEdit: (edits: Edit[], before: { text: string; starts: number[] }) => void = () => {}
  private undos: Step[] = []
  private redos: Step[] = []
  private past: Sel[][] = []
  private future: Sel[][] = []
  private grown: Sel[][] = []
  private goal: number | null = null
  private sealed = true

  constructor(text: string, rules: Rules) {
    this.rules = rules
    this.set(text)
  }
  private set(text: string) {
    this.text = text
    this.starts = [0]
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) this.starts.push(i + 1)
  }
  get lines() { return this.starts.length }
  end(line: number) { return line + 1 < this.lines ? this.starts[line + 1] - 1 : this.text.length }
  line(line: number) { return this.text.slice(this.starts[line], this.end(line)) }
  lineAt(pos: number) {
    let [lo, hi] = [0, this.lines]
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.starts[mid] <= pos) lo = mid
      else hi = mid
    }
    return lo
  }
  position(pos: number): Position {
    const line = this.lineAt(pos)
    return { line, column: pos - this.starts[line] }
  }
  offset(p: Position) {
    const line = Math.min(Math.max(0, p?.line | 0), this.lines - 1)
    return Math.min(this.end(line), this.starts[line] + Math.max(0, p?.column | 0))
  }
  get main() { return this.sels[this.sels.length - 1] }
  get unit() { return this.hard ? '\t' : ' '.repeat(this.tab) }
  /** 从行首到这里占几列，制表符按 `tab` 对齐。 */
  columns(text: string) {
    let n = 0
    for (const c of text) n += c === '\t' ? this.tab - (n % this.tab) : 1
    return n
  }

  // 选区 ----
  select(sels: Sel[], remember = true) {
    const size = this.text.length
    const fit = (n: number) => {
      n = Math.min(size, Math.max(0, n))
      return isLow(this.text[n] || '') ? n - 1 : n
    }
    const main = sels.length - 1
    const order = sels.map((s, i) => ({ a: fit(s.a), h: fit(s.h), main: i === main })).sort((x, y) => low(x) - low(y) || high(x) - high(y))
    const out: typeof order = []
    for (const s of order) {
      const last = out[out.length - 1]
      if (last && (low(s) < high(last) || (low(s) === high(last) && (s.a === s.h || last.a === last.h)))) {
        const [from, to] = [low(last), Math.max(high(last), high(s))]
        const back = (s.main ? s : last).h < (s.main ? s : last).a
        out[out.length - 1] = { a: back ? to : from, h: back ? from : to, main: last.main || s.main }
      } else out.push(s)
    }
    const next = [...out.filter((s) => !s.main), ...out.filter((s) => s.main)].map(({ a, h }) => ({ a, h }))
    if (JSON.stringify(next) === JSON.stringify(this.sels)) return false
    if (remember) {
      this.past.push(this.sels)
      if (this.past.length > 100) this.past.shift()
      this.future = []
      this.sealed = true
    }
    this.sels = next
    this.goal = null
    return true
  }
  private sorted() { return [...this.sels].sort((x, y) => low(x) - low(y)) }

  // 编辑 ----
  apply(list: Edit[], after?: Sel[], kind: Kind = 'other', join = false) {
    const edits: Edit[] = []
    for (const e of [...list].sort((x, y) => x.from - y.from || x.to - y.to)) {
      const last = edits[edits.length - 1]
      if (last && e.from < last.to) continue
      edits.push(e)
    }
    const real = edits.filter((e) => this.text.slice(e.from, e.to) !== e.text)
    if (!real.length) return after ? this.select(after) : false
    const before = this.sels
    const back = this.commit(real)
    const map = (s: Sel): Sel => (s.a === s.h ? at(mapped(s.h, real, true)) : { a: mapped(s.a, real, s.a < s.h), h: mapped(s.h, real, s.h < s.a) })
    this.sels = [at(0)]
    this.select(after || before.map(map), false)
    const last = this.undos[this.undos.length - 1]
    const joins = join || (last && !this.sealed && kind !== 'other' && last.kind === kind && real.length === last.after.length && real.every((e) => (kind === 'type' ? e.from === e.to && !/^\s/.test(e.text) : true)) && JSON.stringify(last.after) === JSON.stringify(before))
    if (joins) {
      // 一段连着打的字撤销一次就回去：把两步并成一步。
      last.edits = merge(last.edits, back)
      last.after = this.sels
    } else this.undos.push({ edits: [...back].reverse(), before, after: this.sels, kind })
    if (this.undos.length > 1000) this.undos.shift()
    this.redos = []
    this.sealed = kind === 'other'
    this.past = []
    this.future = []
    this.grown = []
    return true
  }
  /** 改文本，返回改回去要做的编辑（新文本里的位置）。 */
  private commit(edits: Edit[]): Edit[] {
    const before = { text: this.text, starts: this.starts }
    const back: Edit[] = []
    let [out, done, delta] = ['', 0, 0]
    for (const e of edits) {
      out += this.text.slice(done, e.from) + e.text
      back.push({ from: e.from + delta, to: e.from + delta + e.text.length, text: this.text.slice(e.from, e.to) })
      delta += e.text.length - (e.to - e.from)
      done = e.to
    }
    this.set(out + this.text.slice(done))
    this.onEdit(edits, before)
    return back
  }
  get canUndo() { return this.undos.length > 0 }
  get canRedo() { return this.redos.length > 0 }
  private travel(from: Step[], to: Step[], back: boolean) {
    const step = from.pop()
    if (!step) return false
    // `edits` 按顺序逐个做：每一个的位置都是前面做完后的。
    const reverse: Edit[] = []
    for (const e of step.edits) reverse.unshift(...this.commit([e]))
    to.push({ ...step, edits: reverse })
    this.sels = [at(0)]
    this.select(back ? step.before : step.after, false)
    this.sealed = true
    return true
  }
  undo() { return this.travel(this.undos, this.redos, true) }
  redo() { return this.travel(this.redos, this.undos, false) }
  seal() { this.sealed = true }

  /** 在每个选区处改；`a`、`h` 是新选区在插入内容里的位置（可以是负的）。 */
  private each(make: (s: Sel, i: number) => (Edit & { a?: number; h?: number }) | null, kind: Kind = 'other', join = false) {
    const main = this.main
    const edits: Edit[] = []
    const after: Sel[] = []
    let [delta, last, mainAt] = [0, 0, 0]
    let twin: Edit | null = null
    let base = 0
    this.sorted().forEach((s, i) => {
      const e = make(s, i)
      if (s === main) mainAt = after.length
      // 几个光标要做的是同一处改动：只做一次。
      if (e && twin && e.from === twin.from && e.to === twin.to && e.text === twin.text) return void after.push({ a: base + (e.a ?? e.h ?? e.text.length), h: base + (e.h ?? e.text.length) })
      // 要重写的文字已经被前一个光标改了。
      if (!e || (kind === 'other' && e.text && e.from < last)) return void after.push({ a: s.a + delta, h: s.h + delta })
      twin = e
      const from = Math.max(e.from, last)
      const cut = from - e.from
      last = Math.max(from, e.to)
      edits.push({ from, to: last, text: e.text })
      const head = e.h ?? e.text.length
      base = from - cut + delta
      after.push({ a: base + (e.a ?? head), h: base + head })
      delta += e.text.length - (last - from)
    })
    after.push(...after.splice(mainAt, 1))
    return this.apply(edits, after, kind, join)
  }
  insert(text: string) { return this.each((s) => ({ from: low(s), to: high(s), text })) }

  private lead(line: number) { return this.line(line).match(/^[ \t]*/)[0] }
  private indentTo(columns: number) { return this.hard ? '\t'.repeat(Math.floor(columns / this.tab)) + ' '.repeat(columns % this.tab) : ' '.repeat(columns) }
  isWord(c: string) { return !!c && (WORD.test(c) || this.rules.word.includes(c)) }

  /** 打进来一个字：补上另一半、跳过另一半、右括号对齐。 */
  type(text: string) {
    if (text === '\n') return this.newline()
    const r = this.rules
    if ([...text].length === 1 && this.autoClose) {
      const close = closing(r, text)
      const all = this.sorted()
      const next = (s: Sel) => this.text[high(s)] || ''
      if ((text in CLOSERS || close === text) && all.every((s) => s.a === s.h && next(s) === text)) return this.select(all.map((s) => at(s.h + 1)), false)
      if (close && all.every((s) => s.a !== s.h)) return this.each((s) => ({ from: low(s), to: high(s), text: text + this.text.slice(low(s), high(s)) + close, a: s.a < s.h ? 1 : 1 + high(s) - low(s), h: s.a < s.h ? 1 + high(s) - low(s) : 1 }))
      const fits = (s: Sel) => {
        const [before, after] = [this.text[low(s) - 1] || '', next(s)]
        if (after && !/\s/.test(after) && !';:.,=>'.includes(after) && !(after in CLOSERS) && !r.quotes.includes(after)) return false
        return !'\'"'.includes(text) || !this.isWord(before)
      }
      if (close && all.every(fits)) return this.each((s) => ({ from: low(s), to: high(s), text: text + close, h: 1 }), 'type')
    }
    if (this.autoIndent && (text in CLOSERS || (r.outdent && /^[\w<\/]$/.test(text)))) {
      const done = this.each((s) => {
        const line = this.lineAt(low(s))
        const before = this.text.slice(this.starts[line], low(s))
        const now = before + text
        const whole = (now + this.text.slice(high(s), this.end(this.lineAt(high(s))))).trim()
        const hit = text in CLOSERS ? !before.trim() : !outdents(r, before) && outdents(r, whole) && now.trim() === whole
        if (!hit) return { from: low(s), to: high(s), text }
        const lead = this.lead(line)
        const open = text in CLOSERS ? this.match(low(s), CLOSERS[text]) : null
        const want = open !== null ? this.lead(this.lineAt(open)) : this.indentTo(Math.max(0, this.columns(this.lead(Math.max(0, line - 1))) - (indentsAfter(r, this.line(Math.max(0, line - 1))) ? 0 : this.tab)))
        const to = this.columns(want) < this.columns(lead) ? want : lead
        return { from: this.starts[line], to: high(s), text: to + now.slice(lead.length) }
      }, 'type')
      return done
    }
    return this.each((s) => ({ from: low(s), to: high(s), text }), 'type')
  }
  /** 往前找没有配上的左括号。 */
  private match(from: number, open: string): number | null {
    let depth = 0
    for (let i = from - 1; i >= 0; i--) {
      const c = this.text[i]
      if (c === BRACKETS[open]) depth++
      else if (c === open && !depth--) return i
    }
    return null
  }
  newline() {
    return this.each((s) => {
      const [from, to] = [low(s), high(s)]
      const line = this.lineAt(from)
      const before = this.text.slice(this.starts[line], from)
      const lead = this.autoIndent ? before.match(/^[ \t]*/)[0] : ''
      const deeper = this.autoIndent && indentsAfter(this.rules, before) ? lead + this.unit : lead
      const [prev, next] = [this.text[from - 1], this.text[to]]
      const text = '\n' + deeper
      return deeper !== lead && prev in BRACKETS && next === BRACKETS[prev] ? { from, to, text: `${text}\n${lead}`, h: text.length } : { from, to, text }
    })
  }
  /** 退格：删选中的；行首的空格删到上一级缩进；一对空括号一起删。 */
  backspace() {
    return this.each((s) => {
      if (s.a !== s.h) return { from: low(s), to: high(s), text: '' }
      const pos = s.h
      const start = this.starts[this.lineAt(pos)]
      const before = this.text.slice(start, pos)
      if (this.autoIndent && before && !before.trim() && before.endsWith(' ')) return { from: pos - Math.min(before.match(/ *$/)[0].length, (this.columns(before) % this.tab) || this.tab), to: pos, text: '' }
      const pair = this.autoClose && closing(this.rules, this.text[pos - 1] || '') === this.text[pos] && pos < this.text.length
      return { from: this.left(pos), to: pos + (pair ? 1 : 0), text: '' }
    }, 'delete')
  }
  /** 输入法改了刚打的几个字：光标前 `count` 个换成 `text`。并进打那几个字的步骤，撤销时不会露出拼音。 */
  replaceBefore(count: number, text: string) {
    const follows = (step: Step | undefined, now: Sel[]) => step?.kind === 'type' && JSON.stringify(step.after) === JSON.stringify(now)
    const typed = (step: Step) => step.edits.reduce((n, e) => n + e.to - e.from, 0) / step.after.length
    let last = this.undos[this.undos.length - 1]
    if (!text || !follows(last, this.sels)) last = null
    while (last && typed(last) < count) {
      const step = this.undos[this.undos.length - 2]
      if (!follows(step, last.before)) break
      this.undos.pop()
      Object.assign(step, { edits: [...last.edits, ...step.edits], after: last.after })
      last = step
    }
    return this.each((s) => ({ from: Math.max(0, low(s) - count), to: high(s), text }), text ? 'type' : 'delete', !!last && typed(last) >= count)
  }

  // 移动 ----
  left(pos: number) {
    if (pos <= 0) return 0
    const start = Math.max(0, pos - 32)
    const all = clusters(this.text.slice(start, pos))
    return pos - (all[all.length - 1] || ' ').length
  }
  right(pos: number) { return pos >= this.text.length ? pos : pos + (clusters(this.text.slice(pos, pos + 32))[0] || ' ').length }
  private kind(c: string) { return !c ? 0 : c === '\n' ? 1 : /\s/.test(c) ? 2 : this.isWord(c) ? 3 : 4 }
  private word(pos: number, by: 1 | -1) {
    const peek = () => this.kind(by > 0 ? this.text[pos] : this.text[pos - 1])
    if (peek() === 1) return pos + by
    while (peek() === 2) pos += by
    const kind = peek()
    while (kind > 2 && peek() === kind) pos += by
    return pos
  }
  private subword(pos: number, by: 1 | -1) {
    const to = this.word(pos, by)
    const [from, end] = [Math.min(pos, to), Math.max(pos, to)]
    const cuts = [...this.text.slice(from, end).matchAll(/[a-z0-9](?=[A-Z])|[A-Z](?=[A-Z][a-z])|_+(?=[^_])/g)].map((m) => from + m.index + m[0].length).filter((c) => c > from && c < end)
    return (by > 0 ? cuts[0] : cuts[cuts.length - 1]) ?? to
  }
  private paragraph(pos: number, by: 1 | -1) {
    let line = this.lineAt(pos) + by
    const blank = (l: number) => !this.line(l).trim()
    while (line >= 0 && line < this.lines && blank(line)) line += by
    while (line >= 0 && line < this.lines && !blank(line)) line += by
    return line < 0 ? 0 : line >= this.lines ? this.text.length : this.starts[line]
  }
  vertical(pos: number, by: number, goal: number) {
    const line = this.lineAt(pos) + by
    if (line < 0) return 0
    if (line >= this.lines) return this.text.length
    return Math.min(this.end(line), this.starts[line] + goal)
  }
  private motion(name: string, s: Sel, page: number, goal: number): number | null {
    const line = this.lineAt(s.h)
    switch (name) {
      case 'Left': return this.left(s.h)
      case 'Right': return this.right(s.h)
      case 'Up': return this.vertical(s.h, -1, goal)
      case 'Down': return this.vertical(s.h, 1, goal)
      case 'PageUp': return this.vertical(s.h, -page, goal)
      case 'PageDown': return this.vertical(s.h, page, goal)
      case 'WordLeft': return this.word(s.h, -1)
      case 'WordRight': return this.word(s.h, 1)
      case 'SubwordLeft': return this.subword(s.h, -1)
      case 'SubwordRight': return this.subword(s.h, 1)
      case 'ParagraphUp': return this.paragraph(s.h, -1)
      case 'ParagraphDown': return this.paragraph(s.h, 1)
      case 'LineStart': {
        const text = this.starts[line] + this.lead(line).length
        return s.h === text ? this.starts[line] : text
      }
      case 'LineEnd': return this.end(line)
      case 'DocumentStart': return 0
      case 'DocumentEnd': return this.text.length
    }
    return null
  }
  /** `pos` 所在的单词；不在单词上时是它碰到的一段。 */
  wordAt(pos: number): [number, number] {
    let side = this.kind(this.text[pos])
    const before = this.kind(this.text[pos - 1])
    if (before === 3 && side !== 3) side = 3
    else if (side < 2 && before > 1) side = before
    if (side < 2) return [pos, pos]
    let [from, to] = [pos, pos]
    while (this.kind(this.text[from - 1]) === side) from--
    while (this.kind(this.text[to]) === side) to++
    return [from, to]
  }
  /** 光标旁的括号和配对的那个。 */
  brackets(pos: number): [number, number] | null {
    for (const i of [pos, pos - 1]) {
      const c = this.text[i]
      if (c in BRACKETS) {
        let depth = 0
        for (let j = i; j < this.text.length; j++) {
          if (this.text[j] === c) depth++
          else if (this.text[j] === BRACKETS[c] && !--depth) return [i, j]
        }
      } else if (c in CLOSERS) {
        const open = this.match(i, CLOSERS[c])
        if (open !== null) return [i, open]
      }
    }
    return null
  }
  private around(from: number, to: number): [number, number] | null {
    for (let i = from - 1, depth: Record<string, number> = {}; i >= 0; i--) {
      const c = this.text[i]
      if (c in CLOSERS) depth[CLOSERS[c]] = (depth[CLOSERS[c]] || 0) + 1
      else if (c in BRACKETS) {
        if (depth[c]) depth[c]--
        else {
          const pair = this.brackets(i)
          if (pair && pair[0] === i && pair[1] >= to) return [i, pair[1]]
        }
      }
    }
    return null
  }
  private grow(s: Sel): Sel {
    const [from, to] = [low(s), high(s)]
    const options: [number, number][] = [this.wordAt(s.h)]
    const line = this.lineAt(from)
    const pair = this.around(from, to)
    if (pair) options.push([pair[0] + 1, pair[1]], [pair[0], pair[1] + 1])
    const quoted = [...this.line(line).matchAll(/(["'`])(?:\\.|(?!\1).)*\1/g)].map((m) => [this.starts[line] + m.index, this.starts[line] + m.index + m[0].length])
    for (const [a, b] of quoted) options.push([a + 1, b - 1], [a, b])
    options.push([this.starts[line], this.end(this.lineAt(to))], [0, this.text.length])
    const best = options.filter(([a, b]) => a <= from && b >= to && b - a > to - from).sort((x, y) => x[1] - x[0] - (y[1] - y[0]))[0]
    return best ? { a: best[0], h: best[1] } : s
  }

  // 命令 ----
  private rows(): number[] {
    const out = new Set<number>()
    for (const s of this.sels) {
      const last = this.lineAt(high(s))
      for (let l = this.lineAt(low(s)); l <= last; l++) if (l === this.lineAt(low(s)) || this.starts[l] < high(s)) out.add(l)
    }
    return [...out].sort((a, b) => a - b)
  }
  /** 连在一起的行。 */
  private groups(): [number, number][] {
    const out: [number, number][] = []
    for (const l of this.rows()) {
      const last = out[out.length - 1]
      if (last && last[1] === l - 1) last[1] = l
      else out.push([l, l])
    }
    return out
  }
  /** 选中的行整块换掉。 */
  private relined(make: (lines: string[]) => string[]) {
    return this.apply(this.groups().map(([a, b]) => ({ from: this.starts[a], to: this.end(b), text: make(Array.from({ length: b - a + 1 }, (_, i) => this.line(a + i))).join('\n') })))
  }
  /** 找 `text` 的下一处；`by` 是方向，到头绕回。只在选区之间的空当里找，不和选中的重叠；光标可以在里面。 */
  private occurrence(text: string, by: 1 | -1): number {
    const picked = this.sorted().filter((s) => s.a !== s.h)
    const main = picked.indexOf(this.main)
    const gaps = Array.from({ length: picked.length + 1 }, (_, i) => [i ? high(picked[i - 1]) : 0, i < picked.length ? low(picked[i]) : this.text.length])
    const order = by > 0 ? [...gaps.slice(main + 1), ...gaps.slice(0, main + 1)] : [...gaps.slice(0, main + 1).reverse(), ...gaps.slice(main + 1).reverse()]
    for (const [from, to] of order) {
      const gap = this.text.slice(from, to)
      const at = by > 0 ? gap.indexOf(text) : gap.lastIndexOf(text)
      if (at >= 0) return from + at
    }
    return -1
  }
  /** 做一个命令；返回有没有变。不认识的返回 `null`。 */
  run(name: string, page = 20): boolean | null {
    const move = name.match(/^(move|select)([A-Z]\w*)$/)
    if (move) {
      const vertical = /^(Up|Down|PageUp|PageDown)$/.test(move[2])
      const goals = vertical && this.goal !== null ? this.goal : null
      const goalOf = (s: Sel) => goals ?? this.position(s.h).column
      const main = this.main
      const goal = vertical ? goalOf(main) : null
      if (this.motion(move[2], main, page, 0) !== null) {
        const changed = this.select(this.sels.map((s) => {
          if (move[1] === 'move' && s.a !== s.h && /^(Left|Right)$/.test(move[2])) return at(move[2] === 'Left' ? low(s) : high(s))
          const h = this.motion(move[2], s, page, goalOf(s))
          return move[1] === 'move' ? at(h) : { a: s.a, h }
        }))
        this.goal = goal
        return changed
      }
    }
    const r = this.rules
    const cutTo = (to: (s: Sel) => number) => this.each((s) => {
      const end = s.a === s.h ? to(s) : s.a
      return { from: Math.min(s.h, end), to: Math.max(s.h, end), text: '' }
    }, 'delete')
    switch (name) {
      case 'moveToMatchingBracket': return this.select(this.sels.map((s) => at(this.brackets(s.h)?.[1] ?? s.h)))
      case 'selectAll': return this.select([{ a: 0, h: this.text.length }])
      case 'selectWord': return this.select(this.sels.map((s) => ({ a: this.wordAt(s.h)[0], h: this.wordAt(s.h)[1] })))
      case 'selectLine': return this.select(this.sels.map((s) => {
        const [a, b] = [this.lineAt(low(s)), this.lineAt(high(s))]
        const whole = low(s) === this.starts[a] && high(s) === this.end(b)
        return { a: this.starts[a], h: whole ? Math.min(this.text.length, this.end(b) + 1) : this.end(b) }
      }))
      case 'selectNextOccurrence': case 'selectPreviousOccurrence': case 'selectAllOccurrences': {
        if (this.main.a === this.main.h) {
          const [a, h] = this.wordAt(this.main.h)
          if (a === h) return false
          this.select([...this.sels.slice(0, -1), { a, h }])
          if (name !== 'selectAllOccurrences') return true
        }
        const text = this.text.slice(low(this.main), high(this.main))
        if (name === 'selectAllOccurrences') {
          const all: Sel[] = []
          for (let i = this.text.indexOf(text); i >= 0; i = this.text.indexOf(text, i + text.length)) all.push({ a: i, h: i + text.length })
          return this.select(all)
        }
        const next = this.occurrence(text, name === 'selectNextOccurrence' ? 1 : -1)
        return next >= 0 && this.select([...this.sels, { a: next, h: next + text.length }])
      }
      case 'singleSelection': return this.select([this.main])
      case 'addCaretAbove': case 'addCaretBelow': {
        const by = name === 'addCaretAbove' ? -1 : 1
        const column = this.position(this.main.h).column
        const edge = this.sels.map((s) => this.lineAt(s.h)).reduce((x, y) => (by < 0 ? Math.min(x, y) : Math.max(x, y)))
        return edge + by >= 0 && edge + by < this.lines && this.select([...this.sels, at(this.offset({ line: edge + by, column }))])
      }
      case 'expandSelection': {
        const before = this.sels
        const grown = this.grown
        const changed = this.select(before.map((s) => this.grow(s)))
        this.grown = changed ? [...grown, before] : grown
        return changed
      }
      case 'shrinkSelection': {
        const grown = this.grown
        const back = grown.pop()
        const changed = !!back && this.select(back)
        this.grown = grown
        return changed
      }
      case 'undoSelection': case 'redoSelection': {
        const [from, to] = name === 'undoSelection' ? [this.past, this.future] : [this.future, this.past]
        const next = from.pop()
        if (!next) return false
        to.push(this.sels)
        return this.select(next, false)
      }
      case 'splitSelectionIntoLines': return this.select(this.sels.flatMap((s) => {
        const [a, b] = [this.lineAt(low(s)), this.lineAt(high(s))]
        return Array.from({ length: b - a + 1 }, (_, i) => ({ a: Math.max(low(s), this.starts[a + i]), h: Math.min(high(s), this.end(a + i)) }))
      }))
      case 'deleteBackward': return this.backspace()
      case 'deleteForward': return cutTo((s) => this.right(s.h))
      case 'deleteWordLeft': return cutTo((s) => this.word(s.h, -1))
      case 'deleteWordRight': return cutTo((s) => this.word(s.h, 1))
      case 'deleteToLineStart': return cutTo((s) => (s.h === this.starts[this.lineAt(s.h)] ? this.left(s.h) : this.starts[this.lineAt(s.h)]))
      case 'deleteToLineEnd': return cutTo((s) => (s.h === this.end(this.lineAt(s.h)) ? this.right(s.h) : this.end(this.lineAt(s.h))))
      case 'deleteLine': return this.apply(this.groups().map(([a, b]) => (b + 1 < this.lines ? { from: this.starts[a], to: this.starts[b + 1], text: '' } : { from: Math.max(0, this.starts[a] - 1), to: this.end(b), text: '' })))
      case 'newline': return this.newline()
      case 'newlineBelow': this.select(this.sels.map((s) => at(this.end(this.lineAt(s.h)))), false); return this.newline()
      case 'newlineAbove': return this.each((s) => {
        const line = this.lineAt(s.h)
        const lead = this.lead(line)
        return { from: this.starts[line], to: this.starts[line], text: `${lead}\n`, h: lead.length }
      })
      case 'indent': {
        if (this.sels.every((s) => s.a === s.h)) return this.each((s) => ({ from: s.h, to: s.h, text: this.hard ? '\t' : ' '.repeat(this.tab - (this.columns(this.text.slice(this.starts[this.lineAt(s.h)], s.h)) % this.tab)) }))
        const edits = this.rows().filter((l) => this.line(l)).map((l) => ({ from: this.starts[l], to: this.starts[l], text: this.unit }))
        return this.apply(edits, this.sels.map((s) => ({ a: mapped(s.a, edits, s.a >= s.h), h: mapped(s.h, edits, s.h >= s.a) })))
      }
      case 'outdent': return this.apply(this.rows().map((l) => {
        const lead = this.lead(l)
        const take = lead[0] === '\t' ? 1 : Math.min(this.tab, lead.match(/^ */)[0].length)
        return { from: this.starts[l], to: this.starts[l] + take, text: '' }
      }))
      case 'toggleComment': {
        const rows = this.rows().filter((l) => this.line(l).trim())
        if (!rows.length) return false
        if (!r.line) return this.run('toggleBlockComment')
        const [on, mark] = [rows.every((l) => this.line(l).trimStart().startsWith(r.line)), r.line]
        const column = Math.min(...rows.map((l) => this.lead(l).length))
        return this.apply(rows.map((l) => {
          if (!on) return { from: this.starts[l] + column, to: this.starts[l] + column, text: `${mark} ` }
          const from = this.starts[l] + this.lead(l).length
          return { from, to: from + mark.length + (this.text[from + mark.length] === ' ' ? 1 : 0), text: '' }
        }))
      }
      case 'toggleBlockComment': {
        if (!r.block) return false
        const [open, close] = r.block
        return this.each((s) => {
          let [from, to] = [low(s), high(s)]
          if (from === to) [from, to] = [this.starts[this.lineAt(from)] + this.lead(this.lineAt(from)).length, this.end(this.lineAt(to))]
          const inner = this.text.slice(from, to)
          const m = inner.trim()
          if (m.startsWith(open) && m.endsWith(close) && m.length >= open.length + close.length && !endsSecond(m.slice(open.length, -close.length), open, close)) return { from, to, text: inner.replace(m, () => m.slice(open.length, -close.length).replace(/^ | $/g, '')), a: 0 }
          return { from, to, text: `${open} ${inner} ${close}`, a: open.length + 1, h: open.length + 1 + inner.length }
        })
      }
      case 'moveLinesUp': case 'moveLinesDown': {
        const by = name === 'moveLinesUp' ? -1 : 1
        const groups = this.groups()
        if (groups.some(([a, b]) => (by < 0 ? a === 0 : b === this.lines - 1))) return false
        const shift = (pos: number) => {
          const [a, b] = groups.find(([, y]) => this.lineAt(pos) <= y + 1)
          return pos + (by < 0 ? -(this.line(a - 1).length + 1) : this.line(b + 1).length + 1)
        }
        const after = this.sels.map((s) => ({ a: shift(s.a), h: shift(s.h) }))
        return this.apply(groups.map(([a, b]) => {
          const body = this.text.slice(this.starts[a], this.end(b))
          return by < 0 ? { from: this.starts[a - 1], to: this.end(b), text: `${body}\n${this.line(a - 1)}` } : { from: this.starts[a], to: this.end(b + 1), text: `${this.line(b + 1)}\n${body}` }
        }), after)
      }
      case 'duplicateLinesUp': case 'duplicateLinesDown': {
        const groups = this.groups()
        let moved = 0
        const by = groups.map(([a, b]) => {
          const size = this.end(b) - this.starts[a] + 1
          const own = name === 'duplicateLinesDown' ? moved + size : moved
          moved += size
          return own
        })
        const shift = (pos: number) => pos + by[groups.findIndex(([, y]) => this.lineAt(pos) <= y + 1)]
        return this.apply(groups.map(([a, b]) => ({ from: this.starts[a], to: this.starts[a], text: `${this.text.slice(this.starts[a], this.end(b))}\n` })), this.sels.map((s) => ({ a: shift(s.a), h: shift(s.h) })))
      }
      case 'joinLines': {
        // 行尾和下一行开头的空白换成一个空格；有一边是空的就不留。
        const joins = new Map<number, Edit>()
        let done = 0
        for (const [a, b] of this.groups()) for (let l = a; l < Math.max(b, a + 1) && l + 1 < this.lines; l++) {
          const kept = this.line(l).replace(/[ \t]+$/, '').length
          const lead = this.lead(l + 1).length
          const from = Math.max(done, this.starts[l] + kept)
          done = this.starts[l + 1] + lead
          joins.set(a === b ? a : -1 - l, { from, to: done, text: kept && lead < this.line(l + 1).length ? ' ' : '' })
        }
        const edits = [...joins.values()]
        return this.apply(edits, this.sels.map((s) => {
          const own = s.a === s.h && joins.get(this.lineAt(s.h))
          return own ? at(mapped(own.from, edits, false)) : { a: mapped(s.a, edits, s.a >= s.h), h: mapped(s.h, edits, s.h >= s.a) }
        }))
      }
      case 'transposeCharacters': return this.each((s) => {
        const line = this.lineAt(s.h)
        const pos = s.h === this.end(line) ? this.left(s.h) : s.h
        if (s.a !== s.h || pos <= this.starts[line]) return null
        const [from, to] = [this.left(pos), this.right(pos)]
        return { from, to, text: this.text.slice(pos, to) + this.text.slice(from, pos) }
      })
      case 'sortLinesAscending': case 'sortLinesDescending': {
        const by = name === 'sortLinesAscending' ? 1 : -1
        const sort = (l: string[]) => [...l].sort((x, y) => (x < y ? -by : x > y ? by : 0))
        if (this.sels.every((s) => s.a === s.h)) return this.apply([{ from: 0, to: this.text.length, text: this.text.endsWith('\n') ? sort(this.text.slice(0, -1).split('\n')).join('\n') + '\n' : sort(this.text.split('\n')).join('\n') }])
        return this.relined(sort)
      }
      case 'transformToUppercase': case 'transformToLowercase': case 'transformToTitleCase': return this.each((s) => {
        const [from, to] = s.a === s.h ? this.wordAt(s.h) : [low(s), high(s)]
        const old = this.text.slice(from, to)
        const text = name === 'transformToUppercase' ? old.toUpperCase() : name === 'transformToLowercase' ? old.toLowerCase() : old.toLowerCase().replace(/[\p{L}\p{N}][\p{L}\p{N}']*/gu, (w) => w[0].toUpperCase() + w.slice(1))
        return s.a === s.h ? { from, to, text, h: text.length === old.length ? s.h - from : text.length } : { from, to, text, a: s.a < s.h ? 0 : text.length, h: s.a < s.h ? text.length : 0 }
      })
      case 'trimTrailingWhitespace': return this.apply(Array.from({ length: this.lines }, (_, l) => ({ from: this.starts[l] + this.line(l).trimEnd().length, to: this.end(l), text: '' })))
      case 'undo': return this.undo()
      case 'redo': return this.redo()
    }
    return null
  }
  /** 复制的内容：没有选中时是整行。 */
  copied(): { text: string; whole: boolean } {
    const all = this.sorted()
    if (all.every((s) => s.a === s.h)) return { text: this.groups().map(([a, b]) => this.text.slice(this.starts[a], this.end(b)) + '\n').join(''), whole: true }
    return { text: all.filter((s) => s.a !== s.h).map((s) => this.text.slice(low(s), high(s))).join('\n'), whole: false }
  }
  paste(text: string, whole: boolean) {
    if (whole && this.sels.every((s) => s.a === s.h)) return this.each((s) => {
      const from = this.starts[this.lineAt(s.h)]
      return { from, to: from, text, h: text.length + s.h - from }
    })
    const lines = text.split('\n')
    return this.sels.length > 1 && lines.length === this.sels.length ? this.each((s, i) => ({ from: low(s), to: high(s), text: lines[i] })) : this.insert(text)
  }
  /** 整段换成新的文本：只动中间不一样的那段。选区跟着自己的文字；在换掉的那段里的，离它开头还是那么远。 */
  replaceAll(next: string) {
    const old = this.text
    let [a, b] = [0, 0]
    while (a < old.length && a < next.length && old[a] === next[a]) a++
    // 不从代理对中间分开。
    if (a && (isLow(old[a] || '') || isLow(next[a] || ''))) a--
    while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++
    if (b && isLow(next[next.length - b])) b--
    const [to, end] = [old.length - b, next.length - b]
    if (a === to && a === end) return false
    /** `after`：正好在这里插入时，跟着到插入内容的后面。 */
    const place = (pos: number, after: boolean) => {
      // 在文本末尾接着写时，光标留在原处。
      if (pos >= to && (b > 0 || a < to) && (after || pos > a)) return pos - to + end
      if (pos <= a) return pos
      // 落在换掉的内容里时，位置按 UTF-8 的字节数对应，不停在一个字的中间，和官方一样。
      let left = 0
      for (const char of old.slice(a, pos)) left += wide(char)
      let at = a
      for (const char of next.slice(a, end)) {
        left -= wide(char)
        if (left < 0) break
        at += char.length
      }
      return at
    }
    // 紧挨在选区前面插入的不选中。
    const after = this.sels.map((s) => ({ a: place(s.a, s.a < s.h), h: place(s.h, s.h < s.a) }))
    return this.apply([{ from: a, to, text: next.slice(a, end) }], after)
  }
}

/** 两步撤销并成一步：先撤后一步，再撤前一步。 */
const merge = (first: Edit[], second: Edit[]): Edit[] => [...[...second].reverse(), ...first]

const EXTEND = /^[\p{M}\u200c\u200d\ufe00-\ufe0f\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]$/u
/** 国旗是一对字母记号。 */
const REGIONAL = /^[\u{1f1e6}-\u{1f1ff}]$/u
/** 一个个看得见的字：代理对、组合符号、国旗、用零宽连接符连起来的表情不拆开。 */
export function clusters(text: string): string[] {
  const out: string[] = []
  for (const c of text) {
    const last = out[out.length - 1]
    if (last && (last.endsWith('\u200d') || (c >= '\u0300' && (EXTEND.test(c) || (REGIONAL.test(c) && REGIONAL.test(last)))))) out[out.length - 1] += c
    else out.push(c)
  }
  return out
}

/** `at` 在一个看得见的字中间。 */
export function insideCluster(text: string, at: number): boolean {
  const c = at < text.length ? String.fromCodePoint(text.codePointAt(at)) : ''
  if (c < '\u0300') return false
  return isLow(c) || EXTEND.test(c) || text[at - 1] === '\u200d' || (REGIONAL.test(c) && REGIONAL.test(clusters(text.slice(Math.max(0, at - 32), at)).pop() || ''))
}

/** `inner` 后面的 `close` 结束的是不是里面另一处注释，像 ` a *\/ x /* b `。从后往前数，字符串里单独的 `*\/` 不算。 */
function endsSecond(inner: string, open: string, close: string) {
  let depth = 1
  const parts = inner.split(close).reverse()
  for (let i = 0; i < parts.length; i++) {
    const opens = parts[i].split(open).length - 1
    if (opens >= depth) return i + 1 < parts.length
    depth += 1 - opens
  }
  return false
}

// 查找 ----------------------------------------------------------------------
/** 排好序，重叠的并在一起；挨着的分开，匹配不能跨过去。 */
function merged(ranges: [number, number][]) {
  const out: [number, number][] = []
  for (const [a, b] of ranges.map(([a, b]): [number, number] => [Math.min(a, b), Math.max(a, b)]).sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
    const last = out[out.length - 1]
    if (last && (a < last[1] || a === last[0] || (a === b && a === last[1]))) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}
export interface Search { query: string; caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean; inSelection?: boolean }
export interface Match { from: number; to: number; groups: RegExpExecArray }
export function findAll(text: string, s: Search | null | undefined, ranges: [number, number][] | null): { matches: Match[]; error: string | null; pattern: RegExp | null } {
  if (!s?.query) return { matches: [], error: null, pattern: null }
  let re: RegExp
  try {
    re = new RegExp(s.regex ? s.query : s.query.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), `gm${s.caseSensitive ? '' : 'i'}u`)
  } catch (e) {
    return { matches: [], error: String((e as Error).message || e), pattern: null }
  }
  const matches: Match[] = []
  const scopes = ranges ? merged(ranges) : [[0, text.length]]
  const word = (c: string | undefined) => !!c && WORD.test(c)
  /** 按码点前进：带 `u` 的正则停在代理对中间会退回开头，永远走不完。 */
  const after = (at: number) => at + (text.codePointAt(at) > 0xffff ? 2 : 1)
  let end = -1
  let sticky: RegExp | null = null
  for (const [start, stop] of scopes) {
    re.lastIndex = start
    for (let m = re.exec(text); m && m.index <= stop; m = re.exec(text)) {
      const from = m.index
      if (from + m[0].length > stop) {
        // 伸到范围外面：看在范围里能不能也匹配上。
        sticky ||= new RegExp(re.source, `${re.flags}y`)
        sticky.lastIndex = from
        m = sticky.exec(text.slice(0, stop))
        if (!m) {
          re.lastIndex = after(from)
          continue
        }
      }
      const to = from + m[0].length
      // 紧跟着上一处的空匹配是它的一部分；不是整词的，里面可能还有。
      if ((from === to && from === end) || (s.wholeWord && from < to && ((word(text[from]) && word(text[from - 1])) || (word(text[to - 1]) && word(text[to]))))) {
        re.lastIndex = after(from)
        continue
      }
      end = to
      re.lastIndex = from === to ? after(to) : to
      matches.push({ from, to, groups: m })
    }
  }
  return { matches, error: null, pattern: re }
}
/** 替换文本里的 `$1`、`${name}` 换成分组的内容。 */
export const replacement = (m: Match, text: string, regex: boolean) =>
  regex ? text.replace(/\$(?:\$|(\d+)|\{(\w+)\})/g, (_, n, name) => (n ? m.groups[+n] ?? '' : name ? (/^\d+$/.test(name) ? m.groups[+name] : m.groups.groups?.[name]) ?? '' : '$')) : text

// 折叠 ----------------------------------------------------------------------
export interface Fold { startLine: number; endLine: number }
/** 按缩进能折叠的范围：后面跟着缩进更深的行。末尾的空行不算。 */
export function foldsOf(m: Model): Fold[] {
  const out: Fold[] = []
  const open: { line: number; depth: number }[] = []
  let last = -1
  for (let l = 0; l < m.lines; l++) {
    const text = m.line(l)
    if (!text.trim()) continue
    const depth = m.columns(text.match(/^[ \t]*/)[0])
    while (open.length && open[open.length - 1].depth >= depth) {
      const o = open.pop()
      if (last > o.line) out.push({ startLine: o.line, endLine: last })
    }
    open.push({ line: l, depth })
    last = l
  }
  for (const o of open) if (last > o.line) out.push({ startLine: o.line, endLine: last })
  return out.sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine)
}

/** 折起 `folded` 之外再折起 `more`：和已经折起的交叉的不折，同一行开始的留最长的一处。 */
export function addFolds(folded: Fold[], more: Fold[]): Fold[] {
  // 已经折起的都在里面时，合起来就是它自己：几千处折叠不用两两比较。
  const known = new Set(more.map((f) => `${f.startLine},${f.endLine}`))
  const extra = folded.filter((f) => !known.has(`${f.startLine},${f.endLine}`))
  const crosses = (a: Fold, b: Fold) => a.startLine < b.startLine && b.startLine <= a.endLine && a.endLine < b.endLine
  const all = [...folded, ...more.filter((f) => !extra.some((x) => crosses(x, f) || crosses(f, x)))].sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine)
  const open: Fold[] = []
  let last = -1
  return all.filter((f) => {
    if (f.startLine === last) return false
    last = f.startLine
    while (open.length && open[open.length - 1].endLine < f.startLine) open.pop()
    if (open.length && f.endLine > open[open.length - 1].endLine) return false
    open.push(f)
    return true
  })
}

// 补全 ----------------------------------------------------------------------
/** 太长的名字只看前面这么多字。 */
const MATCH_CHARS = 256
/** 不分大小写时的一个字；土耳其语的 `ı`、`İ` 和 `i` 是同一个。 */
const plain = (c: string) => (c < '\x80' ? c.toLowerCase() : c === 'ı' || c === 'İ' ? 'i' : [...c.toLowerCase()][0])
export interface Fuzzy {
  /** 从第几个字开始。 */
  first: number
  /** 匹配到的字之间隔着几个。 */
  gaps: number
  /** 大小写和打的不同的有几个。 */
  misses: number
  /** 匹配到的是第几个字。 */
  at: number[]
}
/** 按顺序、不分大小写地匹配：取最紧凑的一处，一样紧凑时取靠前的。 */
export function fuzzy(query: string, text: string): Fuzzy | null {
  if (!query) return { first: 0, gaps: 0, misses: 0, at: [] }
  const [own, chars] = [[...query], [...text].slice(0, MATCH_CHARS)]
  const [q, t] = [own.map(plain), chars.map(plain)]
  const span = (at: number[]) => at[at.length - 1] - at[0]
  let best: number[] | null = null
  for (let start = t.indexOf(q[0]); start >= 0; start = t.indexOf(q[0], start + 1)) {
    const hit = [start]
    while (hit.length < q.length) {
      const next = t.indexOf(q[hit.length], hit[hit.length - 1] + 1)
      if (next < 0) break
      hit.push(next)
    }
    // 后面开始的也配不全。
    if (hit.length < q.length) break
    if (!best || span(hit) < span(best)) best = hit
    if (span(best) + 1 === q.length) break
  }
  return best && { first: best[0], gaps: span(best) + 1 - q.length, misses: best.filter((i, k) => chars[i] !== own[k]).length, at: best }
}
