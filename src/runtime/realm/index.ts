// 应用代码看到的浏览器全局名字。小程序没有这些，也不能改全局对象：
// 打包时 esbuild 的 `inject` 把用到的名字指到这里，没用到的不打进去。
//
// 每个文件都会先导入这里，所以这里和它导入的文件不能反过来依赖 `core/`、`style/`：
// 那样会成环，响应式系统还没有准备好就被用到（`test/unit/modules.test.ts` 检查）。

import { assets, typeOf } from '../services/assets.ts'
import * as encoding from './encoding.ts'
import * as events from './events.ts'
import * as net from './fetch.ts'
import * as streams from './streams.ts'
import * as url from './url.ts'

export const TextEncoder = encoding.TextEncoder
export const TextDecoder = encoding.TextDecoder
export const atob = encoding.atob
export const btoa = encoding.btoa
export const URL = url.URL
export const URLSearchParams = url.URLSearchParams
export const DOMException = events.DOMException
export const Event = events.Event
export const EventTarget = events.EventTarget
export const AbortController = events.AbortController
export const AbortSignal = events.AbortSignal
export const Blob = net.Blob
export const File = net.File
export const Headers = net.Headers
export const Request = net.Request
export const Response = net.Response
export const ReadableStream = streams.ReadableStream
export const ReadableStreamDefaultReader = streams.ReadableStreamDefaultReader
export const ReadableStreamBYOBReader = streams.ReadableStreamBYOBReader
export const ReadableStreamDefaultController = streams.ReadableStreamDefaultController
export const ReadableByteStreamController = streams.ReadableByteStreamController
export const ReadableStreamBYOBRequest = streams.ReadableStreamBYOBRequest
export const WritableStreamDefaultController = streams.WritableStreamDefaultController
export const TransformStreamDefaultController = streams.TransformStreamDefaultController
export const WritableStream = streams.WritableStream
export const WritableStreamDefaultWriter = streams.WritableStreamDefaultWriter
export const TransformStream = streams.TransformStream
export const TextDecoderStream = streams.TextDecoderStream
export const TextEncoderStream = streams.TextEncoderStream
export const CountQueuingStrategy = streams.CountQueuingStrategy
export const ByteLengthQueuingStrategy = streams.ByteLengthQueuingStrategy
export const fetch = /* @__PURE__ */ net.createFetch(wx, (path: string) => assets.read(path), typeOf)
export const WebSocket = /* @__PURE__ */ net.createWebSocket(wx, events)

const started = /* @__PURE__ */ Date.now()
export const performance = { now: () => Date.now() - started, timeOrigin: started }
export const requestAnimationFrame = (f: (time: number) => void) => setTimeout(() => f(performance.now()), 16)
export const cancelAnimationFrame = (id: any) => clearTimeout(id)
export const queueMicrotask = (f: () => void) => {
  Promise.resolve()
    .then(f)
    .catch((error) =>
      setTimeout(() => {
        throw error
      }, 0),
    )
}

function clone(value: any, seen = new Map()) {
  if (typeof value === 'function' || typeof value === 'symbol') throw new events.DOMException('value could not be cloned', 'DataCloneError')
  if (value === null || typeof value !== 'object') return value
  if (seen.has(value)) return seen.get(value)
  const keep = (copy) => (seen.set(value, copy), copy)
  if (value instanceof Date) return keep(new Date(value.getTime()))
  if (value instanceof RegExp) return keep(new RegExp(value.source, value.flags))
  if (Object.prototype.toString.call(value) === '[object ArrayBuffer]') return keep(value.slice(0))
  if (ArrayBuffer.isView(value)) return keep(new (value.constructor as any)(net.bufferOf(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))))
  if (value instanceof Map) {
    const copy = keep(new Map())
    for (const [k, v] of value) copy.set(clone(k, seen), clone(v, seen))
    return copy
  }
  if (value instanceof Set) {
    const copy = keep(new Set())
    for (const v of value) copy.add(clone(v, seen))
    return copy
  }
  if (value instanceof Error) return keep(Object.assign(new (value.constructor as any)(value.message), { stack: value.stack }))
  const copy = keep(Array.isArray(value) ? new Array(value.length) : {})
  for (const key of Object.keys(value)) {
    const made = clone(value[key], seen)
    // 直接赋值会改掉副本的原型。
    if (key === '__proto__') Object.defineProperty(copy, key, { value: made, writable: true, enumerable: true, configurable: true })
    else copy[key] = made
  }
  return copy
}

export const structuredClone = (value: any) => clone(value)

/** 应用用它们判断浏览器环境：都没有。 */
export const document = undefined
export const navigator = undefined
export const location = undefined
export const localStorage = undefined

export class CustomEvent extends events.Event {
  detail: any
  constructor(type: string, init: any = {}) {
    super(type, init)
    this.detail = init?.detail ?? null
  }
  get [Symbol.toStringTag]() {
    return 'CustomEvent'
  }
}
export { FormData } from './form.ts'
export { crypto } from '../node/crypto.ts'
export { Buffer } from '../node/buffer.ts'
export { default as process } from '../node/process.ts'
