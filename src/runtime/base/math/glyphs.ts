// KaTeX 的字形，由 `scripts/glyphs.mjs` 生成。

import source from './glyphs.txt'

export interface Glyph { width: number; path: string }

const DIGITS = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter((c) => !'"$\\`#'.includes(c)).join('') + '¡'
const [SMALL, BASE] = [66, DIGITS.length]
const VALUES = new Map([...DIGITS].map((c, i) => [c, i]))

const fonts = new Map<string, Map<number, string>>()
for (const block of source.split('#').slice(1)) {
  const [name, ...lines] = block.split('\n')
  fonts.set(name, new Map(lines.filter(Boolean).map((line) => {
    const at = line.indexOf(' ')
    return [parseInt(line.slice(0, at), 36), line.slice(at + 1)]
  })))
}
const read = new Map<string, Glyph | null>()

function decode(text: string): string {
  let at = 0
  const number = () => {
    const first = VALUES.get(text[at++])
    let v = first
    if (first === BASE - 1) v = SMALL + (BASE - SMALL - 1) * BASE + VALUES.get(text[at++]) * BASE + VALUES.get(text[at++])
    else if (first >= SMALL) v = SMALL + (first - SMALL) * BASE + VALUES.get(text[at++])
    return v & 1 ? -(v + 1) / 2 : v / 2
  }
  let out = ''
  let [x, y] = [0, 0]
  while (at < text.length) {
    const command = text[at++]
    if (command === 'm' && out) out += 'z'
    out += command.toUpperCase()
    for (let n = command === 'q' ? 2 : 1; n--; ) out += `${(x += number())} ${(y += number())} `
  }
  return out && out + 'z'
}
/** `font` 是 `Main-Regular` 这样的名字。没有这个字时为 null。 */
export function glyph(font: string, code: number): Glyph | null {
  const key = `${font}:${code}`
  if (!read.has(key)) {
    const line = fonts.get(font)?.get(code)
    const at = line ? line.indexOf(' ') : 0
    read.set(key, line === undefined ? null : { width: +line.slice(0, at), path: decode(line.slice(at + 1)) })
  }
  return read.get(key)
}
export const hasFont = (font: string) => fonts.has(font)
