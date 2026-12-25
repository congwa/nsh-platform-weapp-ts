// `buffer`。

import { atob as decode, base64Decode, base64Encode, btoa as encode, bytesOf, utf8Decode, utf8Encode } from '../realm/encoding.ts'

export type Encoding = 'utf8' | 'utf-8' | 'hex' | 'base64' | 'base64url' | 'latin1' | 'binary' | 'ascii' | 'utf16le' | 'ucs2'

function encodeText(text: string, encoding: string = 'utf8'): Uint8Array {
  switch (encoding.toLowerCase()) {
    case 'utf8': case 'utf-8': return utf8Encode(text)
    case 'hex': {
      const out = new Uint8Array(text.length >> 1)
      for (let i = 0; i < out.length; i++) {
        const byte = parseInt(text.slice(i * 2, i * 2 + 2), 16)
        if (Number.isNaN(byte)) return out.slice(0, i)
        out[i] = byte
      }
      return out
    }
    case 'base64': case 'base64url': return base64Decode(text.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, ''))
    case 'latin1': case 'binary': case 'ascii': return Uint8Array.from(text, (c) => c.charCodeAt(0) & 255)
    case 'utf16le': case 'ucs2': case 'utf-16le': {
      const out = new Uint8Array(text.length * 2)
      for (let i = 0; i < text.length; i++) out.set([text.charCodeAt(i) & 255, text.charCodeAt(i) >> 8], i * 2)
      return out
    }
    default: throw new TypeError(`Unknown encoding: ${encoding}`)
  }
}
export function decodeText(bytes: Uint8Array, encoding: string = 'utf8'): string {
  switch (encoding.toLowerCase()) {
    case 'utf8': case 'utf-8': return utf8Decode(bytes)
    case 'hex': return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    case 'base64': return base64Encode(bytes)
    case 'base64url': return base64Encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    case 'latin1': case 'binary': return Array.from(bytes, (b) => String.fromCharCode(b)).join('')
    case 'ascii': return Array.from(bytes, (b) => String.fromCharCode(b & 127)).join('')
    case 'utf16le': case 'ucs2': case 'utf-16le': {
      let out = ''
      for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8))
      return out
    }
    default: throw new TypeError(`Unknown encoding: ${encoding}`)
  }
}

export class Buffer extends Uint8Array {
  static from(value: any, encoding?: any, length?: number): any {
    if (typeof value === 'string') return Buffer.wrap(encodeText(value, encoding))
    if (Object.prototype.toString.call(value) === '[object ArrayBuffer]') return new Buffer(value, encoding, length)
    if (value && value.type === 'Buffer' && Array.isArray(value.data)) return Buffer.wrap(Uint8Array.from(value.data))
    return Buffer.wrap(ArrayBuffer.isView(value) ? bytesOf(value).slice() : Uint8Array.from(value as any))
  }
  static wrap(bytes: Uint8Array): Buffer {
    return new Buffer(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength)
  }
  static alloc(size: number, fill?: any, encoding?: string) {
    const out = new Buffer(size)
    if (fill !== undefined && fill !== 0) out.fill(fill, 0, size, encoding)
    return out
  }
  static allocUnsafe = (size: number) => new Buffer(size)
  static allocUnsafeSlow = (size: number) => new Buffer(size)
  static isBuffer = (value: any): value is Buffer => value instanceof Buffer
  static isEncoding = (name: any) => /^(utf-?8|hex|base64(url)?|latin1|binary|ascii|utf-?16le|ucs2)$/i.test(String(name))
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
  toString(encoding?: string, start = 0, end = this.length) { return decodeText(this.subarray(start, end) as Uint8Array, encoding) }
  toJSON() { return { type: 'Buffer', data: Array.from(this) } }
  equals(other: Uint8Array) { return Buffer.compare(this, other) === 0 }
  compare(other: Uint8Array) { return Buffer.compare(this, other) }
  copy(target: Uint8Array, at = 0, start = 0, end = this.length) {
    const part = this.subarray(start, Math.min(end, start + target.length - at))
    target.set(part, at)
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
    const bytes = typeof value === 'string' ? encodeText(value, encoding) : value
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
