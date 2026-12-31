// 环境：窗口、安全区、深浅色、语言、网络、前后台、键盘。
// 值放在信号里，样式用的一份写进 `env`。

import { batch, computed, context, signal, untracked } from './reactive.ts'
import { config, device } from '../services/config.ts'
import { env, root, touchAll } from './tree.ts'
import { installTailwind } from '../style/tailwind.ts'
import { installTheme, setTheme as changeTheme, themeVersion, tokenValue } from '../style/theme.ts'

const NETWORKS: Record<string, string> = { wifi: 'wifi', '2g': 'cellular', '3g': 'cellular', '4g': 'cellular', '5g': 'cellular', none: 'none', unknown: 'unknown' }
const TAGS: Record<string, string> = { zh_CN: 'zh-CN', zh_TW: 'zh-TW', zh_HK: 'zh-HK', en: 'en-US' }
const RTL = /^(ar|fa|he|iw|ur|ps|sd|ug|yi)\b/

export interface Edges { top: number; right: number; bottom: number; left: number }
const sameEdges = (a: Edges, b: Edges) => a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left

export const windowSize = signal({ width: 375, height: 667 }, { equals: (a, b) => a.width === b.width && a.height === b.height })
export const safeArea = signal<Edges>({ top: 0, right: 0, bottom: 0, left: 0 }, { equals: sameEdges })
export const keyboardFrame = signal({ height: 0, duration: 0 }, { equals: (a, b) => a.height === b.height })
export const pixelRatio = signal(2)
export const lifecycle = signal<'active' | 'inactive' | 'background'>('active')
/** 在 `<Window>` 里面。 */
export const inWindow = context(false)
export const wakeCount = signal(0)
export const network = signal({ online: true, kind: 'unknown', expensive: false, constrained: false, cellularData: 'unknown' })
export const reduceMotion = signal(false)
export const systemDark = signal(false)
const chosenScheme = signal<'light' | 'dark' | 'system'>('system')
const systemFontScale = signal(1)
const chosenFontScale = signal<number | 'system'>('system')
const systemLocale = signal('zh-CN')
export const chosenLocale = signal<string | null>(null)

export const colorScheme = computed<'light' | 'dark'>(() => (chosenScheme() === 'system' ? (systemDark() ? 'dark' : 'light') : (chosenScheme() as 'light' | 'dark')))
export const fontScale = computed(() => (chosenFontScale() === 'system' ? systemFontScale() : (chosenFontScale() as number)))
export const locale = computed(() => chosenLocale() ?? systemLocale())
export const systemLanguage = systemLocale
let shownIn: (languages: string[]) => string = (languages) => languages[0]
/** 应用的文字用哪种语言显示：`nsh/i18n` 有了翻译以后由它回答。 */
export const setShownIn = (fn: typeof shownIn) => void (shownIn = fn)
/** 书写方向：应用自己选了语言就按它，不然按文字实际显示的语言（系统是阿拉伯语、应用只有英文时从左到右）。 */
const rightToLeft = () => RTL.test(chosenLocale() ?? shownIn(localeSettings().languages))

export { device }

const hourCycle = () => {
  try {
    return Intl.DateTimeFormat(untracked(systemLocale), { hour: 'numeric' }).resolvedOptions().hourCycle || 'h23'
  } catch {
    return 'h23'
  }
}
function timeZone() {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (zone) return zone
  } catch {
    // 逻辑层没有 Intl：用固定偏移的时区名。
  }
  const hours = -new Date().getTimezoneOffset() / 60
  if (hours === 8) return 'Asia/Shanghai'
  if (hours === 0 || !Number.isInteger(hours)) return 'UTC'
  return `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`
}
export const localeSettings = computed(() => {
  const tag = locale()
  const us = tag.endsWith('-US')
  return {
    languages: [tag],
    timeZone: timeZone(),
    hourCycle: us ? 'h12' : hourCycle(),
    shortDatePattern: us ? 'M/d/y' : tag.startsWith('zh') ? 'y/M/d' : 'dd/MM/y',
    firstDayOfWeek: us ? 7 : 1,
    measurementSystem: us ? 'us' : 'metric',
    temperatureUnit: us ? 'fahrenheit' : 'celsius',
  }
})

function read() {
  let system: any = null
  const old = () => (system ||= wx.getSystemInfoSync())
  const win = wx.getWindowInfo ? wx.getWindowInfo() : old()
  const base = wx.getAppBaseInfo ? wx.getAppBaseInfo() : old()
  const info = wx.getDeviceInfo ? wx.getDeviceInfo() : old()
  const safe = win.safeArea
  const custom = config.navigation === 'custom'
  batch(() => {
    windowSize.set({ width: win.windowWidth, height: win.windowHeight })
    pixelRatio.set(win.pixelRatio || 1)
    // 系统导航栏在时，页面区域从它下面开始。
    safeArea.set(
      safe
        ? { top: custom ? Math.max(0, safe.top) : 0, right: Math.max(0, (win.screenWidth || win.windowWidth) - safe.right), bottom: Math.max(0, (win.screenHeight || win.windowHeight) - safe.bottom), left: Math.max(0, safe.left) }
        : { top: 0, right: 0, bottom: 0, left: 0 },
    )
    systemDark.set(base.theme === 'dark')
    systemLocale.set(TAGS[base.language] || String(base.language || 'zh-CN').replace('_', '-'))
    systemFontScale.set(config.followFontSize && base.fontSizeSetting ? Math.round((base.fontSizeSetting / 16) * 100) / 100 : 1)
  })
  device.platform = info.platform || 'devtools'
  device.system = info.system || ''
  device.version = (/[\d.]+/.exec(info.system || '') || [''])[0]
  device.statusBar = win.statusBarHeight || 0
  const shortest = Math.min(win.windowWidth, win.windowHeight)
  device.idiom = device.platform === 'windows' || device.platform === 'mac' ? 'desktop' : shortest >= 600 ? 'pad' : 'phone'
  try {
    const r = wx.getMenuButtonBoundingClientRect()
    device.capsule = { left: r.left, top: r.top, width: r.width, height: r.height }
  } catch {
    device.capsule = null
  }
}

/** 样式用的环境跟着信号走；变了就重算全部节点。 */
export function syncEnv(): boolean {
  const size = untracked(windowSize)
  const inset = untracked(safeArea)
  const next = {
    dark: untracked(colorScheme) === 'dark',
    width: size.width,
    height: size.height,
    rtl: untracked(rightToLeft),
    reduceMotion: untracked(reduceMotion),
    fontScale: untracked(fontScale),
    pixelRatio: untracked(pixelRatio),
  }
  const insets: Record<string, number> = { 'keyboard-inset-height': untracked(keyboardFrame).height, 'titlebar-area-height': 0, 'titlebar-area-x': 0, 'titlebar-area-y': 0, 'titlebar-area-width': size.width }
  for (const side of ['top', 'right', 'bottom', 'left'] as const) insets[`safe-area-inset-${side}`] = inset[side]
  const key = JSON.stringify([next, insets, untracked(themeVersion)])
  if (key === synced) return false
  synced = key
  Object.assign(env, next, { insets })
  if (root) touchAll()
  return true
}
let synced = ''

export const setColorScheme = (scheme: any) => chosenScheme.set(['light', 'dark'].includes(scheme) ? scheme : 'system')
export const setFontScale = (scale: any) => chosenFontScale.set(typeof scale === 'number' && scale > 0 ? scale : 'system')
export const setTheme = (theme: any) => changeTheme(theme)
export function token(name: string) {
  themeVersion()
  return tokenValue(name, colorScheme() === 'dark')
}

const listeners: [string, any][] = []

export function startEnv() {
  read()
  const on = (name: string, listener: any) => {
    if (typeof wx[`on${name}`] !== 'function') return
    wx[`on${name}`](listener)
    listeners.push([`off${name}`, listener])
  }
  on('WindowResize', read)
  on('ThemeChange', ({ theme }: any) => systemDark.set(theme === 'dark'))
  const online = (type: string) => {
    const kind = NETWORKS[type] || 'other'
    network.set({ online: kind !== 'none', kind, expensive: kind === 'cellular', constrained: false, cellularData: 'unknown' })
  }
  on('NetworkStatusChange', ({ networkType, isConnected }: any) => online(isConnected === false ? 'none' : networkType))
  if (config.keyboard === 'resize') on('KeyboardHeightChange', ({ height, duration }: any) => keyboardFrame.set({ height, duration: duration || 250 }))
  on('AppShow', () => {
    batch(() => {
      if (untracked(lifecycle) === 'background') wakeCount.update((n) => n + 1)
      lifecycle.set('active')
    })
  })
  on('AppHide', () => lifecycle.set('background'))
  if (wx.getNetworkType) wx.getNetworkType({ success: (r: any) => online(r.networkType) })
  synced = ''
  syncEnv()
}

/** 应用关掉时运行。 */
export const onStop: (() => void)[] = []

export function stopEnv() {
  for (const fn of onStop) fn()
  for (const [name, listener] of listeners.splice(0)) if (typeof wx[name] === 'function') wx[name](listener)
}

// `nsh:rt` 的 `setup`：主题、Tailwind 配置和应用信息 --------------------------------

export const app = { id: null as string | null, name: null as string | null, version: null as string | null, build: null as any, statusBar: null as any }

export function setup(tailwind: string | null, theme: string | null, scheme?: string | null, statusBar?: string | null, info?: string | null) {
  if (typeof theme === 'string') installTheme(JSON.parse(theme))
  installTailwind(typeof tailwind === 'string' ? JSON.parse(tailwind) : null)
  if (scheme) setColorScheme(scheme)
  app.statusBar = typeof statusBar === 'string' ? JSON.parse(statusBar) : null
  if (info) {
    const { id, name, version, build } = JSON.parse(info)
    Object.assign(app, { id: id ?? null, name: name ?? null, version: version ?? null, build: build ?? null })
  }
  synced = ''
}
