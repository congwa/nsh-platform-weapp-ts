// 补全里的代码片段（LSP 的写法）：文本、占位符，和插入以后在占位符之间的跳转。
//
// 支持的是语言服务器实际会发的那些：`$n`、`${n}`、`${n:默认}`、选择 `${n|one,two|}`、
// 变量 `$VAR`、`${VAR:默认}`（没有值，插入默认的或不插入）、`$0`，转义 `\$`、`\}`、`\\`，
// 选择里还有 `\,`、`\|`。没有写完的照原样留着。

import type { Change } from './edit-log.ts'

export interface Stop { n: number; from: number; to: number; choices?: string[] }
type Range = [from: number, to: number]

/** 占位符套得再深就照原样留着。 */
const MAX_DEPTH = 64

/** 代码片段 → 文本和各个占位符的位置，里层的在前。 */
export function snippet(source: string): { text: string; stops: Stop[] } {
  source = source.replace(/\r\n?/g, '\n')
  let [i, text, depth] = [0, '', 0]
  const stops: Stop[] = []
  const eat = (re: RegExp) => {
    re.lastIndex = i
    const found = re.exec(source)?.[0] || ''
    i += found.length
    return found
  }
  /** 反斜杠后面的字；不是转义时就是反斜杠自己。 */
  const escaped = (special: RegExp) => (special.test(source[++i] || '') ? source[i++] : '\\')
  const choice = () => {
    const out: string[] = []
    let own = ''
    while (i < source.length) {
      const c = source[i]
      if (c === '\\') {
        own += escaped(/[$}\\,|]/)
        continue
      }
      i++
      if (c === '|') return [...out, own]
      if (c === ',') {
        out.push(own)
        own = ''
      } else own += c
    }
    return out
  }
  const braced = () => {
    const open = i
    i += 2
    const name = eat(/\d+|[a-z_]\w*/iy)
    const from = text.length
    const how = name && source[i]
    let choices: string[] | undefined
    if (how === ':') {
      const prefix = source.slice(open, ++i)
      const inner = stops.length
      read(true)
      if (i === source.length) {
        // 开头留作文字，里面写完了的占位符照样有效。
        text = text.slice(0, from) + prefix + text.slice(from)
        for (const s of stops.slice(inner)) {
          s.from += prefix.length
          s.to += prefix.length
        }
        return
      }
    } else if (how === '|') {
      i++
      choices = choice()
      if (source[i] !== '}') {
        text += source.slice(open, i)
        return
      }
      text += choices[0] || ''
    } else if (how !== '}') {
      text += '${'
      i = open + 2
      return
    }
    i++
    if (/^\d/.test(name)) stops.push({ n: +name, from, to: text.length, ...(choices ? { choices } : {}) })
  }
  const read = (inside: boolean) => {
    while (i < source.length) {
      const c = source[i]
      const next = source[i + 1] || ''
      if (inside && c === '}') return
      if (c === '\\') text += escaped(/[$}\\]/)
      else if (c === '$' && next === '{' && depth < MAX_DEPTH) {
        depth++
        braced()
        depth--
      } else if (c === '$' && /\d/.test(next)) {
        i++
        stops.push({ n: +eat(/\d+/y), from: text.length, to: text.length })
      } else if (c === '$' && /[a-z_]/i.test(next)) {
        i++
        eat(/\w+/y)
      } else {
        text += c
        i++
      }
    }
  }
  read(false)
  return { text, stops }
}

/** 按跳转的先后：编号小的在前，`$0` 最后，没有 `$0` 时是片段的末尾。编号相同的是一处。 */
export function stopsOf(parsed: { text: string; stops: Stop[] }): { n: number; ranges: Range[]; choices: string[] }[] {
  const out = new Map<number, { n: number; ranges: Range[]; choices: string[] }>()
  for (const { n, from, to, choices } of parsed.stops) {
    if (!out.has(n)) out.set(n, { n, ranges: [], choices: [] })
    const own = out.get(n)
    own.ranges.push([from, to])
    if (!own.choices.length && choices) own.choices = choices
  }
  if (!out.size) return []
  if (!out.has(0)) out.set(0, { n: 0, ranges: [[parsed.text.length, parsed.text.length]], choices: [] })
  return [...out.values()].sort((a, b) => (a.n || Infinity) - (b.n || Infinity))
}

/** 插入以后在占位符之间的跳转；占位符跟着编辑走。 */
export class Walk {
  stops: Range[][]
  choices: string[][]
  at = 0
  /** 片段没有写 `$0`：最后一处只是放光标的地方，在那里打字不算在占位符里。 */
  private implicit: boolean
  constructor(parsed: { text: string; stops: Stop[] }, base: number) {
    const all = stopsOf(parsed)
    this.stops = all.map((s) => s.ranges.map(([a, b]): Range => [base + a, base + b]))
    this.choices = all.map((s) => s.choices)
    this.implicit = !parsed.stops.some((s) => s.n === 0)
  }
  /** 真正的占位符有几处。 */
  get count() { return this.stops.length - (this.implicit ? 1 : 0) }
  private holds(c: Change) {
    return this.stops.slice(0, this.count).some((stop) => stop.some(([a, b]) => c.from >= a && c.to <= b))
  }

  /** 文本改了；返回假表示改到了占位符外面，跳转结束。`history`：撤销或重做。 */
  apply(changes: Change[], history: boolean): boolean {
    if (this.implicit && this.at >= this.count) {
      if (!history) return false
      const end = this.stops[this.stops.length - 1][0][0]
      if (changes.some((c) => (c.from === end && c.to === end) || !this.holds(c))) return false
    }
    // 往后走的编辑一个比一个靠后；撤销是从后往前的。几处挨着时先认对应的那一边。
    const back = changes.length > 1 && changes[1].from < changes[0].from + changes[0].len
    let owner: Range | null = null
    for (const c of changes) {
      if (!this.holds(c)) return false
      if (c.from < c.to || c.len) owner = this.change(c, back, owner)
    }
    return true
  }
  private change(c: Change, back: boolean, last: Range | null): Range | null {
    const move = (r: Range, start: boolean, end: boolean) => {
      r[0] = carry(r[0], c, start)
      r[1] = Math.max(r[0], carry(r[1], c, end))
    }
    const real = this.stops.slice(0, this.count)
    const active = real.filter((_, i) => i === this.at)
    const others = real.filter((_, i) => i !== this.at)
    if (c.from < c.to) {
      const own = [...active, ...others].flat().find(([a, b]) => c.from >= a && c.to <= b) || null
      for (const r of this.stops.flat()) move(r, true, false)
      return own
    }
    // 插入：只有一个占位符把它算进去（正在的那一处优先，挨着的几处轮着来），别的都躲开。
    if (back) others.reverse()
    const pick = (stops: Range[][], skip: boolean) => {
      for (const stop of stops) {
        const hits = stop.filter((r) => !(skip && r === last) && c.from >= r[0] && c.from <= r[1])
        if (hits.length) return hits[back ? hits.length - 1 : 0]
      }
      return null
    }
    const own = pick(active, true) || pick(active, false) || pick(others, true) || pick(others, false)
    const [from, to] = own || [0, 0]
    let past = false
    this.stops.forEach((stop, i) => stop.forEach((r) => {
      if (r === own) {
        past = true
        move(r, false, true)
      } else if (r[0] < r[1]) move(r, true, false)
      else {
        // 空的占位符还是空的，而且在算进去的那一段外面。
        const after = i === this.count || (from < to && c.from === to) || (!(from < to && c.from === from) && past)
        move(r, after, after)
      }
    }))
    return own
  }
}
/** 一个改动之后一个位置到了哪里。`after`：在改动里面、或正好在这里插入时，跟着到后面。 */
function carry(pos: number, c: Change, after: boolean) {
  if (pos < c.from || (pos === c.from && (c.from < c.to || !after))) return pos
  return pos >= c.to ? pos + c.len - (c.to - c.from) : c.from + (after ? c.len : 0)
}
