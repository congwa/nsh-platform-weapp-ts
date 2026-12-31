// Markdown 里的折叠块：`<details>`、`<summary>`、`</details>` 各占一行，中间是 Markdown。

const SPACE = /[ \t\n\r\f]/
/** 一段 HTML 里最多嵌几层；再深的当文字，免得解析 HTML 太慢。 */
const DEPTH = 256
const named = (html: string, at: number, name: string) => html.substr(at, name.length).toLowerCase() === name && (at + name.length >= html.length || /[>/ \t\n\r\f]/.test(html[at + name.length]))

/** `at` 处的开标签到哪里结束。`closed` 是假时标签没写完，或者写成了 `<details/>`：从 `end` 接着看。 */
function openTag(html: string, at: number, name: string): { end: number; closed: boolean } | null {
  if (html[at] !== '<' || !named(html, at + 1, name)) return null
  let quote = ''
  let last = ''
  for (let i = at + 1 + name.length; i < html.length; i++) {
    const c = html[i]
    if (quote) {
      if (c !== quote) continue
      quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '<') return { end: i, closed: false }
    else if (c === '>') return { end: i + 1, closed: last !== '/' }
    if (!SPACE.test(c)) last = c
  }
  return { end: html.length, closed: false }
}
/** 开头是不是这个标签。返回它后面的位置，不是时是 -1。 */
export const openEnd = (html: string, name: string) => {
  const tag = openTag(html, 0, name)
  return tag?.closed ? tag.end : -1
}
export const isClose = (html: string) => /^<\/details[ \t\n\r\f]*>$/i.test(html.trim())
export const mentions = (html: string) => /<\/?details(?=[>/ \t\n\r\f]|$)/i.test(html)

/** 按先后：`true` 是开，`false` 是关。引号里的不算。 */
function tagsOf(html: string): boolean[] {
  const out: boolean[] = []
  const close = /<\/details[ \t\n\r\f]*>/iy
  for (let i = html.indexOf('<'); i >= 0; i = html.indexOf('<', i)) {
    const tag = openTag(html, i, 'details')
    close.lastIndex = i
    if (tag) {
      if (tag.closed) out.push(true)
      i = tag.end
    } else if (close.test(html)) {
      out.push(false)
      i = close.lastIndex
    } else i++
  }
  return out
}
/** 开头是折叠块、开和关正好配上时，最多嵌了几层；不是时是 0。 */
function depthOf(html: string, tags: boolean[]): number {
  if (!tags.length || openEnd(html, 'details') < 0) return 0
  let depth = 0
  let most = 0
  for (const open of tags) {
    depth += open ? 1 : -1
    if (depth < 0) return 0
    most = Math.max(most, depth)
  }
  return depth ? 0 : most
}
export const isComplete = (html: string) => {
  const text = html.trimStart()
  const depth = openEnd(text, 'details') < 0 ? 0 : depthOf(text, tagsOf(text))
  return depth > 0 && depth <= DEPTH
}

/** 一段 HTML 拆成几份：`</details>` 自己一份，`<details` 开头的行另起一份。 */
export function splitLines(html: string): [number, number][] {
  const out: [number, number][] = []
  let start = -1
  const flush = (at: number) => {
    let end = at
    if (end > start && html[end - 1] === '\n') end--
    if (end > start && html[end - 1] === '\r') end--
    if (start >= 0 && end > start) out.push([start, end])
    start = -1
  }
  for (let at = 0; at < html.length; ) {
    const found = html.indexOf('\n', at)
    const end = found < 0 ? html.length : found
    const line = html.slice(at, end).replace(/\r$/, '')
    const rest = line.replace(/^ {0,3}/, '')
    if (/^<\//.test(rest) && isClose(rest)) {
      flush(at)
      out.push([at, end])
    } else if (rest[0] === '<' && named(rest, 1, 'details')) {
      flush(at)
      start = at
    } else if (start < 0 && line) start = at
    at = end + 1
  }
  if (start >= 0) out.push([start, html.length])
  return out.length === 1 ? [[0, html.length]] : out
}

/** 每个 `<details>` 对着的 `</details>` 在第几个；`null` 是别的内容。 */
export function pair(items: (string | null)[]): Map<number, number> {
  const pairs = new Map<number, number>()
  const open: number[] = []
  items.forEach((html, i) => {
    if (html === null) return
    if (isClose(html)) {
      const from = open.pop()
      if (from !== undefined && from >= 0) pairs.set(from, i)
      return
    }
    const text = html.trimStart()
    if (!mentions(text)) return
    const tags = tagsOf(text)
    if (!tags.length || depthOf(text, tags)) return
    // `</details> 文字` 这样的配不成一对，只记着层数。
    if (tags.length === 1 && tags[0] && openEnd(text, 'details') >= 0) open.push(i)
    else for (const tag of tags) tag ? open.push(-1) : open.pop()
  })
  return pairs
}
