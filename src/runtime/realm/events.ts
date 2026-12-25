// EventTarget、AbortController、DOMException：逻辑层没有。

/** 旧的错误编号，按名字对应。 */
const CODES: Record<string, number> = {
  IndexSizeError: 1, HierarchyRequestError: 3, WrongDocumentError: 4, InvalidCharacterError: 5, NoModificationAllowedError: 7, NotFoundError: 8, NotSupportedError: 9,
  InUseAttributeError: 10, InvalidStateError: 11, SyntaxError: 12, InvalidModificationError: 13, NamespaceError: 14, InvalidAccessError: 15, TypeMismatchError: 17,
  SecurityError: 18, NetworkError: 19, AbortError: 20, URLMismatchError: 21, QuotaExceededError: 22, TimeoutError: 23, InvalidNodeTypeError: 24, DataCloneError: 25,
}
class DOMException extends Error {
  [key: string]: any
  constructor(message = '', name = 'Error') {
    super(message)
    this.name = String(name)
  }
  get code() {
    return Object.prototype.hasOwnProperty.call(CODES, this.name) ? CODES[this.name] : 0
  }
  static get INVALID_STATE_ERR() { return 11 }
  static get SYNTAX_ERR() { return 12 }
  static get NETWORK_ERR() { return 19 }
  static get ABORT_ERR() { return 20 }
  static get QUOTA_EXCEEDED_ERR() { return 22 }
  static get TIMEOUT_ERR() { return 23 }
  static get DATA_CLONE_ERR() { return 25 }
  get [Symbol.toStringTag]() {
    return 'DOMException'
  }
}

class Event {
  [key: string]: any
  constructor(type, init?: any) {
    if (!arguments.length) throw new TypeError('Event: 要给出类型')
    this.type = String(type)
    this.bubbles = !!init?.bubbles
    this.cancelable = !!init?.cancelable
    this.composed = !!init?.composed
    this.defaultPrevented = this.isTrusted = false
    this.target = this.currentTarget = null
    this.eventPhase = 0
    this.timeStamp = Date.now()
  }
  static get NONE() { return 0 }
  static get CAPTURING_PHASE() { return 1 }
  static get AT_TARGET() { return 2 }
  static get BUBBLING_PHASE() { return 3 }
  get NONE() { return 0 }
  get CAPTURING_PHASE() { return 1 }
  get AT_TARGET() { return 2 }
  get BUBBLING_PHASE() { return 3 }
  get srcElement() {
    return this.target
  }
  get returnValue() {
    return !this.defaultPrevented
  }
  set returnValue(value) {
    if (!value) this.preventDefault()
  }
  get cancelBubble() {
    return !!this._quiet
  }
  set cancelBubble(value) {
    if (value) this._quiet = true
  }
  initEvent(type, bubbles = false, cancelable = false) {
    if (this.currentTarget) return
    Object.assign(this, { type: String(type), bubbles: !!bubbles, cancelable: !!cancelable, defaultPrevented: false })
  }
  composedPath() {
    return this.currentTarget ? [this.currentTarget] : []
  }
  preventDefault() {
    if (this.cancelable && !this._passive) this.defaultPrevented = true
  }
  stopPropagation() {
    this._quiet = true
  }
  stopImmediatePropagation() {
    this._quiet = this._stopped = true
  }
  get [Symbol.toStringTag]() {
    return 'Event'
  }
}

interface Entry { listener: any; capture: boolean; once: boolean; passive: boolean; removed: boolean }
const capturing = (options: any) => (typeof options === 'object' && options ? !!options.capture : !!options)

/** 监听里的错误不影响其余的监听，和浏览器一样单独报出来。 */
const report = (error: unknown) =>
  setTimeout(() => {
    throw error
  }, 0)

class EventTarget {
  [key: string]: any
  addEventListener(type, listener, options?: any) {
    const signal = options && options.signal
    if (!listener || (signal && signal.aborted)) return
    const capture = capturing(options)
    const all: Map<string, Entry[]> = this._listeners || (this._listeners = new Map())
    const list = all.get(type) || []
    if (list.some((e) => e.listener === listener && e.capture === capture)) return
    all.set(type, [...list, { listener, capture, once: !!options?.once, passive: !!options?.passive, removed: false }])
    if (signal) signal.addEventListener('abort', () => this.removeEventListener(type, listener, capture), { once: true })
  }
  removeEventListener(type, listener, options?: any) {
    const list: Entry[] = this._listeners?.get(type)
    const entry = list?.find((e) => e.listener === listener && e.capture === capturing(options))
    if (!entry) return
    // 正在派发时去掉的，这一次也不再调用。
    entry.removed = true
    this._listeners.set(type, list.filter((e) => e !== entry))
  }
  dispatchEvent(event) {
    if (!(event instanceof Event)) throw new TypeError('dispatchEvent: 要给一个 Event')
    if (event.currentTarget) throw new DOMException('事件正在派发', 'InvalidStateError')
    event.target = event.currentTarget = this
    event.eventPhase = 2
    const list: Entry[] = this._listeners?.get(event.type) || []
    for (const entry of [...list.filter((e) => e.capture), ...list.filter((e) => !e.capture)]) {
      if (event._stopped) break
      if (entry.removed) continue
      if (entry.once) this.removeEventListener(event.type, entry.listener, entry.capture)
      event._passive = entry.passive
      try {
        if (typeof entry.listener === 'function') entry.listener.call(this, event)
        else entry.listener.handleEvent(event)
      } catch (error) {
        report(error)
      }
    }
    event._passive = event._stopped = event._quiet = false
    event.currentTarget = null
    event.eventPhase = 0
    return !event.defaultPrevented
  }
  /** `onabort` 这类属性：和 `addEventListener` 排在一起，按设置的先后调用。 */
  _on(type): any {
    return this._handlers?.[type]?.value ?? null
  }
  _setOn(type, value) {
    const all = (this._handlers ||= {})
    if (typeof value !== 'function') {
      if (all[type]) this.removeEventListener(type, all[type].listener)
      delete all[type]
    } else if (all[type]) all[type].value = value
    else {
      const own = (all[type] = { value, listener: (event) => own.value.call(this, event) })
      this.addEventListener(type, own.listener)
    }
  }
  get [Symbol.toStringTag]() {
    return 'EventTarget'
  }
}

let making = false
class AbortSignal extends EventTarget {
  [key: string]: any
  constructor() {
    if (!making) throw new TypeError('Illegal constructor')
    super()
    this._aborted = false
  }
  get aborted(): boolean {
    return this._aborted
  }
  get reason(): any {
    return this._reason
  }
  get onabort() {
    return this._on('abort')
  }
  set onabort(value) {
    this._setOn('abort', value)
  }
  throwIfAborted() {
    if (this.aborted) throw this.reason
  }
  static abort(reason?: any) {
    const c = new AbortController()
    c.abort(reason)
    return c.signal
  }
  static timeout(ms) {
    const c = new AbortController()
    setTimeout(() => c.abort(new DOMException('signal timed out', 'TimeoutError')), ms)
    return c.signal
  }
  static any(signals) {
    const all = [...signals]
    const c = new AbortController()
    const done = all.find((s) => s.aborted)
    if (done) c.abort(done.reason)
    // 来源自己的监听先调用，再轮到这里。
    else for (const s of all) (s._followers ||= new Set()).add(c)
    return c.signal
  }
  get [Symbol.toStringTag]() {
    return 'AbortSignal'
  }
}

class AbortController {
  [key: string]: any
  constructor() {
    making = true
    try {
      this.signal = new AbortSignal()
    } finally {
      making = false
    }
  }
  abort(reason: any = new DOMException('This operation was aborted', 'AbortError')) {
    const { signal } = this
    if (signal.aborted) return
    signal._aborted = true
    signal._reason = reason
    signal.dispatchEvent(new Event('abort'))
    const followers = signal._followers
    signal._followers = null
    if (followers) for (const c of followers) c.abort(reason)
  }
  get [Symbol.toStringTag]() {
    return 'AbortController'
  }
}

export { DOMException, Event, EventTarget, AbortSignal, AbortController }
