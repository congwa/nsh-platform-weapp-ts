// `video`、`webview` 和 `nativeComponent`。

import { batch } from '../core/reactive.ts'
import { defineCommands, defineElement, emit, type Node } from '../core/node.ts'
import { locateHost, touch, warnOnce } from '../core/tree.ts'
import { mediaDenied } from '../services/access.ts'
import { imageSource } from '../services/assets.ts'
import { config } from '../services/config.ts'
import { emitSoon } from './image.ts'
import { common } from './view.ts'

interface Playing { currentTime: number; duration: number; at: number; buffering: boolean; paused: boolean }

/** 没有登记的地址不装，报 `onError`；同一个地址只报一次。 */
function source(node: Node, key: 'src' | 'poster', what: string): string {
  const uri = node.props[key] || ''
  const refused = mediaDenied(what, uri)
  if (refused && node.own[key] !== uri) emitSoon(node, 'onError', { message: refused.message, code: refused.code })
  node.own[key] = uri
  return refused ? '' : imageSource(uri)
}

const context = (node: Node, use: (player: any) => void) => {
  const host = node.mounted && locateHost(node)
  if (host) use(wx.createVideoContext(`d${node.id}`, host))
}

defineElement('video', {
  kind: 'd',
  base: { overflow: 'hidden' },
  describe(node, out, sheet) {
    const p = node.props
    node.own ||= { currentTime: 0, duration: 0, at: 0, buffering: false, paused: !!p.paused }
    common(node, out)
    if (sheet.height === undefined && sheet.aspectRatio === undefined && !(Number(sheet.flexGrow) > 0)) sheet.aspectRatio = 16 / 9
    out.d = { u: source(node, 'src', 'the video'), p: source(node, 'poster', 'the poster'), m: !!p.muted || p.volume === 0, l: !!p.repeat, a: !p.paused, c: !!p.controls, o: ({ cover: 'cover', fill: 'fill' } as any)[sheet.objectFit] || 'contain' }
  },
  prop(node, name, value) {
    if (!node.mounted) return
    if (name === 'paused') context(node, (player) => (value ? player.pause() : player.play()))
    if (name === 'rate' && value) context(node, (player) => player.playbackRate(value))
  },
})
defineCommands('video', { seek: (node, seconds) => context(node, (player) => player.seek(seconds)) })

export function videoEvent(node: Node, type: string, detail: any) {
  const own: Playing = node.own
  if (!own) return
  const buffer = (on: boolean) => {
    if (own.buffering === on) return
    own.buffering = on
    emit(node, 'onBuffer', { isBuffering: on })
  }
  batch(() => {
    switch (type) {
      case 'loadedmetadata':
        own.duration = detail.duration || 0
        emit(node, 'onLoad', { duration: own.duration, size: { width: detail.width || 0, height: detail.height || 0 } })
        if (node.props.rate) context(node, (player) => player.playbackRate(node.props.rate))
        return
      case 'timeupdate': {
        buffer(false)
        own.currentTime = detail.currentTime
        own.duration = detail.duration || own.duration
        const now = Date.now()
        if (now - own.at < (node.props.progressUpdateInterval ?? 250)) return
        own.at = now
        emit(node, 'onProgress', { currentTime: own.currentTime, duration: own.duration })
        return
      }
      case 'pause':
        emit(node, 'onProgress', { currentTime: own.currentTime, duration: own.duration })
        return
      case 'waiting':
        buffer(true)
        return
      case 'ended':
        emit(node, 'onEnd')
        return
      case 'error':
        emit(node, 'onError', { message: detail?.errMsg || '视频没有装上' })
    }
  })
}

/** 微信的 `<web-view>` 铺满整个页面，不能放进布局里：显示地址，点了打开。 */
defineElement('webview', {
  kind: 'v',
  attach: () => warnOnce('webview', '小程序的网页组件只能铺满整个页面：<WebView> 显示为空，用 openUrl 在单独的页面打开'),
})

const pascal = (name: string) => name[0].toUpperCase() + name.slice(1)

/** 应用登记的小程序组件（weapp.json 的 `components`）。 */
defineElement('native', {
  kind: 'n',
  describe(node, out, sheet) {
    node.own ||= { command: null, serial: 0, size: null }
    common(node, out)
    const { name, props } = node.props
    if (!config.components.includes(name)) warnOnce(`native:${name}`, `没有登记小程序组件 ${name}：在 weapp.json 的 components 里写上它`)
    const { size } = node.own
    if (size) {
      sheet.width ??= size.width
      sheet.height ??= size.height
    }
    out.p = { t: name, p: props || {}, c: node.own.command }
  },
})
defineCommands('native', {
  native(node, { name, args }) {
    node.own ||= { command: null, serial: 0, size: null }
    node.own.command = { id: ++node.own.serial, name, args: args ?? null }
    touch(node)
  },
})
export const natives = {
  event(node: Node, { name, data }: any) {
    batch(() => emit(node, `on${pascal(String(name))}`, data === undefined ? null : data))
  },
  sized(node: Node, size: any) {
    node.own.size = size
    touch(node)
  },
}
