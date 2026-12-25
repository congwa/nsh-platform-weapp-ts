// 中文、日文、韩文旁边的强调和网址。
//
// CommonMark 把全角标点当标点，`**涨幅：**5%` 的星号闭合不了；按 CJK 友好的改法
// （markdown-cjk-friendly）它能闭合。解析器不改，在标点和星号之间放一个记号，解析后去掉。
// 网址后面直接跟中文时也放一个记号，让它在那里结束。

/** 解析器当它是字母。 */
const MARK = '\uFDD0'
/** 解析器当它是空白。 */
const END = '\v'
export const stripMarks = (text: string) => (/[\uFDD0\v]/.test(text) ? text.replace(/[\uFDD0\v]/g, '') : text)

const CJK = /[\u1100-\u11ff\u20a9\u2329\u232a\u2630-\u2637\u268a-\u268f\u2e80-\u2e99\u2e9b-\u2ef3\u2f00-\u2fd5\u2ff0-\u303e\u3041-\u3096\u3099-\u30ff\u3105-\u312f\u3131-\u318e\u3190-\u31e5\u31ef-\u321e\u3220-\u3247\u3250-\ua48c\ua490-\ua4c6\ua960-\ua97c\uac00-\ud7a3\ud7b0-\ud7c6\ud7cb-\ud7fb\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe52\ufe54-\ufe66\ufe68-\ufe6b\uff01-\uffbe\uffc2-\uffc7\uffca-\uffcf\uffd2-\uffd7\uffda-\uffdc\uffe0-\uffe6\uffe8-\uffee\u{16fe0}-\u{16fe4}\u{16ff0}-\u{16ff6}\u{17000}-\u{18cda}\u{18cff}-\u{18d20}\u{18d80}-\u{18df2}\u{18e00}-\u{19191}\u{191a0}-\u{191d2}\u{1aff0}-\u{1affe}\u{1b000}-\u{1b2fb}\u{1d300}-\u{1d376}\u{1f1ae}\u{1f200}\u{1f202}\u{1f210}-\u{1f219}\u{1f21b}-\u{1f22e}\u{1f230}\u{1f231}\u{1f237}\u{1f23b}\u{1f240}-\u{1f248}\u{1f260}-\u{1f265}\u{1f7da}\u{20000}-\u{3fffd}]/u
export const isCjk = (c: string) => CJK.test(c)
const PUNCTUATION = /[\p{P}\p{S}]/u
/** 全角标点、弯引号。 */
const CJK_PUNCTUATION = /[‘’“”\u3000-\u303f\ufe10-\ufe1f\ufe30-\ufe6f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/

const isAscii = (text: string) => !/[^\0-\x7f]/.test(text)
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
    const line = source.slice(source.lastIndexOf('\n', start - 1) + 1, start)
    return /^[ \t>]*$/.test(line) ? null : 'before'
  }
  return null
}
export function markEmphasis(source: string): string {
  if (isAscii(source) || !/[*~]/.test(source)) return source
  let out = ''
  let copied = 0
  for (const m of source.matchAll(/\*+|~+/g)) {
    const [start, end] = [m.index, m.index + m[0].length]
    let slashes = 0
    while (source[start - 1 - slashes] === '\\') slashes++
    const side = slashes % 2 ? null : sideOf(source, start, end)
    if (!side) continue
    const at = side === 'before' ? start : end
    out += source.slice(copied, at) + MARK
    copied = at
  }
  return copied ? out + source.slice(copied) : source
}

/** 裸网址遇到中文就结束；已经在路径里的只在标点处结束。 */
export function endUrls(source: string): string {
  if (isAscii(source)) return source
  let out = ''
  let copied = 0
  const start = /https?:\/\/|www\./gi
  for (let m; (m = start.exec(source)); ) {
    const prior = source[m.index - 1]
    if (m[0].length === 4 && prior !== undefined && !/[\t\n (*_[\]~]/.test(prior)) continue
    const written = source.slice(Math.max(0, m.index - 40), m.index).replace(/[ \t]+$/, '')
    if ((prior && /[a-zA-Z]/.test(prior)) || prior === '<' || /\](?:\(|:)$/.test(written)) continue
    let at = start.lastIndex
    for (let inPath = false; at < source.length; ) {
      const c = after(source, at)
      if (/\s/.test(c) || c === '<') break
      if (CJK_PUNCTUATION.test(c) || (!inPath && isCjk(c))) {
        out += source.slice(copied, at) + END
        copied = at
        break
      }
      inPath ||= c === '/'
      at += c.length
    }
    start.lastIndex = Math.max(at, start.lastIndex)
  }
  return copied ? out + source.slice(copied) : source
}
