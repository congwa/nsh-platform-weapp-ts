// `crypto`：摘要、HMAC、随机数。

import { unavailable } from '../services/config.ts'
import { fillRandom, getRandomValues } from '../realm/random.ts'
import { Buffer, outOfRange, toBytes } from './buffer.ts'

const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n))
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))

/** 补位：0x80、零、消息长度。 */
function pad(data: Uint8Array, block: number, little: boolean) {
  const tail = block === 128 ? 16 : 8
  const out = new Uint8Array(Math.ceil((data.length + 1 + tail) / block) * block)
  out.set(data)
  out[data.length] = 0x80
  const view = new DataView(out.buffer)
  const [low, high] = [(data.length << 3) >>> 0, Math.floor(data.length / 0x20000000)]
  view.setUint32(out.length - (little ? 8 : 4), low, little)
  view.setUint32(out.length - (little ? 4 : 8), high, little)
  return view
}
const words = (list: ArrayLike<number>, little = false) => {
  const out = new Uint8Array(list.length * 4)
  const view = new DataView(out.buffer)
  for (let i = 0; i < list.length; i++) view.setUint32(i * 4, list[i] >>> 0, little)
  return out
}

const S = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]]
export function md5(data: Uint8Array) {
  const view = pad(data, 64, true)
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]
  for (let at = 0; at < view.byteLength; at += 64) {
    let [a, b, c, d] = [a0, b0, c0, d0]
    for (let i = 0; i < 64; i++) {
      const r = i >> 4
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d)
      const g = r === 0 ? i : r === 1 ? (5 * i + 1) % 16 : r === 2 ? (3 * i + 5) % 16 : (7 * i) % 16
      const k = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000)
      const next = (b + rotl((a + f + k + view.getUint32(at + g * 4, true)) | 0, S[r][i % 4])) | 0
      ;[a, d, c, b] = [d, c, b, next]
    }
    a0 = (a0 + a) | 0
    b0 = (b0 + b) | 0
    c0 = (c0 + c) | 0
    d0 = (d0 + d) | 0
  }
  return words([a0, b0, c0, d0], true)
}
export function sha1(data: Uint8Array) {
  const view = pad(data, 64, false)
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]
  const w = new Int32Array(80)
  for (let at = 0; at < view.byteLength; at += 64) {
    for (let i = 0; i < 80; i++) w[i] = i < 16 ? view.getInt32(at + i * 4) : rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)
    let [a, b, c, d, e] = h
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6]
      const t = (rotl(a, 5) + f + e + k + w[i]) | 0
      ;[e, d, c, b, a] = [d, c, rotl(b, 30), a, t]
    }
    ;[a, b, c, d, e].forEach((v, i) => (h[i] = (h[i] + v) | 0))
  }
  return words(h)
}

/** 素数的平方根和立方根的小数部分：SHA-2 的常数。 */
const primes: bigint[] = []
for (let n = 2; primes.length < 80; n++) if (!primes.some((p) => n % Number(p) === 0)) primes.push(BigInt(n))
function root(n: bigint, degree: bigint, bits: bigint) {
  // floor(n^(1/degree) * 2^bits) 的低 `bits` 位。
  const target = n << (bits * degree)
  let [low, high] = [BigInt(0), BigInt(1) << (bits + BigInt(6))]
  while (low < high) {
    const mid = (low + high + BigInt(1)) >> BigInt(1)
    if (mid ** degree <= target) low = mid
    else high = mid - BigInt(1)
  }
  return low & ((BigInt(1) << bits) - BigInt(1))
}
let K64: Uint32Array | null = null
/** 80 个 64 位常数，高低 32 位交错；SHA-256 用前 64 个的高位。 */
const constantsOf = () => {
  if (K64) return K64
  K64 = new Uint32Array(160)
  primes.forEach((p, i) => {
    const k = root(p, BigInt(3), BigInt(64))
    K64[i * 2] = Number(k >> BigInt(32))
    K64[i * 2 + 1] = Number(k & BigInt(0xffffffff))
  })
  return K64
}
const START256 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
export function sha256(data: Uint8Array) {
  const k = constantsOf()
  const view = pad(data, 64, false)
  const h = START256.slice()
  const w = new Int32Array(64)
  for (let at = 0; at < view.byteLength; at += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = view.getInt32(at + i * 4)
      else {
        const [x, y] = [w[i - 15], w[i - 2]]
        w[i] = (w[i - 16] + (rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3)) + w[i - 7] + (rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10))) | 0
      }
    }
    let [a, b, c, d, e, f, g, z] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (z + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + k[i * 2] + w[i]) | 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      z = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    ;[a, b, c, d, e, f, g, z].forEach((v, i) => (h[i] = (h[i] + v) | 0))
  }
  return words(h)
}
function sha512Of(data: Uint8Array, first: bigint[], length: number) {
  const M = (BigInt(1) << BigInt(64)) - BigInt(1)
  const k = constantsOf()
  const view = pad(data, 128, false)
  const h = first.slice()
  const w: bigint[] = new Array(80)
  const n = [1, 6, 7, 8, 14, 18, 19, 28, 32, 34, 39, 41, 61].reduce((o, x) => ((o[x] = BigInt(x)), o), {} as Record<number, bigint>)
  const r = (x: bigint, by: number) => ((x >> n[by]) | (x << (BigInt(64) - n[by]))) & M
  for (let at = 0; at < view.byteLength; at += 128) {
    for (let i = 0; i < 80; i++) {
      if (i < 16) w[i] = (BigInt(view.getUint32(at + i * 8)) << n[32]) | BigInt(view.getUint32(at + i * 8 + 4))
      else {
        const [x, y] = [w[i - 15], w[i - 2]]
        w[i] = (w[i - 16] + (r(x, 1) ^ r(x, 8) ^ (x >> n[7])) + w[i - 7] + (r(y, 19) ^ r(y, 61) ^ (y >> n[6]))) & M
      }
    }
    let [a, b, c, d, e, f, g, z] = h
    for (let i = 0; i < 80; i++) {
      const c64 = (BigInt(k[i * 2]) << n[32]) | BigInt(k[i * 2 + 1])
      const t1 = (z + (r(e, 14) ^ r(e, 18) ^ r(e, 41)) + ((e & f) ^ (~e & M & g)) + c64 + w[i]) & M
      const t2 = ((r(a, 28) ^ r(a, 34) ^ r(a, 39)) + ((a & b) ^ (a & c) ^ (b & c))) & M
      z = g; g = f; f = e; e = (d + t1) & M; d = c; c = b; b = a; a = (t1 + t2) & M
    }
    ;[a, b, c, d, e, f, g, z].forEach((v, i) => (h[i] = (h[i] + v) & M))
  }
  return words(h.flatMap((v) => [Number(v >> BigInt(32)), Number(v & BigInt(0xffffffff))])).slice(0, length)
}
export const sha512 = (data: Uint8Array) => sha512Of(data, primes.slice(0, 8).map((p) => root(p, BigInt(2), BigInt(64))), 64)
export const sha384 = (data: Uint8Array) => sha512Of(data, primes.slice(8, 16).map((p) => root(p, BigInt(2), BigInt(64))), 48)

const HASHES: Record<string, [(data: Uint8Array) => Uint8Array, number]> = { md5: [md5, 64], sha1: [sha1, 64], sha256: [sha256, 64], sha384: [sha384, 128], sha512: [sha512, 128] }
const hashOf = (name: string) => {
  const found = HASHES[String(name).toLowerCase().replace(/-/g, '')]
  if (!found) throw new Error(`Digest method not supported: ${name}`)
  return found
}
class Hasher {
  private parts: Uint8Array[] = []
  private finish: (data: Uint8Array) => Uint8Array
  constructor(finish: (data: Uint8Array) => Uint8Array) {
    this.finish = finish
  }
  update(data: any, encoding?: string) {
    this.parts.push(toBytes(data, encoding).slice())
    return this
  }
  digest(encoding?: string): any {
    const out = Buffer.wrap(this.finish(Buffer.concat(this.parts)))
    return encoding ? out.toString(encoding) : out
  }
}
export const createHash = (name: string) => new Hasher(hashOf(name)[0])
export function createHmac(name: string, key: any) {
  const [hash, block] = hashOf(name)
  let k = toBytes(key)
  if (k.length > block) k = hash(k)
  const padded = (byte: number) => Uint8Array.from({ length: block }, (_, i) => (k[i] || 0) ^ byte)
  return new Hasher((data) => hash(Buffer.concat([padded(0x5c), hash(Buffer.concat([padded(0x36), data]))])))
}
const typed = (name: string) => class extends Hasher {
  constructor(key?: any) {
    if (key === undefined) super(hashOf(name)[0])
    else {
      const mac = createHmac(name, key)
      super((data) => mac.update(data).digest())
    }
  }
}
export const Md5 = typed('md5')
export const Sha1 = typed('sha1')
export const Sha256 = typed('sha256')
export const Sha384 = typed('sha384')
export const Sha512 = typed('sha512')

const crcOf = (poly: number) => {
  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ poly : n >>> 1
    return n >>> 0
  })
  return (data: Uint8Array) => {
    let c = 0xffffffff
    for (const byte of data) c = table[(c ^ byte) & 255] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
}
export const crc32 = crcOf(0xedb88320)
const crcClass = (run: (data: Uint8Array) => number) => class {
  private parts: Uint8Array[] = []
  update(data: any) {
    this.parts.push(toBytes(data).slice())
    return this
  }
  digest() { return run(Buffer.concat(this.parts)) }
}
export const Crc32 = crcClass(crc32)
export const Crc32c = crcClass(crcOf(0x82f63b78))

export { getRandomValues }
export function randomUUID() {
  const b = getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 15) | 64
  b[8] = (b[8] & 63) | 128
  return Array.from(b as Uint8Array, (x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('')
}
/** `offset` 和 `size` 都是字节数，不能超出 `target`：它可能只是一大块里的一段。 */
export function randomFillSync(target: any, offset = 0, size?: number) {
  const total = target.byteLength ?? 0
  const length = size ?? total - offset
  if (offset < 0 || length < 0 || offset + length > total) throw outOfRange('The value of "offset" or "size" is out of range')
  if (length) fillRandom(new Uint8Array(target.buffer || target, (target.byteOffset || 0) + offset, length))
  return target
}
/** 只给一个数时是 `size`；出错交给回调。 */
export function randomFill(target: any, ...rest: any[]) {
  const done = rest.pop()
  if (typeof done !== 'function') throw new Error('Callback required')
  const [size, offset] = rest.reverse()
  Promise.resolve().then(() => {
    try {
      randomFillSync(target, offset, size)
    } catch (error) {
      done(error)
      return
    }
    done(null, target)
  })
}
export function randomBytes(size: number, done?: (error: any, bytes: Buffer) => void): any {
  const out = randomFillSync(new Buffer(size))
  if (!done) return out
  Promise.resolve().then(() => done(null, out))
}
export function randomInt(min: number, max?: any, done?: any): any {
  if (max === undefined || typeof max === 'function') [min, max, done] = [0, min, max]
  ;[min, max] = [Math.trunc(min) || 0, Math.trunc(max) || 0]
  const range = max - min
  if (!(range > 0)) throw outOfRange(`crypto.randomInt: "max" must be greater than "min" (${min}), received ${max}`)
  if (range > Number.MAX_SAFE_INTEGER) throw outOfRange(`crypto.randomInt：范围要小于 2^53，现在是 ${range}`)
  // 取 53 位，去掉余数造成的偏差。
  const limit = 2 ** 53 - (2 ** 53 % range)
  const words = new Uint32Array(2)
  let drawn: number
  do {
    getRandomValues(words)
    drawn = (words[0] >>> 11) * 2 ** 32 + words[1]
  } while (drawn >= limit)
  const n = min + (drawn % range)
  if (!done) return n
  Promise.resolve().then(() => done(null, n))
}
export const timingSafeEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.reduce((d, v, i) => d | (v ^ b[i]), 0) === 0
export const webcrypto = { getRandomValues, randomUUID, get subtle(): any { throw unavailable('SubtleCrypto') } }
export const crypto = { createHash, createHmac, randomBytes, randomFill, randomFillSync, randomInt, randomUUID, getRandomValues, webcrypto, get subtle(): any { return webcrypto.subtle } }
export default { ...{ createHash, createHmac, randomBytes, randomFill, randomFillSync, randomInt, randomUUID, getRandomValues, webcrypto, crypto, Crc32, Crc32c, Md5, Sha1, Sha256, Sha384, Sha512 } }
