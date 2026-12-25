// `nsh/host`：应用调用微信能力和收到微信事件的通道。
//   host.call('wx.login')                 任何 `wx.` 接口，回调式的变成 Promise
//   host.call('wx.setStorageSync', [键, 值])  同步接口有多个参数时给数组
//   host.call('名字', 参数)               weapp.json 的 `host` 模块里导出的函数
//   host.post('share', { title, path })   定下转发卡片
//   host.on('show' | 'hide' | …, 回调)

import { allowsHost, denied } from './access.ts'
import { address, emitter } from './device.ts'
import { promisify } from './config.ts'
import { frontBar, topPage } from './pages.ts'
import { statusBar } from './status-bar.ts'
import { config as settings } from './config.ts'
import { env } from '../core/tree.ts'
import { untracked } from '../core/reactive.ts'
import { systemDark } from '../core/env.ts'

/** 没有回调的接口：直接取返回值。其余的等回调，漏掉一个就永远等不到。 */
const SYNC = new RegExp(
  'Sync$|Manager$|^(report|create(?!BLE)|on[A-Z]|off[A-Z])|^(canIUse|nextTick|isVKSupport|rewriteRoute|arrayBufferToBase64|base64ToArrayBuffer|revokeBufferURL|requestIdleCallback|cancelIdleCallback' +
    '|postMessageToReferrer(Page|MiniProgram)|get(WindowInfo|DeviceInfo|AppBaseInfo|SystemSetting|AppAuthorizeSetting|MenuButtonBoundingClientRect|Performance|NFCAdapter|ApiCategory|XrFrameSystem))$',
)
/** 官方 `HOST_NAME_CHARS`。 */
const NAME = /^(?!.*\.\.)[\w.:-]{1,128}$/
/** 名字和授权都在进入宿主之前查。 */
function check(name: string) {
  if (!NAME.test(name)) throw new TypeError(`nsh/host: invalid function name ${JSON.stringify(String(name))} (1 to 128 of A-Z a-z 0-9 _ . : -, without \`..\`)`)
  if (!allowsHost(name)) throw denied(`nsh/host: \`${name}\` is not granted: add it to capabilities.host in nsh.json`, 'host', name)
}
const coded = (error: any) => (error?.code ? error : Object.assign(error instanceof Error ? error : new Error(String(error?.errMsg ?? error?.message ?? error)), { code: 'ERR_NSH_HOST_ERROR' }))
const events = emitter()
let module: Record<string, any> | null = null
export const setHostModule = (own: any) => void (module = own)
let share: any = null
export const hostEvent = events.emit

async function run(name: string, args: any) {
  if (name.startsWith('wx.')) {
    const api = name.slice(3)
    if (typeof wx[api] !== 'function') throw new Error(`这个基础库没有 ${name}`)
    if (SYNC.test(api)) return wx[api](...(Array.isArray(args) ? args : args === null || args === undefined ? [] : [args]))
    return promisify(api, args || {})
  }
  if (module && Object.prototype.hasOwnProperty.call(module, name)) return module[name](args, { wx, send: events.emit })
  throw new Error(`没有宿主方法 ${name}：以 "wx." 开头调用微信接口，或在 weapp.json 的 host 模块里导出它`)
}

export const host = {
  params: {} as Record<string, any>,
  available: () => true,
  on: events.on,
  async call(name: string, args?: any, options?: { timeout?: number }) {
    check(name)
    const reply = run(name, args).catch((error) => Promise.reject(coded(error)))
    if (!(options?.timeout > 0)) return reply
    let timer: any
    const late = new Promise((_, reject) => void (timer = setTimeout(() => reject(Object.assign(new Error(`nsh/host: ${name} timed out after ${options.timeout} ms`), { code: 'ETIMEDOUT' })), options.timeout)))
    return Promise.race([reply, late]).finally(() => clearTimeout(timer))
  },
  post(name: string, args?: any) {
    check(name)
    if (name === 'share') share = args
    else if (name === 'title') setTitle(String(args))
    else run(name, args).catch((error) => console.warn(`[nsh] host.post ${name}：${error.message}`))
  },
}

export function shareCard(from: string) {
  const card = share || {}
  return { title: card.title, imageUrl: card.imageUrl, path: `/pages/index/index?url=${encodeURIComponent(card.path ?? address.current ?? '/')}`, from }
}

let title: string | null = null
export function setTitle(next: string | null) {
  title = next
  showTitle()
}
export const showTitle = () => {
  // 屏自己的标题优先。
  const bar = frontBar()
  const now = bar.title ?? title
  if (now !== null && wx.setNavigationBarTitle) wx.setNavigationBarTitle({ title: now, fail() {} })
  colorBar(bar.colors)
}
/** 改过颜色的页面：换回默认时要写回去。 */
const colored = new WeakMap<object, string>()
function colorBar(colors: [string, string] | null) {
  const page = topPage()?.page
  if (!page || !wx.setNavigationBarColor) return
  let animation: any
  if (settings.navigation === 'custom') {
    // 状态栏压在应用的内容上，由应用定；微信画导航栏时，状态栏在导航栏里，颜色跟着底色走。
    const { foreground, animated } = statusBar()
    colors = foreground === 'light' ? ['#ffffff', '#000000'] : foreground === 'dark' ? ['#000000', '#ffffff'] : null
    if (animated) animation = { duration: 250, timingFunc: 'easeInOut' }
  }
  const [frontColor, backgroundColor] = colors || (env.dark ? ['#ffffff', '#111111'] : ['#000000', '#ffffff'])
  const key = `${frontColor}${backgroundColor}`
  // 没有自定颜色、深浅又和系统一致时，由微信按主题画。
  if (!colors && env.dark === untracked(systemDark) ? !colored.has(page) : colored.get(page) === key) return
  colored.set(page, key)
  wx.setNavigationBarColor({ frontColor, backgroundColor, ...(animation && { animation }), fail() {} })
}
