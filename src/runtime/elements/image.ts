// `image`：`object-fit` 换成 `<image>` 的 mode，染色用蒙版，SVG 的 `currentColor` 换成算好的颜色。

import { batch } from '../core/reactive.ts'
import { defineElement, emit, type Node } from '../core/node.ts'
import { env, inheritedColor, touch } from '../core/tree.ts'
import { isLive, paint, type Sheet } from '../style/css.ts'
import { mediaDenied } from '../services/access.ts'
import { embeddedSource, imageSource, isSvg, type Ink } from '../services/assets.ts'
import { remeasure } from '../services/measure.ts'
import { common } from './view.ts'

const MODES: Record<string, string> = { cover: 'aspectFill', contain: 'aspectFit', fill: 'scaleToFill', none: 'center', 'scale-down': 'aspectFit' }

function fraction(value: string, axis: number) {
  const names: Record<string, number> = axis ? { top: 0, center: 0.5, bottom: 1 } : { left: 0, center: 0.5, right: 1 }
  if (value in names) return { part: names[value], offset: 0 }
  const n = parseFloat(value)
  if (Number.isNaN(n)) return { part: 0.5, offset: 0 }
  return value.endsWith('%') ? { part: n / 100, offset: 0 } : { part: 0, offset: n }
}
/** `[left, top]` 的两段写法；单写 `top` 这类时补上居中。 */
function positions(value: string) {
  const words = (value || 'center').trim().split(/\s+/)
  if (words.length === 1) words.push('center')
  if (/^(top|bottom)$/.test(words[0]) || /^(left|right)$/.test(words[1])) words.reverse()
  return [fraction(words[0], 0), fraction(words[1], 1)]
}
export function placeImage(fit: string, position: string, natural: Size | null, box: Size | null): { mode: string; css: string } {
  const centered = !position || /^(center|50%)(\s+(center|50%))?$/.test(position)
  if (!natural || !box || !(natural.width > 0) || fit === 'fill' || (centered && fit !== 'scale-down' && fit !== 'none')) return { mode: MODES[fit] || 'aspectFill', css: '' }
  const [rw, rh] = [box.width / natural.width, box.height / natural.height]
  const scale = fit === 'cover' ? Math.max(rw, rh) : fit === 'contain' ? Math.min(rw, rh) : fit === 'scale-down' ? Math.min(1, rw, rh) : 1
  const [w, h] = [natural.width * scale, natural.height * scale]
  const [x, y] = positions(position)
  const px = (n: number) => `${+n.toFixed(2)}px`
  return { mode: 'scaleToFill', css: `left:${px((box.width - w) * x.part + x.offset)};top:${px((box.height - h) * y.part + y.offset)};width:${px(w)};height:${px(h)}` }
}

interface Size { width: number; height: number }
interface Picture { uri: string; natural: Size | null; loaded: boolean; settled: boolean; inherits: boolean; refused?: any; shown?: string; mask?: string; watched?: () => void }
const uriOf = (src: any): string => (typeof src === 'string' ? src : src?.url || '')
/** 按屏幕的像素比选的那个文件：不小于像素比的最小一份，没有就用最大的。1 倍的是文件本身。 */
export function variantOf(src: any, ratio: number): string {
  const uri = uriOf(src)
  if (!src?.scales?.length || !uri.startsWith('asset:/') || /[?#]/.test(uri)) return uri
  const scales = [...src.scales].sort((a, b) => a - b)
  const scale = scales.find((s) => s >= ratio) ?? scales.at(-1)
  if (scale === 1) return uri
  const [, stem, end = ''] = /^(.*\/[^/]+?)(\.[^./]*)?$/.exec(uri)
  return `${stem}@${scale}x${end}`
}

export function inkOf(node: Node, sheet: Sheet): Ink {
  const color = (v: any) => (v === undefined || v === 'currentColor' ? undefined : v === 'none' ? 'none' : paint(isLive(v) ? v.live() : v, env))
  node.sheet = sheet
  return { color: paint(inheritedColor(node), env), fill: color(sheet.fill), stroke: color(sheet.stroke), strokeWidth: sheet.strokeWidth }
}

function box(node: Node, sheet: Sheet, own: Picture) {
  const size: Size | null = own.natural
  if (!size) return
  // 没有给大小时用图片自己的；只给一边时按比例。
  const wide = sheet.width !== undefined && sheet.width !== 'auto'
  const high = sheet.height !== undefined && sheet.height !== 'auto'
  if ((wide && high) || sheet.aspectRatio !== undefined || sheet.position === 'absolute' || Number(sheet.flexGrow) > 0) return
  if (!wide && !high) {
    sheet.width = size.width
    sheet.maxWidth ??= '100%'
  }
  sheet.aspectRatio = size.width / size.height
}

defineElement('image', {
  kind: 'm',
  base: { overflow: 'hidden' },
  describe(node, out, sheet) {
    const p = node.props
    const uri = uriOf(p.src)
    const own: Picture = (node.own ||= { uri: '', natural: null, loaded: false, settled: false, inherits: false })
    if (own.uri !== uri) {
      Object.assign(own, { uri, natural: p.src?.size || null, loaded: false, settled: false, refused: mediaDenied('the image', uri), shown: '', mask: '' })
      if (uri) emitSoon(node, 'onLoadStart')
      if (own.refused) emitSoon(node, 'onError', { message: own.refused.message, code: own.refused.code })
    }
    // 换了像素比只换文件，不重新报。
    const file = variantOf(p.src, env.pixelRatio)
    common(node, out)
    own.inherits = isSvg(uri)
    const ink = own.inherits ? inkOf(node, sheet) : undefined
    const fit = sheet.objectFit || 'cover'
    const exact = fit === 'none' || fit === 'scale-down' || (sheet.objectPosition && !/^(center|50%)/.test(sheet.objectPosition))
    own.watched = exact ? () => touch(node) : undefined
    box(node, sheet, own)
    const { mode, css } = placeImage(fit, sheet.objectPosition, own.natural, node.rect)
    const extra: string[] = css ? [css] : []
    if (p.blurRadius > 0) extra.push(`filter:blur(${p.blurRadius}px)`)
    if (sheet.imageRendering === 'pixelated') extra.push('image-rendering:pixelated')
    if (p.fadeDuration > 0) extra.push(own.loaded ? `transition:opacity ${p.fadeDuration}ms linear` : 'opacity:0')
    // `blob:` 地址常在 `onLoad` 里作废：已经显示的图片留着。
    own.shown = own.refused ? '' : imageSource(file, ink) || own.shown || ''
    const m: any = { u: own.shown, m: mode, z: '', t: '', p: '', r: '' }
    if (sheet.tintColor !== undefined && m.u) {
      const size = { fill: '100% 100%', 'scale-down': 'contain', none: 'auto' }[fit as string] || fit
      own.mask = embeddedSource(file, ink) || own.mask
      const mask = `url("${own.mask}") ${sheet.objectPosition || 'center'} / ${size} no-repeat`
      m.t = `background-color:${paint(isLive(sheet.tintColor) ? sheet.tintColor.live() : sheet.tintColor, env)};-webkit-mask:${mask};mask:${mask}`
      extra.push('opacity:0')
    }
    m.z = extra.join(';')
    if (p.placeholder && !own.settled && !mediaDenied('the placeholder', uriOf(p.placeholder))) {
      m.p = imageSource(variantOf(p.placeholder, env.pixelRatio), ink)
      m.r = placeImage(fit, sheet.objectPosition, null, null).mode
    }
    out.m = m
  },
})

export const emitSoon = (node: Node, name: string, detail?: any) => void Promise.resolve().then(() => node.mounted && batch(() => emit(node, name, detail)))

export const images = {
  loaded(node: Node, detail: any) {
    const own: Picture = node.own
    if (!own) return
    own.loaded = true
    // 打包进来的图片，大小按点写在源里，和选了哪一份无关。
    own.natural = node.props.src?.size || { width: Number(detail.width) || 0, height: Number(detail.height) || 0 }
    setTimeout(() => {
      own.settled = true
      if (node.mounted) touch(node)
    }, node.props.fadeDuration || 0)
    touch(node)
    remeasure()
    batch(() => {
      emit(node, 'onLoad', { size: { ...own.natural } })
      emit(node, 'onLoadEnd')
    })
  },
  failed(node: Node, detail: any) {
    const own: Picture = node.own
    if (!own) return
    batch(() => {
      emit(node, 'onError', { message: `图片没有装上 ${own.uri.slice(0, 200)}：${detail?.errMsg || ''}` })
      emit(node, 'onLoadEnd')
    })
  },
}
