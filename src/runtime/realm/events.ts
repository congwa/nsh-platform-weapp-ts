// EventTarget、AbortController、DOMException：逻辑层没有。
class DOMException extends Error {
  [key: string]: any
  constructor(message = '', name = 'Error') {
    super(message)
    this.name = name
  }
}

class Event {
  [key: string]: any
  constructor(type, init: any = {}) {
    this.type = String(type)
    this.cancelable = !!init.cancelable
    this.defaultPrevented = false
    this.target = this.currentTarget = null
    this.timeStamp = Date.now()
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true
  }
  stopPropagation() {}
  stopImmediatePropagation() {
    this._stopped = true
  }
}

class EventTarget {
  [key: string]: any
  addEventListener(type, listener, options) {
    const signal = options && options.signal
    if (!listener || (signal && signal.aborted)) return
    const all = this._listeners || (this._listeners = new Map())
    const list = all.get(type) || []
    if (list.some((e) => e.listener === listener)) return
    list.push({ listener, once: !!(options && options.once) })
    all.set(type, list)
    if (signal) signal.addEventListener('abort', () => this.removeEventListener(type, listener), { once: true })
  }
  removeEventListener(type, listener) {
    const list = this._listeners && this._listeners.get(type)
    if (list) this._listeners.set(type, list.filter((e) => e.listener !== listener))
  }
  dispatchEvent(event) {
    event.target = event.currentTarget = this
    const own = this['on' + event.type]
    if (typeof own === 'function') own.call(this, event)
    for (const entry of (this._listeners && this._listeners.get(event.type)) || []) {
      if (event._stopped) break
      if (entry.once) this.removeEventListener(event.type, entry.listener)
      if (typeof entry.listener === 'function') entry.listener.call(this, event)
      else entry.listener.handleEvent(event)
    }
    return !event.defaultPrevented
  }
}

class AbortSignal extends EventTarget {
  [key: string]: any
  constructor() {
    super()
    this.aborted = false
    this.reason = undefined
    this.onabort = null
  }
  throwIfAborted() {
    if (this.aborted) throw this.reason
  }
  static abort(reason) {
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
    const c = new AbortController()
    for (const s of signals) {
      if (s.aborted) c.abort(s.reason)
      else s.addEventListener('abort', () => c.abort(s.reason), { once: true })
    }
    return c.signal
  }
}

class AbortController {
  [key: string]: any
  constructor() {
    this.signal = new AbortSignal()
  }
  abort(reason = new DOMException('This operation was aborted', 'AbortError')) {
    if (this.signal.aborted) return
    this.signal.aborted = true
    this.signal.reason = reason
    this.signal.dispatchEvent(new Event('abort'))
  }
}

export { DOMException, Event, EventTarget, AbortSignal, AbortController }
