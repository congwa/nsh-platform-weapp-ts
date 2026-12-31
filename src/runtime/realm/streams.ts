// Streams 标准的常用部分：逻辑层没有。
// 读取一侧（`ReadableStream`）跟着 `fetch` 走；`WritableStream`、`TransformStream` 用到才进包。
import { TextDecoder, TextEncoder } from './encoding.ts'
import { AbortController } from './events.ts'

interface Wait<T = any> { promise: Promise<T>; resolve(value?: any): void; reject(error: any): void }
/** 没有人等的失败不算未处理的错误。 */
function wait<T = any>(): Wait<T> {
  const out = {} as Wait<T>
  out.promise = new Promise((resolve, reject) => Object.assign(out, { resolve, reject }))
  out.promise.catch(() => {})
  return out
}
const sizeOf = (strategy: any) => (chunk: any) => {
  const size = Number(strategy?.size ? strategy.size(chunk) : 1)
  if (!(size >= 0 && size < Infinity)) throw new RangeError('strategy.size 要返回不小于 0 的数')
  return size
}
function limitOf(strategy: any, fallback: number) {
  const limit = strategy?.highWaterMark === undefined ? fallback : Number(strategy.highWaterMark)
  if (!(limit >= 0)) throw new RangeError('highWaterMark 要是不小于 0 的数')
  return limit
}

/** 一次还没有等到数据的读取。 */
interface Read extends Wait { into?: Uint8Array; request?: ReadableStreamBYOBRequest }

class Controller {
  _stream: ReadableStream
  constructor(stream: ReadableStream) { this._stream = stream }
  get desiredSize() { return this._stream._desired() }
  enqueue(chunk: any) {
    const stream = this._stream
    if (stream._closing || stream._state !== 'readable') throw new TypeError('流已经关闭，不能再放入')
    if (stream._reads.length) stream._answer(chunk)
    else {
      try {
        stream._queue.push({ chunk, size: stream._size(chunk) })
      } catch (error) {
        stream._fail(error)
        throw error
      }
    }
    stream._pull()
  }
  close() {
    const stream = this._stream
    if (stream._closing || stream._state !== 'readable') throw new TypeError('流已经关闭')
    stream._closing = true
    if (!stream._queue.length) stream._finish()
  }
  error(error?: any) { this._stream._fail(error) }
}
export class ReadableStreamDefaultController extends Controller {}
export class ReadableByteStreamController extends Controller {
  enqueue(chunk: any) {
    if (!ArrayBuffer.isView(chunk) || !chunk.byteLength) throw new TypeError('字节流只能放入不为空的字节')
    super.enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength).slice())
  }
  /** 正在等的那次读取给的缓冲区；设了 `autoAllocateChunkSize` 时，普通的读取也有。 */
  get byobRequest(): ReadableStreamBYOBRequest | null {
    const read = this._stream._reads[0]
    if (!read) return null
    const size = this._stream._source.autoAllocateChunkSize
    if (!read.into && size) read.into = new Uint8Array(size)
    return read.into ? (read.request ||= new ReadableStreamBYOBRequest(this._stream, read.into)) : null
  }
}
export class ReadableStreamBYOBRequest {
  /** 回答过以后是 null。 */
  view: Uint8Array | null
  _stream: ReadableStream
  constructor(stream: ReadableStream, into: Uint8Array) {
    this._stream = stream
    this.view = new Uint8Array(into.buffer, into.byteOffset, into.byteLength)
  }
  respond(written: number) {
    const { view, _stream: stream } = this
    const size = Number(written)
    if (!view) {
      // 关掉以后要用 0 收尾。
      if (size === 0 && stream._state === 'closed') return
      throw new TypeError('这次读取已经回答过了')
    }
    if (!(size > 0 && size <= view.byteLength)) throw size === 0 ? new TypeError('没有写入内容') : new RangeError('写入的字节数超出了缓冲区')
    stream._answer(view.subarray(0, size))
    stream._pull()
  }
  respondWithNewView(view: ArrayBufferView) {
    if (!ArrayBuffer.isView(view)) throw new TypeError('要给一个缓冲区视图')
    if (this.view && (view.byteOffset !== this.view.byteOffset || view.buffer.byteLength !== this.view.buffer.byteLength)) throw new RangeError('要给同一个缓冲区、同一个位置的视图')
    if (this.view && view.buffer !== this.view.buffer) this.view.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))
    this.respond(view.byteLength)
  }
}

export class ReadableStream {
  _state: 'readable' | 'closed' | 'errored' = 'readable'
  _error: any = undefined
  _reader: any = null
  /** 读过或取消过：`Response.bodyUsed`。 */
  _disturbed = false
  _queue: { chunk: any; size: number }[] = []
  _reads: Read[] = []
  _source: any
  _limit: number
  _size: (chunk: any) => number
  _controller: any
  _closing = false
  _started = false
  _pulling = false
  _again = false

  constructor(source: any = {}, strategy: any = {}) {
    const bytes = source?.type === 'bytes'
    if (source?.type !== undefined && !bytes) throw new RangeError(`ReadableStream: 不认识的 type ${source.type}`)
    this._source = source || {}
    this._limit = limitOf(strategy, bytes ? 0 : 1)
    this._size = bytes ? (chunk) => chunk.byteLength : sizeOf(strategy)
    this._controller = bytes ? new ReadableByteStreamController(this) : new ReadableStreamDefaultController(this)
    const begun = this._source.start?.(this._controller)
    Promise.resolve(begun).then(() => {
      this._started = true
      this._pull()
    }, (error) => this._fail(error))
  }
  _desired() {
    return this._state === 'errored' ? null : this._state === 'closed' ? 0 : this._limit - this._queue.reduce((n, q) => n + q.size, 0)
  }
  _pull() {
    if (!this._started || this._closing || this._state !== 'readable' || !(this._reads.length || this._desired() > 0)) return
    if (this._pulling) {
      this._again = true
      return
    }
    this._pulling = true
    new Promise((resolve) => resolve(this._source.pull?.(this._controller))).then(() => {
      this._pulling = false
      if (!this._again) return
      this._again = false
      this._pull()
    }, (error) => this._fail(error))
  }
  /** 把数据交给等得最久的那次读取。 */
  _answer(chunk: any) {
    const read = this._reads.shift()
    if (read.request) read.request.view = null
    read.resolve({ value: chunk, done: false })
  }
  _finish() {
    this._state = 'closed'
    for (const read of this._reads.splice(0)) {
      if (read.request) read.request.view = null
      read.resolve({ value: undefined, done: true })
    }
    this._reader?._closed.resolve()
  }
  _fail(error: any) {
    if (this._state !== 'readable') return
    this._state = 'errored'
    this._error = error
    this._queue = []
    for (const read of this._reads.splice(0)) read.reject(error)
    this._reader?._closed.reject(error)
  }
  /** `into` 是应用给的缓冲区：数据源可以直接往里写。 */
  _read(into?: Uint8Array): Promise<any> {
    this._disturbed = true
    if (this._queue.length) {
      const { chunk } = this._queue.shift()
      if (this._closing && !this._queue.length) this._finish()
      else this._pull()
      return Promise.resolve({ value: chunk, done: false })
    }
    if (this._state === 'errored') return Promise.reject(this._error)
    if (this._state === 'closed') return Promise.resolve({ value: undefined, done: true })
    const read: Read = Object.assign(wait(), { into })
    this._reads.push(read)
    this._pull()
    return read.promise
  }
  _cancel(reason: any): Promise<void> {
    this._disturbed = true
    if (this._state === 'errored') return Promise.reject(this._error)
    if (this._state === 'closed') return Promise.resolve()
    this._queue = []
    this._finish()
    return new Promise((resolve) => resolve(this._source.cancel?.(reason))).then(() => {})
  }

  get locked() { return !!this._reader }
  cancel(reason?: any): Promise<void> {
    return this.locked ? Promise.reject(new TypeError('流正在被读取')) : this._cancel(reason)
  }
  getReader(options?: any): any {
    return options?.mode === 'byob' ? new ReadableStreamBYOBReader(this) : new ReadableStreamDefaultReader(this)
  }
  pipeThrough({ writable, readable }: any, options?: any) {
    if (this.locked || writable.locked) throw new TypeError('流正在被使用')
    this.pipeTo(writable, options).catch(() => {})
    return readable
  }
  async pipeTo(to: any, { preventAbort, preventCancel, preventClose, signal }: any = {}): Promise<void> {
    if (this.locked || to.locked) throw new TypeError('流正在被使用')
    const reader = this.getReader()
    const writer = to.getWriter()
    let aborted: () => void
    const stop = signal && new Promise((_, reject) => {
      aborted = () => reject(signal.reason)
      if (signal.aborted) aborted()
      else signal.addEventListener('abort', aborted)
    })
    stop?.catch(() => {})
    const unlessStopped = <T>(work: Promise<T>): Promise<T> => (stop ? Promise.race([work, stop as Promise<T>]) : work)
    // 目标坏了就不用等下一块数据。
    const broken = new Promise<never>((_, reject) => writer.closed.then(() => reject(new TypeError('目标流已经关闭')), reject))
    broken.catch(() => {})
    let last: Promise<any> = Promise.resolve()
    let fromSource = false
    try {
      for (;;) {
        await unlessStopped(Promise.race([writer.ready, broken]))
        const { value, done } = await unlessStopped(Promise.race([reader.read().catch((error: any) => ((fromSource = true), Promise.reject(error))), broken]))
        if (done) break
        last = writer.write(value)
        last.catch(() => {})
      }
      await unlessStopped(last)
      if (!preventClose) await writer.close()
    } catch (error) {
      const stopped = signal?.aborted
      if (!preventAbort && (fromSource || stopped)) await writer.abort(error).catch(() => {})
      if (!preventCancel && !fromSource) await reader.cancel(error).catch(() => {})
      throw error
    } finally {
      signal?.removeEventListener('abort', aborted)
      reader.releaseLock()
      writer.releaseLock()
    }
  }
  tee(): [ReadableStream, ReadableStream] {
    const reader = this.getReader()
    const controllers: any[] = []
    const gone: any[] = []
    const cancelled = wait()
    let reading = false
    const pull = async () => {
      if (reading) return
      reading = true
      const live = (run: (c: any) => void) => controllers.forEach((c, i) => i in gone || run(c))
      try {
        const { value, done } = await reader.read()
        reading = false
        live((c) => (done ? c.close() : c.enqueue(value)))
        if (done) cancelled.resolve()
      } catch (error) {
        live((c) => c.error(error))
        cancelled.resolve()
      }
    }
    const branch = (i: number) => new ReadableStream({
      start: (c: any) => void (controllers[i] = c),
      pull,
      cancel(reason: any) {
        gone[i] = reason
        if (0 in gone && 1 in gone) cancelled.resolve(reader.cancel([...gone]))
        return cancelled.promise
      },
    })
    return [branch(0), branch(1)]
  }
  values({ preventCancel = false }: any = {}): any {
    const reader = this.getReader()
    let ended = false
    const end = () => {
      ended = true
      reader.releaseLock()
    }
    return {
      async next() {
        if (ended) return { value: undefined, done: true }
        try {
          const result = await reader.read()
          if (result.done) end()
          return result
        } catch (error) {
          end()
          throw error
        }
      },
      async return(value: any) {
        if (!ended) {
          const cancelled = preventCancel ? undefined : reader.cancel(value)
          end()
          await cancelled
        }
        return { value, done: true }
      },
      [Symbol.asyncIterator]() { return this },
    }
  }
  [Symbol.asyncIterator](options?: any) { return this.values(options) }
  static from(iterable: any): ReadableStream {
    const iterator = (iterable[Symbol.asyncIterator] || iterable[Symbol.iterator]).call(iterable)
    return new ReadableStream({
      async pull(controller: any) {
        const { value, done } = await iterator.next()
        if (done) controller.close()
        else controller.enqueue(await value)
      },
      cancel: async (reason: any) => void (await iterator.return?.(reason)),
    }, { highWaterMark: 0 })
  }
}

export class ReadableStreamDefaultReader {
  _stream: ReadableStream | null
  _closed = wait<void>()
  constructor(stream: ReadableStream) {
    if (stream.locked) throw new TypeError('流正在被读取')
    this._stream = stream
    stream._reader = this
    if (stream._state === 'closed') this._closed.resolve()
    if (stream._state === 'errored') this._closed.reject(stream._error)
  }
  get closed() { return this._closed.promise }
  read(): Promise<any> { return this._stream ? this._stream._read() : Promise.reject(new TypeError('已经放开了这个流')) }
  cancel(reason?: any): Promise<void> { return this._stream ? this._stream._cancel(reason) : Promise.reject(new TypeError('已经放开了这个流')) }
  releaseLock() {
    const stream = this._stream
    if (!stream) return
    const error = new TypeError('已经放开了这个流')
    for (const read of stream._reads.splice(0)) read.reject(error)
    if (stream._state !== 'readable') this._closed = wait()
    this._closed.reject(error)
    this._stream = stream._reader = null
  }
}

/** 读进应用给的缓冲区。 */
export class ReadableStreamBYOBReader extends ReadableStreamDefaultReader {
  constructor(stream: ReadableStream) {
    if (stream._source.type !== 'bytes') throw new TypeError('只有字节流能用 byob 方式读')
    super(stream)
  }
  async read(view?: any, { min = 1 }: any = {}): Promise<any> {
    if (!ArrayBuffer.isView(view) || !view.byteLength) throw new TypeError('要给一个不为空的缓冲区')
    const into = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    const unit = (view as any).BYTES_PER_ELEMENT || 1
    let n = 0
    let done = false
    while (!done && (n < min * unit || n % unit)) {
      const stream = this._stream
      if (!stream) throw new TypeError('已经放开了这个流')
      const next = await stream._read(into.subarray(n))
      done = next.done
      if (done) break
      const part = next.value.subarray(0, into.length - n)
      into.set(part, n)
      n += part.length
      const rest = next.value.subarray(part.length)
      if (rest.length) stream._queue.unshift({ chunk: rest, size: rest.length })
      if (rest.length && stream._state === 'closed') stream._state = 'readable'
    }
    return { value: new (view.constructor as any)(view.buffer, view.byteOffset, view instanceof DataView ? n : Math.floor(n / unit)), done: done && !n }
  }
}

export class WritableStreamDefaultController {
  _stream: WritableStream
  constructor(stream: WritableStream) { this._stream = stream }
  get signal() { return this._stream._control.signal }
  error(error?: any) { this._stream._fail(error) }
}

export class WritableStream {
  _state: 'writable' | 'closing' | 'closed' | 'errored' = 'writable'
  _error: any = undefined
  _writer: any = null
  _sink: any
  _limit: number
  _size: (chunk: any) => number
  _queued = 0
  _ready = wait<void>()
  _closed = wait<void>()
  /** 前面的写入都做完。 */
  _tail: Promise<any>
  _control = new AbortController()
  _controller = new WritableStreamDefaultController(this)
  constructor(sink: any = {}, strategy: any = {}) {
    this._sink = sink || {}
    this._limit = limitOf(strategy, 1)
    this._size = sizeOf(strategy)
    this._tail = Promise.resolve(this._sink.start?.(this._controller))
    this._tail.catch((error) => this._fail(error))
    if (this._limit > 0) this._ready.resolve()
  }
  _fail(error: any) {
    if (this._state === 'errored' || this._state === 'closed') return
    this._state = 'errored'
    this._error = error
    if (!(this._limit - this._queued > 0)) this._ready.reject(error)
    this._ready = wait()
    this._ready.reject(error)
    this._closed.reject(error)
  }
  /** 排在后面做；前面失败了就不做。 */
  _then(run: () => any): Promise<any> {
    const work = this._tail.then(() => {
      if (this._state === 'errored') throw this._error
      return run()
    })
    this._tail = work
    work.catch((error) => this._fail(error))
    return work
  }
  _write(chunk: any): Promise<void> {
    if (this._state === 'errored') return Promise.reject(this._error)
    if (this._state !== 'writable') return Promise.reject(new TypeError('流已经关闭，不能再写'))
    let size: number
    try {
      size = this._size(chunk)
    } catch (error) {
      this._fail(error)
      return Promise.reject(error)
    }
    const full = () => !(this._limit - this._queued > 0)
    const was = full()
    this._queued += size
    if (!was && full()) this._ready = wait()
    return this._then(async () => {
      await this._sink.write?.(chunk, this._controller)
      const before = full()
      this._queued -= size
      if (before && !full() && this._state === 'writable') this._ready.resolve()
    }) as Promise<void>
  }
  _close(): Promise<void> {
    if (this._state !== 'writable') return Promise.reject(this._state === 'errored' ? this._error : new TypeError('流已经关闭'))
    this._state = 'closing'
    this._ready.resolve()
    return this._then(async () => {
      await this._sink.close?.()
      this._state = 'closed'
      this._closed.resolve()
    }) as Promise<void>
  }
  async _stop(reason: any): Promise<void> {
    if (this._state === 'closed' || this._state === 'errored') return
    const { _tail } = this
    this._fail(reason)
    this._control.abort(reason)
    // 正在写的那一块先写完。
    await _tail.catch(() => {})
    await this._sink.abort?.(reason)
  }
  get locked() { return !!this._writer }
  abort(reason?: any): Promise<void> { return this.locked ? Promise.reject(new TypeError('流正在被写入')) : this._stop(reason) }
  close(): Promise<void> { return this.locked ? Promise.reject(new TypeError('流正在被写入')) : this._close() }
  getWriter() { return new WritableStreamDefaultWriter(this) }
}

export class WritableStreamDefaultWriter {
  _stream: WritableStream
  _open = true
  constructor(stream: WritableStream) {
    if (stream.locked) throw new TypeError('流正在被写入')
    this._stream = stream
    stream._writer = this
  }
  _use<T>(run: () => Promise<T>): Promise<T> { return this._open ? run() : Promise.reject(new TypeError('已经放开了这个流')) }
  get closed(): Promise<void> { return this._use(() => this._stream._closed.promise) }
  get ready(): Promise<void> { return this._use(() => this._stream._ready.promise) }
  get desiredSize() {
    if (!this._open) throw new TypeError('已经放开了这个流')
    const { _state, _limit, _queued } = this._stream
    return _state === 'errored' ? null : _state === 'closed' ? 0 : _limit - _queued
  }
  write(chunk?: any): Promise<void> { return this._use(() => this._stream._write(chunk)) }
  close(): Promise<void> { return this._use(() => this._stream._close()) }
  abort(reason?: any): Promise<void> { return this._use(() => this._stream._stop(reason)) }
  releaseLock() {
    if (this._open) this._stream._writer = null
    this._open = false
  }
}

export class TransformStreamDefaultController {
  _on: { size(): number | null; put(chunk: any): void; fail(error: any): void; end(): void }
  constructor(on: TransformStreamDefaultController['_on']) { this._on = on }
  get desiredSize() { return this._on.size() }
  enqueue(chunk?: any) { this._on.put(chunk) }
  error(error?: any) { this._on.fail(error) }
  terminate() { this._on.end() }
}

export class TransformStream {
  readable: ReadableStream
  writable: WritableStream
  constructor(transformer: any = {}, writableStrategy: any = {}, readableStrategy: any = {}) {
    const t = transformer || {}
    let out: any
    let demand = wait<void>()
    const fail = (error: any) => {
      out.error(error)
      this.writable._fail(error)
      demand.resolve()
    }
    const controller = new TransformStreamDefaultController({
      size: () => out.desiredSize,
      put(chunk: any) {
        out.enqueue(chunk)
        if (!(out.desiredSize > 0)) demand = wait()
      },
      fail,
      end: () => {
        out.close()
        this.writable._fail(new TypeError('转换已经结束'))
      },
    })
    const attempt = async (run: () => any) => {
      try {
        return await run()
      } catch (error) {
        fail(error)
        throw error
      }
    }
    this.readable = new ReadableStream({
      start: (c: any) => void (out = c),
      pull: () => demand.resolve(),
      async cancel(reason: any) {
        stop(reason)
        await t.cancel?.(reason)
      },
    }, { highWaterMark: 0, ...readableStrategy })
    const stop = (reason: any) => {
      this.writable._fail(reason)
      demand.resolve()
    }
    this.writable = new WritableStream({
      start: () => t.start?.(controller),
      write: (chunk: any) => attempt(async () => {
        // 下游还没有要数据就等着：背压一路传到源头。
        await demand.promise
        if (this.writable._state === 'errored') throw this.writable._error
        await (t.transform ? t.transform(chunk, controller) : controller.enqueue(chunk))
      }),
      close: () => attempt(async () => {
        await t.flush?.(controller)
        if (this.readable._state === 'readable' && !this.readable._closing) out.close()
      }),
      async abort(reason: any) {
        out.error(reason)
        await t.cancel?.(reason)
      },
    }, writableStrategy)
  }
}

const strategy = (name: string, size: (chunk: any) => number) => ({ [name]: class {
  highWaterMark: number
  size = size
  constructor({ highWaterMark }: { highWaterMark: number }) { this.highWaterMark = highWaterMark }
} })[name]
export const CountQueuingStrategy = /* @__PURE__ */ strategy('CountQueuingStrategy', () => 1)
export const ByteLengthQueuingStrategy = /* @__PURE__ */ strategy('ByteLengthQueuingStrategy', (chunk) => chunk.byteLength)

export class TextEncoderStream extends TransformStream {
  encoding = 'utf-8'
  constructor() {
    const encoder = new TextEncoder()
    // 两块中间断开的代理对留到下一块。
    let high = ''
    super({
      transform(chunk: any, controller: any) {
        let text = high + String(chunk)
        high = /[\ud800-\udbff]$/.test(text) ? text.slice(-1) : ''
        if (high) text = text.slice(0, -1)
        if (text) controller.enqueue(encoder.encode(text))
      },
      flush: (controller: any) => high && controller.enqueue(encoder.encode(high)),
    })
  }
}
export class TextDecoderStream extends TransformStream {
  encoding: string
  fatal: boolean
  ignoreBOM: boolean
  constructor(label?: string, options?: any) {
    const decoder = new TextDecoder(label, options)
    const put = (controller: any, text: string) => void (text && controller.enqueue(text))
    super({
      transform: (chunk: any, controller: any) => put(controller, decoder.decode(chunk, { stream: true })),
      flush: (controller: any) => put(controller, decoder.decode(undefined)),
    })
    const { encoding, fatal, ignoreBOM } = decoder
    Object.assign(this, { encoding, fatal, ignoreBOM })
  }
}
