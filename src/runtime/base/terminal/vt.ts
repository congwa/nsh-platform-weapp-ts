// 终端模拟：把程序输出的文字和控制序列变成一屏字符。支持 xterm 常用的那些。

export interface Style { fg?: Color; bg?: Color; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; inverse?: boolean; hidden?: boolean; strike?: boolean }
/** 数字是 256 色的序号，数组是 RGB。 */
export type Color = number | [number, number, number]
interface Cell { ch: string; style: Style; /** 0 是宽字符的后一半。 */ width: 0 | 1 | 2 }
type Row = Cell[]
/** 从第几列起，占几列。 */
export interface Run { text: string; style: Style; at: number; width: number }
interface Saved { x: number; y: number; style: Style; /** G0、G1 是不是线框字符集。 */ boxes: boolean[]; /** 正在用哪一个。 */ set: number }
export type VtEvent = { type: 'bell' } | { type: 'title'; title: string } | { type: 'reply'; data: string }

const PLAIN: Style = {}
/** 擦掉的格子只留背景色。 */
const blankCell = (style: Style): Cell => ({ ch: ' ', style: style.bg === undefined ? PLAIN : { bg: style.bg }, width: 1 })
const blankRow = (cols: number, style: Style): Row => Array.from({ length: cols }, () => blankCell(style))
const isBlank = (row: Row) => row.every((c) => c.ch === ' ' && c.style.bg === undefined)

/** 加在前一个字上的：声调、元音符号、变体选择符、零宽连接符。 */
const MARKS = /^[\p{Mn}\p{Me}\u200c\u200d]$/u
/** 拆开写的韩文：元音、韵尾接在前面的字母后面。 */
const [VOWEL, FINAL] = [/^[\u1160-\u11a7\ud7b0-\ud7c6]$/, /^[\u11a8-\u11ff\ud7cb-\ud7fb]$/]
/** 不占地方、也不属于哪个字的：零宽空格、文字方向。 */
const INVISIBLE = /^[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]$/
/** 一个字上的记号最多留这么长。 */
const LONGEST_MARKED = 32
const joins = (text: string, mark: string) => MARKS.test(mark) || (VOWEL.test(mark) && /[\u1100-\u11a7\ua960-\ua97c\uac00-\ud7c6]$/.test(text)) || (FINAL.test(mark) && /[\u1160-\u11ff\uac00-\ud7fb]$/.test(text))
export function widthOf(ch: string): 0 | 1 | 2 {
  const c = ch.codePointAt(0)
  if (c < 0x300) return 1
  if (MARKS.test(ch) || INVISIBLE.test(ch) || VOWEL.test(ch) || FINAL.test(ch)) return 0
  if (
    (c >= 0x1100 && c <= 0x115f) || c === 0x2329 || c === 0x232a || (c >= 0x2e80 && c <= 0x303e) || (c >= 0x3041 && c <= 0xa4cf) || (c >= 0xa960 && c <= 0xa97f) ||
    (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ||
    (c >= 0x1f300 && c <= 0x1f64f) || (c >= 0x1f680 && c <= 0x1f6ff) || (c >= 0x1f900 && c <= 0x1f9ff) || (c >= 0x20000 && c <= 0x3fffd)
  ) return 2
  return 1
}

/** 线框字符集（`ESC ( 0`）里从 `_` 到 `~` 画成什么。 */
const LINES = ' ◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·'
/** 没有收全的控制序列最多留这么长；再长的部分丢掉，不当文字打出来。 */
const LONGEST = 4096

export class Vt {
  cols: number
  rows: number
  screen: Row[]
  history: Row[] = []
  private max: number
  private primary: { screen: Row[]; saved: Saved } | null = null
  x = 0
  y = 0
  /** 最后一列写满了，下一个字才换行。 */
  private wrapping = false
  private style: Style = PLAIN
  private saved: Saved = { x: 0, y: 0, style: PLAIN, boxes: [false, false], set: 0 }
  private top = 0
  private bottom: number
  cursorVisible = true
  /** 上一个打出来的字，`CSI b` 重复它。 */
  private last = ''
  private autoWrap = true
  applicationCursor = false
  bracketedPaste = false
  private events: VtEvent[] = []
  /** G0、G1 是不是线框字符集，正在用哪一个。 */
  private boxes = [false, false]
  private set = 0
  /** 上次没有收全的控制序列。 */
  private rest = ''

  constructor(cols: number, rows: number, scrollback: number) {
    this.cols = Math.max(1, cols)
    this.rows = Math.max(1, rows)
    this.max = Math.max(0, scrollback)
    this.bottom = this.rows - 1
    this.screen = Array.from({ length: this.rows }, () => blankRow(this.cols, PLAIN))
  }
  take(): VtEvent[] {
    const list = this.events
    this.events = []
    return list
  }
  get count() { return this.history.length + this.screen.length }
  line(i: number): Row { return i < this.history.length ? this.history[i] : this.screen[i - this.history.length] || [] }
  /** 一行里样式相同的字连在一起；宽字符单独算位置。末尾的空格不要。 */
  runs(i: number): Run[] {
    const row = this.line(i)
    let end = row.length
    while (end > 0 && row[end - 1].ch === ' ' && row[end - 1].style.bg === undefined && !row[end - 1].style.inverse && !row[end - 1].style.underline) end--
    const out: Run[] = []
    let wide = false
    for (let x = 0; x < end; x++) {
      const cell = row[x]
      if (!cell.width) continue
      const last = out[out.length - 1]
      if (last && last.style === cell.style && !wide && cell.width === 1) {
        last.text += cell.ch
        last.width++
      } else out.push({ text: cell.ch, style: cell.style, at: x, width: cell.width })
      wide = cell.width === 2
    }
    return out
  }
  text() {
    const lines: string[] = []
    for (let i = 0; i < this.count; i++) lines.push(this.line(i).filter((c) => c.width).map((c) => c.ch).join('').replace(/\s+$/, ''))
    while (lines.length && !lines[lines.length - 1]) lines.pop()
    return lines.join('\n')
  }

  resize(cols: number, rows: number) {
    cols = Math.max(1, cols)
    rows = Math.max(1, rows)
    if (cols === this.cols && rows === this.rows) return
    const fit = (grid: Row[], y: number, keep: boolean): number => {
      grid.forEach((row, i) => (grid[i] = this.fitRow(row, cols)))
      while (grid.length > rows) {
        if (y + 1 < grid.length && isBlank(grid[grid.length - 1])) grid.pop()
        else {
          const row = grid.shift()
          if (keep) this.keep(row)
          y = Math.max(0, y - 1)
        }
      }
      while (grid.length < rows) grid.push(blankRow(cols, PLAIN))
      return y
    }
    this.y = fit(this.screen, this.y, !this.primary)
    if (this.primary) {
      const { screen, saved } = this.primary
      saved.y = Math.min(rows - 1, fit(screen, saved.y, true))
      saved.x = Math.min(cols - 1, saved.x)
    }
    Object.assign(this, { cols, rows, top: 0, bottom: rows - 1, x: Math.min(this.x, cols - 1), y: Math.min(this.y, rows - 1), wrapping: false })
  }
  private fitRow(row: Row, cols: number): Row {
    const next = row.slice(0, cols)
    while (next.length < cols) next.push(blankCell(PLAIN))
    if (next[cols - 1].width === 2) next[cols - 1] = blankCell(PLAIN)
    return next
  }
  private keep(row: Row) {
    if (!this.max) return
    this.history.push(row)
    if (this.history.length > this.max) this.history.splice(0, this.history.length - this.max)
  }

  // 动作 --------------------------------------------------------------------

  private scrollUp(n = 1, history = true) {
    for (let i = 0; i < Math.min(n, this.bottom - this.top + 1); i++) {
      const [row] = this.screen.splice(this.top, 1)
      if (history && this.top === 0 && !this.primary) this.keep(row)
      this.screen.splice(this.bottom, 0, blankRow(this.cols, this.style))
    }
  }
  private scrollDown(n = 1) {
    for (let i = 0; i < Math.min(n, this.bottom - this.top + 1); i++) {
      this.screen.splice(this.bottom, 1)
      this.screen.splice(this.top, 0, blankRow(this.cols, this.style))
    }
  }
  private linefeed() {
    this.wrapping = false
    if (this.y === this.bottom) this.scrollUp()
    else if (this.y + 1 < this.rows) this.y++
  }
  private goto(x: number, y: number) {
    this.x = Math.min(Math.max(0, x), this.cols - 1)
    this.y = Math.min(Math.max(0, y), this.rows - 1)
    this.wrapping = false
  }
  /** 往上、往下 `n` 行：在滚动区里面时不出它的边。 */
  private up(n: number) { return Math.max(this.y - n, this.y >= this.top ? this.top : 0) }
  private down(n: number) { return Math.min(this.y + n, this.y <= this.bottom ? this.bottom : this.rows - 1) }
  /** 改到宽字符的一半时，另一半也清掉。 */
  private split(row: Row, x: number) {
    if (x > 0 && x < row.length && row[x].width === 0) {
      row[x - 1] = blankCell(row[x - 1].style)
      row[x] = blankCell(row[x].style)
    }
  }
  private erase(y: number, from: number, to: number) {
    const row = this.screen[y]
    to = Math.min(to, this.cols)
    if (from >= to) return
    this.split(row, from)
    this.split(row, to)
    for (let x = from; x < to; x++) row[x] = blankCell(this.style)
  }
  private print(ch: string) {
    if (this.boxes[this.set] && ch >= '_' && ch <= '~') ch = LINES[ch.charCodeAt(0) - 95]
    const width = widthOf(ch)
    if (!width) {
      const row = this.screen[this.y]
      let x = this.wrapping ? this.x : this.x - 1
      if (x >= 0 && !row[x].width) x--
      if (x < 0) return
      const cell = row[x]
      // 表情的变体选择符、键帽会把一列的字画成两列宽：不要，留着程序算好的宽度。
      if (cell.width === 1 && (ch === '\ufe0f' || ch === '\u20e3')) return
      if (cell.ch.length < LONGEST_MARKED && joins(cell.ch, ch)) row[x] = { ...cell, ch: cell.ch + ch }
      return
    }
    if (this.wrapping && this.autoWrap) {
      this.x = 0
      this.linefeed()
    }
    if (width === 2 && this.cols > 1 && this.x === this.cols - 1) {
      if (!this.autoWrap) return
      this.x = 0
      this.linefeed()
    }
    const row = this.screen[this.y]
    this.split(row, this.x)
    this.split(row, Math.min(this.cols, this.x + width))
    row[this.x] = { ch, style: this.style, width: this.cols > 1 ? width : 1 }
    if (width === 2 && this.cols > 1) row[this.x + 1] = { ch: '', style: this.style, width: 0 }
    this.last = ch
    this.x += width
    if (this.x >= this.cols) {
      this.x = this.cols - 1
      this.wrapping = this.autoWrap
    } else this.wrapping = false
  }
  private cursor(): Saved { return { x: this.x, y: this.y, style: this.style, boxes: [...this.boxes], set: this.set } }
  private restore({ x, y, style, boxes, set }: Saved) {
    this.goto(x, y)
    this.style = style
    this.boxes = [...boxes]
    this.set = set
  }
  private alternate(on: boolean, cursor: boolean) {
    if (on === !!this.primary) return
    if (on) {
      this.primary = { screen: this.screen, saved: this.cursor() }
      this.screen = Array.from({ length: this.rows }, () => blankRow(this.cols, PLAIN))
    } else {
      const { screen, saved } = this.primary
      this.screen = screen
      this.primary = null
      if (cursor) this.restore(saved)
    }
    Object.assign(this, { top: 0, bottom: this.rows - 1, wrapping: false })
  }
  private sgr(params: number[][]) {
    let s: Style = { ...this.style }
    for (let i = 0; i < params.length; i++) {
      const p = params[i]
      const n = p[0]
      if (n === 0) s = {}
      else if (n === 1) s.bold = true
      else if (n === 2) s.dim = true
      else if (n === 3) s.italic = true
      else if (n === 4) s.underline = p[1] !== 0
      else if (n === 7) s.inverse = true
      else if (n === 8) s.hidden = true
      else if (n === 9) s.strike = true
      else if (n === 21 || n === 22) s.bold = s.dim = undefined
      else if (n === 23) s.italic = undefined
      else if (n === 24) s.underline = undefined
      else if (n === 27) s.inverse = undefined
      else if (n === 28) s.hidden = undefined
      else if (n === 29) s.strike = undefined
      else if (n >= 30 && n <= 37) s.fg = n - 30
      else if (n === 39) s.fg = undefined
      else if (n >= 40 && n <= 47) s.bg = n - 40
      else if (n === 49) s.bg = undefined
      else if (n >= 90 && n <= 97) s.fg = n - 82
      else if (n >= 100 && n <= 107) s.bg = n - 92
      else if (n === 38 || n === 48 || n === 58) {
        let args = p.slice(1)
        if (!args.length) {
          const kind = params[i + 1]?.[0]
          const count = kind === 5 ? 2 : kind === 2 ? 4 : 1
          args = params.slice(i + 1, i + 1 + count).map((v) => v[0])
          i += count
        } else if (args[0] === 2 && args.length > 4) args.splice(1, 1)
        const color: Color | undefined = args[0] === 5 && args[1] < 256 ? args[1] : args[0] === 2 && args.length === 4 && args.every((v) => v < 256) ? [args[1], args[2], args[3]] : undefined
        if (color !== undefined && n !== 58) s[n === 38 ? 'fg' : 'bg'] = color
      }
    }
    for (const key of Object.keys(s) as (keyof Style)[]) if (s[key] === undefined) delete s[key]
    this.style = Object.keys(s).length ? s : PLAIN
  }
  private csi(mark: string, params: number[][], action: string) {
    const arg = (i: number, fallback = 1) => params[i]?.[0] || fallback
    const n = arg(0)
    if (mark === '?') {
      if (action === 'h' || action === 'l') for (const [mode] of params) {
        const on = action === 'h'
        if (mode === 1) this.applicationCursor = on
        else if (mode === 7) this.autoWrap = on
        else if (mode === 25) this.cursorVisible = on
        else if (mode === 2004) this.bracketedPaste = on
        else if (mode === 47 || mode === 1047 || mode === 1049) this.alternate(on, mode === 1049)
      }
      return
    }
    if (mark) return
    const row = this.screen[this.y]
    switch (action) {
      case 'A': return this.goto(this.x, this.up(n))
      case 'B': return this.goto(this.x, this.down(n))
      // 和 `B` 不同，指的是屏幕上的位置，滚动区拦不住。
      case 'e': return this.goto(this.x, this.y + n)
      case 'C': case 'a': return this.goto(this.x + n, this.y)
      case 'D': return this.goto(this.x - n, this.y)
      case 'E': return this.goto(0, this.down(n))
      case 'F': return this.goto(0, this.up(n))
      case 'G': case '`': return this.goto(n - 1, this.y)
      case 'd': return this.goto(this.x, n - 1)
      // 制表位每 8 列一个：往后、往前 `n` 个。
      case 'I': return this.goto((Math.floor(this.x / 8) + n) * 8, this.y)
      case 'Z': return this.goto((Math.ceil(this.x / 8) - n) * 8, this.y)
      case 'H': case 'f': return this.goto(arg(1) - 1, n - 1)
      case 'J': {
        const kind = arg(0, 0)
        if (kind === 0) {
          this.erase(this.y, this.x, this.cols)
          for (let y = this.y + 1; y < this.rows; y++) this.erase(y, 0, this.cols)
        } else if (kind === 1) {
          for (let y = 0; y < this.y; y++) this.erase(y, 0, this.cols)
          this.erase(this.y, 0, this.x + 1)
        } else if (kind === 2) for (let y = 0; y < this.rows; y++) this.erase(y, 0, this.cols)
        else if (kind === 3) this.history = []
        return
      }
      case 'K': {
        const kind = arg(0, 0)
        return this.erase(this.y, kind === 0 ? this.x : 0, kind === 1 ? this.x + 1 : this.cols)
      }
      case 'b':
        for (let i = this.last ? Math.min(n, this.cols * this.rows) : 0; i > 0; i--) this.print(this.last)
        return
      case 'X': return this.erase(this.y, this.x, this.x + n)
      case '@': case 'P': {
        const count = Math.min(n, this.cols - this.x)
        this.wrapping = false
        this.split(row, this.x)
        if (action === '@') {
          row.splice(this.x, 0, ...blankRow(count, this.style))
          row.length = this.cols
          if (row[this.cols - 1].width === 2) row[this.cols - 1] = blankCell(this.style)
        } else {
          this.split(row, this.x + count)
          row.splice(this.x, count)
          row.push(...blankRow(count, this.style))
        }
        return
      }
      case 'L': case 'M': {
        if (this.y < this.top || this.y > this.bottom) return
        this.x = 0
        this.wrapping = false
        for (let i = 0; i < Math.min(n, this.bottom - this.y + 1); i++) {
          this.screen.splice(action === 'L' ? this.bottom : this.y, 1)
          this.screen.splice(action === 'L' ? this.y : this.bottom, 0, blankRow(this.cols, this.style))
        }
        return
      }
      case 'S': return this.scrollUp(n, false)
      case 'T': return this.scrollDown(n)
      case 'r': {
        const [top, bottom] = [n - 1, Math.min(arg(1, this.rows), this.rows) - 1]
        if (top >= bottom) return
        Object.assign(this, { top, bottom })
        return this.goto(0, 0)
      }
      case 'm': return this.sgr(params.length ? params : [[0]])
      case 'n':
        if (arg(0, 0) === 6) this.events.push({ type: 'reply', data: `\x1b[${this.y + 1};${this.x + 1}R` })
        else if (arg(0, 0) === 5) this.events.push({ type: 'reply', data: '\x1b[0n' })
        return
      case 'c': if (!arg(0, 0)) this.events.push({ type: 'reply', data: '\x1b[?1;2c' }); return
      case 's': return void (this.saved = this.cursor())
      case 'u': return this.restore(this.saved)
    }
  }
  private escape(byte: string) {
    if (byte === '7') this.saved = this.cursor()
    else if (byte === '8') this.restore(this.saved)
    else if (byte === 'D') this.linefeed()
    else if (byte === 'E') {
      this.x = 0
      this.linefeed()
    } else if (byte === 'M') {
      this.wrapping = false
      if (this.y === this.top) this.scrollDown()
      else if (this.y > 0) this.y--
    } else if (byte === 'c') this.reset()
  }
  reset() {
    Object.assign(this, new Vt(this.cols, this.rows, this.max), { events: this.events })
  }

  /** 从头再读一遍；已经通知过的事不再通知。 */
  replay(text: string) {
    const { events } = this
    this.reset()
    this.events = []
    this.feed(text)
    this.events = events
  }

  feed(input: string) {
    const text = this.rest + input
    this.rest = ''
    for (let i = 0; i < text.length; ) {
      const code = text.charCodeAt(i)
      if (code === 0x1b) {
        const used = this.sequence(text, i)
        if (!used) {
          // 等后面的到了再读。最后的 ESC 可能是结束符的前一半，留着。
          this.rest = text.slice(i, i + LONGEST)
          if (text.length - i > LONGEST && text.endsWith('\x1b')) this.rest += '\x1b'
          return
        }
        i += used
        continue
      }
      if (code < 0x20 || code === 0x7f) {
        if (code === 7) this.events.push({ type: 'bell' })
        else if (code === 8) {
          this.x = Math.max(0, this.x - 1)
          this.wrapping = false
        } else if (code === 9) {
          this.x = Math.min(this.cols - 1, (Math.floor(this.x / 8) + 1) * 8)
          this.wrapping = false
        } else if (code === 14 || code === 15) this.set = 15 - code
        else if (code >= 10 && code <= 12) this.linefeed()
        else if (code === 13) {
          this.x = 0
          this.wrapping = false
        }
        i++
        continue
      }
      const ch = String.fromCodePoint(text.codePointAt(i))
      if (code < 0x80 || code >= 0xa0) this.print(ch)
      i += ch.length
    }
  }
  /** 从 ESC 开始的一段用掉几个字；没有收全返回 0。 */
  private sequence(text: string, at: number): number {
    const next = text[at + 1]
    if (next === undefined) return 0
    if (next === '[') {
      let end = at + 2
      while (end < text.length && !/[@-~]/.test(text[end])) {
        if (text.charCodeAt(end) < 0x20) return end - at
        end++
      }
      if (end >= text.length) return 0
      const [, mark, body, middle] = text.slice(at + 2, end).match(/^([<-?]*)([\d;:]*)([ -/]*)/)
      if (!middle) this.csi(mark, body ? body.split(';').map((p) => p.split(':').map((v) => parseInt(v || '0', 10))) : [], text[end])
      return end - at + 1
    }
    if (next === ']' || next === 'P' || next === '_' || next === '^' || next === 'X') {
      for (let end = at + 2; end < text.length; end++) {
        // `ESC \` 结束；别的控制序列开始了、收到 CAN 或 SUB，也到此为止。
        const c = text[end]
        if (!(c === '\x1b' || c === '\x18' || c === '\x1a' || (c === '\x07' && next === ']'))) continue
        if (c === '\x1b' && text[end + 1] === undefined) return 0
        const m = next === ']' && text.slice(at + 2, end).match(/^([02]);([\s\S]*)$/)
        if (m) this.events.push({ type: 'title', title: m[2] })
        return end - at + (c !== '\x1b' ? 1 : text[end + 1] === '\\' ? 2 : 0)
      }
      return 0
    }
    if (/[ -/]/.test(next)) {
      const set = text[at + 2]
      if (next === '(' || next === ')') this.boxes[next === '(' ? 0 : 1] = set === '0'
      return set === undefined ? 0 : 3
    }
    this.escape(next)
    return 2
  }
}
