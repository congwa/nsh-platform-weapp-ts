// 还在到来的 Markdown（AI 一个词一个词地写）：没写完的语法按写完的样子显示。
//
// 只动最后一块：`**粗` 补上星号，没写完的链接只留文字，表头先当表格。
// 要看后面才知道是什么的行（单独的列表标记、`#`、`---`、正在开关的围栏）先不显示。

import { isCjk } from './cjk.ts'
import { CodeMap, fenceCloses, fenceOpens, isBlankLine, runAt, stripContainers, TexEnd, type Fence } from './lines.ts'

export const repairStreaming = (source: string): string => repair(source, false)

function repair(source: string, lastLineEnded: boolean): string {
  const last = lastBlock(source)
  if (last.kind === 'fenced') return source
  if (last.kind === 'hold') return repair(source.slice(0, last.at).trimEnd(), true)
  const tail = source.slice(last.at)
  if (!tail.trim()) return source
  let fixed = table(tail)
  if (fixed === null) {
    const held = lastLineEnded ? -1 : heldLine(tail)
    if (held >= 0) fixed = inline(tail.slice(0, held).trimEnd())
    else {
      fixed = inline(tail)
      const count = (text: string) => text.split('\n').length
      const again = lastLineEnded ? -1 : heldLine(fixed)
      if (again >= 0 && count(fixed.slice(0, again)) === count(tail)) fixed = inline(fixed.slice(0, again).trimEnd())
    }
  }
  return source.slice(0, last.at) + fixed
}

type Last = { kind: 'block' | 'hold'; at: number } | { kind: 'fenced' }
/** 最后一块从哪里开始：最后的空行或围栏之后。 */
function lastBlock(source: string): Last {
  let code: Fence | null = null
  let math = false
  let tail = 0
  for (let start = 0; start < source.length; ) {
    const found = source.indexOf('\n', start)
    const typing = found < 0
    const end = typing ? source.length : found
    const line = stripContainers(source.slice(start, end))
    if (code) {
      const typed = line.trimEnd()
      if (fenceCloses(line, code)) {
        code = null
        tail = end + 1
      } else if (typing && typed && typed.length < code.length && runAt(typed, 0, code.mark) === typed.length) return { kind: 'hold', at: start }
    } else if (math) {
      if (line.trimStart().startsWith('$$')) {
        math = false
        tail = end + 1
      }
    } else if ((code = fenceOpens(line))) {
      if (typing) return { kind: 'hold', at: start }
    } else if (/^\s*\$\$[^$]*$/.test(line)) math = true
    else if (isBlankLine(line) && !typing) tail = end + 1
    start = end + 1
  }
  return code || math ? { kind: 'fenced' } : { kind: 'block', at: Math.min(tail, source.length) }
}

/** 最后一行现在还看不出是什么时，它从哪里开始。 */
function heldLine(tail: string): number {
  if (tail.endsWith('\n')) return -1
  const start = tail.lastIndexOf('\n') + 1
  const line = tail.slice(start)
  const content = stripContainers(line)
  const trimmed = content.trimEnd()
  const unquoted = line.replace(/^[> \t]+/, '').trimEnd()
  const marker = !trimmed || /^[-*+]$/.test(trimmed) || /^\d{1,9}[.)]?$/.test(unquoted)
  const taskBox = trimmed.length < unquoted.length && /^\[(?:[ xX]?\]?)$/.test(trimmed) && trimmed !== '[]'
  const underline = /^[- \t]*$/.test(trimmed) || /^=*$/.test(trimmed)
  let indent = 0
  for (const c of line) {
    if (c === '\t') indent = Math.floor(indent / 4) * 4 + 4
    else if (c === ' ') indent++
    else break
  }
  const heading = indent < 4 && /^#{1,6}[ \t]*$/.test(content)
  return line.trim() && (marker || taskBox || underline || heading) ? start : -1
}

/** 表头下面的分隔行正在写：补到和表头一样宽。 */
function table(tail: string): string | null {
  const body = tail.replace(/\n+$/, '')
  const at = body.indexOf('\n')
  if (at < 0) return null
  const [header, delimiter] = [body.slice(0, at), body.slice(at + 1).trim()]
  if (body.indexOf('\n', at + 1) >= 0 || !header.includes('|') || !/^[|\-: \t]+$/.test(delimiter)) return null
  if (!delimiter.includes('-')) return header
  const typed = cells(delimiter)
  const row = Array.from({ length: Math.max(1, cells(header).length) }, (_, i) => {
    const cell = (typed[i] || '').trim()
    return ` ${cell.startsWith(':') ? ':---' : '---'}${cell.length > 1 && cell.endsWith(':') ? ':' : ''} |`
  })
  return `${header}\n|${row.join('')}`
}
function cells(row: string): string[] {
  row = row.trim()
  const out: string[] = []
  let start = 0
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\') i++
    else if (row[i] === '|') {
      out.push(row.slice(start, i))
      start = i + 1
    }
  }
  out.push(row.slice(start))
  if (row.startsWith('|')) out.shift()
  if (start === row.length && row.length > 1) out.pop()
  return out
}

function inline(tail: string): string {
  const text = close(tag(links(tex(tail))))
  return text === tail ? tail : text.trimEnd()
}
/** 没写完的 `\(`、`\[` 补上右边；后面还没有东西时去掉。 */
function tex(text: string): string {
  if (!text.includes('\\(') && !text.includes('\\[')) return text
  const code = new CodeMap(text, false)
  const ends = new TexEnd()
  for (let i = 0; i < text.length; ) {
    if (!code.outside(i) || text[i] !== '\\') {
      i++
      continue
    }
    if (text[i + 1] !== '(' && text[i + 1] !== '[') {
      i += 2
      continue
    }
    const end = ends.end(text, i)
    if (end >= 0) {
      i = end
      continue
    }
    let body = text.slice(i + 2).trimEnd()
    if (/\\*$/.exec(body)[0].length % 2) body = body.slice(0, -1)
    if (!body.trim()) return text.slice(0, i).trimEnd()
    return text.slice(0, i + 2 + body.length).trimEnd() + (text[i + 1] === '(' ? '\\)' : body.includes('\n') ? '\n\\]' : '\\]')
  }
  return text
}
/** 没写完的链接留下文字，没写完的图片去掉。 */
function links(text: string): string {
  if (!text.includes('[')) return text
  const code = new CodeMap(text, true)
  const remove: [number, number][] = []
  let brackets: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (!code.outside(i)) continue
    if (text[i] === '\\') i++
    else if (text[i] === '[') brackets.push(i)
    else if (text[i] === ']' && brackets.length) {
      const start = brackets.pop()
      const image = text[start - 1] === '!'
      if (text[i + 1] === '(' && destinationEnd(text, i + 2) < 0) {
        if (image) remove.push([start - 1, text.length])
        else remove.push([start, start + 1], [i, text.length])
        brackets = []
        break
      }
      if (i + 1 === text.length && !/[\^!]/.test(text[start + 1] || '')) {
        if (image) remove.push([start - 1, text.length])
        else remove.push([start, start + 1], [i, i + 1])
      }
    }
  }
  for (const start of brackets) {
    const image = text[start - 1] === '!'
    if (image || text[start + 1] === '^') remove.push([start - (image ? 1 : 0), text.length])
    else remove.push([start, start + 1])
  }
  if (!remove.length) return text
  remove.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let out = ''
  let at = 0
  for (const [s, e] of remove) {
    if (s > at) out += text.slice(at, s)
    at = Math.max(at, e)
  }
  return out + text.slice(at)
}
function destinationEnd(text: string, from: number): number {
  let depth = 0
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '(') depth++
    else if (text[i] === ')' && depth-- === 0) return i + 1
  }
  return -1
}
/** 末尾正在写的 HTML 标签。 */
function tag(text: string): string {
  const at = text.lastIndexOf('<')
  if (at < 0 || text.includes('>', at) || text[at - 1] === '\\') return text
  const rest = text.slice(at + 1)
  if (!/^(?:$|[a-zA-Z/!])/.test(rest) || rest.includes('\n') || !new CodeMap(text, true).outside(at)) return text
  return text.slice(0, at).replace(/[ \t]+$/, '')
}

const TOKENS: Record<string, string[][]> = { '*': [[], ['*'], ['**'], ['*', '**']], _: [[], ['_'], ['__'], ['_', '__']], '~': [[], [], ['~~']], $: [[], ['$'], ['$$']] }
const ALNUM = /[\p{Alphabetic}\p{N}]/u
const alnum = (c: string) => ALNUM.test(c)
const wordChar = (c: string) => alnum(c) && !isCjk(c)
/** 行内代码、强调、公式没有关的，按相反的顺序关上；后面还没有东西的标记去掉。 */
function close(orig: string): string {
  if (!/[*_~$`]/.test(orig)) return orig
  const code = new CodeMap(orig, true)
  const { open } = code.spans
  let text = orig
  for (;;) {
    const trimmed = text.trimEnd()
    const start = trimmed.replace(/[*_~]+$/, '').length
    if (start >= trimmed.length || (start > 0 && !/\s/.test(trimmed[start - 1])) || (open && open.start <= start)) break
    text = trimmed.slice(0, start).trimEnd()
  }
  const scanEnd = Math.min(text.length, open ? open.start : text.length)
  const stack: { token: string; at: number }[] = []
  let idle: { at: number; length: number; char: string } | null = null
  for (let i = 0; i < scanEnd; ) {
    const span = code.at(i)
    if (span && span[0] === i) {
      i = span[1]
      continue
    }
    const c = text[i]
    if (c === '\\') {
      i += 2
      continue
    }
    if (!TOKENS[c]) {
      i++
      continue
    }
    const length = Math.min(runAt(text, i, c), scanEnd - i)
    const [prev, next] = [text[i - 1] || '', text[i + length] || '']
    const inWord = c === '*' && length === 1 && !!prev && !!next && wordChar(prev) && wordChar(next)
    const canOpen = !!next && !/\s/.test(next) && !inWord && (c !== '_' || !prev || !alnum(prev)) && (c !== '$' || !/\d/.test(next))
    const canClose = !!prev && !/\s/.test(prev) && (c !== '_' || !next || !alnum(next))
    const opened: string[] = []
    let closed = false
    for (const token of TOKENS[c][length] || []) {
      const at = canClose ? stack.map((s) => s.token).lastIndexOf(token) : -1
      if (at >= 0) {
        stack.splice(at, 1)
        closed = true
      } else if (canOpen) opened.push(token)
    }
    if (i + length === text.length && !closed && !opened.length) idle = { at: i, length, char: c }
    for (const token of opened.reverse()) stack.push({ token, at: i })
    i += length
  }
  let end = text.length
  // `**粗*`：正在写闭合的第一个星号。
  if (idle && stack.some((s) => s.token[0] === idle.char && s.token.length > idle.length)) end = Math.min(end, idle.at)
  let closer = 0
  if (open) {
    const typed = /`*$/.exec(text)[0].length
    const bodyEnd = text.length - (typed < open.length ? typed : 0)
    if (!text.slice(open.start + open.length, bodyEnd).trim()) end = Math.min(end, open.start)
    else {
      end = Math.min(end, bodyEnd)
      closer = open.length
    }
  }
  while (!closer && stack.length) {
    const { at } = stack[stack.length - 1]
    if (text.slice(at, end).replace(/^[*_~$]+/, '').trim()) break
    end = Math.min(end, at)
    stack.pop()
  }
  if (!closer && !stack.length) return end !== text.length ? text.slice(0, end).trimEnd() : text
  return text.slice(0, end).trimEnd() + '`'.repeat(closer) + stack.reverse().map((s) => s.token).join('')
}
