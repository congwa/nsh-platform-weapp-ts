// 样式对象 → CSS。
// 先展开成只有长写属性的表（`Sheet`），类名、`style`、状态样式依次覆盖，最后写成一段内联样式。
// 变换、阴影、滤镜、渐变由几个工具类拼成一个 CSS 属性，在表里分开放，写出时再合并。

import { formatColor, parseColor, splitTop, withAlpha } from './color.ts'
import { springCss } from './spring.ts'
import { length, substitute, tokenText } from './theme.ts'

/** 样式依赖的环境。 */
export interface Env {
  dark: boolean
  width: number
  height: number
  rtl: boolean
  reduceMotion: boolean
  fontScale: number
  /** `env()` 的值。 */
  insets: Record<string, number>
  /** 浮层离窗口边至少多远（`setSnapToWindowMargin`）。 */
  snapMargin: number
  /** 每个点几个像素，选 `@2x`、`@3x` 的图片。 */
  pixelRatio: number
}

export type Sheet = Record<string, any>

/** 动画值：每次写 CSS 时取当前值。 */
export interface Live { live(): number | string }
export const isLive = (v: any): v is Live => typeof v === 'object' && v !== null && typeof v.live === 'function'

const UNITLESS = new Set(['flexGrow', 'flexShrink', 'opacity', 'zIndex', 'fontWeight', 'aspectRatio', 'numberOfLines', 'gridColumn', 'gridRow', 'gridColumnStart', 'gridColumnEnd', 'gridRowStart', 'gridRowEnd'])
const COLORS = new Set(['color', 'backgroundColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'outlineColor', 'textDecorationColor', 'caretColor', 'placeholderColor', 'selectionColor', 'tintColor', 'accentColor', 'fill', 'stroke'])
const KEYFRAMES = new Set(['spin', 'ping', 'pulse', 'bounce'])

const sides = (a: string, b = '') => ['Top', 'Right', 'Bottom', 'Left'].map((s) => a + s + b)
const SHORTHANDS: Record<string, string[]> = {
  margin: sides('margin'),
  marginHorizontal: ['marginLeft', 'marginRight'],
  marginVertical: ['marginTop', 'marginBottom'],
  padding: sides('padding'),
  paddingHorizontal: ['paddingLeft', 'paddingRight'],
  paddingVertical: ['paddingTop', 'paddingBottom'],
  gap: ['rowGap', 'columnGap'],
  borderWidth: sides('border', 'Width'),
  borderColor: sides('border', 'Color'),
  borderRadius: ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'],
}
/** 跟着书写方向的属性：[从左到右, 从右到左]。 */
const LOGICAL: Record<string, [string, string]> = {
  marginStart: ['marginLeft', 'marginRight'], marginEnd: ['marginRight', 'marginLeft'],
  paddingStart: ['paddingLeft', 'paddingRight'], paddingEnd: ['paddingRight', 'paddingLeft'],
  start: ['left', 'right'], end: ['right', 'left'],
  borderStartWidth: ['borderLeftWidth', 'borderRightWidth'], borderEndWidth: ['borderRightWidth', 'borderLeftWidth'],
  borderStartColor: ['borderLeftColor', 'borderRightColor'], borderEndColor: ['borderRightColor', 'borderLeftColor'],
  borderTopStartRadius: ['borderTopLeftRadius', 'borderTopRightRadius'], borderTopEndRadius: ['borderTopRightRadius', 'borderTopLeftRadius'],
  borderBottomStartRadius: ['borderBottomLeftRadius', 'borderBottomRightRadius'], borderBottomEndRadius: ['borderBottomRightRadius', 'borderBottomLeftRadius'],
}
/** 同一个对象里，写得具体的胜过简写，与书写顺序无关。 */
const RANK: Record<string, number> = { margin: 0, padding: 0, gap: 0, borderWidth: 0, borderColor: 0, borderRadius: 0, flex: 0, marginHorizontal: 1, marginVertical: 1, paddingHorizontal: 1, paddingVertical: 1 }

export const paint = (value: any, env: Env): string => {
  if (typeof value !== 'string') return String(value)
  const color = parseColor(value, (name) => tokenText(name, env.dark))
  return color ? formatColor(color) : resolveColors(value, env)
}

/** 一段 CSS 里的 `var()`、`oklch()`、`color-mix()` 换成算好的颜色。 */
export function resolveColors(text: string, env: Env): string {
  if (!text.includes('(')) return text
  let out = substitute(text, (name) => tokenText(name, env.dark)).replace(/(color-mix\(\s*)?\bin (?:ok)?(?:lab|lch|srgb|srgb-linear|hsl|xyz)(?: \w+ hue)?,\s*/g, (all, mix) => (mix ? all : ''))
  for (const name of ['color-mix(', 'oklch(', 'oklab(']) {
    for (let at = out.indexOf(name); at >= 0; at = out.indexOf(name, at + 1)) {
      let level = 0
      let end = at
      for (; end < out.length; end++) {
        if (out[end] === '(') level++
        else if (out[end] === ')' && --level === 0) break
      }
      const color = parseColor(out.slice(at, end + 1))
      if (color) out = out.slice(0, at) + formatColor(color) + out.slice(end + 1)
    }
  }
  return out
}

const ENV = /env\((?:--)?([\w-]+)(?:,\s*([^)]+))?\)/g
function size(value: any, env: Env): string {
  if (typeof value === 'number') return value === 0 ? '0' : `${+value.toFixed(3)}px`
  let text = String(value)
  if (text.includes('env(')) text = text.replace(ENV, (_, name) => `${env.insets[name] || 0}px`)
  if (text.includes('var(')) text = substitute(text, (name) => tokenText(name, env.dark))
  const n = /calc|[\d.](rem|pt)$/.test(text) ? length(text) : null
  return n === null ? text : `${+n.toFixed(3)}px`
}

const degrees = (v: any) => (typeof v === 'number' ? v : /rad$/.test(v) ? (parseFloat(v) * 180) / Math.PI : /turn$/.test(v) ? parseFloat(v) * 360 : parseFloat(v))
const ms = (v: any) => (typeof v === 'number' ? `${v}ms` : String(v))
const shadowText = (layers: any, env: Env) =>
  typeof layers === 'string'
    ? layers === 'none' ? '' : resolveColors(layers, env)
    : layers.map((l: any) => `${l.inset ? 'inset ' : ''}${l.x}px ${l.y}px ${l.blur || 0}px${l.spread === undefined ? '' : ` ${l.spread}px`} ${l.color ? paint(l.color, env) : 'currentColor'}`).join(',')

/** 把样式（对象，或嵌套的数组）盖到 `sheet` 上。 */
export function applyStyle(sheet: Sheet, style: any, env: Env) {
  if (!style) return
  if (Array.isArray(style)) {
    for (const item of style) applyStyle(sheet, item, env)
    return
  }
  if (typeof style !== 'object') return
  const keys = Object.keys(style).filter((k) => style[k] !== undefined && style[k] !== null)
  if (keys.some((k) => k in RANK)) keys.sort((a, b) => (RANK[a] ?? 2) - (RANK[b] ?? 2))
  for (const key of keys) setStyle(sheet, key, style[key], env)
}

export function setStyle(sheet: Sheet, key: string, value: any, env: Env) {
  // 组件内部用：从右到左时盖上去的几项，写在最后。
  if (key === '__rtl') return env.rtl ? applyStyle(sheet, value, env) : undefined
  if (key in LOGICAL) key = LOGICAL[key][env.rtl ? 1 : 0]
  if (key in SHORTHANDS) {
    for (const k of SHORTHANDS[key]) sheet[k] = value
    return
  }
  switch (key) {
    case 'flex': {
      const parts = typeof value === 'number' || /^[\d.]+$/.test(value) ? [String(value), '1', '0%'] : value === 'none' ? ['0', '0', 'auto'] : value === 'auto' ? ['1', '1', 'auto'] : value === 'initial' ? ['0', '1', 'auto'] : String(value).trim().split(/\s+/)
      sheet.flexGrow = parts[0]
      sheet.flexShrink = parts[1] ?? '1'
      sheet.flexBasis = parts[2] ?? '0%'
      return
    }
    case 'translate': {
      const [x, y] = Array.isArray(value) ? value : typeof value === 'string' ? splitTop(value, ' ') : [value]
      sheet.tx = value === 'none' ? 0 : x
      sheet.ty = value === 'none' ? 0 : (y ?? 0)
      return
    }
    case 'scale': {
      const [x, y] = Array.isArray(value) ? value : typeof value === 'string' ? splitTop(value, ' ') : [value]
      sheet.sx = value === 'none' ? 1 : x
      sheet.sy = value === 'none' ? 1 : (y ?? x)
      return
    }
    // `transform` 和 `translate`、`rotate`、`scale` 是各自独立的属性。
    case 'transform':
      sheet.rx = sheet.ry = sheet.rz = sheet.kx = sheet.ky = undefined
      break
    case 'textShadow':
      sheet.textShadowColor = undefined
      break
    case 'boxShadow':
      sheet.boxShadow = value
      sheet.shadow = sheet.ring = sheet.insetRing = sheet.insetShadow = undefined
      return
    case 'backgroundImage':
      sheet.backgroundImage = value
      sheet.gradient = undefined
      return
    case 'filter':
      sheet.filters = undefined
      break
    case 'backdropFilter':
      sheet.backdrops = undefined
  }
  sheet[key] = value
}

const read = (v: any) => (isLive(v) ? v.live() : v)
const len = (v: any) => {
  const n = read(v)
  return typeof n === 'number' ? `${+n.toFixed(2)}px` : /^-?[\d.]+$/.test(n) ? `${n}px` : n
}
const factor = (v: any) => {
  const n = read(v)
  return typeof n === 'string' && n.endsWith('%') ? parseFloat(n) / 100 : +Number(n).toFixed(4)
}

function transformOf(sheet: Sheet): string {
  const out: string[] = []
  if (sheet.tx !== undefined || sheet.ty !== undefined) {
    const [x, y] = [len(sheet.tx ?? 0), len(sheet.ty ?? 0)]
    if (x !== '0px' || y !== '0px' || isLive(sheet.tx) || isLive(sheet.ty)) out.push(`translate(${x},${y})`)
  }
  if (sheet.rotate !== undefined && sheet.rotate !== 'none') {
    const value = read(sheet.rotate)
    const axis = typeof value === 'string' && /^([xyz])\s+(.+)$/.exec(value)
    out.push(axis ? `rotate${axis[1].toUpperCase()}(${degrees(axis[2])}deg)` : `rotate(${+degrees(value).toFixed(3)}deg)`)
  }
  if (sheet.sx !== undefined || sheet.sy !== undefined) out.push(`scale(${factor(sheet.sx ?? 1)},${factor(sheet.sy ?? 1)})`)
  if (sheet.rx !== undefined) out.push(`rotateX(${sheet.rx}deg)`)
  if (sheet.ry !== undefined) out.push(`rotateY(${sheet.ry}deg)`)
  if (sheet.rz !== undefined) out.push(`rotate(${sheet.rz}deg)`)
  if (sheet.kx !== undefined) out.push(`skewX(${sheet.kx}deg)`)
  if (sheet.ky !== undefined) out.push(`skewY(${sheet.ky}deg)`)
  const own = sheet.transform
  if (typeof own === 'string') own !== 'none' && out.push(own)
  else if (Array.isArray(own))
    for (const step of own)
      for (const [name, value] of Object.entries<any>(step)) {
        if (name.startsWith('translate') || name === 'perspective') out.push(`${name}(${len(value)})`)
        else if (name.startsWith('scale')) out.push(`${name}(${factor(value)})`)
        else out.push(`${name === 'rotateZ' ? 'rotate' : name}(${+degrees(read(value)).toFixed(3)}deg)`)
      }
  return out.join(' ')
}

/** 每一层阴影的颜色换掉。 */
export const mapLayers = (layers: string, color: (now: string) => string) =>
  splitTop(layers).map((layer) => {
    let now = ''
    const rest = splitTop(layer, ' ').filter((x) => !((x === 'currentColor' || parseColor(x)) && (now = x)))
    return [...rest, color(now || 'currentColor')].join(' ')
  }).join(',')
/** 颜色的透明度再乘上 `alpha`。 */
export const fade = (color: string, alpha: number): string => {
  if (alpha >= 1) return color
  const made = parseColor(color)
  return made ? formatColor(withAlpha(made, alpha)) : `color-mix(in srgb,${color} ${+(alpha * 100).toFixed(2)}%,transparent)`
}

function shadowsOf(sheet: Sheet, env: Env): string {
  const recolor = (layers: string, color?: string, alpha = 1) => (color ? mapLayers(layers, () => fade(color, alpha)) : layers)
  const out: string[] = []
  if (sheet.insetShadow) out.push(recolor(sheet.insetShadow, sheet.insetShadowColor, sheet.insetShadowAlpha))
  if (sheet.insetRing) out.push(`inset 0 0 0 ${sheet.insetRing}px ${sheet.insetRingColor || 'currentColor'}`)
  const offset = sheet.ringOffset || 0
  if (offset && sheet.ring) out.push(`0 0 0 ${offset}px ${sheet.ringOffsetColor || '#fff'}`)
  if (sheet.ring) out.push(`${sheet.ringInset ? 'inset ' : ''}0 0 0 ${sheet.ring + offset}px ${sheet.ringColor || 'currentColor'}`)
  if (sheet.shadow) out.push(recolor(sheet.shadow, sheet.shadowColor, sheet.shadowAlpha))
  if (sheet.boxShadow) out.push(shadowText(sheet.boxShadow, env))
  return out.filter(Boolean).join(',')
}

export function gradientOf(sheet: Sheet): string {
  if (!sheet.gradient) return ''
  const stop = (color: string, at: string | undefined, fallback: string) => `${color} ${at || fallback}`
  const from = sheet.from || 'rgba(0,0,0,0)'
  const to = sheet.to || (sheet.from || sheet.via || '').replace(/^#(\w{6})$/, '#$100') || 'rgba(0,0,0,0)'
  const stops = [stop(from, sheet.fromAt, '0%'), ...(sheet.via ? [stop(sheet.via, sheet.viaAt, '50%')] : []), stop(to, sheet.toAt, '100%')]
  return `${sheet.gradient}${stops.join(',')})`
}

const COLOR_NAMES = 'color,background-color,border-color,outline-color,text-decoration-color,fill,stroke'
const SHAPES = 'border-radius,border-width,outline-width'
// 官方的 `all` 不含宽高和位置：它们立刻变。
const TRANSITIONS: Record<string, string> = {
  shadow: 'box-shadow', shape: SHAPES, translate: 'transform', scale: 'transform', rotate: 'transform',
  colors: COLOR_NAMES,
  default: `${COLOR_NAMES},opacity,box-shadow,transform,-webkit-backdrop-filter,backdrop-filter,filter`,
  all: `${COLOR_NAMES},opacity,box-shadow,transform,${SHAPES},-webkit-clip-path,clip-path,-webkit-mask-image,mask-image,filter`,
}
const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
/** `spring(刚度,阻尼,质量)`：时长由弹簧定，不看 `duration`。 */
const springOf = (v: any) => {
  const m = /^spring\(([\d.]+)[,\s]+([\d.]+)(?:[,\s]+([\d.]+))?\)$/.exec(String(v))
  return m && springCss(Number(m[1]), Number(m[2]), Number(m[3] ?? 1))
}

/** `200`、`"200ms"`、`"0.2s"` → 毫秒。 */
export const inMs = (v: any) => (parseFloat(v) || 0) * (/[\d.]s$/.test(String(v)) ? 1000 : 1)

/** 过渡多长（不算延迟），0 是不过渡。类名 `transition-*` 没写时长时是 150；`style` 里没写就是 0。 */
export function transitionMs(sheet: Sheet): number {
  if (sheet.transitionProperty === 'none') return 0
  const { transitionDuration: own } = sheet
  return springOf(sheet.transitionTimingFunction)?.ms ?? (own === undefined || own === null ? (sheet.transitionTimed ? 150 : 0) : inMs(own))
}

const SKIP = new Set([
  'tx', 'ty', 'sx', 'sy', 'rx', 'ry', 'rz', 'kx', 'ky', 'leading', 'spaceImportant', 'shadowAlpha', 'insetShadowAlpha', 'textShadowColor', 'textShadowAlpha', 'dropShadowColor', 'dropShadowAlpha', 'rotate', 'transform', 'shadow', 'boxShadow', 'insetShadow', 'insetShadowColor', 'ring', 'ringColor', 'ringInset', 'ringOffset', 'ringOffsetColor', 'insetRing', 'insetRingColor', 'shadowColor',
  'gradient', 'from', 'via', 'to', 'fromAt', 'viaAt', 'toAt', 'filters', 'backdrops', 'numberOfLines', 'textOverflow', 'noWrap', 'pointerEvents', 'userSelect', 'placeholderColor', 'caretColor', 'selectionColor', 'accentColor', 'tintColor', 'objectFit', 'objectPosition',
  'glassEffect', 'glassTintColor', 'borderCurve', 'fontSmoothing', 'cursor', 'textAlignVertical', 'animationFrameRate', 'spaceX', 'spaceY', 'divideX', 'divideY', 'spaceXReverse', 'spaceYReverse', 'divideColor', 'divideStyle', 'imageRendering',
  'transitionTimed', 'transitionEased', 'transitionProperty', 'transitionDuration', 'transitionDelay', 'transitionTimingFunction', 'animationName', 'animationDuration', 'animationDelay', 'animationTimingFunction', 'animationIterationCount', 'fill', 'stroke', 'strokeWidth', 'strokeDasharray',
])

const WEBKIT = new Set(['maskImage', 'backdropFilter', 'backgroundClip', 'clipPath', 'backfaceVisibility'])

/** @param text 是文字：处理行数和对齐 */
export function toCss(sheet: Sheet, env: Env, text = false): string {
  const out: string[] = []
  const put = (key: string, value: string) => {
    if (WEBKIT.has(key)) out.push(`-webkit-${kebab(key)}:${value}`)
    out.push(`${kebab(key)}:${value}`)
  }
  if (sheet.display === 'flex' && sheet.flexDirection === undefined) put('flexDirection', 'row')
  // 默认的 `align-content` 是给换行的 flex 用的；网格的行撑满容器。
  if (sheet.display === 'grid' && sheet.alignContent === undefined) put('alignContent', 'stretch')
  for (const key in sheet) {
    if (SKIP.has(key)) continue
    const value = read(sheet[key])
    if (value === undefined || value === null) continue
    if (COLORS.has(key)) {
      put(key, paint(value, env))
      continue
    }
    switch (key) {
      case 'display':
        if (!(text && value === 'flex')) put('display', value)
        break
      case 'fontSize':
        put('fontSize', typeof value === 'number' ? `${+(value * env.fontScale).toFixed(2)}px` : size(value, env))
        break
      case 'lineHeight':
        put('lineHeight', typeof value === 'number' ? `${+(value * env.fontScale).toFixed(2)}px` : value)
        break
      case 'fontFamily':
        put('fontFamily', familyOf(substitute(String(value), (n) => tokenText(n, env.dark))))
        break
      case 'fontVariant':
        put('fontVariant', Array.isArray(value) ? value.join(' ') : value)
        break
      case 'textShadow':
        put('textShadow', shadowText(sheet.textShadowColor && typeof value === 'string' ? mapLayers(value, () => fade(sheet.textShadowColor, sheet.textShadowAlpha ?? 1)) : value, env) || 'none')
        break
      case 'textAlign':
        if (value !== 'auto') put('textAlign', value)
        break
      case 'backgroundImage':
      case 'maskImage':
      case 'filter':
      case 'backdropFilter':
      case 'clipPath':
        put(key, resolveColors(String(value), env))
        break
      case 'transformOrigin':
        put(key, Array.isArray(value) ? value.map(len).join(' ') : value)
        break
      case 'writingDirection':
        if (value !== 'auto') put('direction', value)
        break
      case 'aspectRatio':
        put(key, String(value).replace(/\s/g, ''))
        break
      default:
        put(key, UNITLESS.has(key) ? String(typeof value === 'number' ? +value.toFixed(4) : value) : size(value, env))
    }
  }
  if (sheet.borderTopWidth || sheet.borderRightWidth || sheet.borderBottomWidth || sheet.borderLeftWidth) if (!sheet.borderStyle) put('borderStyle', 'solid')
  if (sheet.outlineWidth && !sheet.outlineStyle) put('outlineStyle', 'solid')
  // 只写线的样式时是 CSS 的默认宽度：外壳的样式里归零了。
  if (sheet.outlineStyle && sheet.outlineStyle !== 'none' && sheet.outlineWidth === undefined) put('outlineWidth', '3px')
  // 默认样式里轮廓是透明的，过渡从 0 宽、透明开始。
  if (sheet.outlineWidth && !sheet.outlineColor) put('outlineColor', 'currentcolor')
  const transform = transformOf(sheet)
  if (transform) put('transform', transform)
  const shadow = shadowsOf(sheet, env)
  if (shadow) put('boxShadow', shadow)
  const gradient = gradientOf(sheet)
  if (gradient) put('backgroundImage', gradient)
  if (sheet.filters) {
    const { drop, ...others } = sheet.filters
    const color = sheet.dropShadowColor
    // 投影排在别的滤镜后面，每层一个 `drop-shadow()`。
    const drops = drop ? splitTop(color ? mapLayers(drop, () => fade(color, sheet.dropShadowAlpha ?? 1)) : drop).map((x) => `drop-shadow(${x})`) : []
    const all = [...Object.values(others), ...drops]
    if (all.length) put('filter', all.join(' '))
  }
  if (sheet.backdrops) put('backdropFilter', Object.values(sheet.backdrops).join(' '))
  if (sheet.glassEffect && sheet.glassEffect !== 'none' && !sheet.backdrops && !sheet.backdropFilter) put('backdropFilter', 'blur(20px)')
  const time = env.reduceMotion ? 0 : transitionMs(sheet)
  if (time > 0) {
    const names = String(sheet.transitionProperty ?? 'all').split(',').map((x) => TRANSITIONS[x.trim()] || kebab(x.trim()))
    const curve = springOf(sheet.transitionTimingFunction)?.css ?? sheet.transitionTimingFunction ?? (sheet.transitionEased ? 'cubic-bezier(.4,0,.2,1)' : 'ease')
    out.push(`transition-property:${names.join(',')}`, `transition-duration:${ms(time)}`, `transition-timing-function:${curve}`)
    if (sheet.transitionDelay) out.push(`transition-delay:${ms(sheet.transitionDelay)}`)
  }
  if (sheet.animationName && KEYFRAMES.has(sheet.animationName) && !env.reduceMotion) {
    const [duration, curve] = { spin: ['1s', 'linear'], ping: ['1s', 'cubic-bezier(0,0,.2,1)'], pulse: ['2s', 'cubic-bezier(.4,0,.6,1)'], bounce: ['1s', 'linear'] }[sheet.animationName as string]
    out.push(`animation:nsh-${sheet.animationName} ${ms(sheet.animationDuration ?? duration)} ${sheet.animationTimingFunction ?? curve} ${ms(sheet.animationDelay ?? 0)} ${sheet.animationIterationCount ?? 'infinite'}`)
  }
  const lines = Number(sheet.numberOfLines) || 0
  if (text && lines === 1) out.push('overflow:hidden', 'white-space:nowrap', `text-overflow:${sheet.textOverflow === 'clip' ? 'clip' : 'ellipsis'}`)
  else if (text && lines > 1) out.push('overflow:hidden', 'display:-webkit-box', '-webkit-box-orient:vertical', `-webkit-line-clamp:${lines}`)
  else if (sheet.noWrap) out.push('white-space:pre')
  return out.join(';')
}

const FAMILIES: Record<string, string> = {
  monospace: 'ui-monospace,Menlo,Consolas,monospace',
  sans: 'system-ui,-apple-system,"PingFang SC",sans-serif',
  serif: 'ui-serif,Georgia,"Songti SC",serif',
}
FAMILIES['sans-serif'] = FAMILIES['system-ui'] = FAMILIES.system = FAMILIES.sans
FAMILIES['ui-monospace'] = FAMILIES.mono = FAMILIES.monospace
FAMILIES['ui-serif'] = FAMILIES.serif
export const familyOf = (name: string) =>
  name.includes(',') ? name.split(',').map((x) => familyOf(x.trim())).join(',') : FAMILIES[name.toLowerCase()] || (/^["'\w-]+$/.test(name) ? name : `"${name}"`)
