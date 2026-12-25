// TeX 自己的分隔符：`\(…\)` 写成 `$$…$$`，独占几行的 `\[…\]` 写成 `$$` 围栏。
//
// Markdown 把 `\(` 当转义的括号，所以在解析前改写。代码里的不动，引用编号
// （`\[1\]`）和中文词（`\[注\]`）不是公式。

import { isCjk } from './cjk.ts'
import { codeSpans, fenceCloses, fenceOpens, isBlankLine, linesOf, Search, stripContainers, TexEnd, type Fence, type Line } from './lines.ts'

export function rewriteTex(source: string): string {
  if (!source.includes('\\(') && !source.includes('\\[')) return source
  const lines = linesOf(source)
  let out = ''
  let text = -1
  let fence: Fence | null = null
  const flush = (to: number) => {
    if (text >= 0) out += inline(source.slice(text, to))
    text = -1
  }
  for (let i = 0; i < lines.length; i++) {
    const { start, end, next } = lines[i]
    const content = stripContainers(source.slice(start, end))
    if (fence) {
      out += source.slice(start, next)
      if (fenceCloses(content, fence)) fence = null
      continue
    }
    const open = fenceOpens(content)
    const display = content.startsWith('\\[')
    if (open || display || isBlankLine(content)) flush(start)
    const last = !open && display ? displayEnd(source, lines, i) : -1
    if (last >= 0) {
      out += displayFormula(source, lines, i, last)
      i = last
      continue
    }
    if (!open && !isBlankLine(content)) {
      if (text < 0) text = start
      continue
    }
    fence = open
    out += source.slice(start, next)
  }
  flush(source.length)
  return out
}

/** 公式在哪一行结束：第一个以 `\]` 结尾的行，中间不能有空行。 */
function displayEnd(source: string, lines: Line[], first: number): number {
  for (let i = first; i < lines.length; i++) {
    let content = stripContainers(source.slice(lines[i].start, lines[i].end)).trimEnd()
    if (i === first) {
      content = content.slice(2)
      const closed = content.endsWith('\\]')
      if (content.includes('\\]') && !closed) return -1
      const body = content.slice(0, -2)
      if (closed && (body.includes('\\]') || !isFormula(body))) return -1
    } else if (!content) return -1
    if (content.endsWith('\\]') && !content.endsWith('\\\\]')) return i
  }
  return -1
}
function displayFormula(source: string, lines: Line[], first: number, last: number): string {
  const line = source.slice(lines[first].start, lines[first].end)
  const at = Math.max(0, line.indexOf('\\['))
  const prefix = line.slice(0, at).replace(/[^>\s]/g, ' ')
  let out = line.slice(0, at) + '$$\n'
  for (let i = first; i <= last; i++) {
    let body = source.slice(lines[i].start + (i === first ? at + 2 : 0), lines[i].end)
    if (i === last) body = body.trimEnd().slice(0, -2)
    if (!(i === first ? body : stripContainers(body)).trim()) continue
    out += (i === first ? prefix + body.trim() : body.trimEnd()) + '\n'
  }
  return out + prefix + '$$' + (lines[last].end < source.length ? '\n' : '')
}
function inline(text: string): string {
  const { closed, open } = codeSpans(text, false)
  const ends = new TexEnd()
  const [dollars, blanks] = [new Search(), new Search()]
  let out = ''
  let copied = 0
  let span = 0
  for (let i = 0; i < text.length; ) {
    while (span < closed.length && closed[span][0] < i) span++
    if (closed[span]?.[0] === i) {
      i = closed[span++][1]
      continue
    }
    if (open && i >= open.start) break
    if (text[i] !== '\\') {
      i++
      continue
    }
    const end = ends.end(text, i)
    if (end >= 0) {
      const body = text.slice(i + 2, end - 2)
      const reference = text[i + 1] === '[' && (text.startsWith('\\[', end) || text.endsWith('\\]', i) || !isFormula(body))
      const clear = (search: Search, pattern: string) => {
        const at = search.find(text, i + 2, pattern)
        return at < 0 || at >= end - 2
      }
      if (!reference && body.trim() && clear(dollars, '$') && clear(blanks, '\n\n')) {
        out += text.slice(copied, i) + `$$${body}$$`
        copied = i = end
        continue
      }
    }
    i += 2
  }
  return out + text.slice(copied)
}
/** `\[` 和 `\]` 之间是公式，不是编号或中文词。 */
function isFormula(body: string): boolean {
  body = body.trim()
  if (/^\^?[\d\s,，、\-–~]*\d[\d\s,，、\-–~]*$/.test(body)) return false
  return /[\\^_{}=]/.test(body) || ![...body].some(isCjk)
}
