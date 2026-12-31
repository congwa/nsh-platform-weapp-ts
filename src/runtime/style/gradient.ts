// 在画布上画 CSS 的背景：底色和 `linear-gradient`、`repeating-linear-gradient`、`radial-gradient`。

import { formatColor, mix, parseColor, splitTop } from './color.ts'
import { gradientOf, isLive, paint, resolveColors, type Env, type Sheet } from './css.ts'

export interface Box { x: number; y: number; width: number; height: number }
interface Stop { color: string; at: number | null }

const plain = (v: any) => (isLive(v) ? v.live() : v)

const lengthOf = (text: string) => parseFloat(text) * (text.endsWith('rem') ? 16 : 1)

function stopsOf(parts: string[], length: number): Stop[] {
  const at = (text: string) => (text.endsWith('%') ? parseFloat(text) / 100 : lengthOf(text) / (length || 1))
  const out: Stop[] = []
  for (const part of parts) {
    const [color, ...places] = splitTop(part, ' ')
    if (!places.length) out.push({ color, at: null })
    for (const place of places) out.push({ color, at: at(place) })
  }
  if (!out.length) return out
  out[0].at ??= 0
  out[out.length - 1].at ??= 1
  let top = 0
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

/** 重复的渐变在 `0..reach` 上铺开，两头各多一份。一份太短时只画一遍。 */
function repeated(stops: Stop[], reach: number): Stop[] | null {
  const from = stops[0]?.at ?? 0
  const last = stops[stops.length - 1]?.at ?? 0
  const span = last - from
  if (!(span > 1e-4)) return null
  const [start, end] = [Math.floor(-last / span), Math.ceil((reach - from) / span)]
  if ((end - start + 1) * stops.length > 16384) return null
  const out: Stop[] = []
  // 小数误差会让下一份的开头排到上一份的结尾前面一点点。
  let top = -Infinity
  for (let k = start; k <= end; k++) for (const s of stops) out.push({ color: s.color, at: (top = Math.max(top, s.at + k * span)) })
  return out
}

/** 只留 `0..reach` 里的，两头换成那里的颜色：画布的渐变不收范围外的位置。 */
function cut(stops: Stop[], reach: number): Stop[] {
  if (!stops.length) return stops
  const hair = reach * 1e-6
  const inside = (test: (at: number) => boolean) => {
    const i = stops.findIndex((s) => !test(s.at))
    return i < 0 ? stops.length : i
  }
  const start = inside((at) => at <= hair)
  const end = inside((at) => at < reach - hair)
  const colorAt = (t: number, next: number) => {
    const [a, b] = [stops[next - 1], stops[next]]
    if (!a || !b) return (a || b).color
    const [p, q] = [parseColor(a.color), parseColor(b.color)]
    return p && q ? formatColor(mix(p, q, Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at))))) : a.color
  }
  return [{ color: colorAt(0, start), at: 0 }, ...stops.slice(start, end), { color: colorAt(reach, end), at: reach }]
}

const SIZES = ['closest-side', 'closest-corner', 'farthest-side', 'farthest-corner']
interface Circle { x: number; y: number; radius: number; explicit: boolean }

/** `radial-gradient` 的形状。写错的和椭圆（画布的渐变只能是圆）返回 null。 */
function circleOf(text: string, w: number, h: number): Circle | null {
  const [shape, place, ...more] = ` ${text} `.split(/\sat\s/)
  if (more.length) return null
  let kind = ''
  let size = ''
  let radii: string[] = []
  const words = splitTop(shape, ' ')
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if ((word === 'circle' || word === 'ellipse') && !kind) kind = word
    else if (size) return null
    else if (SIZES.includes(word)) size = word
    else if (NUMBER.test(word)) {
      radii = NUMBER.test(words[i + 1]) ? [word, words[++i]] : [word]
      size = 'radii'
    } else return null
  }
  if (radii.some((r) => parseFloat(r) < 0) || (radii.length === 1 && radii[0].endsWith('%'))) return null
  // 一个长度是圆，两个是椭圆；都没写也是椭圆。
  if ((kind || (radii.length === 1 ? 'circle' : 'ellipse')) !== 'circle' || radii.length === 2) return null
  let [px, py = 'center', extra] = place === undefined ? ['center'] : splitTop(place, ' ')
  if (!px || extra) return null
  if (/^(top|bottom)$/.test(px) || /^(left|right)$/.test(py)) [px, py] = [py, px]
  const along = (v: string, names: string[], full: number) => {
    const i = names.indexOf(v)
    return i >= 0 ? (i * full) / 2 : NUMBER.test(v) ? (v.endsWith('%') ? (parseFloat(v) / 100) * full : lengthOf(v)) : NaN
  }
  const [x, y] = [along(px, ['left', 'center', 'right'], w), along(py, ['top', 'center', 'bottom'], h)]
  if (Number.isNaN(x) || Number.isNaN(y)) return null
  const sides = [x, w - x, y, h - y].map(Math.abs)
  const corners = [x, w - x].flatMap((a) => [y, h - y].map((b) => Math.hypot(a, b)))
  const radius = radii.length ? lengthOf(radii[0]) : (size.startsWith('closest') ? Math.min : Math.max)(...(size.endsWith('side') ? sides : corners))
  return { x, y, radius, explicit: !!radii.length }
}
const NUMBER = /^[-+.\d]/

function gradient(cx: any, text: string, box: Box): any | null {
  const call = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/s.exec(text.trim())
  if (!call) return null
  const { x, y, width: w, height: h } = box
  const parts = splitTop(call[3])
  let made: any
  let stops: Stop[]
  let reach = 1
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
    const shaped = /^(circle|ellipse|closest-|farthest-|at\s|[-+.\d])/.test(parts[0])
    const circle = circleOf(shaped ? parts.shift() : '', w, h)
    if (!circle) return null
    stops = stopsOf(parts, circle.radius)
    let radius = circle.radius
    // 写了半径的重复渐变一圈一圈铺到最远的角。
    const corner = Math.hypot(Math.max(circle.x, w - circle.x), Math.max(circle.y, h - circle.y))
    if (call[1] && circle.explicit && radius > 0 && corner > radius) {
      reach = corner / radius
      radius = corner
    }
    made = cx.createRadialGradient(x + circle.x, y + circle.y, 0, x + circle.x, y + circle.y, Math.max(radius, 0.01))
  }
  const tiled = call[1] ? repeated(stops, reach) : null
  stops = (tiled ? cut(tiled, reach) : stops).map((s) => ({ color: s.color, at: s.at / reach }))
  for (const s of stops.some((s) => s.at > 1) ? cut(stops, 1) : stops) made.addColorStop(s.at, s.color)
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
