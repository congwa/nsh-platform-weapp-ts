// Blob、File、Headers、Request、Response、fetch、WebSocket，底层是 wx.request 和 wx.connectSocket。
import { allowsUrl, socketDenied, urlDenied } from '../services/access.ts'
import { blobs } from '../services/blobs.ts'
import { config } from '../services/config.ts'
import { readDataUrl, utf8Encode, utf8Decode, bytesOf } from './encoding.ts'
import { formOf } from './form.ts'
import { ReadableStream } from './streams.ts'

function joinBytes(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** 一整块内容的流。空的内容直接结束。 */
const streamOf = (bytes) => new ReadableStream({
  type: 'bytes',
  start(controller) {
    if (bytes.length) controller.enqueue(bytes)
    controller.close()
  },
})
async function readAll(stream): Promise<Uint8Array> {
  const parts = []
  const reader = stream.getReader()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return joinBytes(parts)
    parts.push(bytesOf(value))
  }
}

const bufferOf = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)

class Blob {
  [key: string]: any
  constructor(parts = [], options: any = {}) {
    this._bytes = joinBytes([...parts].map((p) => (p instanceof Blob ? p._bytes : typeof p === 'object' && p ? bytesOf(p) : utf8Encode(p))))
    this.type = String(options.type || '').toLowerCase()
  }
  get size() {
    return this._bytes.length
  }
  async arrayBuffer() {
    return bufferOf(this._bytes)
  }
  async bytes() {
    return this._bytes.slice()
  }
  async text() {
    return utf8Decode(this._bytes)
  }
  stream() {
    return streamOf(this._bytes)
  }
  slice(start = 0, end = this.size, type = '') {
    return new Blob([this._bytes.slice(start, end)], { type })
  }
}

class File extends Blob {
  [key: string]: any
  constructor(parts, name, options: any = {}) {
    super(parts, options)
    this.name = String(name)
    this.lastModified = options.lastModified === undefined ? Date.now() : options.lastModified
  }
}

class Headers {
  [key: string]: any
  constructor(init) {
    this._map = new Map<string, string[]>()
    if (init && typeof init[Symbol.iterator] === 'function') for (const [k, v] of init) this.append(k, v)
    else if (init) for (const k of Object.keys(init)) this.append(k, init[k])
  }
  static _name(name) {
    const key = String(name).toLowerCase()
    if (!/^[!#$%&'*+\-.^_`|~0-9a-z]+$/.test(key)) throw new TypeError(`Invalid header name: ${name}`)
    return key
  }
  append(name, value) {
    const key = Headers._name(name)
    this._map.set(key, [...(this._map.get(key) || []), String(value).trim()])
  }
  delete(name) {
    this._map.delete(Headers._name(name))
  }
  get(name) {
    return this._map.get(Headers._name(name))?.join(', ') ?? null
  }
  /** Cookie 的值里可以有逗号，不能合成一行。 */
  getSetCookie() {
    return [...(this._map.get('set-cookie') || [])]
  }
  has(name) {
    return this._map.has(Headers._name(name))
  }
  set(name, value) {
    this._map.set(Headers._name(name), [String(value).trim()])
  }
  forEach(f, self) {
    for (const [k, v] of this) f.call(self, v, k, this)
  }
  entries() {
    const out: [string, string][] = []
    for (const key of [...this._map.keys()].sort()) for (const value of key === 'set-cookie' ? this._map.get(key) : [this.get(key)]) out.push([key, value])
    return out[Symbol.iterator]()
  }
  keys() {
    return [...this.entries()].map((e) => e[0])[Symbol.iterator]()
  }
  values() {
    return [...this.entries()].map((e) => e[1])[Symbol.iterator]()
  }
  [Symbol.iterator]() {
    return this.entries()
  }
}

/** 请求体的字节（或流）和默认的 content-type。 */
function bodyOf(body) {
  if (body === undefined || body === null) return [null, null]
  if (typeof body === 'string') return [utf8Encode(body), 'text/plain;charset=UTF-8']
  if (typeof body._multipart === 'function') return body._multipart()
  if (body instanceof Blob) return [body._bytes, body.type || null]
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return [bytesOf(body).slice(), null]
  if (body && typeof body.getAll === 'function' && typeof body.toString === 'function') return [utf8Encode(body.toString()), 'application/x-www-form-urlencoded;charset=UTF-8']
  if (body instanceof ReadableStream) return [body, null]
  return [utf8Encode(String(body)), 'text/plain;charset=UTF-8']
}

const REDIRECTS = [301, 302, 303, 307, 308]

class Body {
  [key: string]: any
  /** `content` 是字节、流，或者没有（null）。 */
  _init(content) {
    this._stream = content instanceof ReadableStream ? content : null
    this._bytes = this._stream ? null : content
    this._used = false
  }
  get _empty() {
    return !this._stream && !this._bytes
  }
  get body() {
    if (this._empty) return null
    if (!this._stream) {
      this._stream = streamOf(this._bytes)
      if (this._used) this._stream._disturbed = true
    }
    return this._stream
  }
  get bodyUsed() {
    return this._used || !!this._stream?._disturbed
  }
  async _take() {
    if (this.bodyUsed || this._stream?.locked) throw new TypeError('Body has already been read')
    if (this._empty) return new Uint8Array(0)
    this._used = true
    return this._stream ? readAll(this._stream) : this._bytes
  }
  /** 给副本用的内容：流分成两份。 */
  _share() {
    if (this.bodyUsed || this._stream?.locked) throw new TypeError('Body has already been read')
    if (!this._stream) return this._bytes
    const [own, copy] = this._stream.tee()
    this._stream = own
    return copy
  }
  async arrayBuffer() {
    return bufferOf(await this._take())
  }
  async bytes() {
    return (await this._take()).slice()
  }
  async blob() {
    return new Blob([await this._take()], { type: this.headers.get('content-type') || '' })
  }
  async formData() {
    return formOf(await this._take(), this.headers.get('content-type') || '')
  }
  async text() {
    const text = utf8Decode(await this._take())
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  }
  async json() {
    return JSON.parse(await this.text())
  }
}

class Request extends Body {
  [key: string]: any
  constructor(input, init?: any) {
    super()
    init = init || {}
    const from = input instanceof Request ? input : null
    this.url = from ? from.url : String(input)
    this.method = String(init.method || (from && from.method) || 'GET').toUpperCase()
    this.headers = new Headers(init.headers || (from && from.headers))
    this.signal = init.signal || (from && from.signal) || null
    this.redirect = init.redirect || (from && from.redirect) || 'follow'
    this.cache = init.cache || (from && from.cache) || 'default'
    const [bytes, type] = init.body !== undefined ? bodyOf(init.body) : [from && !from._empty ? from._share() : null, null]
    if (bytes && (this.method === 'GET' || this.method === 'HEAD')) throw new TypeError('Request with GET/HEAD method cannot have body')
    if (type && !this.headers.has('content-type')) this.headers.set('content-type', type)
    this._init(bytes)
  }
  clone() {
    return new Request(this)
  }
}

class Response extends Body {
  [key: string]: any
  constructor(body = null, init?: any) {
    super()
    init = init || {}
    const [bytes, type] = bodyOf(body)
    this.status = init.status === undefined ? 200 : init.status
    this.statusText = init.statusText || ''
    this.headers = new Headers(init.headers)
    if (type && !this.headers.has('content-type')) this.headers.set('content-type', type)
    this.url = ''
    this.redirected = false
    this.type = 'default'
    this._init(bytes)
  }
  get ok() {
    return this.status >= 200 && this.status < 300
  }
  clone() {
    const copy = new Response(null, this)
    copy.url = this.url
    copy.type = this.type
    copy._init(this._share())
    return copy
  }
  static json(data, init: any = {}) {
    const response = new Response(JSON.stringify(data), init)
    if (!new Headers(init.headers).has('content-type')) response.headers.set('content-type', 'application/json')
    return response
  }
  static error() {
    const response = new Response(null, { status: 0 })
    response.type = 'error'
    return response
  }
  static redirect(url, status = 302) {
    if (!REDIRECTS.includes(status)) throw new RangeError(`Response.redirect: 不是跳转的状态码 ${status}`)
    return new Response(null, { status, headers: { location: String(url) } })
  }
}

/** 收到的响应头：微信给对象，同名的可能是数组；Cookie 另外给一份分好的。 */
function headerList({ header, cookies }) {
  const out = []
  for (const name of Object.keys(header || {})) {
    const own = /^set-cookie$/i.test(name) && cookies && cookies.length ? cookies : [].concat(header[name])
    for (const value of own) out.push([name, String(value)])
  }
  return out
}

/**
 * 发一个请求。`on.head(status, headers)`、`on.data(bytes)`、`on.end()`、`on.fail(message)`；
 * 返回取消函数。基础库支持 `enableChunked` 时数据分块到达。
 */
function httpRequest(wx, { method, url, headers, body, follow = true }, on) {
  const header = {}
  for (const [k, v] of headers) header[k] = v
  if (!Object.keys(header).some((k) => k.toLowerCase() === 'content-type') && body) header['content-type'] = 'application/octet-stream'
  let headSent = false
  let received = 0
  let done = false
  const head = (res) => {
    if (headSent) return
    headSent = true
    on.head(res.statusCode, headerList(res))
  }
  const early = []
  const task = wx.request({
    url,
    method,
    header,
    data: body ? bufferOf(body) : undefined,
    dataType: '其他',
    responseType: 'arraybuffer',
    enableChunked: !!on.stream,
    redirect: follow ? 'follow' : 'manual',
    success(res) {
      if (done) return
      head(res)
      // 收到响应头时可能就取消了。
      if (done) return
      done = true
      for (const bytes of early.splice(0)) on.data(bytes)
      if (received === 0 && res.data) {
        const bytes = typeof res.data === 'string' ? utf8Encode(res.data) : bytesOf(res.data)
        if (bytes.length) on.data(bytes)
      }
      on.end()
    },
    fail(error) {
      if (done) return
      done = true
      on.fail((error && error.errMsg) || 'request:fail')
    },
  })
  if (on.stream && task && task.onChunkReceived) {
    // 状态码随 onHeadersReceived 到；它没有给状态码时，数据留到 success 再交付。
    if (task.onHeadersReceived) {
      task.onHeadersReceived((res) => {
        // 跟着跳转时，中间的响应也可能报上来。
        if (done || !res.statusCode || (follow && REDIRECTS.includes(res.statusCode))) return
        head(res)
        for (const bytes of early.splice(0)) if (!done) on.data(bytes)
      })
    }
    task.onChunkReceived((res) => {
      const bytes = new Uint8Array(res.data)
      if (done || !bytes.length) return
      received += bytes.length
      if (headSent) on.data(bytes)
      else early.push(bytes)
    })
  }
  return () => {
    if (done) return
    done = true
    if (task && task.abort) task.abort()
  }
}

/** 微信的 `wx.request` 支持的方法。 */
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT']
const failed = (message) => new TypeError(`Network request failed: ${message}`)
/** 规定没有内容的响应。 */
const bodyless = (method, status) => method === 'HEAD' || [101, 103, 204, 205, 304].includes(status)

/** 应用代码的 `fetch`。`readAsset(path)` 读 `asset:/` 文件的字节，没有时返回 null。 */
function createFetch(wx, readAsset) {
  return async function fetch(input, init?: any): Promise<any> {
    const request = new Request(input, init)
    const { signal, url, method } = request
    if (signal && signal.aborted) throw signal.reason
    const answer = (content, status, headers) => {
      const response = new Response(null, { status, headers })
      response.url = url
      response.type = 'basic'
      response._init(content)
      return response
    }
    if (url.startsWith('asset:/')) {
      const bytes = readAsset(url.slice(7).replace(/^\/+/, ''))
      if (!bytes) throw failed(`没有文件 ${url}`)
      return answer(bytes, 200, [])
    }
    if (/^data:/i.test(url)) {
      const { type, bytes } = readDataUrl(url)
      return answer(bytes, 200, [['content-type', type]])
    }
    if (/^blob:/i.test(url)) {
      const blob = blobs.get(url)?.blob
      if (!blob) throw failed(`地址已经作废 ${url}`)
      return answer(blob._bytes, 200, [['content-type', blob.type], ['content-length', blob.size]])
    }
    if (!/^https?:/i.test(url)) throw failed(`小程序的 fetch 需要完整的 http(s) 地址，收到 ${url}`)
    if (!allowsUrl(url, method)) throw urlDenied(`Network request failed: fetch ${method}`, url, TypeError)
    if (!METHODS.includes(method)) throw failed(`微信的 wx.request 不能发 ${method} 请求，只支持 ${METHODS.join('、')}`)
    // 微信只能一次发出整个请求体：流先读完。
    const body = request._empty ? null : await request._take()
    if (signal && signal.aborted) throw signal.reason
    return new Promise<any>((resolve, reject) => {
      // 分块要在发出时定下：应用读过 `response.body`，或者这次要的就是事件流。
      const stream = config.streams || /text\/event-stream/i.test(request.headers.get('accept') || '')
      const parts = []
      let status = 0
      let headers = []
      let out = null
      let cancel = () => {}
      const finish = () => signal && signal.removeEventListener('abort', abort)
      const fail = (error) => {
        finish()
        if (out) out.error(error)
        else reject(error)
      }
      const abort = () => {
        cancel()
        fail(signal.reason)
      }
      if (signal) signal.addEventListener('abort', abort, { once: true })
      cancel = httpRequest(
        wx,
        { method, url, headers: [...request.headers], body, follow: request.redirect === 'follow' },
        {
          stream,
          head(s, h) {
            status = s
            headers = h
            if (request.redirect === 'error' && REDIRECTS.includes(status)) {
              cancel()
              fail(failed('the response was a redirect and redirect is "error"'))
            } else if (stream && !bodyless(method, status)) {
              const content = new ReadableStream({
                type: 'bytes',
                start: (controller) => void (out = controller),
                // 应用不想读了，请求也停下。
                cancel() {
                  finish()
                  cancel()
                },
              })
              resolve(answer(content, status, headers))
            }
          },
          data: (bytes) => (out ? out.enqueue(bytes) : parts.push(bytes)),
          end() {
            finish()
            if (out) out.close()
            else resolve(answer(bodyless(method, status) ? null : joinBytes(parts), status, headers))
          },
          fail: (message) => fail(failed(message)),
        },
      )
    })
  }
}

function createWebSocket(wx, { EventTarget, Event }) {
  class WebSocket extends EventTarget {
    constructor(url, protocols = []) {
      super()
      this.url = String(url)
      if (!/^wss?:/i.test(this.url)) throw new SyntaxError(`WebSocket: 地址要以 ws:// 或 wss:// 开头：${url}`)
      this.protocol = ''
      this.extensions = ''
      this.binaryType = 'blob'
      this.bufferedAmount = 0
      this.readyState = 0
      this.onopen = this.onmessage = this.onerror = this.onclose = null
      const emit = (type, fields?: any) => this.dispatchEvent(Object.assign(new Event(type), fields))
      const closed = (code, reason, wasClean) => {
        if (this.readyState === 3) return
        this.readyState = 3
        emit('close', { code, reason, wasClean })
      }
      const refused = socketDenied(this.url)
      if (refused) {
        Promise.resolve().then(() => {
          emit('error', { message: refused.message, error: refused })
          closed(1006, '', false)
        })
        return
      }
      const list = [].concat(protocols)
      const task = (this._task = wx.connectSocket({
        url: this.url,
        protocols: list.length ? list : undefined,
        fail: (error) => {
          emit('error', { message: error && error.errMsg })
          closed(1006, '', false)
        },
      }))
      if (!task) return
      task.onOpen((res) => {
        if (this.readyState !== 0) return
        this.readyState = 1
        const header = (res && res.header) || {}
        const key = Object.keys(header).find((k) => k.toLowerCase() === 'sec-websocket-protocol')
        this.protocol = key ? header[key] : ''
        emit('open')
      })
      task.onMessage(({ data }) => {
        if (this.readyState !== 1) return
        emit('message', { data: typeof data === 'string' || this.binaryType === 'arraybuffer' ? data : new Blob([data]) })
      })
      task.onError((error) => emit('error', { message: error && error.errMsg }))
      task.onClose((res) => closed((res && res.code) || 1005, (res && res.reason) || '', !!res && res.code === 1000))
    }
    send(data) {
      if (this.readyState === 0) throw new DOMStateError('WebSocket 还没有连上')
      if (this.readyState !== 1) return
      const payload = typeof data === 'string' ? data : data instanceof Blob ? bufferOf(data._bytes) : bufferOf(bytesOf(data))
      const size = typeof payload === 'string' ? payload.length : payload.byteLength
      this.bufferedAmount += size
      this._task.send({ data: payload, complete: () => (this.bufferedAmount -= size) })
    }
    close(code = 1000, reason = '') {
      if (this.readyState >= 2) return
      this.readyState = 2
      if (this._task) this._task.close({ code, reason })
    }
  }
  class DOMStateError extends Error {}
  WebSocket.CONNECTING = 0
  WebSocket.OPEN = 1
  WebSocket.CLOSING = 2
  WebSocket.CLOSED = 3
  return WebSocket
}

export { Blob, File, Headers, Request, Response, createFetch, createWebSocket, httpRequest, joinBytes, bufferOf }
