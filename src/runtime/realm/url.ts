// WHATWG URL 的常用部分：小程序逻辑层没有 URL。
// 支持 http(s)、ws(s)、file 和自定义 scheme。
import { blobs } from '../services/blobs.ts'
import { percentDecode, utf8Encode, utf8Decode } from './encoding.ts'

const PORTS = { 'http:': '80', 'https:': '443', 'ws:': '80', 'wss:': '443', 'ftp:': '21', 'file:': '' }
const special = (protocol) => Object.prototype.hasOwnProperty.call(PORTS, protocol)

/** 按 `keep` 之外的字符做百分号编码；已有的 `%xx` 保留。 */
function escape(text, unsafe) {
  let out = ''
  for (const ch of text) {
    const code = ch.codePointAt(0)
    if (code > 0x20 && code < 0x7f && !unsafe.includes(ch)) out += ch
    else for (const b of utf8Encode(ch)) out += '%' + (b < 16 ? '0' : '') + b.toString(16).toUpperCase()
  }
  return out
}

const unescape = (text) => (text.includes('%') ? utf8Decode(percentDecode(text)) : text)

const formEncode = (text) => escape(String(text), '!"#$%&\'()+,/:;<=>?@[\\]^`{|}~').replace(/%20/g, '+')
const formDecode = (text) => unescape(text.replace(/\+/g, ' '))

/** `a=1&b=2` → 键和值。 */
const parseQuery = (text): [string, string][] =>
  text.split('&').filter(Boolean).map((part) => {
    const at = part.indexOf('=')
    return at < 0 ? [formDecode(part), ''] : [formDecode(part.slice(0, at)), formDecode(part.slice(at + 1))]
  })

class URLSearchParams {
  [key: string]: any
  constructor(init: any = '') {
    this._list = []
    this._changed = null
    if (typeof init === 'string') this._parse(init)
    else if (init && typeof init[Symbol.iterator] === 'function') for (const [k, v] of init) this._list.push([String(k), String(v)])
    else if (init) for (const k of Object.keys(init)) this._list.push([k, String(init[k])])
  }
  _parse(text) {
    this._list = parseQuery(text.replace(/^\?/, ''))
  }
  _update() {
    if (this._changed) this._changed(this.toString())
  }
  get size() {
    return this._list.length
  }
  append(k, v) {
    this._list.push([String(k), String(v)])
    this._update()
  }
  delete(k, v) {
    this._list = this._list.filter((e) => e[0] !== String(k) || (v !== undefined && e[1] !== String(v)))
    this._update()
  }
  get(k) {
    const e = this._list.find((x) => x[0] === String(k))
    return e ? e[1] : null
  }
  getAll(k) {
    return this._list.filter((e) => e[0] === String(k)).map((e) => e[1])
  }
  has(k, v) {
    return this._list.some((e) => e[0] === String(k) && (v === undefined || e[1] === String(v)))
  }
  set(k, v) {
    const at = this._list.findIndex((e) => e[0] === String(k))
    if (at < 0) this._list.push([String(k), String(v)])
    else {
      this._list[at][1] = String(v)
      this._list = this._list.filter((e, i) => i <= at || e[0] !== String(k))
    }
    this._update()
  }
  sort() {
    this._list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    this._update()
  }
  forEach(f, self) {
    for (const [k, v] of [...this._list]) f.call(self, v, k, this)
  }
  *entries() {
    for (const e of this._list) yield [e[0], e[1]]
  }
  *keys() {
    for (const e of this._list) yield e[0]
  }
  *values() {
    for (const e of this._list) yield e[1]
  }
  [Symbol.iterator]() {
    return this.entries()
  }
  toString() {
    return this._list.map(([k, v]) => `${formEncode(k)}=${formEncode(v)}`).join('&')
  }
}

/** 去掉 `.`，解析 `..`。 */
function normalizePath(path) {
  const out = []
  const parts = path.split('/')
  parts.forEach((part, i) => {
    const plain = part.replace(/%2e/gi, '.')
    const last = i === parts.length - 1
    if (plain === '..') {
      if (out.length > 1) out.pop()
      if (last) out.push('')
    } else if (plain === '.') {
      if (last) out.push('')
    } else out.push(part)
  })
  return out.join('/')
}

const PATH_UNSAFE = '"#<>?^`{}'
const invalid = (input) => Object.assign(new TypeError(`Invalid URL: ${input}`), { code: 'ERR_INVALID_URL', input: String(input) })

/** Punycode（RFC 3492）：域名的一段里有非 ASCII 字符时的写法。 */
function punycode(label) {
  const points = Array.from(label as string, (c) => c.codePointAt(0))
  const plain = points.filter((p) => p < 0x80)
  if (plain.length === points.length) return label
  let out = plain.length ? `${String.fromCharCode(...plain)}-` : ''
  const digit = (d) => String.fromCharCode(d < 26 ? d + 97 : d + 22)
  let [n, delta, bias, done] = [128, 0, 72, plain.length]
  while (done < points.length) {
    const next = Math.min(...points.filter((p) => p >= n))
    delta += (next - n) * (done + 1)
    n = next
    for (const p of points) {
      if (p < n) delta++
      if (p !== n) continue
      let q = delta
      for (let k = 36; ; k += 36) {
        const t = Math.min(26, Math.max(1, k - bias))
        if (q < t) break
        out += digit(t + ((q - t) % (36 - t)))
        q = Math.floor((q - t) / (36 - t))
      }
      out += digit(q)
      delta = Math.floor(delta / (done === plain.length ? 700 : 2))
      delta += Math.floor(delta / ++done)
      let k = 0
      for (; delta > 455; k += 36) delta = Math.floor(delta / 35)
      bias = k + Math.floor((36 * delta) / (delta + 38))
      delta = 0
    }
    delta++
    n++
  }
  return `xn--${out}`
}
/** `http://1.1/` 这类主机是 IPv4 地址的简写。 */
function ipv4(host) {
  const parts = host.replace(/\.$/, '').split('.')
  if (!/^(\d+|0x[\da-f]*)$/.test(parts[parts.length - 1])) return host
  const numbers = parts.map((p) => (/^0x[\da-f]*$/.test(p) ? parseInt(p.slice(2) || '0', 16) : /^0[0-7]*$/.test(p) ? parseInt(p, 8) : /^[1-9]\d*$/.test(p) ? Number(p) : NaN))
  const last = numbers.pop()
  if (numbers.length > 3 || !(last < 256 ** (4 - numbers.length)) || numbers.some((n) => !(n < 256))) return null
  const value = numbers.reduce((sum, n, i) => sum + n * 256 ** (3 - i), last)
  return [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.')
}
/** http(s) 这类地址的主机：小写、Punycode、IPv4。不合法时返回 null。 */
function hostOf(text: string): string | null {
  const plain = unescape(text).normalize('NFKC').toLowerCase().replace(/[\u3002\u00ad]/g, (c) => (c === '\u3002' ? '.' : ''))
  const host = plain.startsWith('[') ? plain : plain.split('.').map(punycode).join('.')
  return !host || /[\0-\x20"#%/<>?@\\^`{|}\x7f]/.test(host) || (!plain.startsWith('[') && /[:[\]]/.test(host)) ? null : ipv4(host)
}

const USER_UNSAFE = '/:;=@[\\]^|"#<>?`{}'
function parseHost(text: any, protocol: any, input: any) {
  // 用户名和密码在最后一个 `@` 前面：密码里可以有 `@`。
  const split = text.lastIndexOf('@')
  const auth = text.slice(0, Math.max(0, split))
  const m = /^(\[[0-9a-fA-F:.]+\]|[^:]*)(?::(\d*))?$/.exec(text.slice(split + 1))
  if (!m) throw invalid(input)
  const [, host, port = ''] = m
  let hostname = host
  if (special(protocol)) hostname = host === '' && protocol === 'file:' ? '' : hostOf(host)
  else hostname = /[\0\t\n\r #/<>?@\\^|]/.test(host) ? null : escape(host, '')
  if (hostname === null || (port !== '' && Number(port) > 65535)) throw invalid(input)
  if (protocol === 'file:' && hostname === 'localhost') hostname = ''
  const at = auth.indexOf(':')
  const number = port === '' ? '' : String(Number(port))
  return {
    username: escape(at < 0 ? auth : auth.slice(0, at), USER_UNSAFE),
    password: at < 0 ? '' : escape(auth.slice(at + 1), USER_UNSAFE),
    hostname,
    port: number === PORTS[protocol] ? '' : number,
    given: port !== '',
  }
}

function parse(input: any, base?: any): any {
  let text = String(input).replace(/^[\0-\x20]+|[\0-\x20]+$/g, '').replace(/[\t\n\r]/g, '')
  const scheme = /^([a-zA-Z][a-zA-Z\d+.-]*:)/.exec(text)
  let hash = ''
  let search = ''
  let at = text.indexOf('#')
  if (at >= 0) {
    hash = escape(text.slice(at), ' "<>`')
    text = text.slice(0, at)
  }
  at = text.indexOf('?')
  if (at >= 0) {
    search = escape(text.slice(at), ' "\'<>')
    text = text.slice(0, at)
  }
  if (hash === '#') hash = ''
  if (search === '?') search = ''
  if (scheme) {
    const protocol = scheme[1].toLowerCase()
    let rest = text.slice(scheme[1].length)
    if (special(protocol)) {
      rest = rest.replace(/\\/g, '/')
      if (protocol !== 'file:') rest = '//' + rest.replace(/^\/+/, '')
      else if (!rest.startsWith('//')) rest = '//' + rest.replace(/^(?!\/)/, '/')
    }
    if (rest.startsWith('//')) {
      const slash = rest.indexOf('/', 2)
      const authority = slash < 0 ? rest.slice(2) : rest.slice(2, slash)
      const path = slash < 0 ? (special(protocol) ? '/' : '') : rest.slice(slash)
      return { protocol, ...parseHost(authority, protocol, input), slashes: true, pathname: normalizePath(escape(path, PATH_UNSAFE)), search, hash }
    }
    const pathname = rest.startsWith('/') ? normalizePath(escape(rest, PATH_UNSAFE)) : escape(rest, '')
    return { protocol, username: '', password: '', hostname: '', port: '', slashes: false, pathname, search, hash }
  }
  if (base === undefined) throw invalid(input)
  const b = base instanceof URL ? base._parts : parse(base)
  if (!b.slashes && !b.pathname.startsWith('/')) {
    if (text || search || !hash) throw invalid(input)
    return { ...b, hash }
  }
  if (special(b.protocol)) text = text.replace(/\\/g, '/')
  if (text.startsWith('//')) return parse(b.protocol + text + search + hash)
  if (!text) return { ...b, search: search || b.search, hash }
  const path = text.startsWith('/') ? text : b.pathname.replace(/[^/]*$/, '') + text
  return { ...b, pathname: normalizePath(escape(path.startsWith('/') ? path : '/' + path, PATH_UNSAFE)), search, hash }
}

class URL {
  [key: string]: any
  constructor(input: any, base?: any) {
    this._parts = parse(input, base)
    this.searchParams = new URLSearchParams(this._parts.search)
    this.searchParams._changed = (text) => {
      this._parts.search = text ? '?' + text : ''
    }
  }
  static canParse(input: any, base?: any) {
    try {
      parse(input, base)
      return true
    } catch (error) {
      return false
    }
  }
  static parse(input: any, base?: any) {
    return URL.canParse(input, base) ? new URL(input, base) : null
  }
  /** `Blob` 的地址：`fetch`、图片、视频和声音认得，用到 `revokeObjectURL` 为止。 */
  static createObjectURL(blob: any): string {
    return blobs.add(blob)
  }
  static revokeObjectURL(url: string) {
    blobs.revoke(String(url))
  }
  get href() {
    const p = this._parts
    const auth = p.username || p.password ? `${p.username}${p.password ? ':' + p.password : ''}@` : ''
    return `${p.protocol}${p.slashes ? '//' : ''}${auth}${this.host}${p.pathname}${p.search}${p.hash}`
  }
  set href(value) {
    this._parts = parse(value)
    this.searchParams._parse(this._parts.search)
  }
  get origin() {
    const p = this._parts
    return special(p.protocol) && p.protocol !== 'file:' ? `${p.protocol}//${this.host}` : 'null'
  }
  get host() {
    const p = this._parts
    return p.port ? `${p.hostname}:${p.port}` : p.hostname
  }
  /** 写不合法的主机时不变，和浏览器一样。没有写端口时留着原来的。 */
  _setHost(value, whole) {
    const { protocol, port } = this._parts
    const text = String(value).replace(special(protocol) ? /[/?#\\][^]*$/ : /[/?#][^]*$/, '')
    if (text.includes('@')) return
    try {
      const next = parseHost(text, protocol, value)
      Object.assign(this._parts, { hostname: next.hostname, port: whole && next.given ? next.port : port })
    } catch {
      // 不变。
    }
  }
  set host(value) {
    this._setHost(value, true)
  }
  get protocol() {
    return this._parts.protocol
  }
  set protocol(value) {
    const next = String(value).replace(/:?$/, ':').toLowerCase()
    if (special(next) === special(this._parts.protocol)) this._parts.protocol = next
  }
  get username() {
    return this._parts.username
  }
  set username(value) {
    this._parts.username = escape(String(value), USER_UNSAFE)
  }
  get password() {
    return this._parts.password
  }
  set password(value) {
    this._parts.password = escape(String(value), USER_UNSAFE)
  }
  get hostname() {
    return this._parts.hostname
  }
  set hostname(value) {
    if (/^(\[|[^:]*$)/.test(String(value))) this._setHost(value, false)
  }
  get port() {
    return this._parts.port
  }
  set port(value) {
    const port = String(value)
    if (/^\d*$/.test(port)) this._parts.port = port === PORTS[this._parts.protocol] ? '' : port
  }
  get pathname() {
    return this._parts.pathname
  }
  set pathname(value) {
    this._parts.pathname = normalizePath(escape(String(value).replace(/^(?!\/)/, '/'), PATH_UNSAFE))
  }
  get search() {
    return this._parts.search
  }
  set search(value) {
    const text = String(value).replace(/^\?/, '')
    this._parts.search = text ? '?' + escape(text, ' "\'<>#') : ''
    this.searchParams._parse(this._parts.search)
  }
  get hash() {
    return this._parts.hash
  }
  set hash(value) {
    const text = String(value).replace(/^#/, '')
    this._parts.hash = text ? '#' + escape(text, ' "<>`') : ''
  }
  toString() {
    return this.href
  }
  toJSON() {
    return this.href
  }
}

/** 路径在请求里的写法：去掉 `.` 和 `..`，编码特殊字符。 */
const pathOf = (path: string) => normalizePath(escape(path || '/', PATH_UNSAFE))

export { URL, URLSearchParams, hostOf, parseQuery, pathOf }
