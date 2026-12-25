// 环境和平台信息（`nsh` 里的 `windowSize`、`platform` 等）。

import { computed, context, signal } from '../core/reactive.ts'
import * as environment from '../core/env.ts'
import { env } from '../core/tree.ts'
import { type } from '../services/check.ts'
import { config } from '../services/config.ts'
import { hexColor, parseColor } from '../style/color.ts'

export { colorScheme, fontScale, keyboardFrame, lifecycle, locale, localeSettings, network, pixelRatio, reduceMotion, safeArea, setTheme, wakeCount, windowSize } from '../core/env.ts'

/** 主题令牌的值。颜色总是写成 `#rrggbbaa`。 */
export function token(name: string) {
  const value = environment.token(name)
  const color = typeof value === 'string' ? parseColor(value) : null
  return color ? hexColor(color) : value
}

export function setColorScheme(scheme: any) {
  if (!['light', 'dark', 'system'].includes(scheme)) throw new TypeError('setColorScheme: 要给 "light"、"dark" 或 "system"')
  environment.setColorScheme(scheme)
}
export function setFontScale(scale: any) {
  if (scale !== 'system' && !(typeof scale === 'number' && scale > 0 && scale < Infinity)) throw new TypeError('setFontScale: 要给大于 0 的数或 "system"')
  environment.setFontScale(scale)
}

const insets = context<any>(environment.safeArea)
export const InsetsProvider = insets.Provider
export const safeAreaInsets = () => insets()

export const horizontalSizeClass = computed(() => (environment.windowSize().width >= 600 ? 'regular' : 'compact'))
export const verticalSizeClass = computed(() => (environment.windowSize().height >= 480 ? 'regular' : 'compact'))
const constant = <T>(value: T) => () => value
export const reservedRegions = constant([] as any[])
export const accentColor = constant(null)
export const fpsEnabled = constant(false)
export const perfStats = constant(null)
export const inputModality = signal<'keyboard' | 'pointer' | null>(null)
/** 微信不告诉小程序读屏有没有打开。 */
export const screenReaderEnabled = constant(false)
export const shadersAvailable = constant(false)
export const setFpsEnabled = (_on: boolean) => {}
export const setFpsMode = (_mode: string) => {}
export function setSnapToWindowMargin(points: number) {
  if (!(typeof points === 'number' && points >= 0 && points < Infinity)) throw type('setSnapToWindowMargin：要给不小于 0 的数')
  env.snapMargin = points
}

export const platform = {
  /** 界面由微信的 WebView 画，所以 `os` 是 `web`；认小程序用 `name`。 */
  name: 'weapp',
  os: 'web',
  get version() { return environment.device.version },
  get idiom() { return environment.device.idiom },
  get desktop() { return environment.device.idiom === 'desktop' },
  catalyst: false,
  select(spec: any) {
    if (!spec || typeof spec !== 'object') return undefined
    for (const key of ['weapp', 'web', platform.desktop ? 'desktop' : 'mobile', 'default']) if (spec[key] !== undefined) return spec[key]
    return undefined
  },
}

export const appInfo = () => {
  const { id, name, version, build } = environment.app
  return { id: id ?? config.id, name: name ?? config.name, version: version ?? config.version, build, development: config.development }
}
