// 官方跑用例时不用真字体：每个字宽 0.55 倍字号，一行高 1.2 倍字号，下伸是 0（`ApproxTextEngine`）。
// 这里生成一份同样大小的字体，版式才能和脚本里的数字比。字形是空的，只有宽高。

const UNITS = 1000
const [ADVANCE, ASCENT, X_HEIGHT] = [550, 1200, 500]
/** 不占位置的字：零宽空格、连接符、词连接符。 */
const JOINERS: [number, number][] = [[0x200b, 0x200d], [0x2060, 0x2060], [0xfe0e, 0xfe0f], [0xfeff, 0xfeff]]
const RANGES: [number, number][] = [[0x20, 0xd7ff], [0xf900, 0xffff], [0x1f000, 0x1fbff]]

const u16 = (...v: number[]) => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16BE(x & 0xffff, i * 2)); return b }
const u32 = (...v: number[]) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b }
const padded = (b: Buffer) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)])
const sum = (b: Buffer) => { let n = 0; for (let i = 0; i + 3 < b.length; i += 4) n = (n + b.readUInt32BE(i)) >>> 0; return n }

export function approxFont(family: string): Buffer {
  // 0 是缺字的框，1 不占位置，其余每个字一个空的字形。
  const groups: [number, number, number][] = []
  let next = 2
  for (const [from, to] of RANGES) {
    let at = from
    for (const [a, b] of [...JOINERS.filter(([a]) => a >= from && a <= to), [to + 1, to]]) {
      if (a > at) {
        groups.push([at, a - 1, next])
        next += a - at
      }
      for (let c = a; c <= b; c++) groups.push([c, c, 1])
      at = b + 1
    }
  }
  const count = next
  const box = Buffer.concat([u16(1, 0, 0, 100, 100, 3, 0), Buffer.from([1, 1, 1, 1]), u16(0, 100, 0, -100, 0, 0, 100, 0)])
  // `x` 要有真的字形：系统照它量 x 的高度，`vertical-align: middle` 用得到。
  const ex = Buffer.concat([u16(1, 0, 0, 100, X_HEIGHT, 3, 0), Buffer.from([1, 1, 1, 1]), u16(0, 100, 0, -100, 0, 0, X_HEIGHT, 0)])
  const [first, glyf] = [padded(box).length, Buffer.concat([padded(box), padded(ex)])]
  const letter = groups[0][2] + 0x78 - groups[0][0]
  const cmap = Buffer.concat([u16(0, 1, 3, 10), u32(12), u16(12, 0), u32(16 + groups.length * 12, 0, groups.length), ...groups.map((g) => u32(...g))])
  const names = [[1, family], [2, 'Regular'], [3, family], [4, family], [6, family]] as [number, string][]
  let at = 0
  const text = names.map(([, s]) => Buffer.from(s, 'utf16le').swap16())
  const name = Buffer.concat([u16(0, names.length, 6 + names.length * 12), ...names.map(([id], i) => { const r = u16(3, 1, 0x409, id, text[i].length, at); at += text[i].length; return r }), ...text])
  const os2 = Buffer.concat([
    u16(4, ADVANCE, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0), Buffer.alloc(10), u32(0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff), Buffer.from('NSH '),
    u16(0x40, 0x20, 0xffff, ASCENT, 0, 0, ASCENT, 0), u32(1, 0), u16(X_HEIGHT, 700, 0, 0x20, 1),
  ])
  const tables: Record<string, Buffer> = {
    'OS/2': os2, cmap, glyf,
    head: Buffer.concat([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(3, UNITS), Buffer.alloc(16), u16(0, 0, 100, 100, 0, 8, 2, 1, 0)]),
    hhea: Buffer.concat([u32(0x10000), u16(ASCENT, 0, 0, ADVANCE, 0, 0, 100, 1, 0, 0, 0, 0, 0, 0, 0, 3)]),
    hmtx: Buffer.concat([u16(ADVANCE, 0, 0, 0, ADVANCE, 0), Buffer.alloc((count - 3) * 2)]),
    loca: u32(0, ...Array.from({ length: count }, (_, i) => (i < letter ? first : glyf.length))),
    maxp: Buffer.concat([u32(0x10000), u16(count, 4, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)]),
    name, post: u32(0x30000, 0, 0, 0, 0, 0, 0, 0),
  }
  const tags = Object.keys(tables).sort()
  let offset = 12 + tags.length * 16
  const head: Buffer[] = [u32(0x10000), u16(tags.length, 128, 3, tags.length * 16 - 128)]
  const body: Buffer[] = []
  for (const tag of tags) {
    const data = padded(tables[tag])
    head.push(Buffer.from(tag), u32(sum(data), offset, tables[tag].length))
    body.push(data)
    offset += data.length
  }
  const file = Buffer.concat([...head, ...body])
  // 整个文件的校验和写回 `head`。
  file.writeUInt32BE((0xb1b0afba - sum(file)) >>> 0, file.indexOf(u32(0x5f0f3cf5)) - 4)
  return file
}
