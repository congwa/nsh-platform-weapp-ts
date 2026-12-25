// `nsh` 模块。

export { batch, cleanup, computedOrLoad as computed, context, effect, ErrorBoundary, linkedSignal, Loading, resource, signal, split, untracked } from '../core/reactive.ts'
export { mount } from '../core/rt.ts'
export * from './device.ts'
export { Canvas, gpuView, Image, nativeComponent, nativeModule, Overlay, ScreenEffect, ScreenTransition, Scroll, Shader, ShaderEffect, ShaderTransition, Text, Video, View, WebView } from './components.ts'
export { List } from '../elements/list.ts'
export { CanvasGradient, CanvasRenderingContext2D, Path2D } from './painter.ts'
export { OffscreenCanvas } from './offscreen.ts'
export { Animated, AnimatedNode, AnimatedValue, createAnimatedValue, createMotion, LayoutAnimation, motions } from '../motion/animated.ts'
export { Easing } from '../motion/easing.ts'
export { PanResponder } from '../input/responder.ts'
export { AudioPlayer, Sound } from '../services/audio.ts'
export { MediaSession, Notifications, Picker, Storage, UrlScheme } from '../services/device.ts'
export { host } from '../services/host.ts'
export { keymap } from './keymap.ts'

import { dismissKeyboard } from '../elements/input.ts'
import { guard, openDenied } from '../services/access.ts'
import { familyIn, loadFont } from '../services/assets.ts'
import * as device from '../services/device.ts'

/** 平台自己的复制、粘贴不经过这里，不受应用的登记影响。 */
export const Clipboard = /* @__PURE__ */ guard('clipboard', device.Clipboard)
export function openUrl(url: string): Promise<{ opened: boolean }> {
  const error = openDenied(String(url))
  return error ? Promise.reject(error) : device.openUrl(url)
}
export const Keyboard = { dismiss: dismissKeyboard }
/** 微信没有给读屏发通知、移焦点的接口。 */
export const announce = (_message: string) => {}
export const setAccessibilityFocus = (_node: any) => {}

let fonts = 0
export const registerFont = (source: string | Uint8Array) => loadFont(familyIn(source) || `nsh-font-${++fonts}`, source).then((family) => ({ family }))
