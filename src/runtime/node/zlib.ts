// `zlib`：DEFLATE（inflate / deflate / gzip）。

import { temp } from '../services/assets.ts'
import { unavailable } from '../services/config.ts'
import { bytesOf } from '../realm/encoding.ts'
import { Buffer, toBytes } from './buffer.ts'
import { crc32 } from './crypto.ts'

const MAX = 64 * 1024 * 1024
const LENGTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
const DISTANCES = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
const DISTANCE_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
const broken = (message: string) => Object.assign(new Error(message), { code: 'Z_DATA_ERROR' })

interface Tree { counts: Uint16Array; symbols: Uint16Array }
function treeOf(lengths: ArrayLike<number>): Tree {
  const counts = new Uint16Array(16)
  for (let i = 0; i < lengths.length; i++) counts[lengths[i]]++
  counts[0] = 0
  const offsets = new Uint16Array(16)
  for (let i = 1; i < 16; i++) offsets[i] = offsets[i - 1] + counts[i - 1]
  const symbols = new Uint16Array(lengths.length)
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbols[offsets[lengths[i]]++] = i
  return { counts, symbols }
}
const FIXED_LENGTHS = Uint8Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))
const fixed: Tree[] = [treeOf(FIXED_LENGTHS), treeOf(new Uint8Array(30).fill(5))]

/** 解压后最多多少字节：应用可以用 `maxOutputLength` 定得更低。 */
function limitOf(options: any): number {
  const given = options?.maxOutputLength
  if (given === undefined) return MAX
  if (typeof given !== 'number') throw new TypeError('options.maxOutputLength must be a number')
  if (!(given >= 0)) throw new RangeError('options.maxOutputLength must be a non-negative number')
  return Math.min(MAX, given)
}
const tooLong = (limit: number) => new RangeError(limit === MAX ? '解压后的内容超过 64 MB' : `解压后的内容超过 ${limit} 字节`)

/** 返回解出的内容和用掉的字节数。 */
function inflateFrom(data: Uint8Array, start: number, limit: number): [Uint8Array, number] {
  let out = new Uint8Array(Math.max(1024, data.length * 4))
  let size = 0
  let at = start
  let hold = 0
  let have = 0
  const room = (n: number) => {
    if (size + n > limit) throw tooLong(limit)
    if (size + n <= out.length) return
    const next = new Uint8Array(Math.max(out.length * 2, size + n))
    next.set(out)
    out = next
  }
  const bits = (n: number) => {
    while (have < n) {
      if (at >= data.length) throw broken('unexpected end of file')
      hold |= data[at++] << have
      have += 8
    }
    const v = hold & ((1 << n) - 1)
    hold >>>= n
    have -= n
    return v
  }
  const symbol = ({ counts, symbols }: Tree) => {
    let [code, first, index] = [0, 0, 0]
    for (let length = 1; length < 16; length++) {
      code |= bits(1)
      const count = counts[length]
      if (code - count < first) return symbols[index + (code - first)]
      index += count
      first = (first + count) << 1
      code <<= 1
    }
    throw broken('invalid code')
  }
  for (let last = 0; !last; ) {
    last = bits(1)
    const type = bits(2)
    if (type === 3) throw broken('invalid block type')
    if (type === 0) {
      at -= have >> 3
      hold = have = 0
      const length = data[at] | (data[at + 1] << 8)
      at += 4
      if (at + length > data.length) throw broken('unexpected end of file')
      room(length)
      out.set(data.subarray(at, at + length), size)
      size += length
      at += length
      continue
    }
    let [literals, distances] = fixed
    if (type === 2) {
      const [hl, hd, hc] = [bits(5) + 257, bits(5) + 1, bits(4) + 4]
      const lengths = new Uint8Array(320)
      for (let i = 0; i < hc; i++) lengths[ORDER[i]] = bits(3)
      const codes = treeOf(lengths.subarray(0, 19))
      const all = new Uint8Array(hl + hd)
      for (let i = 0; i < all.length; ) {
        const s = symbol(codes)
        if (s < 16) all[i++] = s
        else {
          const [value, count] = s === 16 ? [all[i - 1], 3 + bits(2)] : s === 17 ? [0, 3 + bits(3)] : [0, 11 + bits(7)]
          all.fill(value, i, i + count)
          i += count
        }
      }
      literals = treeOf(all.subarray(0, hl))
      distances = treeOf(all.subarray(hl))
    }
    for (;;) {
      let s = symbol(literals)
      if (s === 256) break
      if (s < 256) {
        room(1)
        out[size++] = s
        continue
      }
      s -= 257
      const length = LENGTHS[s] + bits(LENGTH_BITS[s])
      const d = symbol(distances)
      const distance = DISTANCES[d] + bits(DISTANCE_BITS[d])
      if (distance > size) throw broken('invalid distance too far back')
      room(length)
      for (let i = 0; i < length; i++, size++) out[size] = out[size - distance]
    }
  }
  return [out.slice(0, size), at - (have >> 3)]
}

/** 固定码表加哈希链匹配：压缩率比动态码表低一些，体积小。 */
function deflateTo(data: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.max(64, (data.length >> 1) + 64))
  let size = 0
  let hold = 0
  let have = 0
  const bits = (value: number, n: number) => {
    hold |= value << have
    have += n
    while (have >= 8) {
      if (size === out.length) {
        const next = new Uint8Array(out.length * 2)
        next.set(out)
        out = next
      }
      out[size++] = hold & 255
      hold >>>= 8
      have -= 8
    }
  }
  const reverse = (code: number, n: number) => {
    let r = 0
    for (; n--; code >>= 1) r = (r << 1) | (code & 1)
    return r
  }
  const literal = (s: number) => {
    if (s < 144) bits(reverse(0x30 + s, 8), 8)
    else if (s < 256) bits(reverse(0x190 + s - 144, 9), 9)
    else if (s < 280) bits(reverse(s - 256, 7), 7)
    else bits(reverse(0xc0 + s - 280, 8), 8)
  }
  const slot = (list: number[], value: number) => {
    let i = list.length - 1
    while (list[i] > value) i--
    return i
  }
  const heads = new Int32Array(32768).fill(-1)
  const links = new Int32Array(32768)
  const hash = (i: number) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & 32767
  const note = (i: number) => {
    if (i + 2 >= data.length) return
    const h = hash(i)
    links[i & 32767] = heads[h]
    heads[h] = i
  }
  bits(1, 1)
  bits(1, 2)
  for (let i = 0; i < data.length; ) {
    let [best, from] = [2, 0]
    if (i + 2 < data.length) {
      const max = Math.min(258, data.length - i)
      for (let j = heads[hash(i)], tries = 64; j >= 0 && i - j <= 32768 && tries--; ) {
        let n = 0
        while (n < max && data[j + n] === data[i + n]) n++
        if (n > best) [best, from] = [n, i - j]
        if (n === max) break
        const next = links[j & 32767]
        if (next >= j) break
        j = next
      }
    }
    if (best < 3) {
      literal(data[i])
      note(i++)
      continue
    }
    const l = slot(LENGTHS, best)
    literal(257 + l)
    bits(best - LENGTHS[l], LENGTH_BITS[l])
    const d = slot(DISTANCES, from)
    bits(reverse(d, 5), 5)
    bits(from - DISTANCES[d], DISTANCE_BITS[d])
    for (const end = i + best; i < end; i++) note(i)
  }
  literal(256)
  if (have) bits(0, 8 - have)
  return out.slice(0, size)
}

const adler = (data: Uint8Array) => {
  let [a, b] = [1, 0]
  for (let i = 0; i < data.length; ) {
    const end = Math.min(i + 3800, data.length)
    for (; i < end; i++) b += a += data[i]
    a %= 65521
    b %= 65521
  }
  return ((b << 16) | a) >>> 0
}
const word = (n: number, little: boolean) => {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, n, little)
  return out
}
const same = (data: Uint8Array, at: number, sum: number, little: boolean) => data.length >= at + 4 && new DataView(data.buffer, data.byteOffset).getUint32(at, little) === sum
const wrap = (bytes: Uint8Array) => Buffer.wrap(bytes)

export const deflateRawSync = (data: any, _options?: any) => wrap(deflateTo(toBytes(data)))
export const inflateRawSync = (data: any, options?: any) => wrap(inflateFrom(toBytes(data), 0, limitOf(options))[0])
export function deflateSync(data: any, _options?: any) {
  const bytes = toBytes(data)
  return Buffer.concat([Uint8Array.of(0x78, 0x9c), deflateTo(bytes), word(adler(bytes), false)])
}
export function inflateSync(data: any, options?: any) {
  const limit = limitOf(options)
  const bytes = toBytes(data)
  if ((bytes[0] & 15) !== 8 || ((bytes[0] << 8) | bytes[1]) % 31) throw broken('incorrect header check')
  const [out, end] = inflateFrom(bytes, 2, limit)
  if (!same(bytes, end, adler(out), false)) throw broken('incorrect data check')
  return wrap(out)
}
export function gzipSync(data: any, _options?: any) {
  const bytes = toBytes(data)
  return Buffer.concat([Uint8Array.of(31, 139, 8, 0, 0, 0, 0, 0, 0, 255), deflateTo(bytes), word(crc32(bytes), true), word(bytes.length >>> 0, true)])
}
export function gunzipSync(data: any, options?: any) {
  let left = limitOf(options)
  const bytes = toBytes(data)
  const parts: Uint8Array[] = []
  let at = 0
  // 可以有好几段接在一起；后面不是 gzip 的内容忽略，和 Node 一样。
  do {
    if (bytes[at] !== 31 || bytes[at + 1] !== 139 || bytes[at + 2] !== 8) throw broken('incorrect header check')
    const flags = bytes[at + 3]
    at += 10
    if (flags & 4) at += 2 + (bytes[at] | (bytes[at + 1] << 8))
    for (const flag of [8, 16]) if (flags & flag) at = bytes.indexOf(0, at) + 1 || bytes.length
    if (flags & 2) at += 2
    const [out, end] = inflateFrom(bytes, at, left)
    left -= out.length
    if (!same(bytes, end, crc32(out), true)) throw broken('incorrect data check')
    if (!same(bytes, end + 4, out.length >>> 0, true)) throw broken('incorrect length check')
    parts.push(out)
    at = end + 8
  } while (bytes[at] === 31 && bytes[at + 1] === 139)
  return parts.length === 1 ? wrap(parts[0]) : Buffer.concat(parts)
}
/** 微信能读 Brotli 压缩的文件。 */
export function brotliDecompressSync(data: any, options?: any) {
  const limit = limitOf(options)
  const file = temp.write(toBytes(data), '.br')
  try {
    const out = bytesOf(wx.getFileSystemManager().readCompressedFileSync({ filePath: file, compressionAlgorithm: 'br' }))
    if (out.length > limit) throw tooLong(limit)
    return wrap(out)
  } finally {
    temp.remove(file)
  }
}
const none = (what: string) => (_data?: any, _options?: any): any => {
  throw unavailable(what)
}
export const brotliCompressSync = none(' Brotli 压缩')
export const zstdCompressSync = none(' zstd')
export const zstdDecompressSync = none(' zstd')

/** 回调形式。 */
const later = (run: (data: any, options?: any) => Buffer) => (data: any, options: any, done?: any) => {
  const reply = typeof options === 'function' ? options : done
  Promise.resolve().then(() => {
    let out: Buffer
    try {
      out = run(data, typeof options === 'function' ? undefined : options)
    } catch (error) {
      reply(error)
      return
    }
    reply(null, out)
  })
}
export const deflate = later(deflateSync)
export const deflateRaw = later(deflateRawSync)
export const inflate = later(inflateSync)
export const inflateRaw = later(inflateRawSync)
export const gzip = later(gzipSync)
export const gunzip = later(gunzipSync)
export const brotliCompress = later(brotliCompressSync)
export const brotliDecompress = later(brotliDecompressSync)
export const zstdCompress = later(zstdCompressSync)
export const zstdDecompress = later(zstdDecompressSync)
export default { deflate, deflateRaw, inflate, inflateRaw, gzip, gunzip, brotliCompress, brotliDecompress, zstdCompress, zstdDecompress, deflateSync, deflateRawSync, inflateSync, inflateRawSync, gzipSync, gunzipSync, brotliCompressSync, brotliDecompressSync, zstdCompressSync, zstdDecompressSync }
