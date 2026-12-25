// 按行看 Markdown 源码：代码围栏、引用和列表的标记、空行。

export interface Line { start: number; end: number; next: number }
/** 每行的起止和下一行的开头。 */
export function linesOf(source: string): Line[] {
  const out: Line[] = []
  for (let start = 0; start < source.length; ) {
    const found = source.indexOf('\n', start)
    const end = found < 0 ? source.length : found
    out.push({ start, end, next: Math.min(end + 1, source.length) })
    start = end + 1
  }
  return out
}
export interface Fence { mark: string; length: number }
export function fenceOpens(line: string): Fence | null {
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
  return m && !(m[1][0] === '`' && m[2].includes('`')) ? { mark: m[1][0], length: m[1].length } : null
}
export function fenceCloses(line: string, { mark, length }: Fence): boolean {
  const m = /^ {0,3}(`+|~+)[ \t]*$/.exec(line)
  return !!m && m[1][0] === mark && m[1].length >= length
}
export const isBlankLine = (line: string) => /^[ \t]*$/.test(line)
/** 去掉前面的引用和列表标记，看得见它们里面的围栏。 */
export function stripContainers(line: string): string {
  for (;;) {
    const rest = line.replace(/^[ \t]+/, '')
    const m = /^(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))/.exec(rest)
    if (!m) return rest
    line = rest.slice(m[0].length)
  }
}

/** 从左往右问某个写法下一次出现在哪里，不重复找。 */
export class Search {
  found: number | undefined
  find(text: string, from: number, pattern: string): number {
    if (this.found === undefined || (this.found >= 0 && this.found < from)) this.found = text.indexOf(pattern, from)
    return this.found
  }
}
/** `\(`、`\[` 开的公式在哪里结束（右括号之后），没有时为 -1。 */
export class TexEnd {
  round = new Search()
  square = new Search()
  end(text: string, at: number): number {
    const open = text[at + 1]
    if (open !== '(' && open !== '[') return -1
    const found = open === '(' ? this.round.find(text, at + 2, '\\)') : this.square.find(text, at + 2, '\\]')
    return found < 0 ? -1 : found + 2
  }
}
export function runAt(text: string, at: number, char: string): number {
  let n = 0
  while (text[at + n] === char) n++
  return n
}
export interface Spans { closed: [number, number][]; open: { start: number; length: number } | null }
/** 行内代码的范围（`tex` 时连公式），和没有闭合的那一串反引号。 */
export function codeSpans(text: string, tex: boolean): Spans {
  const closed: [number, number][] = []
  const ends = new TexEnd()
  for (let i = 0; i < text.length; ) {
    if (text[i] === '\\') {
      const end = tex ? ends.end(text, i) : -1
      if (end >= 0) closed.push([i, end])
      i = end >= 0 ? end : i + 2
      continue
    }
    if (text[i] !== '`') {
      i++
      continue
    }
    const length = runAt(text, i, '`')
    let j = i + length
    let end = -1
    while (j < text.length) {
      j = text.indexOf('`', j)
      if (j < 0) break
      const n = runAt(text, j, '`')
      if (n === length) {
        end = j + n
        break
      }
      j += n
    }
    if (end < 0) return { closed, open: { start: i, length } }
    closed.push([i, end])
    i = end
  }
  return { closed, open: null }
}
/** 从头到尾问某个位置在不在代码里。 */
export class CodeMap {
  spans: Spans
  next = 0
  constructor(text: string, tex: boolean) {
    this.spans = codeSpans(text, tex)
  }
  at(i: number): [number, number] | null {
    const { closed } = this.spans
    while (this.next < closed.length && closed[this.next][1] <= i) this.next++
    const span = closed[this.next]
    return span && span[0] <= i ? span : null
  }
  outside(i: number): boolean {
    return !this.at(i) && !(this.spans.open && i >= this.spans.open.start)
  }
}
