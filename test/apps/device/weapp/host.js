// weapp.json 的 host 模块：应用用 host.call("startup") 等取微信才有的数据。
// 接口或指标不存在时给 null，不给 0。
const has = (name) => typeof wx[name] === 'function'
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// 报错 ------------------------------------------------------------------

const errors = []
const note = (error) => errors.length < 20 && errors.push(String((error && (error.message || error.errMsg)) || error).slice(0, 300))
if (has('onError')) wx.onError(note)
if (has('onUnhandledRejection')) wx.onUnhandledRejection(({ reason }) => note(reason))
// 事件处理函数里的错误只写进日志。
try {
  const { error } = console
  console.error = (...args) => {
    note(args.map((x) => (x && x.message) || String(x)).join(' '))
    error.apply(console, args)
  }
} catch (error) {
  // 不能改 console 的基础库：只收上面两种。
}
exports.errors = () => errors

// 环境 ------------------------------------------------------------------

/** 只留下内核的版本：完整的 UserAgent 里有 AppID。 */
const kernelOf = (agent) => (String(agent || '').match(/\b(Chrome|XWEB|AppleWebKit|Version)\/[\d.]+/g) || []).join(' ') || null
/** 2.30.4 以前只返回 Promise，之后也接受回调；等不到时算没有。 */
const userAgent = () =>
  new Promise((done) => {
    if (!has('getRendererUserAgent')) return done(null)
    const take = (r) => done(r && typeof r === 'object' ? r.userAgent : r)
    setTimeout(() => done(null), 3000)
    const reply = wx.getRendererUserAgent({ success: take, fail: () => done(null) })
    if (reply && reply.then) reply.then(take, () => done(null))
  })
exports.environment = async () => {
  const old = has('getDeviceInfo') && has('getAppBaseInfo') ? {} : wx.getSystemInfoSync()
  const device = has('getDeviceInfo') ? wx.getDeviceInfo() : old
  const base = has('getAppBaseInfo') ? wx.getAppBaseInfo() : old
  const text = (value) => (value === undefined || value === '' ? null : value)
  return { brand: text(device.brand), model: text(device.model), system: text(device.system), platform: text(device.platform), wechat: text(base.version), sdk: text(base.SDKVersion), webview: kernelOf(await userAgent()) }
}

// 启动 ------------------------------------------------------------------

const METRICS = ['appLaunch', 'evaluateScript', 'firstRender']
/** 首页的耗时（毫秒）。`firstRender` 在首屏画完后才有，最多等 3 秒。 */
exports.startup = async () => {
  const performance = has('getPerformance') ? wx.getPerformance() : null
  const all = () => (performance && performance.getEntries ? Array.from(performance.getEntries() || []) : [])
  const first = (name) => all().find((entry) => entry.name === name && typeof entry.duration === 'number')
  for (let i = 0; performance && i < 15 && !METRICS.every(first); i++) await sleep(200)
  return Object.fromEntries(METRICS.map((name) => [name, first(name) ? Math.round(first(name).duration) : null]))
}

// 按键 ------------------------------------------------------------------

/** 只报告这些键的名字，不报告打了什么字。 */
const NAMED = /^(Control|Meta|Shift|Alt|Tab|Enter|Escape|Esc|Arrow(Up|Down|Left|Right)|Home|End|Backspace)$/
let listening = false
exports.keys = (args, { send }) => {
  if (!has('onKeyDown')) return false
  if (!listening) {
    listening = true
    wx.onKeyDown(({ key }) => send('key', { key: NAMED.test(key) ? key : '其他', down: true }))
    if (has('onKeyUp')) wx.onKeyUp(({ key }) => send('key', { key: NAMED.test(key) ? key : '其他', down: false }))
  }
  return true
}

// 录音 ------------------------------------------------------------------

let recorder = null
let waiting = null
/** 录 3 秒，返回时长和临时文件。 */
exports.record = () =>
  new Promise((resolve, reject) => {
    if (!has('getRecorderManager')) return reject(new Error('没有 wx.getRecorderManager'))
    waiting = { resolve, reject }
    if (!recorder) {
      recorder = wx.getRecorderManager()
      recorder.onStop((r) => waiting.resolve({ path: r.tempFilePath, ms: r.duration }))
      recorder.onError((e) => waiting.reject(new Error(e.errMsg || '录音失败')))
    }
    recorder.start({ duration: 3000, format: 'mp3' })
  })
exports.replay = ({ path }) => {
  const player = wx.createInnerAudioContext()
  player.src = path
  player.onEnded(() => player.destroy())
  player.play()
}
