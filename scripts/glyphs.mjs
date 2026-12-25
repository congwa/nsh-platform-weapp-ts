// KaTeX 字体的字形 → `src/runtime/base/math/glyphs.txt`，`math/glyphs.ts` 读它。
//
// `#字体` 开头一段，之后每行一个字：码位（36 进制）、宽度、轮廓。一个字号是 1000。
// 轮廓是命令字母 `m`、`l`、`q` 和后面的坐标差；数用下面的字符写，小的一个字符，大的两三个。
//
// 用法：node scripts/glyphs.mjs

import { readdir, readFile, writeFile } from 'node:fs/promises'

const DIGITS = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter((c) => !'"$\\`#'.includes(c)).join('') + '¡'
const [SMALL, BASE] = [66, DIGITS.length]
const number = (n) => {
  const v = n < 0 ? -2 * n - 1 : 2 * n
  if (v < SMALL) return DIGITS[v]
  const rest = v - SMALL
  const [two, high] = [(BASE - SMALL - 1) * BASE, Math.floor(rest / BASE)]
  if (rest < two) return DIGITS[SMALL + high] + DIGITS[rest % BASE]
  const big = rest - two
  return DIGITS[BASE - 1] + DIGITS[Math.floor(big / BASE)] + DIGITS[big % BASE]
}

const root = new URL('../', import.meta.url)
const dir = new URL('node_modules/katex/dist/fonts/', root)

function outlines(file) {
  const tables = {}
  for (let i = 0; i < file.readUInt16BE(4); i++) {
    const at = 12 + i * 16
    tables[file.toString('latin1', at, at + 4)] = file.subarray(file.readUInt32BE(at + 8), file.readUInt32BE(at + 8) + file.readUInt32BE(at + 12))
  }
  const { head, loca, glyf, cmap, hhea, hmtx } = tables
  const em = head.readUInt16BE(18)
  const long = head.readInt16BE(50) === 1
  const offset = (i) => (long ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2)
  const contours = (index) => {
    const [from, to] = [offset(index), offset(index + 1)]
    if (from === to) return []
    const g = glyf.subarray(from, to)
    const count = g.readInt16BE(0)
    if (count < 0) return composite(g)
    const ends = Array.from({ length: count }, (_, i) => g.readUInt16BE(10 + i * 2))
    let at = 10 + count * 2
    at += 2 + g.readUInt16BE(at)
    const points = ends[count - 1] + 1
    const flags = []
    while (flags.length < points) {
      const f = g[at++]
      flags.push(f)
      if (f & 8) for (let n = g[at++]; n--; ) flags.push(f)
    }
    const axis = (short, same) => {
      let v = 0
      return flags.map((f) => {
        if (f & short) v += f & same ? g[at++] : -g[at++]
        else if (!(f & same)) {
          v += g.readInt16BE(at)
          at += 2
        }
        return v
      })
    }
    const xs = axis(2, 16)
    const ys = axis(4, 32)
    let start = 0
    return ends.map((end) => {
      const out = []
      for (let i = start; i <= end; i++) out.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) })
      start = end + 1
      return out
    })
  }
  const composite = (g) => {
    const out = []
    for (let at = 10, flags = 32; flags & 32; ) {
      flags = g.readUInt16BE(at)
      const part = contours(g.readUInt16BE(at + 2))
      const [dx, dy] = flags & 1 ? [g.readInt16BE(at + 4), g.readInt16BE(at + 6)] : [g.readInt8(at + 4), g.readInt8(at + 5)]
      at += flags & 1 ? 8 : 6
      let [a, b, c, d] = [1, 0, 0, 1]
      const f2 = () => ((at += 2), g.readInt16BE(at - 2) / 16384)
      if (flags & 8) a = d = f2()
      else if (flags & 64) [a, d] = [f2(), f2()]
      else if (flags & 128) [a, b, c, d] = [f2(), f2(), f2(), f2()]
      out.push(...part.map((ps) => ps.map((p) => ({ x: a * p.x + c * p.y + dx, y: b * p.x + d * p.y + dy, on: p.on }))))
    }
    return out
  }
  const path = (index) => {
    let out = ''
    let [cx, cy] = [0, 0]
    const to = (command, points) => {
      const list = points.map(({ x, y }) => [Math.round((x * 1000) / em), Math.round((-y * 1000) / em)])
      out += command
      for (const [x, y] of list) {
        out += number(x - cx) + number(y - cy)
        ;[cx, cy] = [x, y]
      }
    }
    for (const points of contours(index)) {
      if (points.length < 2) continue
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true })
      const first = points.findIndex((p) => p.on)
      const list = first < 0 ? [mid(points[0], points[points.length - 1]), ...points] : [...points.slice(first), ...points.slice(0, first)]
      const start = { ...list[0] }
      to('m', [start])
      for (let i = 1; i <= list.length; i++) {
        const p = list[i] || start
        if (p.on) {
          if (i < list.length) to('l', [p])
          continue
        }
        const next = list[i + 1] || start
        if (next.on) i++
        to('q', [p, next.on ? next : mid(p, next)])
      }
    }
    return out
  }
  const glyphs = new Map()
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const t = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4))
    const format = t.readUInt16BE(0)
    if (format === 4) {
      const n = t.readUInt16BE(6) / 2
      for (let s = 0; s < n; s++) {
        const [end, start, delta, range] = [14, 16 + n * 2, 16 + n * 4, 16 + n * 6].map((base) => t.readUInt16BE(base + s * 2))
        for (let c = start; c <= end && c < 0xffff; c++) {
          const g = range ? t.readUInt16BE(16 + n * 6 + s * 2 + range + (c - start) * 2) : c
          if (g) glyphs.set(c, (g + delta) & 0xffff)
        }
      }
    } else if (format === 12) {
      for (let s = 0; s < t.readUInt32BE(12); s++) {
        const [start, end, g] = [0, 4, 8].map((k) => t.readUInt32BE(16 + s * 12 + k))
        for (let c = start; c <= end; c++) glyphs.set(c, g + c - start)
      }
    }
  }
  const wide = hhea.readUInt16BE(34)
  const advance = (index) => Math.round((hmtx.readUInt16BE(Math.min(index, wide - 1) * 4) * 1000) / em)
  return [...glyphs].sort((a, b) => a[0] - b[0]).map(([code, index]) => `${code.toString(36)} ${advance(index)} ${path(index)}\n`)
}

let out = ''
for (const name of (await readdir(dir)).filter((f) => f.endsWith('.ttf')).sort()) {
  const glyphs = outlines(await readFile(new URL(name, dir)))
  out += `#${name.replace(/^KaTeX_|\.ttf$/g, '')}\n${glyphs.join('')}`
}
await writeFile(new URL('src/runtime/base/math/glyphs.txt', root), out)
console.log(`${out.split('\n').length} 行，${(out.length / 1024) | 0} KB`)
