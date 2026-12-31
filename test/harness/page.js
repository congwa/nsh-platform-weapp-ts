// 在浏览器里运行生成的小程序工程：微信的组件框架（glass-easel）加上假的 `wx`。
// 组件只实现运行时用到的属性和事件。
import * as glassEasel from 'glass-easel'
import { MiniProgramEnv } from 'glass-easel-miniprogram-adapter'

const { files, templates, options } = window.HARNESS
const log = (window.calls = [])
const errors = (window.errors = [])
window.addEventListener('error', (e) => errors.push(String((e.error && e.error.stack) || e.message)))
window.addEventListener('unhandledrejection', (e) => errors.push(String((e.reason && e.reason.stack) || e.reason)))
const consoleError = console.error
console.error = (...args) => {
  errors.push(args.map((a) => String((a && a.stack) || a)).join(' '))
  consoleError(...args)
}

// 包内文件 --------------------------------------------------------------
const readSync = (path, br) => {
  const request = new XMLHttpRequest()
  request.open('GET', `/file${path}${br ? '?br=1' : ''}`, false)
  request.overrideMimeType('text/plain; charset=x-user-defined')
  request.send()
  if (request.status !== 200) throw { errMsg: `readFileSync:fail no such file ${path}` }
  return Uint8Array.from(request.responseText, (c) => c.charCodeAt(0) & 255).buffer
}
const user = new Map()
const later = (options_, result) => setTimeout(() => {
  if (options_.success) options_.success(result)
  if (options_.complete) options_.complete(result)
}, 0)

const fs = {
  readFileSync: (path, encoding) => {
    const data = user.has(path) ? user.get(path) : readSync(path)
    return encoding ? new TextDecoder().decode(data) : data
  },
  readCompressedFileSync: ({ filePath }) => readSync(filePath, true),
  readFile: (o) => later(o, { data: fs.readFileSync(o.filePath, o.encoding) }),
  readCompressedFile: (o) => {
    try {
      later(o, { data: readSync(o.filePath, true) })
    } catch (error) {
      setTimeout(() => o.fail(error), 0)
    }
  },
  accessSync: (path) => {
    if (![...user.keys()].some((x) => x.startsWith(path))) throw { errMsg: 'accessSync:fail no such file' }
  },
  mkdirSync() {},
  rmdirSync: (path) => [...user.keys()].filter((x) => x.startsWith(path)).forEach((x) => user.delete(x)),
  unlinkSync: (path) => void user.delete(path),
  writeFileSync: (path, data) => void user.set(path, typeof data === 'string' ? new TextEncoder().encode(data).buffer : data),
}

const stored = (window.stored = new Map(Object.entries(options.storage || {})))
const listeners = {}
window.fire = (name, payload) => (listeners[name] || []).forEach((f) => f(payload))
const theme = options.dark ? 'dark' : 'light'

// 模板里的 `<canvas>`、`<video>` 是组件；同名的 HTML 元素不显示子节点，换个名字。
const make = document.createElement.bind(document)
document.createElement = (tag, ...rest) => make(tag === 'canvas' ? 'wx-canvas' : tag, ...rest)
const wx = (window.wx = {
  env: { USER_DATA_PATH: 'http://usr' },
  getFileSystemManager: () => fs,
  getWindowInfo: () => ({ windowWidth: innerWidth, windowHeight: innerHeight, screenWidth: innerWidth, screenHeight: innerHeight, pixelRatio: devicePixelRatio, statusBarHeight: 0, safeArea: { top: 0, left: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight } }),
  getAppBaseInfo: () => ({ language: options.language || 'zh_CN', theme, fontSizeSetting: 16, SDKVersion: '3.8.0' }),
  getDeviceInfo: () => ({ platform: options.platform || 'ios', system: { windows: 'Windows 11', mac: 'macOS 15.0' }[options.platform] || 'iOS 17.0', model: 'harness' }),
  /** 节点编号在整个应用里唯一，直接按 id 找。 */
  createSelectorQuery: () => {
    const asked = []
    const query = {
      in: () => query,
      select: (selector) => ((query.last = selector.slice(1)), query),
      boundingClientRect: () => (asked.push(['rect', query.last]), query),
      node: () => (asked.push(['node', query.last]), query),
      fields: () => (asked.push(['node', query.last]), query),
      exec: (done) => setTimeout(() => done(asked.map(([kind, id]) => {
        // 组件里的编号带着组件的前缀。
        const el = document.getElementById(id) || document.querySelector(`[id$="--${id}"]`)
        if (!el) return null
        if (kind === 'node') return { node: el.querySelector('canvas') }
        const b = el.getBoundingClientRect()
        return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height }
      })), 2),
    }
    return query
  },
  nextTick: (f) => setTimeout(f, 0),
  getMenuButtonBoundingClientRect: () => ({ left: 281, top: 26, width: 87, height: 32 }),
  getLaunchOptionsSync: () => ({ path: 'pages/index/index', query: Object.fromEntries(new URLSearchParams(options.query || '')), scene: 1001 }),
  getNetworkType: (o) => later(o, { networkType: 'wifi' }),
  getStorageInfoSync: () => ({ keys: [...stored.keys()], currentSize: 0, limitSize: 10240 }),
  getStorageSync: (key) => (stored.has(key) ? stored.get(key) : ''),
  setStorageSync(key, value) {
    const size = (v) => new Blob([typeof v === 'string' ? v : JSON.stringify(v)]).size
    if (size(value) > 1 << 20) throw { errMsg: 'setStorageSync:fail exceed max length of 1M' }
    if (size(value) + [...stored].reduce((n, [k, v]) => n + (k === key ? 0 : size(v)), 0) > 10 << 20) throw { errMsg: 'setStorageSync:fail exceed storage max size 10Mb' }
    stored.set(key, value)
  },
  removeStorageSync: (key) => void stored.delete(key),
  getRandomValues(o) {
    // 浏览器一次最多给 64 KB。
    const bytes = new Uint8Array(o.length)
    for (let i = 0; i < bytes.length; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536))
    later(o, { randomValues: bytes.buffer })
  },
  createOffscreenCanvas: ({ width, height }) => {
    const canvas = Object.assign(make('canvas'), { width, height })
    canvas.createImage = () => new Image()
    return canvas
  },
  createVideoContext: (id) => ({ play: () => log.push(['video.play', id]), pause: () => log.push(['video.pause', id]), seek: (at) => log.push(['video.seek', id, at]), playbackRate() {} }),
  loadFontFace(o) {
    const face = new FontFace(o.family, o.source, o.desc || {})
    face.load().then(() => (document.fonts.add(face), later(o, {})), (error) => (o.fail({ errMsg: String(error) }), o.complete?.()))
  },
  getImageInfo(o) {
    const image = new Image()
    image.onload = () => later(o, { width: image.naturalWidth, height: image.naturalHeight, type: 'png', path: o.src })
    image.onerror = () => o.fail({ errMsg: 'getImageInfo:fail' })
    image.src = urlOf(o.src)
  },
  setNavigationBarTitle: ({ title }) => log.push(['title', title]),
  setNavigationBarColor: ({ frontColor, backgroundColor }) => log.push(['bar', frontColor, backgroundColor]),
  hideKeyboard: () => document.activeElement && document.activeElement.blur(),
  setClipboardData: (o) => (log.push(['clipboard', o.data]), (window.clipboard = o.data), later(o, {})),
  getClipboardData: (o) => later(o, { data: window.clipboard || '' }),
  showModal: (o) => (log.push(['modal', o.title, o.content, o.confirmText, o.cancelText]), (window.answerModal = (confirm) => later(o, { confirm, cancel: !confirm }))),
  showActionSheet: (o) => (log.push(['sheet', o.itemList]), (window.answerSheet = (i) => (i < 0 ? o.fail({ errMsg: 'showActionSheet:fail cancel' }) : later(o, { tapIndex: i })))),
  makePhoneCall: (o) => (log.push(['call', o.phoneNumber]), later(o, {})),
  login: (o) => later(o, { code: 'code-1' }),
  request(o) {
    log.push(['request', o.method, o.url, !!o.enableChunked])
    const controller = new AbortController()
    const heads = []
    const chunks = []
    fetch(o.url, { method: o.method, headers: o.header, body: o.data, signal: controller.signal }).then(async (res) => {
      const header = Object.fromEntries(res.headers)
      for (const f of heads) f({ header, statusCode: res.status })
      if (o.enableChunked) for (const reader = res.body.getReader(); ; ) {
        const { value, done } = await reader.read()
        if (done) break
        for (const f of chunks) f({ data: value.slice().buffer })
      }
      const data = o.enableChunked ? new ArrayBuffer(0) : await res.arrayBuffer()
      later(o, { statusCode: res.status, header, data, cookies: [] })
    }).catch((error) => o.fail && o.fail({ errMsg: `request:fail ${error.message}` }))
    return { abort: () => controller.abort(), onHeadersReceived: (f) => heads.push(f), offHeadersReceived() {}, onChunkReceived: (f) => chunks.push(f), offChunkReceived() {} }
  },
  createInnerAudioContext: () => {
    const on = {}
    const context = { duration: 3, currentTime: 0, paused: true, play: () => (log.push(['audio.play', context.src.slice(0, 40)]), (context.paused = false), on.Play && on.Play()), pause: () => ((context.paused = true), on.Pause && on.Pause()), stop() {}, seek: (t) => (context.currentTime = t), destroy: () => log.push(['audio.destroy']) }
    for (const name of ['Canplay', 'Play', 'Pause', 'Ended', 'Error', 'Waiting']) context[`on${name}`] = (f) => (on[name] = f)
    setTimeout(() => on.Canplay && on.Canplay(), 5)
    return context
  },
  navigateTo(o) {
    log.push(['navigateTo', o.url])
    if (pages.length >= 10) {
      setTimeout(() => {
        const error = { errMsg: 'navigateTo:fail webview count limit exceed' }
        if (o.fail) o.fail(error)
        if (o.complete) o.complete(error)
      }, 0)
      return
    }
    openPage(o.url)
    later(o, {})
  },
  navigateBack(o = {}) {
    log.push(['navigateBack', o.delta || 1])
    closePages(o.delta || 1)
    later(o, {})
  },
  redirectTo(o) {
    log.push(['redirectTo', o.url])
    closePages(1)
    openPage(o.url)
    later(o, {})
  },
  /** 全部关掉，重新打开；从分享卡片热启动也是这样。 */
  reLaunch({ url }) {
    log.push(['reLaunch', url])
    closePages(pages.length, 0)
    openPage(url)
  },
  chooseMedia: (o) => {
    const canvas = Object.assign(make('canvas'), { width: 8, height: 4 })
    canvas.getContext('2d').fillRect(0, 0, 8, 4)
    const path = `${wx.env.USER_DATA_PATH}/picked.png`
    user.set(path, Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), (c) => c.charCodeAt(0)).buffer)
    later(o, { tempFiles: [{ tempFilePath: path, size: 1 }] })
  },
  exitMiniProgram: () => log.push(['exit']),
})
for (const name of ['WindowResize', 'ThemeChange', 'NetworkStatusChange', 'KeyboardHeightChange', 'KeyDown', 'KeyUp', 'AppShow', 'AppHide', 'Error', 'UnhandledRejection']) {
  wx[`on${name}`] = (f) => (listeners[name] = [...(listeners[name] || []), f])
  wx[`off${name}`] = (f) => (listeners[name] = (listeners[name] || []).filter((x) => x !== f))
}
// 电脑的键盘 --------------------------------------------------------------
// `wx.onKeyDown`、`wx.onKeyUp`：`key`、`code` 和 Web 的一样，只有 Alt、Shift 两个修饰键的字段（文档写的类型是字符串）；
// 焦点在 `input`、`textarea` 里时不报告。运行时只在 `platform` 是 windows、mac 时监听：打开应用时传 `{ platform: 'mac' }`。
const heldKeys = new Set()
/** 发一次按键。`type` 是 'down' 或 'up'。返回有没有报告。 */
window.keyboard = (type, key, code = '', at = document.activeElement) => {
  if (type === 'down') heldKeys.add(key)
  else heldKeys.delete(key)
  if (/^(input|textarea)$/i.test(at?.tagName || '')) return false
  window.fire(type === 'down' ? 'KeyDown' : 'KeyUp', { key, code, altKey: String(heldKeys.has('Alt')), shiftKey: String(heldKeys.has('Shift')), timeStamp: performance.now() })
  return true
}
/** 有几个按键的监听：手机上一个也没有。 */
window.keyboardListeners = () => ['KeyDown', 'KeyUp'].reduce((n, name) => n + (listeners[name] || []).length, 0)
for (const [event, type] of [['keydown', 'down'], ['keyup', 'up']]) {
  document.addEventListener(event, (e) => {
    // 小程序的页面自己不处理 Tab、空格和方向键。
    if (window.keyboard(type, e.key, e.code, e.target)) e.preventDefault()
  })
}

const blobs = new Map()
const urlOf = (src) => {
  if (user.has(src)) {
    if (!blobs.has(src)) blobs.set(src, URL.createObjectURL(new Blob([user.get(src)])))
    return blobs.get(src)
  }
  return src && src.startsWith('/') ? `/file${src}` : src || ''
}
window.userFiles = user

// 模块 ------------------------------------------------------------------
const env = new MiniProgramEnv()
const space = env.createCodeSpace('', true)
const modules = new Map()
const resolve = (from, to) => {
  const parts = to.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const part of to.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  const path = parts.join('/')
  return files[path] !== undefined ? path : `${path}.js`
}
function load(path, globals) {
  if (modules.has(path)) return modules.get(path).exports
  if (files[path] === undefined) throw new Error(`module '${path}' is not defined`)
  const module = { exports: {} }
  modules.set(path, module)
  const require_ = (to) => load(resolve(path, to))
  require_.async = (to) => new Promise((done) => setTimeout(() => (log.push(['subpackage', resolve(path, to)]), done(load(resolve(path, to)))), 5))
  // 和微信一样：没有浏览器的全局名字，不能改全局对象。
  const hidden = ['window', 'document', 'self', 'fetch', 'XMLHttpRequest', 'localStorage', 'navigator', 'location', 'eval_', 'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder', 'Blob', 'File', 'Headers', 'Request', 'Response', 'WebSocket', 'crypto', 'performance', 'requestAnimationFrame', 'structuredClone', 'queueMicrotask', 'atob', 'btoa', 'Event', 'EventTarget', 'AbortController', 'AbortSignal', 'DOMException', 'FormData', 'CustomEvent', 'ReadableStream', 'WritableStream', 'TransformStream', 'TextDecoderStream', 'TextEncoderStream', 'ByteLengthQueuingStrategy', 'CountQueuingStrategy', 'WebAssembly', 'process', 'Buffer']
  const args = ['module', 'exports', 'require', 'App', 'Page', 'Component', 'Behavior', ...hidden]
  new Function(...args, `(function () {${files[path]}\n})()\n//# sourceURL=${path}`)(module, module.exports, require_, () => {}, globals && globals.Page, globals && globals.Component, globals && globals.Behavior)
  return module.exports
}

// 内置组件 --------------------------------------------------------------
const hostOf = (component) => component._$.$$
const emit = (component, name, detail) => component.triggerEvent(name, detail, {})
const builtins = {
  view: { template: '<slot/>' },
  text: { template: '<slot/>' },
  image: {
    template: '',
    properties: { src: String, mode: { type: String, value: 'scaleToFill' } },
    attached() {
      this.img = hostOf(this).appendChild(new Image())
      this.img.onload = () => emit(this, 'load', { width: this.img.naturalWidth, height: this.img.naturalHeight })
      this.img.onerror = () => this.data.src && emit(this, 'error', { errMsg: 'GET 404' })
      this.show()
    },
    observers: { 'src, mode': function () { if (this.img) this.show() } },
    methods: {
      show() {
        const fit = { scaleToFill: 'fill', aspectFit: 'contain', aspectFill: 'cover', center: 'none' }[this.data.mode] || 'fill'
        this.img.style.cssText = `width:100%;height:100%;display:block;object-fit:${fit}`
        const url = urlOf(this.data.src)
        if (this.url === url) return
        this.url = url
        if (url) this.img.src = url
      },
    },
  },
  'scroll-view': {
    template: '<slot/>',
    properties: { scrollX: Boolean, scrollY: Boolean, scrollLeft: Number, scrollTop: Number, scrollWithAnimation: Boolean, enhanced: Boolean, bounces: Boolean, showScrollbar: Boolean, pagingEnabled: Boolean, usingSticky: Boolean, refresherEnabled: Boolean, refresherTriggered: Boolean },
    attached() {
      const host = hostOf(this)
      this.apply()
      host.addEventListener('scroll', () => emit(this, 'scroll', { scrollLeft: host.scrollLeft, scrollTop: host.scrollTop, scrollWidth: host.scrollWidth, scrollHeight: host.scrollHeight }))
      host.addEventListener('touchstart', () => (this.touching = false))
      host.addEventListener('touchmove', () => {
        if (!this.touching) emit(this, 'dragstart', {})
        this.touching = true
      })
      host.addEventListener('touchend', () => this.touching && ((this.touching = false), emit(this, 'dragend', {})))
      if (this.data.scrollTop || this.data.scrollLeft) this.move()
    },
    observers: {
      'scrollX, scrollY': function () { this.apply() },
      // 微信只在值变了时滚动；`observers` 重新设一遍同样的值也会来。
      'scrollLeft, scrollTop': function (left, top) {
        if (left === this.left && top === this.top) return
        this.left = left
        this.top = top
        this.move()
      },
    },
    methods: {
      apply() {
        const { style } = hostOf(this) || {}
        if (!style) return
        style.setProperty('overflow-x', this.data.scrollX ? 'auto' : 'hidden', 'important')
        style.setProperty('overflow-y', this.data.scrollY ? 'auto' : 'hidden', 'important')
      },
      move() {
        const host = hostOf(this)
        if (host && host.isConnected) host.scrollTo({ left: this.data.scrollLeft, top: this.data.scrollTop, behavior: this.data.scrollWithAnimation ? 'smooth' : 'auto' })
      },
    },
  },
  video: {
    attached() { this.show() },
    observers: { src: function () { this.show() } },
    methods: { show() { const el = hostOf(this); if (el) { el.muted = true; el.src = urlOf(this.data.src) } } },
    template: '', properties: { src: String, poster: String, muted: Boolean, loop: Boolean, autoplay: Boolean, controls: Boolean, objectFit: String, showCenterPlayBtn: Boolean },
  },
  canvas: {
    template: '', properties: { type: String },
    attached() {
      const canvas = hostOf(this).appendChild(make('canvas'))
      canvas.style.cssText = 'width:100%;height:100%;display:block'
      canvas.createImage = () => new Image()
      canvas.requestAnimationFrame = (f) => requestAnimationFrame(f)
      canvas.cancelAnimationFrame = (id) => cancelAnimationFrame(id)
    },
  },
  'web-view': { template: '', properties: { src: String } },
}
const FIELD = { value: String, placeholder: String, placeholderStyle: String, maxlength: { type: Number, value: 140 }, disabled: Boolean, focus: Boolean, selectionStart: { type: Number, value: -1 }, selectionEnd: { type: Number, value: -1 }, confirmType: String, confirmHold: Boolean, adjustPosition: Boolean, holdKeyboard: Boolean, cursorSpacing: Number, type: String, password: Boolean, cursorColor: String, showConfirmBar: Boolean, disableDefaultPadding: Boolean }
// `hold-keyboard`：点别处不失焦。
document.addEventListener('mousedown', (e) => {
  const field = document.activeElement
  if (field && field.holdKeyboard && e.target !== field) e.preventDefault()
}, true)
for (const tag of ['input', 'textarea']) {
  builtins[tag] = {
    template: '',
    properties: FIELD,
    attached() {
      // 组件的宿主元素就是同名的 HTML 元素。
      const field = (this.field = hostOf(this))
      field.addEventListener('input', () => {
        // 微信把用户输入写回组件的 value。
        this.setData({ value: field.value })
        if (tag === 'textarea') this.count()
        emit(this, 'input', { value: field.value, cursor: field.selectionStart, keyCode: field.value.slice(-1).charCodeAt(0) || 8 })
      })
      field.addEventListener('focus', () => emit(this, 'focus', { value: field.value, height: 0 }))
      field.addEventListener('blur', () => emit(this, 'blur', { value: field.value }))
      field.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || tag !== 'input') return
        emit(this, 'confirm', { value: field.value })
        if (!this.data.confirmHold) field.blur()
      })
      this.show()
    },
    observers: {
      '**': function () { if (this.field) this.show() },
    },
    methods: {
      /** 行数变了才报告。 */
      count() {
        const { field } = this
        const line = parseFloat(getComputedStyle(field).lineHeight) || parseFloat(getComputedStyle(field).fontSize) * 1.2
        const { height } = field.style
        field.style.height = '0'
        const tall = field.scrollHeight
        field.style.height = height
        const lines = Math.max(1, Math.round(tall / line))
        if (lines === this.lines || !tall) return
        this.lines = lines
        emit(this, 'linechange', { height: tall, lineCount: lines })
      },
      show() {
        const { field, data } = this
        if (field.value !== data.value) field.value = data.value
        field.placeholder = data.placeholder
        field.holdKeyboard = data.holdKeyboard
        if (tag === 'input') field.type = data.password ? 'password' : 'text'
        field.disabled = data.disabled
        if (data.maxlength >= 0) field.maxLength = data.maxlength
        else field.removeAttribute('maxlength')
        if (tag === 'textarea') this.count()
        const active = document.activeElement === field
        if (data.focus !== this.wasFocus) {
          this.wasFocus = data.focus
          if (data.focus && !active) setTimeout(() => field.focus(), 0)
          if (!data.focus && active) setTimeout(() => field.blur(), 0)
        }
      },
    },
  }
}
const BUILTIN = Object.fromEntries(Object.keys(builtins).map((tag) => [tag, `/builtin/${tag}`]))
/** 微信的内置组件都接受 `aria-*`，写到自己的元素上。 */
const ARIA = ['role', 'label', 'hidden', 'checked', 'disabled', 'selected', 'expanded', 'haspopup', 'valuenow', 'valuemin', 'valuemax', 'valuetext', 'pressed', 'current', 'busy', 'invalid']
const ariaKey = (name) => `aria${name[0].toUpperCase()}${name.slice(1)}`
const aria = Object.fromEntries(ARIA.map((name) => [ariaKey(name), { type: null, value: '', observer(value) { speak(this, name, value) } }]))
/** 还没有挂上时没有元素，`attached` 里再写一遍。 */
function speak(component, name, value) {
  const host = hostOf(component)
  if (!host) return
  if (value === '' || value === null || value === undefined) host.removeAttribute(`aria-${name}`)
  else host.setAttribute(`aria-${name}`, String(value))
}
for (const [tag, { template, properties: own = {}, observers = {}, methods = {}, attached }] of Object.entries(builtins)) {
  const properties = { ...aria, ...own }
  const path = `builtin/${tag}`
  space.addComponentStaticConfig(path, { component: true })
  space.addCompiledTemplate(path, { groupList: templates, content: templates[template ? 'harness/slot' : 'harness/empty'] })
  space.componentEnv(path, ({ Component }) => Component({ properties, observers, methods, lifetimes: { attached() {
    for (const name of ARIA) if (this.data[ariaKey(name)] !== '') speak(this, name, this.data[ariaKey(name)])
    if (attached) attached.call(this)
  } } }))
}

// 组件和页面 -------------------------------------------------------------
window.stats = { setData: 0, bytes: 0 }
/** `options.performance`：装上假的测速接口。平时没有，和不支持的基础库一样。 */
const updates = new WeakMap()
if (options.performance) wx.getPerformance = () => ({ getEntries: () => [['appLaunch', 'navigation', 321.4], ['evaluateScript', 'script', 45], ['firstRender', 'render', 67]].map(([name, entryType, duration]) => ({ name, entryType, startTime: 0, duration })) })
const count = (instance) => {
  const { setData } = instance
  if (options.performance) instance.setUpdatePerformanceListener = (_, listener) => void updates.set(instance, listener)
  instance.setData = (data, done) => {
    const id = ++window.stats.setData
    window.stats.bytes += JSON.stringify(data).length
    const at = Date.now()
    setData.call(instance, JSON.parse(JSON.stringify(data)), done)
    const listener = updates.get(instance)
    if (listener) listener({ updateProcessId: id, isMergedUpdate: false, pendingStartTimestamp: at, updateStartTimestamp: at, updateEndTimestamp: Date.now() })
    else window.stats.unheard = (window.stats.unheard || 0) + 1
  }
}
const backend = new glassEasel.CurrentWindowBackendContext()
backend.onEvent(() => {})
/** 组件的样式只管自己：类名加上组件的前缀。页面的样式是全局的。 */
function style(path) {
  const scope = path.replace(/\W/g, '-')
  const own = !path.startsWith('pages/')
  const text = (files[`${path}.wxss`] || '').replace(/\/\*[^]*?\*\//g, '').replace(/^page \{/gm, 'page{').replace(/\.([a-z][\w-]*)(?=[^{}]*\{)/g, own ? `.${scope}--$1` : '.$1')
  space.addStyleSheet(path, path, scope)
  backend.registerStyleSheetContent(path, text)
}
function define(path) {
  const own = JSON.parse(files[`${path}.json`] || '{}')
  const using = {}
  for (const [name, to] of Object.entries(own.usingComponents || {})) using[name] = '/' + resolve(path, to).replace(/\.js$/, '')
  space.addComponentStaticConfig(path, { ...own, usingComponents: { ...BUILTIN, ...using } })
  space.addCompiledTemplate(path, { groupList: templates, content: templates[path] })
  style(path)
  space.componentEnv(path, ({ Component, Page, Behavior }) => {
    load(`${path}.js`, {
      Page: (o) => Page({ ...o, onLoad(...args) { count(this); o.onLoad.apply(this, args) } }),
      Behavior,
      Component: (o) => {
        const { attached, ...rest } = o.lifetimes || {}
        Component({ ...o, lifetimes: { ...rest, attached() { count(this); if (attached) attached.call(this) } } })
      },
    })
  })
}

for (const path of Object.keys(files)) if (/^(components|weapp)\/.*\.wxml$/.test(path)) define(path.slice(0, -5))
const manifest = JSON.parse(files['app.json'])
for (const path of manifest.pages) define(path)
load('app.js')

// 页面栈 ----------------------------------------------------------------
const associated = env.associateBackend(backend)
const pages = (window.pages = [])
function openPage(url) {
  const [path, search = ''] = url.replace(/^\//, '').split('?')
  const root = associated.createRoot('page', space, path)
  const placeholder = document.body.appendChild(document.createElement('div'))
  root.attach(document.body, placeholder)
  const element = root.getComponent().$$
  element.classList.add('harness-page')
  const page = root.get()
  pages.push({ page, root, element, url })
  // 微信给的参数没有解码。
  page.onLoad(Object.fromEntries(search.split('&').filter(Boolean).map((x) => x.split(/=(.*)/s).slice(0, 2))))
  if (page.onShow) page.onShow()
}
function closePages(delta, keep = 1) {
  for (let i = 0; i < delta && pages.length > keep; i++) {
    const { page, root, element } = pages.pop()
    if (page.onUnload) page.onUnload()
    glassEasel.Element.pretendDetached(root.getComponent())
    element.remove()
  }
}
window.back = () => closePages(1)

// 触摸 ------------------------------------------------------------------
const nodeOf = (target) => {
  for (let el = target; el; el = el.parentNode) if (el.__wxElement) return el.__wxElement
  return null
}
const starts = new Map()
const plain = (t) => ({ identifier: t.identifier, clientX: t.clientX, clientY: t.clientY, pageX: t.pageX, pageY: t.pageY, force: 1 })
const send = (target, type, detail, e) => {
  const node = nodeOf(target)
  if (!node) return false
  const event = new glassEasel.Event(type, detail, { bubbles: true, composed: true, extraFields: { touches: [...e.touches].map(plain), changedTouches: [...e.changedTouches].map(plain) } })
  glassEasel.Event.dispatchEvent(node, event)
  return event.propagationStopped()
}
for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
  document.addEventListener(type, (e) => {
    // `catch` 的节点拦住外面的滚动。
    if (send(e.target, type, {}, e) && e.cancelable) e.preventDefault()
    for (const t of e.changedTouches) {
      const start = starts.get(t.identifier)
      if (type === 'touchstart') starts.set(t.identifier, { x: t.clientX, y: t.clientY, tap: true })
      else if (start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) start.tap = false
      if (type === 'touchend' && start && start.tap) send(e.target, 'tap', { x: t.pageX, y: t.pageY }, e)
      if (type === 'touchend' || type === 'touchcancel') starts.delete(t.identifier)
    }
  }, { passive: false })
}

openPage('/' + manifest.pages[0] + (options.query || ''))
