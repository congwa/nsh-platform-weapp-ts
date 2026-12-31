// CSS 颜色 → `[r, g, b, a]`（0–255，透明度 0–1）。
// 在这里算完再交给微信：旧的 WebView 没有 `oklch()` 和 `color-mix()`。

export type Rgba = [number, number, number, number]

const NAMED: Record<string, string> = Object.fromEntries(
  'aliceblue:f0f8ff,antiquewhite:faebd7,aqua:0ff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,black:000,blanchedalmond:ffebcd,blue:00f,blueviolet:8a2be2,brown:a52a2a,burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00,chocolate:d2691e,coral:ff7f50,cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:0ff,darkblue:00008b,darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,darkkhaki:bdb76b,darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000,darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,darkslategray:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,deepskyblue:00bfff,dimgray:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22,fuchsia:f0f,gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f,grey:808080,honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff,lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,lightsalmon:ffa07a,lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:789,lightsteelblue:b0c4de,lightyellow:ffffe0,lime:0f0,limegreen:32cd32,linen:faf0e6,magenta:f0f,maroon:800000,mediumaquamarine:66cdaa,mediumblue:0000cd,mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee,mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970,mintcream:f5fffa,mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6,olive:808000,olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,peachpuff:ffdab9,peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,rebeccapurple:639,red:f00,rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460,seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd,slategray:708090,snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8,tomato:ff6347,turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:fff,whitesmoke:f5f5f5,yellow:ff0,yellowgreen:9acd32'
    .split(',')
    .map((x) => x.split(':')),
)

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

/** 按顶层的逗号（或给定分隔符）切开，括号里的不算。 */
export function splitTop(text: string, by: ',' | ' ' | '/' = ','): string[] {
  const out: string[] = []
  let level = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '(') level++
    else if (c === ')') level--
    else if (!level && (c === by || (by === ' ' && /\s/.test(c)))) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out.map((x) => x.trim()).filter((x) => x || by === ',')
}

const amount = (text: string, whole: number) => (text === 'none' ? 0 : text.endsWith('%') ? (parseFloat(text) / 100) * whole : parseFloat(text))
const angle = (text: string) => {
  const n = parseFloat(text)
  return text.endsWith('rad') && !text.endsWith('grad') ? (n * 180) / Math.PI : text.endsWith('turn') ? n * 360 : text.endsWith('grad') ? n * 0.9 : n
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => {
    const k = (((n + h / 30) % 12) + 12) % 12
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [f(0), f(8), f(4)]
}

export const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
export const fromLinear = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

export function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(
    (v) => clamp(fromLinear(Math.max(0, v))) * 255,
  ) as [number, number, number]
}

export function rgbToOklab([r, g, b]: number[]): [number, number, number] {
  const [x, y, z] = [r, g, b].map((v) => toLinear(v / 255))
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z)
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z)
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

export function rgbToHsl([r, g, b]: number[]): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255]
  const max = Math.max(x, y, z)
  const min = Math.min(x, y, z)
  const d = max - min
  const l = (max + min) / 2
  if (!d) return [0, 0, l]
  const h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l]
}

export function mix(a: Rgba, b: Rgba, t: number, space = 'srgb'): Rgba {
  const alpha = a[3] * (1 - t) + b[3] * t
  if (!alpha) return [0, 0, 0, 0]
  const lab = space.startsWith('ok')
  const [p, q] = lab ? [rgbToOklab(a), rgbToOklab(b)] : [a, b]
  const out = [0, 1, 2].map((i) => (p[i] * a[3] * (1 - t) + q[i] * b[3] * t) / alpha)
  const rgb = lab ? oklabToRgb(out[0], out[1], out[2]) : out
  return [rgb[0], rgb[1], rgb[2], alpha]
}

const cache = new Map<string, Rgba | null>()

/** @param vars 取 `var(--名字)` 的值 */
export function parseColor(text: string, vars?: (name: string) => string | undefined): Rgba | null {
  if (typeof text !== 'string') return null
  if (cache.has(text)) return cache.get(text)
  const made = parse(text.trim(), vars)
  if (!text.includes('var(')) {
    if (cache.size > 2000) cache.clear()
    cache.set(text, made)
  }
  return made
}

/** 颜色函数最多套这么多层，再深的不算颜色。 */
const MAX_DEPTH = 64
function parse(text: string, vars?: (name: string) => string | undefined, depth = 0): Rgba | null {
  if (text[0] === '#') {
    const hex = text.slice(1)
    if (!/^[0-9a-f]+$/i.test(hex)) return null
    const full = hex.length < 5 ? [...hex].map((c) => c + c).join('') : hex
    if (full.length !== 6 && full.length !== 8) return null
    const n = [0, 2, 4, 6].map((i) => parseInt(full.slice(i, i + 2), 16))
    return [n[0], n[1], n[2], full.length === 8 ? n[3] / 255 : 1]
  }
  const lower = text.toLowerCase()
  if (lower === 'transparent') return [0, 0, 0, 0]
  if (Object.hasOwn(NAMED, lower)) return parse('#' + NAMED[lower])
  const call = /^([\w-]+)\((.*)\)$/s.exec(text)
  if (!call || depth >= MAX_DEPTH) return null
  const [, name, body] = call
  if (name === 'var') {
    const [key, fallback] = splitTop(body)
    const value = vars?.(key.replace(/^--/, ''))
    return value !== undefined ? parse(String(value).trim(), vars, depth + 1) : fallback ? parse(fallback, vars, depth + 1) : null
  }
  if (name === 'color-mix') {
    const [space, one, two] = splitTop(body)
    const read = (part: string): [Rgba | null, number | null] => {
      const m = /^(?:([\d.]+)%\s+)?(.*?)(?:\s+([\d.]+)%)?$/s.exec(part)
      const share = m[1] ?? m[3]
      return [parse(m[2], vars, depth + 1), share === undefined ? null : parseFloat(share) / 100]
    }
    const [a, pa] = read(one)
    const [b, pb] = read(two)
    if (!a || !b) return null
    const x = pa ?? (pb === null ? 0.5 : 1 - pb)
    const y = pb ?? 1 - x
    const made = mix(a, b, y / (x + y || 1), space.replace(/^in\s+/, ''))
    made[3] *= Math.min(1, x + y)
    return made
  }
  const [main, slash] = splitTop(body, '/')
  const parts = main.includes(',') ? splitTop(main) : splitTop(main, ' ')
  const alpha = slash ?? parts[3]
  const a = alpha === undefined ? 1 : clamp(amount(alpha, 1))
  const [x, y, z] = parts
  if (z === undefined) return null
  switch (name.toLowerCase()) {
    case 'rgb':
    case 'rgba':
      return [amount(x, 255), amount(y, 255), amount(z, 255), a]
    case 'hsl':
    case 'hsla':
      return [...hslToRgb(angle(x), amount(y, 1) / (y.endsWith('%') ? 1 : 100), amount(z, 1) / (z.endsWith('%') ? 1 : 100)), a]
    case 'oklch': {
      const h = (angle(z) * Math.PI) / 180
      const c = amount(y, 0.4)
      return [...oklabToRgb(amount(x, 1), c * Math.cos(h), c * Math.sin(h)), a]
    }
    case 'oklab':
      return [...oklabToRgb(amount(x, 1), amount(y, 0.4), amount(z, 0.4)), a]
  }
  return null
}

const round = (v: number) => Math.round(clamp(v, 0, 255))
export function formatColor([r, g, b, a]: Rgba): string {
  if (a >= 1) return '#' + [r, g, b].map((v) => round(v).toString(16).padStart(2, '0')).join('')
  return `rgba(${round(r)},${round(g)},${round(b)},${+a.toFixed(3)})`
}
/** `#rrggbbaa`。 */
export const hexColor = ([r, g, b, a]: Rgba) => '#' + [r, g, b, a * 255].map((v) => round(v).toString(16).padStart(2, '0')).join('')
export const withAlpha = (color: Rgba, alpha: number): Rgba => [color[0], color[1], color[2], color[3] * alpha]
