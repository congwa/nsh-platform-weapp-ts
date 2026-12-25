// UTF-8、base64：小程序逻辑层没有 TextEncoder / TextDecoder / atob / btoa。
// utf8 部分参照 nsh-platform-miniprogram（Apache-2.0，见 NOTICE）。
import { DOMException } from './events.ts'

const CHUNK = 0x2000

/** `fatal`：遇到不合法的字节就抛错，否则每一段换成一个 U+FFFD。 */
function utf8Decode(bytes, fatal = false) {
  let out = ''
  let units = []
  const n = bytes.length
  for (let i = 0; i < n; ) {
    const b = bytes[i++]
    let cp = b
    if (b >= 0x80) {
      const size = b >= 0xc2 && b < 0xe0 ? 1 : b >= 0xe0 && b < 0xf0 ? 2 : b >= 0xf0 && b < 0xf5 ? 3 : 0
      // 第二个字节的范围更窄：排除过长的写法、代理区和超出 Unicode 的值。
      let low = b === 0xe0 ? 0xa0 : b === 0xf0 ? 0x90 : 0x80
      let high = b === 0xed ? 0x9f : b === 0xf4 ? 0x8f : 0xbf
      let left = size
      for (cp = b & (0x3f >> size); left && bytes[i] >= low && bytes[i] <= high; left--) {
        cp = (cp << 6) | (bytes[i++] & 0x3f)
        low = 0x80
        high = 0xbf
      }
      if (!size || left) {
        if (fatal) throw new TypeError('The encoded data was not valid for encoding utf-8')
        cp = 0xfffd
      }
    }
    if (cp > 0xffff) {
      cp -= 0x10000
      units.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff))
    } else units.push(cp)
    if (units.length >= CHUNK) {
      out += String.fromCharCode.apply(null, units)
      units = []
    }
  }
  return out + String.fromCharCode.apply(null, units)
}

function utf8Encode(text) {
  const s = String(text)
  const out = new Uint8Array(s.length * 3)
  let n = 0
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i)
    if (cp >= 0xd800 && cp < 0xe000) {
      const low = s.charCodeAt(i + 1)
      if (cp < 0xdc00 && low >= 0xdc00 && low < 0xe000) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (low - 0xdc00)
        i++
      } else cp = 0xfffd
    }
    if (cp < 0x80) out[n++] = cp
    else if (cp < 0x800) {
      out[n++] = 0xc0 | (cp >> 6)
      out[n++] = 0x80 | (cp & 0x3f)
    } else if (cp < 0x10000) {
      out[n++] = 0xe0 | (cp >> 12)
      out[n++] = 0x80 | ((cp >> 6) & 0x3f)
      out[n++] = 0x80 | (cp & 0x3f)
    } else {
      out[n++] = 0xf0 | (cp >> 18)
      out[n++] = 0x80 | ((cp >> 12) & 0x3f)
      out[n++] = 0x80 | ((cp >> 6) & 0x3f)
      out[n++] = 0x80 | (cp & 0x3f)
    }
  }
  return out.slice(0, n)
}

const bytesOf = (input) => {
  if (input === undefined) return new Uint8Array(0)
  if (input instanceof Uint8Array) return input
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  return new Uint8Array(input)
}

class TextEncoder {
  [key: string]: any
  get encoding() {
    return 'utf-8'
  }
  encode(text = '') {
    return utf8Encode(text)
  }
  encodeInto(text, target) {
    let read = 0
    let written = 0
    for (const ch of String(text)) {
      const part = utf8Encode(ch)
      if (written + part.length > target.length) break
      target.set(part, written)
      written += part.length
      read += ch.length
    }
    return { read, written }
  }
}

const LABELS = {
  'utf-8': 'utf8 unicode-1-1-utf-8 unicode11utf8 unicode20utf8 x-unicode20utf8',
  'utf-16le': 'utf-16 ucs-2 iso-10646-ucs-2 unicode csunicode unicodefeff',
  'utf-16be': 'unicodefffe',
  'windows-1252': 'ascii us-ascii ansi_x3.4-1968 latin1 l1 csisolatin1 iso-8859-1 iso8859-1 iso88591 iso_8859-1 iso_8859-1:1987 iso-ir-100 cp819 ibm819 cp1252 x-cp1252',
}
/** windows-1252 的 0x80–0x9f；其余和 Unicode 相同。 */
const HIGH = '\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178'

function utf16Decode(bytes, big, fatal) {
  let out = ''
  const at = (i) => (big ? (bytes[i] << 8) | bytes[i + 1] : bytes[i] | (bytes[i + 1] << 8))
  const even = bytes.length & ~1
  let bad = bytes.length !== even
  for (let i = 0; i < even; i += 2) {
    const unit = at(i)
    if ((unit & 0xf800) !== 0xd800) out += String.fromCharCode(unit)
    else if (unit < 0xdc00 && i + 2 < even && (at(i + 2) & 0xfc00) === 0xdc00) out += String.fromCharCode(unit, at((i += 2)))
    else {
      bad = true
      out += '\ufffd'
    }
  }
  if (bad && fatal) throw new TypeError(`The encoded data was not valid for encoding utf-16${big ? 'be' : 'le'}`)
  return bytes.length === even ? out : out + '\ufffd'
}

/** 末尾不完整的字符有几个字节。 */
function pendingBytes(bytes, encoding) {
  const n = bytes.length
  if (encoding === 'windows-1252') return 0
  if (encoding !== 'utf-8') {
    const odd = n & 1
    const high = bytes[n - odd - (encoding === 'utf-16be' ? 2 : 1)]
    return (high & 0xfc) === 0xd8 ? odd + 2 : odd
  }
  for (let back = 1; back <= Math.min(3, n); back++) {
    const b = bytes[n - back]
    if ((b & 0xc0) === 0x80) continue
    const size = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : b >= 0xc0 ? 2 : 1
    return size > back ? back : 0
  }
  return 0
}

class TextDecoder {
  [key: string]: any
  constructor(label = 'utf-8', options: any = {}) {
    const name = String(label).trim().toLowerCase()
    this.encoding = Object.keys(LABELS).find((key) => key === name || LABELS[key].split(' ').includes(name))
    if (!this.encoding) throw new RangeError(`TextDecoder: 支持 utf-8、utf-16le、utf-16be 和 windows-1252，不支持 ${label}`)
    this.fatal = !!options?.fatal
    this.ignoreBOM = !!options?.ignoreBOM
    this._rest = null
    this._started = false
  }
  decode(input, options: any = {}) {
    let bytes = bytesOf(input)
    if (this._rest) {
      const joined = new Uint8Array(this._rest.length + bytes.length)
      joined.set(this._rest)
      joined.set(bytes, this._rest.length)
      bytes = joined
      this._rest = null
    }
    if (options?.stream) {
      const keep = pendingBytes(bytes, this.encoding)
      if (keep) {
        this._rest = bytes.slice(bytes.length - keep)
        bytes = bytes.subarray(0, bytes.length - keep)
      }
    }
    let text =
      this.encoding === 'utf-8' ? utf8Decode(bytes, this.fatal)
      : this.encoding === 'windows-1252' ? Array.from(bytes, (b) => (b >= 0x80 && b < 0xa0 ? HIGH[b - 0x80] : String.fromCharCode(b))).join('')
      : utf16Decode(bytes, this.encoding === 'utf-16be', this.fatal)
    if (!this._started && !this.ignoreBOM && this.encoding !== 'windows-1252' && text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    this._started = !!options?.stream && (this._started || bytes.length > 0)
    return text
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_VALUES = new Map([...B64].map((c, i) => [c, i]))

function base64Encode(bytes) {
  let out = ''
  let part = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0)
    part += B64[n >> 18] + B64[(n >> 12) & 63]
    part += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '='
    part += i + 2 < bytes.length ? B64[n & 63] : '='
    if (part.length >= CHUNK) {
      out += part
      part = ''
    }
  }
  return out + part
}

function base64Decode(text) {
  const s = String(text).replace(/[\t\n\f\r ]+/g, '').replace(/={1,2}$/, '')
  if (s.length % 4 === 1) throw new DOMException('the string is not correctly encoded', 'InvalidCharacterError')
  const out = new Uint8Array(Math.floor((s.length * 3) / 4))
  let n = 0
  let bits = 0
  let count = 0
  for (const c of s) {
    const v = B64_VALUES.get(c)
    if (v === undefined) throw new DOMException('the string is not correctly encoded', 'InvalidCharacterError')
    bits = (bits << 6) | v
    count += 6
    if (count >= 8) {
      count -= 8
      out[n++] = (bits >> count) & 0xff
    }
  }
  return out
}

/** `%xx` → 字节，其余按 UTF-8。 */
function percentDecode(text): Uint8Array {
  const raw = utf8Encode(text)
  if (!raw.includes(0x25)) return raw
  let n = 0
  for (let i = 0; i < raw.length; i++) {
    const hex = raw[i] === 0x25 ? String.fromCharCode(raw[i + 1] || 0, raw[i + 2] || 0) : ''
    const code = /^[0-9a-f]{2}$/i.test(hex)
    raw[n++] = code ? parseInt(hex, 16) : raw[i]
    if (code) i += 2
  }
  return raw.slice(0, n)
}

/** `data:` 地址的类型和内容。 */
function readDataUrl(url: string): { type: string; bytes: Uint8Array } {
  const comma = url.indexOf(',')
  if (comma < 0) throw new TypeError('data: 地址里没有逗号')
  const meta = url.slice(5, comma).trim()
  const bytes = percentDecode(url.slice(comma + 1))
  const type = meta.replace(/;\s*base64$/i, '')
  return { type: type.startsWith(';') ? `text/plain${type}` : type || 'text/plain;charset=US-ASCII', bytes: type === meta ? bytes : base64Decode(utf8Decode(bytes)) }
}

const btoa = (text) => {
  const s = String(text)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c > 255) throw new DOMException('the string contains characters outside of the Latin1 range', 'InvalidCharacterError')
    bytes[i] = c
  }
  return base64Encode(bytes)
}

const atob = (text) => {
  const bytes = base64Decode(text)
  let out = ''
  for (let i = 0; i < bytes.length; i += CHUNK) out += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))
  return out
}

export { percentDecode, readDataUrl, TextEncoder, TextDecoder, utf8Decode, utf8Encode, base64Encode, base64Decode, atob, btoa, bytesOf }
