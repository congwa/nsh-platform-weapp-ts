// `buffer`。

import { atob as decode, base64Decode, base64Encode, btoa as encode, bytesOf, utf8Decode, utf8Encode } from '../realm/encoding.ts'

export type Encoding = 'utf8' | 'utf-8' | 'hex' | 'base64' | 'base64url' | 'latin1' | 'binary' | 'ascii' | 'utf16le' | 'ucs2'

const words = (text: string) => text.split(' ')
/** 官方认的写法，都换成下面 `switch` 里的名字。 */
const NAMES = new Map(([
  ['utf8', words('utf8 utf-8 unicode-1-1-utf8')], ['hex', ['hex']], ['base64', ['base64']], ['base64url', ['base64url']],
  ['latin1', words('latin1 binary cp819 csisolatin1 ibm819 iso-8859-1 iso-ir-100 iso8859-1 iso88591 iso_8859-1 iso_8859-1:1987 l1')],
  ['ascii', words('ascii us-ascii ansi_x3.4-1968')], ['windows-1252', words('windows-1252 cp1252 x-cp1252')],
  ['utf16le', words('utf16le utf-16le utf16 utf-16 ucs2 ucs-2')], ['utf16be', words('utf16be utf-16be')],
] as [string, string[]][]).flatMap(([name, list]) => list.map((x): [string, string] => [x, name])))
const named = (encoding: any): string => {
  const name = NAMES.get(String(encoding).trim().toLowerCase())
  if (!name) throw new TypeError(`Unknown encoding: ${encoding}`)
  return name
}
/** Windows-1252 里 0x80–0x9f 对应的字；没有对应的五个照原样。 */
const CP1252 = Array.from('€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ')
/** 参数超出范围：和 Node 同一个 `code`。 */
export const outOfRange = (message: string) => Object.assign(new RangeError(message), { code: 'ERR_OUT_OF_RANGE' })
/** 官方一次最多分配 1 GB。 */
const allocate = (size: number) => {
  if (size > 2 ** 30) throw outOfRange(`Buffer：${size} 字节超过 1 GB`)
  return new Buffer(size)
}
const units = (text: string, byte: (unit: number, i: number) => number) => {
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) out[i] = byte(text.charCodeAt(i), i)
  return out
}

function encodeText(text: string, encoding: string = 'utf8'): Uint8Array {
  const name = named(encoding)
  switch (name) {
    case 'utf8': return utf8Encode(text)
    case 'hex': {
      const out = new Uint8Array(text.length >> 1)
      for (let i = 0; i < out.length; i++) {
        const byte = parseInt(text.slice(i * 2, i * 2 + 2), 16)
        if (Number.isNaN(byte)) return out.slice(0, i)
        out[i] = byte
      }
      return out
    }
    case 'base64': case 'base64url': {
      const clean = text.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')
      // 末尾多出的一个字凑不成一个字节，和 Node 一样不要。
      return base64Decode(clean.length % 4 === 1 ? clean.slice(0, -1) : clean)
    }
    // 一个 UTF-16 单元一个字节。
    case 'latin1': case 'ascii': return units(text, (unit) => unit & 255)
    case 'windows-1252': return units(text, (unit, i) => (CP1252.includes(text[i]) ? 128 + CP1252.indexOf(text[i]) : unit & 255))
    default: {
      const out = new Uint8Array(text.length * 2)
      const view = new DataView(out.buffer)
      for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), name === 'utf16le')
      return out
    }
  }
}
export function decodeText(bytes: Uint8Array, encoding: string = 'utf8'): string {
  const name = named(encoding)
  switch (name) {
    case 'utf8': return utf8Decode(bytes)
    case 'hex': return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    case 'base64': return base64Encode(bytes)
    case 'base64url': return base64Encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    case 'windows-1252': return Array.from(bytes, (b) => CP1252[b - 128] ?? String.fromCharCode(b)).join('')
    case 'latin1': return Array.from(bytes, (b) => String.fromCharCode(b)).join('')
    case 'ascii': return Array.from(bytes, (b) => String.fromCharCode(b & 127)).join('')
    default: {
      const high = name === 'utf16le' ? 1 : 0
      let out = ''
      for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes[i + 1 - high] | (bytes[i + high] << 8))
      return out
    }
  }
}

export class Buffer extends Uint8Array {
  static from(value: any, encoding?: any, length?: number): any {
    if (typeof value === 'string') return Buffer.wrap(encodeText(value, encoding))
    if (Object.prototype.toString.call(value) === '[object ArrayBuffer]') {
      // 长度超出末尾时到末尾为止。
      const at = Math.trunc(Number(encoding)) || 0
      return new Buffer(value, at, length === undefined ? undefined : Math.max(0, Math.min(Math.trunc(Number(length)) || 0, value.byteLength - at)))
    }
    if (value && value.type === 'Buffer' && Array.isArray(value.data)) return Buffer.wrap(Uint8Array.from(value.data))
    return Buffer.wrap(ArrayBuffer.isView(value) ? bytesOf(value).slice() : Uint8Array.from(value as any))
  }
  static wrap(bytes: Uint8Array): Buffer {
    return new Buffer(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength)
  }
  static alloc(size: number, fill?: any, encoding?: string) {
    const out = allocate(size)
    if (fill !== undefined && fill !== 0) out.fill(fill, 0, size, encoding)
    return out
  }
  static allocUnsafe = (size: number) => allocate(size)
  static allocUnsafeSlow = (size: number) => allocate(size)
  static isBuffer = (value: any): value is Buffer => value instanceof Buffer
  static isEncoding = (name: any) => NAMES.has(String(name).trim().toLowerCase())
  static byteLength = (value: any, encoding?: string) => (typeof value === 'string' ? encodeText(value, encoding).length : value.byteLength)
  static concat(list: Uint8Array[], total = list.reduce((n, b) => n + b.length, 0)) {
    const out = new Buffer(total)
    let at = 0
    for (const b of list) {
      if (at >= total) break
      out.set(b.subarray(0, total - at), at)
      at += b.length
    }
    return out
  }
  static compare(a: Uint8Array, b: Uint8Array) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1
    return Math.sign(a.length - b.length)
  }
  /** 负的位置当 0，不从末尾数。 */
  toString(encoding?: string, start = 0, end = this.length) { return decodeText(this.subarray(Math.max(0, start), Math.max(0, end)) as Uint8Array, encoding) }
  toJSON() { return { type: 'Buffer', data: Array.from(this) } }
  equals(other: Uint8Array) { return Buffer.compare(this, other) === 0 }
  compare(other: Uint8Array) { return Buffer.compare(this, other) }
  copy(target: ArrayBufferView, at = 0, start = 0, end = this.length) {
    if (start > this.length) throw new RangeError('The value of "sourceStart" is out of range')
    const to = bytesOf(target)
    if (start >= end || at >= to.length) return 0
    const part = this.subarray(start, Math.min(end, start + to.length - at))
    to.set(part, at)
    return part.length
  }
  write(text: string, offset = 0, length?: any, encoding?: string) {
    if (typeof length === 'string') [length, encoding] = [undefined, length]
    const bytes = encodeText(text, encoding).subarray(0, Math.min(length ?? Infinity, this.length - offset))
    this.set(bytes, offset)
    return bytes.length
  }
  fill(value: any, start = 0, end = this.length, encoding?: string): any {
    if (typeof value === 'number') return super.fill(value, start, end)
    const bytes = typeof value === 'string' ? encodeText(value, encoding) : ArrayBuffer.isView(value) || Object.prototype.toString.call(value) === '[object ArrayBuffer]' ? bytesOf(value) : value
    if (!bytes.length) return super.fill(0, start, end)
    for (let i = start; i < end; i++) this[i] = bytes[(i - start) % bytes.length]
    return this
  }
  slice(start?: number, end?: number): any { return this.subarray(start, end) }
  indexOf(value: any, from = 0, encoding?: any): number {
    if (typeof value === 'number') return super.indexOf(value & 255, from)
    const bytes = typeof value === 'string' ? encodeText(value, encoding) : value
    outer: for (let i = Math.max(0, from < 0 ? this.length + from : from); i + bytes.length <= this.length; i++) {
      for (let j = 0; j < bytes.length; j++) if (this[i + j] !== bytes[j]) continue outer
      return i
    }
    return -1
  }
  includes(value: any, from = 0, encoding?: any) { return this.indexOf(value, from, encoding) >= 0 }
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
for (const [name, size, method] of [['UInt8', 1, 'Uint8'], ['Int8', 1, 'Int8'], ['UInt16', 2, 'Uint16'], ['Int16', 2, 'Int16'], ['UInt32', 4, 'Uint32'], ['Int32', 4, 'Int32'], ['Float', 4, 'Float32'], ['Double', 8, 'Float64']] as [string, number, string][]) {
  for (const [end, little] of size === 1 ? ([['', false]] as [string, boolean][]) : ([['LE', true], ['BE', false]] as [string, boolean][])) {
    const proto = Buffer.prototype as any
    proto[`read${name}${end}`] = function (offset = 0) { return (view(this) as any)[`get${method}`](offset, little) }
    proto[`write${name}${end}`] = function (value: number, offset = 0) {
      ;(view(this) as any)[`set${method}`](offset, value, little)
      return offset + size
    }
    if (name.startsWith('UInt')) for (const verb of ['read', 'write']) proto[`${verb}${name.replace('UInt', 'Uint')}${end}`] = proto[`${verb}${name}${end}`]
  }
}
/** `string | bytes` → 字节。 */
export const toBytes = (value: any, encoding?: string): Uint8Array => (typeof value === 'string' ? encodeText(value, encoding) : bytesOf(value))
export const atob = decode
export const btoa = encode
export const constants = { MAX_LENGTH: 2 ** 31 - 1, MAX_STRING_LENGTH: 2 ** 29 - 24 }
export default { Buffer, atob, btoa, constants }
