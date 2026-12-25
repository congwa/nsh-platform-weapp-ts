// 在画布上画 CSS 的背景：底色和 `linear-gradient`、`repeating-linear-gradient`、`radial-gradient`。

import { splitTop } from './color.ts'
import { gradientOf, isLive, paint, resolveColors, type Env, type Sheet } from './css.ts'

export interface Box { x: number; y: number; width: number; height: number }
interface Stop { color: string; at: number | null }

const plain = (v: any) => (isLive(v) ? v.live() : v)

function stopsOf(parts: string[], length: number): Stop[] {
  const at = (text: string) => (text.endsWith('%') ? parseFloat(text) / 100 : parseFloat(text) / (length || 1))
  const out: Stop[] = []
  for (const part of parts) {
    const [color, ...places] = splitTop(part, ' ')
    if (!places.length) out.push({ color, at: null })
    for (const place of places) out.push({ color, at: at(place) })
  }
  if (!out.length) return out
  out[0].at ??= 0
  out[out.length - 1].at ??= 1
  let top = out[0].at
  for (const s of out) if (s.at !== null) top = s.at = Math.max(top, s.at)
  // 没写位置的在前后两个之间平分。
  for (let i = 1; i < out.length; i++) {
    if (out[i].at !== null) continue
    let end = i
    while (out[end].at === null) end++
    const from = out[i - 1].at
    for (let k = i; k < end; k++) out[k].at = from + ((out[end].at - from) * (k - i + 1)) / (end - i + 1)
  }
  return out
}

/** 重复的渐变在整条线上铺开。 */
function repeated(stops: Stop[]): Stop[] {
  const from = stops[0]?.at ?? 0
  const span = (stops[stops.length - 1]?.at ?? 0) - from
  if (!(span > 0) || span * 500 < 1) return stops
  const out: Stop[] = []
  for (let k = Math.floor(-from / span) - 1; from + k * span < 1; k++) for (const s of stops) out.push({ color: s.color, at: s.at + k * span })
  return out.filter((s) => s.at >= 0 && s.at <= 1)
}

function gradient(cx: any, text: string, box: Box): any | null {
  const call = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/s.exec(text.trim())
  if (!call) return null
  const { x, y, width: w, height: h } = box
  const parts = splitTop(call[3])
  let made: any
  let stops: Stop[]
  if (call[2] === 'linear') {
    let turn = Math.PI
    const turned = /^(-?[\d.]+)(deg|turn|rad)$/.exec(parts[0])
    const side = /^to (.+)$/.exec(parts[0])
    if (turned) turn = Number(turned[1]) * ({ deg: Math.PI / 180, turn: 2 * Math.PI, rad: 1 } as any)[turned[2]]
    else if (side) {
      const has = (name: string) => side[1].includes(name)
      const corner = Math.atan2(h, w)
      if (has('top')) turn = has('right') ? corner : has('left') ? -corner : 0
      else if (has('bottom')) turn = has('right') ? Math.PI - corner : has('left') ? Math.PI + corner : Math.PI
      else turn = has('right') ? Math.PI / 2 : -Math.PI / 2
    }
    if (turned || side) parts.shift()
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)]
    const length = Math.abs(w * sin) + Math.abs(h * cos)
    const [mx, my] = [x + w / 2, y + h / 2]
    stops = stopsOf(parts, length)
    made = cx.createLinearGradient(mx - (sin * length) / 2, my + (cos * length) / 2, mx + (sin * length) / 2, my - (cos * length) / 2)
  } else {
    const place = /(?:^|\s)at (.+)$/.exec(parts[0])
    const [px, py] = place ? splitTop(place[1], ' ') : []
    const along = (v: string | undefined, size: number) => (!v || v === 'center' ? size / 2 : v === 'left' || v === 'top' ? 0 : v === 'right' || v === 'bottom' ? size : v.endsWith('%') ? (parseFloat(v) / 100) * size : parseFloat(v))
    if (place || /^(circle|ellipse|closest|farthest)/.test(parts[0])) parts.shift()
    const [cxAt, cyAt] = [along(px, w), along(py, h)]
    const radius = Math.hypot(Math.max(cxAt, w - cxAt), Math.max(cyAt, h - cyAt))
    stops = stopsOf(parts, radius)
    made = cx.createRadialGradient(x + cxAt, y + cyAt, 0, x + cxAt, y + cyAt, Math.max(radius, 0.01))
  }
  for (const s of call[1] ? repeated(stops) : stops) made.addColorStop(s.at, s.color)
  return made
}

/** 用 `sheet` 的背景填满当前路径，渐变按 `box` 定位。 */
export function fillBackground(cx: any, sheet: Sheet, box: Box, env: Env) {
  const color = plain(sheet.backgroundColor)
  if (color !== undefined && color !== 'transparent') {
    cx.fillStyle = paint(color, env)
    cx.fill()
  }
  const image = sheet.backgroundImage ? resolveColors(String(plain(sheet.backgroundImage)), env) : gradientOf(sheet)
  if (!image || image === 'none' || !(box.width > 0 && box.height > 0)) return
  for (const layer of splitTop(image).reverse()) {
    const made = gradient(cx, layer, box)
    if (!made) continue
    cx.fillStyle = made
    cx.fill()
  }
}
