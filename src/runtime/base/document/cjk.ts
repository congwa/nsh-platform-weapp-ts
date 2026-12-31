// 中文、日文、韩文旁边的强调和网址。
//
// CommonMark 把全角标点当标点，`**涨幅：**5%` 的星号闭合不了；按 CJK 友好的改法
// （markdown-cjk-friendly）它能闭合。解析器不改，在标点和星号之间放一个记号，解析后去掉。
// 网址后面直接跟中文时也放一个记号，让它在那里结束。

import { fenceCloses, fenceOpens, type Fence } from './lines.ts'

/** 解析器当它是字母。 */
const MARK = '\uFDD0'
/** 解析器当它是空白。不用控制字符：链接的地址里不能有。 */
const END = '\u1680'
export const stripMarks = (text: string) => (/[\uFDD0\u1680]/.test(text) ? text.replace(/[\uFDD0\u1680]/g, '') : text)

const CJK = /[\u1100-\u11ff\u20a9\u2329\u232a\u2630-\u2637\u268a-\u268f\u2e80-\u2e99\u2e9b-\u2ef3\u2f00-\u2fd5\u2ff0-\u303e\u3041-\u3096\u3099-\u30ff\u3105-\u312f\u3131-\u318e\u3190-\u31e5\u31ef-\u321e\u3220-\u3247\u3250-\ua48c\ua490-\ua4c6\ua960-\ua97c\uac00-\ud7a3\ud7b0-\ud7c6\ud7cb-\ud7fb\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe52\ufe54-\ufe66\ufe68-\ufe6b\uff01-\uffbe\uffc2-\uffc7\uffca-\uffcf\uffd2-\uffd7\uffda-\uffdc\uffe0-\uffe6\uffe8-\uffee\u{16fe0}-\u{16fe4}\u{16ff0}-\u{16ff6}\u{17000}-\u{18cda}\u{18cff}-\u{18d20}\u{18d80}-\u{18df2}\u{18e00}-\u{19191}\u{191a0}-\u{191d2}\u{1aff0}-\u{1affe}\u{1b000}-\u{1b2fb}\u{1d300}-\u{1d376}\u{1f1ae}\u{1f200}\u{1f202}\u{1f210}-\u{1f219}\u{1f21b}-\u{1f22e}\u{1f230}\u{1f231}\u{1f237}\u{1f23b}\u{1f240}-\u{1f248}\u{1f260}-\u{1f265}\u{1f7da}\u{20000}-\u{3fffd}]/u
export const isCjk = (c: string) => CJK.test(c)
const PUNCTUATION = /[\p{P}\p{S}]/u
/** 全角标点、弯引号。 */
const CJK_PUNCTUATION = /[‘’“”\u3000-\u303f\ufe10-\ufe1f\ufe30-\ufe6f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/

/** 前面、后面的一个字（代理对算一个）。 */
const before = (text: string, at: number) => {
  const low = text.charCodeAt(at - 1)
  return at <= 0 ? '' : low >= 0xdc00 && low <= 0xdfff ? text.slice(at - 2, at) : text[at - 1]
}
const after = (text: string, at: number) => (at < text.length ? String.fromCodePoint(text.codePointAt(at)) : '')
const classOf = (c: string) => (!c || /\s/.test(c) ? 'space' : PUNCTUATION.test(c) ? 'punctuation' : 'other')

/** 强调的星号要不要在哪边放记号。 */
function sideOf(source: string, start: number, end: number): 'before' | 'after' | null {
  const [a, b] = [before(source, start), after(source, end)]
  if (/[*_~]/.test(a) || /[*_~]/.test(b)) return null
  const [ca, cb] = [classOf(a), classOf(b)]
  if (ca === 'other' && cb === 'punctuation') {
    const cjk = isCjk(a) || /[\u{e0100}-\u{e01ef}]/u.test(a) || (/[\ufe00-\ufe0e]/.test(a) && isCjk(before(source, start - 1)))
    return isCjk(b) || cjk ? 'after' : null
  }
  if (ca === 'punctuation' && cb === 'other' && (isCjk(a) || isCjk(b))) {
    return /(?:^|[\r\n])[ \t>]*$/.test(source.slice(Math.max(source.lastIndexOf('\n', start - 1), 0), start)) ? null : 'before'
  }
  // 解析器按半个代理对看表情，把它当字母：另一边是标点时，符号会关不上或开不了。
  if (ca === 'punctuation' && cb === 'punctuation' && a.length !== b.length) return a.length > 1 ? 'after' : 'before'
  return null
}

/** 解析前在中文旁边放好记号。`urls` 时裸网址到中文结束。 */
export function besideCjk(source: string, urls = true): string {
  if (!/[\u1100-\uffff]/.test(source)) return source
  const places = new Walk(source, urls).run()
  let out = ''
  let copied = 0
  for (const [at, mark] of places) {
    out += source.slice(copied, at) + mark
    copied = at
  }
  return copied ? out + source.slice(copied) : source
}

/** 这些写法会开始或结束什么，别的字都跳过。 */
const STOPS = () => /\r\n?|\n|\*+|~+|`+|https?:\/\/|www\.|[[\]<|${]/gi
const isEscaped = (text: string, at: number) => {
  let slashes = 0
  while (text[at - 1 - slashes] === '\\') slashes++
  return slashes % 2 === 1
}
/** 表头下面的那一行（`|---|:-:|`），也可以在引用里。 */
const isDelimiterRow = (line: string) => /^[-|:> \t]*$/.test(line) && line.includes('-') && /[|:]/.test(line)
const lineAt = (text: string, at: number) => text.slice(at, endOfLine(text, at))
function endOfLine(text: string, at: number): number {
  while (at < text.length && text[at] !== '\n' && text[at] !== '\r') at++
  return at
}

/**
 * 解析前把源码走一遍，找出要放记号的位置。
 *
 * 代码和链接的地址是一整块，里面没有强调和网址：确定是的时候跳过去，不确定时照样往里看
 * （多放的记号解析后都会去掉）。
 */
class Walk {
  text: string
  urls: boolean
  places: [number, string][] = []
  /** 还没有关的方括号：是不是图片的。 */
  labels: boolean[] = []
  /** 外面这么多层方括号里已经有链接了：它们自己不会是链接。 */
  linked = 0
  /** 不确定是不是链接时，它的地址到哪里为止。 */
  resource = 0
  /** 最后一个还没有等到 `>` 的 `<`：后面的网址可能在标签里。 */
  tag = -1
  /** 像代码、像链接的就一定是。前面有 HTML、公式、跨行的代码或链接时不一定。 */
  sure = true
  /** 不确定的时候出现过反引号。 */
  ticks = false
  /** 行首的围栏一定是代码块。 */
  fences: boolean
  /** 在表头的分隔行下面。 */
  table = false
  /** 这一行是不是表头，问到才看。 */
  head: boolean | null = null
  constructor(text: string, urls: boolean) {
    this.text = text
    this.urls = urls
    // 文件头里可能有围栏。
    this.fences = !/^\ufeff?(?:---|\+\+\+)/.test(text)
  }
  run() {
    const stops = STOPS()
    stops.lastIndex = this.line(0)
    for (let m; (m = stops.exec(this.text)); ) stops.lastIndex = this.stop(m[0], m.index)
    return this.places
  }
  /** 一行的开头。返回从哪里接着看。 */
  line(at: number): number {
    const line = lineAt(this.text, at)
    const rest = line.trimStart()
    if (!rest) {
      this.block()
      return at
    }
    this.head = null
    // 可能是另一段文字，看不到前面的方括号。
    this.sure &&= !this.labels.length
    if (isDelimiterRow(rest)) this.table = true
    else if (/^[<${]/.test(rest)) this.fences = false
    else if (rest !== line) this.fences &&= !/^(?:```|~~~)/.test(rest)
    else if (this.fences) {
      const fence = fenceOpens(line)
      if (fence) {
        this.block()
        return this.fenced(at + line.length, fence)
      }
    }
    return at
  }
  /** 代码块在哪里结束：关上它的那一行的末尾。 */
  fenced(end: number, fence: Fence): number {
    const { text } = this
    while (end < text.length) {
      const start = end + (text.startsWith('\r\n', end) ? 2 : 1)
      end = endOfLine(text, start)
      if (fenceCloses(text.slice(start, end), fence)) return end
    }
    return end
  }
  /** 段落和表格到这里为止。 */
  block() {
    this.labels = []
    this.linked = 0
    this.tag = -1
    this.sure = true
    this.ticks = false
    this.table = false
  }
  stop(found: string, at: number): number {
    const { text } = this
    const next = at + found.length
    switch (found[0]) {
      case '\r': case '\n': return this.line(next)
      case '*': case '~': {
        const side = isEscaped(text, at) ? null : sideOf(text, at, next)
        if (side) this.places.push([side === 'before' ? at : next, MARK])
        return next
      }
      case '`': {
        const escaped = isEscaped(text, at)
        const code = this.sure && !escaped ? this.code(at, next) : -1
        if (code >= 0) return code
        this.sure &&= escaped
        this.ticks = true
        return escaped ? at + 1 : next
      }
      case '|':
        if (this.labels.length && !isEscaped(text, at) && this.inRow(at)) {
          this.labels = []
          this.linked = 0
        }
        return next
      case '[': case ']': case '<':
        if (isEscaped(text, at)) return next
        break
      case '$': case '{':
        this.sure = false
        return next
      default: return this.url(at, found.length)
    }
    if (found === '<') {
      this.tag = at
      this.sure = false
    } else if (found === '[') {
      // 脚注的和引用的方括号不一定是链接。
      if (text[next] === '^' || text[at - 1] === ']') this.sure = false
      this.labels.push(text[at - 1] === '!' && !isEscaped(text, at - 1))
    } else if (text[next] !== '(') this.endLabel()
    else {
      const label = this.popLabel()
      if (label) return this.destination(next + 1, label)
    }
    return next
  }
  /** 取出最里面的方括号；里面已经有链接的不会再是链接。 */
  popLabel(): 'image' | 'link' | null {
    if (!this.labels.length) return null
    const image = this.labels.pop()
    const around = this.labels.length
    const hasLink = this.linked > around
    this.linked = Math.min(this.linked, around)
    return image ? 'image' : hasLink ? null : 'link'
  }
  /** `]` 后面没有地址：可能有它的定义。 */
  endLabel() {
    if (this.popLabel() === 'link' && this.labels.length) this.sure = false
  }
  /** 行内代码在哪里结束：这一行、这一格里同样多的反引号之后。 */
  code(start: number, at: number): number {
    const { text } = this
    const length = at - start
    const ticks = /`+|[|\r\n]/g
    ticks.lastIndex = at
    for (let m; (m = ticks.exec(text)); ) {
      if (m[0][0] === '`') {
        if (m[0].length === length) return ticks.lastIndex
      } else if (m[0] !== '|' || (!isEscaped(text, m.index) && this.inRow(m.index))) break
    }
    return -1
  }
  /** `(` 后面的地址和标题。返回从哪里接着看。 */
  destination(at: number, label: 'image' | 'link'): number {
    const length = destinationLength(lineAt(this.text, at))
    if (length < 0 || (this.text.slice(at, at + length).includes('|') && this.inRow(at))) {
      // 可能在后面的行结束。
      this.sure = false
      return at
    }
    if (label === 'link') this.linked = this.labels.length
    if (this.sure) return at + length
    // 可能只是文字，但里面的网址不会越过右括号。
    this.resource = at + length - 1
    return at
  }
  url(at: number, prefix: number): number {
    const { text } = this
    const start = at + prefix
    const prior = text[at - 1]
    if (!this.urls) {
      this.sure = false
      return at + 1
    }
    if (prior !== undefined && (prefix === 4 ? !/[\t\n\r (*_[\]~]/.test(prior) : /[a-zA-Z]/.test(prior))) return at + 1
    const inTag = this.tag >= 0 && !text.slice(this.tag, at).includes('>')
    this.tag = inTag ? at : -1
    const end = this.urlEnd(at, start, at < this.resource ? this.resource : text.length, inTag)
    // 解析器把末尾的标点算作网址后面的文字；其中的 `]` 关上一个方括号。
    if (this.labels.length) for (let i = end - 1; i >= at && /[!"')*,.:;?\]_~]/.test(text[i]); i--) if (text[i] === ']') this.endLabel()
    return end
  }
  urlEnd(from: number, start: number, limit: number, inTag: boolean): number {
    const { text } = this
    let inPath = false
    let hasRun = false
    for (let at = start; at < limit; ) {
      const c = after(text, at)
      const next = at + c.length
      if (/\s/.test(c) || c === '<') return at
      if (c === ']' && next < limit && /[([]/.test(text[next])) return at
      if (c === '>' && inTag) return at
      if ((c === '|' && !isEscaped(text, at) && this.inRow(at)) || (c === '`' && !this.sure && this.ticks)) {
        // 后面是中文时，不在这里断开网址会一直接过去。
        const beyond = after(text.slice(next, limit).replace(/^[!-/:-@[-`{-~]+/, ''), 0)
        if (isCjk(beyond) || CJK_PUNCTUATION.test(beyond)) this.places.push([at, END])
        return at
      }
      if ((c === '*' || c === '~') && !hasRun) {
        hasRun = true
        // 解析器不认没有域名的网址，它就是文字；`www.` 算在域名里。
        if (!hasDomain(text.slice(start - from === 4 ? from : start, at))) {
          this.places.push([start - 1, MARK])
          return start - 1
        }
      }
      if (CJK_PUNCTUATION.test(c) || (!inPath && isCjk(c))) {
        this.places.push([at, END])
        return at
      }
      inPath ||= c === '/'
      at = next
    }
    return limit
  }
  /** 这一行是不是表格里的一行：`|` 会结束一格和格里的一切。 */
  inRow(at: number): boolean {
    if (this.table) return true
    if (this.head === null) {
      const end = endOfLine(this.text, at)
      this.head = end < this.text.length && isDelimiterRow(lineAt(this.text, end + (this.text.startsWith('\r\n', end) ? 2 : 1)))
    }
    return this.head
  }
}
/** 有字母或数字，最后两节里没有 `_`。 */
function hasDomain(url: string): boolean {
  const domain = /^(?:[-._]|[^!-/:-@[-`{-~])*/.exec(url)[0].replace(/[-._]+$/, '')
  return !!domain && !domain.split('.').slice(-2).some((part) => part.includes('_'))
}
/** 链接的地址和标题连同右括号有多长；不在这一行里结束时为 -1。 */
function destinationLength(line: string): number {
  const closed = (from: number, close: string) => {
    for (let i = from + 1; i < line.length; i++) {
      if (line[i] === close) return i + 1
      if (line[i] === line[from]) return -1
      if (line[i] === '\\' && /[!-/:-@[-`{-~]/.test(line[i + 1] || '')) i++
    }
    return -1
  }
  const blanks = (from: number) => /[^ \t]|$/g.exec(line.slice(from)).index + from
  let at = blanks(0)
  if (line[at] === '<') at = closed(at, '>')
  else {
    let open = 0
    for (; ; at++) {
      const c = line[at]
      if (c === ')' && !open) return at + 1
      if ((c === ' ' || c === '\t') && !open) break
      if (c === '(' && open < 32) open++
      else if (c === ')') open--
      else if (c === '\\' && /[!-/:-@[-`{-~]/.test(line[at + 1] || '')) at++
      // eslint-disable-next-line no-control-regex
      else if (c === undefined || /[\0- (\x7f]/.test(c)) return -1
    }
  }
  if (at < 0) return -1
  const title = blanks(at)
  if (title > at) {
    if (/["'(]/.test(line[title] || '')) {
      at = closed(title, line[title] === '(' ? ')' : line[title])
      if (at < 0) return -1
      at = blanks(at)
    } else at = title
  }
  return line[at] === ')' ? at + 1 : -1
}
