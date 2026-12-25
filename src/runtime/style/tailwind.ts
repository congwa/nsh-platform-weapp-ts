// Tailwind 类名 → 样式表里的条目。规则对照 nsh 的 `nsh-core/src/tailwind`：
// 同级里后写的胜出；带变体的排在不带的后面，按变体的次序；`!` 最后。

import { formatColor, parseColor, withAlpha } from './color.ts'
import { applyStyle, fade, mapLayers, setStyle, type Env, type Sheet } from './css.ts'
import { PALETTE, SHADES } from './palette.ts'
import { length, tokenText, tokenValue } from './theme.ts'

/** 节点自身的状态。 */
export const STATE = { pressed: 1, hovered: 2, focused: 4, disabled: 8, focusWithin: 16, selected: 32, checked: 64, indeterminate: 128, expanded: 256, ariaPressed: 512, busy: 1024, invalid: 2048, focusVisible: 4096 }
/** 在兄弟里的位置。 */
export const PLACE = { first: 1, last: 2, odd: 4, even: 8, only: 16 }
/** 规则依赖什么：变了才重新算。 */
export const DEPS = { env: 1, state: 2, group: 4, place: 8, data: 16, container: 32 }

export interface Scope {
  env: Env
  states: number
  place: number
  data: Record<string, unknown> | null
  group(name: string): { states: number; data: Record<string, unknown> | null } | null
  container(name: string): number | null
}

interface Rule {
  order: number
  important: boolean
  deps: number
  when: ((s: Scope) => boolean)[]
  apply: (sheet: Sheet, env: Env) => void
}
export interface Rules { list: Rule[]; deps: number; group: string | null; container: string | null; unknown: string[] }

export interface TailwindConfig { colors?: any; spacing?: number; rem?: number; breakpoints?: any; container?: any; fontSize?: any; fontWeight?: any; fontFamily?: any; tracking?: any; leading?: any; radius?: any; shadow?: any; insetShadow?: any; dropShadow?: any; blur?: any; perspective?: any; aspect?: any; ease?: any }
let config: TailwindConfig = {}

// 主题的默认刻度 -------------------------------------------------------------

const BREAKPOINTS: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 }
const CONTAINERS: Record<string, number> = { '3xs': 256, '2xs': 288, xs: 320, sm: 384, md: 448, lg: 512, xl: 576, '2xl': 672, '3xl': 768, '4xl': 896, '5xl': 1024, '6xl': 1152, '7xl': 1280 }
const TEXT: Record<string, [number, number]> = { xs: [12, 16], sm: [14, 20], base: [16, 24], lg: [18, 28], xl: [20, 28], '2xl': [24, 32], '3xl': [30, 36], '4xl': [36, 40], '5xl': [48, 48], '6xl': [60, 60], '7xl': [72, 72], '8xl': [96, 96], '9xl': [128, 128] }
const WEIGHTS: Record<string, number> = { thin: 100, extralight: 200, light: 300, normal: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 }
const TRACKING: Record<string, number> = { tighter: -0.05, tight: -0.025, normal: 0, wide: 0.025, wider: 0.05, widest: 0.1 }
const LEADING: Record<string, number> = { none: 1, tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 }
const RADIUS: Record<string, number> = { xs: 2, sm: 4, md: 6, lg: 8, xl: 12, '2xl': 16, '3xl': 24, '4xl': 32 }
const SHADOWS: Record<string, string> = {
  '2xs': '0 1px 0 rgba(0,0,0,.05)', xs: '0 1px 2px 0 rgba(0,0,0,.05)', sm: '0 1px 3px 0 rgba(0,0,0,.1),0 1px 2px -1px rgba(0,0,0,.1)', md: '0 4px 6px -1px rgba(0,0,0,.1),0 2px 4px -2px rgba(0,0,0,.1)',
  lg: '0 10px 15px -3px rgba(0,0,0,.1),0 4px 6px -4px rgba(0,0,0,.1)', xl: '0 20px 25px -5px rgba(0,0,0,.1),0 8px 10px -6px rgba(0,0,0,.1)', '2xl': '0 25px 50px -12px rgba(0,0,0,.25)', '': '0 1px 3px 0 rgba(0,0,0,.1),0 1px 2px -1px rgba(0,0,0,.1)',
}
const INSET_SHADOWS: Record<string, string> = { '2xs': 'inset 0 1px 0 rgba(0,0,0,.05)', xs: 'inset 0 1px 1px rgba(0,0,0,.05)', sm: 'inset 0 2px 4px rgba(0,0,0,.05)', '': 'inset 0 2px 4px rgba(0,0,0,.05)' }
const DROP_SHADOWS: Record<string, string> = { xs: '0 1px 1px rgba(0,0,0,.05)', sm: '0 1px 2px rgba(0,0,0,.15)', md: '0 3px 3px rgba(0,0,0,.12)', lg: '0 4px 4px rgba(0,0,0,.15)', xl: '0 9px 7px rgba(0,0,0,.1)', '2xl': '0 25px 25px rgba(0,0,0,.15)', '': '0 1px 2px rgba(0,0,0,.1),0 1px 1px rgba(0,0,0,.06)' }
const TEXT_SHADOWS: Record<string, string> = { '2xs': '0 1px 0 rgba(0,0,0,.15)', xs: '0 1px 1px rgba(0,0,0,.2)', sm: '0 1px 0 rgba(0,0,0,.075),0 1px 1px rgba(0,0,0,.075),0 2px 2px rgba(0,0,0,.075)', md: '0 1px 1px rgba(0,0,0,.1),0 1px 2px rgba(0,0,0,.1),0 2px 4px rgba(0,0,0,.1)', lg: '0 1px 2px rgba(0,0,0,.1),0 3px 2px rgba(0,0,0,.1),0 4px 8px rgba(0,0,0,.1)' }
const BLUR: Record<string, number> = { xs: 4, sm: 8, '': 8, md: 12, lg: 16, xl: 24, '2xl': 40, '3xl': 64, none: 0 }
const EASE: Record<string, number[]> = { linear: [0, 0, 1, 1], in: [0.4, 0, 1, 1], out: [0, 0, 0.2, 1], 'in-out': [0.4, 0, 0.2, 1] }
const PERSPECTIVE: Record<string, number> = { dramatic: 100, near: 300, normal: 500, midrange: 800, distant: 1200 }

const scale = <T>(name: keyof TailwindConfig, key: string, base: Record<string, T>): T | undefined => (Object.hasOwn(config[name] || {}, key) ? config[name][key] : Object.hasOwn(base, key) ? base[key] : undefined)
const rem = () => config.rem || 16
export const currentRem = rem
const unit = () => config.spacing || 4

export function installTailwind(next: TailwindConfig | null) {
  config = next || {}
  cache.clear()
}

// 值 -----------------------------------------------------------------------

type ColorOf = (env: Env) => string
function paletteColor(name: string): string | undefined {
  if (name === 'white') return '#ffffff'
  if (name === 'black') return '#000000'
  const cut = name.lastIndexOf('-')
  const own = config.colors
  if (own) {
    const direct = own[name]
    if (typeof direct === 'string') return direct
    if (direct?.DEFAULT) return direct.DEFAULT
    const shade = own[name.slice(0, cut)]?.[name.slice(cut + 1)]
    if (shade) return shade
  }
  const at = SHADES.indexOf(Number(name.slice(cut + 1)))
  const row = at >= 0 && Object.hasOwn(PALETTE, name.slice(0, cut)) ? PALETTE[name.slice(0, cut)] : undefined
  return row && '#' + row.split(' ')[at]
}

/** `red-500`、`primary/50`、`[#fff]`、`(--up)`、`current`。 */
function color(text: string): ColorOf | null {
  const slash = /^(.*)\/(\d+(?:\.\d+)?|\[[^\]]+\])$/.exec(text)
  const name = slash ? slash[1] : text
  const raw = slash?.[2].replace(/[[\]]/g, '')
  const alpha = raw === undefined ? 1 : raw.endsWith('%') ? parseFloat(raw) / 100 : slash[2][0] === '[' ? parseFloat(raw) : parseFloat(raw) / 100
  if (name === 'current' || /^\[(?:color:)?currentColor\]$/i.test(name)) return () => (alpha === 1 ? 'currentColor' : `color-mix(in srgb,currentColor ${alpha * 100}%,transparent)`)
  if (name === 'transparent') return () => 'transparent'
  let source: (env: Env) => string | undefined
  const arbitrary = /^\[(?:color:)?(.+)\]$/.exec(name)
  const variable = /^\((?:color:)?--([\w-]+)\)$/.exec(name)
  if (variable) source = (env) => tokenText(variable[1], env.dark)
  else if (arbitrary) {
    const value = arbitrary[1].replace(/_/g, ' ')
    if (!/^(#|rgb|hsl|ok|color-mix|var\()/.test(value) && !parseColor(value)) return null
    source = () => value
  } else {
    const own = paletteColor(name)
    if (own) source = () => own
    else if (/^[a-z][\w-]*$/.test(name) && isToken(name)) source = (env) => tokenText(name, env.dark)
    else return null
  }
  return (env) => {
    const value = source(env)
    const parsed = value === undefined ? null : parseColor(value, (n) => tokenText(n, env.dark))
    return parsed ? formatColor(withAlpha(parsed, alpha)) : value || 'transparent'
  }
}
const isToken = (name: string) => {
  const value = tokenText(name, false)
  return value !== undefined && typeof tokenValue(name, false) === 'string' && parseColor(String(tokenValue(name, false))) !== null
}

type Value = number | string | ((env: Env) => number | string)
const resolveIn = (v: Value, env: Env) => (typeof v === 'function' ? v(env) : v)

/** `[...]` 里的内容，或 `(--name)`；`hint` 前缀去掉。 */
function arbitrary(text: string): Value | null {
  const variable = /^\((?:[\w-]+:)?--([\w-]+)\)$/.exec(text)
  if (variable) return (env) => tokenValue(variable[1], env.dark) ?? 0
  const m = /^\[(?:(?:length|number|percentage|image|position|family-name|color|size):)?(.+)\]$/s.exec(text)
  if (!m) return null
  const value = m[1].replace(/\\_/g, '\0').replace(/_/g, ' ').replace(/\0/g, '_').replace(/theme\(([^)]+)\)/g, '$1')
  if (value.includes('var(')) return (env) => {
    const out = value.replace(/var\(--([\w-]+)\)/g, (_, n) => String(tokenValue(n, env.dark) ?? 0))
    return length(out, rem()) ?? out
  }
  const n = length(value, rem())
  return n === null ? value : /^-?[\d.]+$/.test(value) ? parseFloat(value) : n
}

const FRACTION = /^(\d+)\/(\d+)$/
function spacing(text: string, sign = 1): Value | null {
  if (text === 'px') return sign
  if (text === 'full') return `${100 * sign}%`
  if (text === 'auto') return 'auto'
  const f = FRACTION.exec(text)
  if (f) return `${+((100 * sign * Number(f[1])) / Number(f[2])).toFixed(4)}%`
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text) * unit() * sign
  const v = arbitrary(text)
  if (v === null || sign === 1) return v
  const negate = (x: number | string) => (typeof x === 'number' ? -x : /^[\d.]+%$/.test(x) ? `-${x}` : `calc(${x} * -1)`)
  return typeof v === 'function' ? (env) => negate(v(env)) : negate(v)
}

function sizing(text: string, axis: 'w' | 'h'): Value | null {
  switch (text) {
    case 'fit': case 'min': case 'max':
      return `${text}-content`
    case 'screen':
      return (env) => (axis === 'w' ? env.width : env.height)
    case 'dvw': case 'svw': case 'lvw':
      return (env) => env.width
    case 'dvh': case 'svh': case 'lvh':
      return (env) => env.height
    case 'none':
      return 'none'
    case 'prose':
      return '65ch'
  }
  const named = scale<number>('container', text, CONTAINERS)
  return named !== undefined ? named : spacing(text)
}

// 工具类 -------------------------------------------------------------------

/** 末尾的 `/20`、`/[0.2]`：[前面的, 透明度]。 */
function modifier(text: string): [string, number | null] {
  const m = /^(.+)\/(?:(\d+(?:\.\d+)?)|\[([\d.]+)(%?)\])$/s.exec(text)
  return m ? [m[1], m[2] !== undefined ? Number(m[2]) / 100 : Number(m[3]) / (m[4] ? 100 : 1)] : [text, null]
}
/** `[...]` 里的文字原样，`var()` 留到写 CSS 时再换。 */
const raw = (text: string): string | null => /^\[(?:image:)?(.+)\]$/s.exec(text)?.[1].replace(/\\_/g, '\0').replace(/_/g, ' ').replace(/\0/g, '_') ?? null
/**
 * 阴影：`-md`、`-md/20`、`-red-500/50`、`-[…]`。颜色和尺寸分开存，先后随意。
 * @returns 尺寸时给出各层和透明度，颜色时给出颜色
 */
function shadow(rest: string, sizes: (key: string) => string | undefined): { layers: string; alpha: number | null } | ColorOf | null {
  const [body, alpha] = modifier(rest)
  const own = sizes(body) ?? (color(rest) ? undefined : raw(body))
  if (own === undefined || own === null) return color(rest)
  return { layers: alpha === null ? own : mapLayers(own, (c) => fade(c.replace(/^rgba\((.*),[^,]*\)$/, 'rgb($1)'), alpha)), alpha }
}

type Apply = (sheet: Sheet, env: Env) => void
const set = (style: Record<string, any>): Apply => (sheet, env) => applyStyle(sheet, style, env)
/** 类名写的过渡有主题的默认时长和曲线，`style` 写的没有。 */
const moves = (transitionProperty: string) => set({ transitionProperty, transitionTimed: true, transitionEased: true })
const eases = (transitionTimingFunction: string) => set({ transitionTimingFunction, transitionEased: true })
const each = (keys: string[], v: Value | null): Apply | null => (v === null ? null : (sheet, env) => { const x = resolveIn(v, env); for (const k of keys) setStyle(sheet, k, x, env) })
const tint = (keys: string[], c: ColorOf | null): Apply | null => (c ? (sheet, env) => { const x = c(env); for (const k of keys) setStyle(sheet, k, x, env) } : null)

const J = { start: 'flex-start', end: 'flex-end', center: 'center', between: 'space-between', around: 'space-around', evenly: 'space-evenly', stretch: 'stretch', normal: 'normal', baseline: 'baseline', auto: 'auto' }
const table = (prefix: string, key: string, names: string, map: Record<string, string> = J) => names.split(' ').map((n) => [`${prefix}-${n}`, set({ [key]: map[n] || n })] as const)
const variant = (name: string): Apply => (sheet) => {
  const now = Array.isArray(sheet.fontVariant) ? sheet.fontVariant : []
  sheet.fontVariant = name === 'normal' ? [] : [...now.filter((x: string) => x.split('-')[1] !== name.split('-')[1] || x === 'small-caps'), name]
}
const DIRECTIONS: Record<string, string> = { t: 'to top', r: 'to right', b: 'to bottom', l: 'to left', tr: 'to top right', br: 'to bottom right', bl: 'to bottom left', tl: 'to top left' }
const gradient = (text: string): Apply => (sheet) => { sheet.gradient = text; sheet.backgroundImage = undefined }
const filter = (group: 'filters' | 'backdrops', name: string, text: string): Apply => (sheet) => { sheet[group] = { ...sheet[group], [name]: text } }
const NOTHING: Apply = () => {}

const KEYWORDS = new Map<string, Apply>([
  ['flex', set({ display: 'flex' })], ['inline-flex', set({ display: 'flex' })],
  ['block', set({ display: 'block' })], ['inline-block', set({ display: 'block' })], ['inline', set({ display: 'block' })], ['flow-root', set({ display: 'flow-root' })],
  ['grid', set({ display: 'grid' })], ['inline-grid', set({ display: 'grid' })], ['hidden', set({ display: 'none' })],
  ['box-content', set({ boxSizing: 'content-box' })], ['box-border', set({ boxSizing: 'border-box' })],
  ...['static', 'relative', 'absolute', 'fixed', 'sticky'].map((x) => [x, set({ position: x })] as const),
  ['visible', set({ visibility: 'visible' })], ['invisible', set({ visibility: 'hidden' })], ['collapse', set({ visibility: 'hidden' })],
  ...['overflow-hidden', 'overflow-clip', 'overflow-x-hidden', 'overflow-y-hidden'].map((x) => [x, set({ overflow: 'hidden' })] as const), ['overflow-visible', set({ overflow: 'visible' })],
  ['corner-squircle', NOTHING], ['corner-round', NOTHING],
  ['glass', set({ glassEffect: 'regular' })], ['glass-clear', set({ glassEffect: 'clear' })], ['glass-none', set({ glassEffect: 'none' })],
  ['flex-row', set({ flexDirection: 'row' })], ['flex-row-reverse', set({ flexDirection: 'row-reverse' })], ['flex-col', set({ flexDirection: 'column' })], ['flex-col-reverse', set({ flexDirection: 'column-reverse' })],
  ['flex-wrap', set({ flexWrap: 'wrap' })], ['flex-wrap-reverse', set({ flexWrap: 'wrap-reverse' })], ['flex-nowrap', set({ flexWrap: 'nowrap' })],
  ['flex-auto', set({ flex: 'auto' })], ['flex-initial', set({ flex: 'initial' })], ['flex-none', set({ flex: 'none' })], ['grow', set({ flexGrow: 1 })], ['shrink', set({ flexShrink: 1 })],
  ...table('justify', 'justifyContent', 'start end center between around evenly stretch normal'), ...table('justify-items', 'justifyItems', 'start end center stretch normal', { start: 'start', end: 'end' }),
  ...table('justify-self', 'justifySelf', 'auto start end center stretch'), ...table('content', 'alignContent', 'start end center between around evenly stretch'), ['content-normal', set({ alignContent: 'stretch' })],
  ...table('items', 'alignItems', 'start end center baseline stretch'), ...table('self', 'alignSelf', 'auto start end center stretch baseline'),
  ...'start end center between around evenly stretch'.split(' ').map((n) => [`place-content-${n}`, set({ justifyContent: J[n], alignContent: J[n] })] as const),
  ...'start end center stretch'.split(' ').map((n) => [`place-items-${n}`, set({ justifyItems: n, alignItems: J[n] })] as const),
  ...'auto start end center stretch'.split(' ').map((n) => [`place-self-${n}`, set({ justifySelf: J[n], alignSelf: J[n] })] as const),
  ...table('grid-flow', 'gridAutoFlow', 'row col dense row-dense col-dense', { col: 'column', dense: 'row dense', 'row-dense': 'row dense', 'col-dense': 'column dense' }),
  ['col-auto', set({ gridColumn: 'auto' })], ['row-auto', set({ gridRow: 'auto' })], ['col-span-full', set({ gridColumn: '1 / -1' })], ['row-span-full', set({ gridRow: '1 / -1' })],
  ['grid-cols-none', set({ gridTemplateColumns: 'none' })], ['grid-rows-none', set({ gridTemplateRows: 'none' })],
  ...table('auto-cols', 'gridAutoColumns', 'auto min max fr', { min: 'min-content', max: 'max-content', fr: 'minmax(0, 1fr)' }), ...table('auto-rows', 'gridAutoRows', 'auto min max fr', { min: 'min-content', max: 'max-content', fr: 'minmax(0, 1fr)' }),
  ['aspect-auto', set({ aspectRatio: 'auto' })], ['aspect-square', set({ aspectRatio: 1 })], ['aspect-video', set({ aspectRatio: '16/9' })],
  ['italic', set({ fontStyle: 'italic' })], ['not-italic', set({ fontStyle: 'normal' })],
  ['underline', set({ textDecorationLine: 'underline' })], ['line-through', set({ textDecorationLine: 'line-through' })], ['no-underline', set({ textDecorationLine: 'none' })],
  ...table('decoration', 'textDecorationStyle', 'solid double dotted dashed wavy'), ['decoration-auto', set({ textDecorationThickness: 'auto' })], ['decoration-from-font', set({ textDecorationThickness: 'auto' })], ['underline-offset-auto', set({ textUnderlineOffset: 'auto' })],
  ['antialiased', NOTHING], ['subpixel-antialiased', NOTHING],
  ['uppercase', set({ textTransform: 'uppercase' })], ['lowercase', set({ textTransform: 'lowercase' })], ['capitalize', set({ textTransform: 'capitalize' })], ['normal-case', set({ textTransform: 'none' })],
  ...table('text', 'textAlign', 'left center right justify start end', {}), ...table('align', 'verticalAlign', 'baseline sub super text-top text-bottom middle'),
  ['text-ellipsis', set({ textOverflow: 'ellipsis' })], ['text-clip', set({ textOverflow: 'clip' })], ['truncate', set({ numberOfLines: 1, textOverflow: 'ellipsis' })],
  ['whitespace-nowrap', set({ noWrap: true })], ['text-nowrap', set({ noWrap: true })], ['whitespace-normal', set({ noWrap: false })], ['text-wrap', set({ noWrap: false })], ['text-balance', NOTHING], ['text-pretty', NOTHING], ['line-clamp-none', set({ numberOfLines: 0 })],
  ['whitespace-pre', NOTHING], ['whitespace-pre-wrap', NOTHING], ['whitespace-pre-line', NOTHING], ['break-words', NOTHING], ['wrap-break-word', NOTHING], ['break-normal', NOTHING], ['break-all', set({ wordBreak: 'break-all' })],
  ['normal-nums', variant('normal')], ...['small-caps', 'oldstyle-nums', 'lining-nums', 'tabular-nums', 'proportional-nums'].map((x) => [x, variant(x)] as const),
  ['text-inherit', set({ color: 'inherit' })], ['text-current', set({ color: 'inherit' })],
  ['bg-none', (sheet) => { sheet.gradient = undefined; sheet.backgroundImage = undefined }],
  ...Object.entries(DIRECTIONS).flatMap(([k, v]) => [[`bg-linear-to-${k}`, gradient(`linear-gradient(${v},`)], [`bg-gradient-to-${k}`, gradient(`linear-gradient(${v},`)]] as const),
  ['bg-radial', gradient('radial-gradient(')], ['bg-conic', gradient('conic-gradient(')],
  ...table('border', 'borderStyle', 'solid dashed dotted none hidden'),
  ['outline-solid', set({ outlineStyle: 'solid' })], ['outline-dashed', set({ outlineStyle: 'dashed' })], ['outline-dotted', set({ outlineStyle: 'dotted' })], ['outline-none', set({ outlineStyle: 'none' })], ['outline-hidden', set({ outlineStyle: 'none' })],
  ['ring-inset', (s) => { s.ringInset = true }], ['shadow-none', (s) => { s.shadow = undefined; s.boxShadow = undefined }], ['inset-shadow-none', (s) => { s.insetShadow = undefined }], ['text-shadow-none', set({ textShadow: 'none' })],
  ['filter-none', (s) => { s.filters = undefined }], ['backdrop-filter-none', (s) => { s.backdrops = undefined }],
  ['transform-none', (s) => { for (const k of ['rx', 'ry', 'rz', 'kx', 'ky', 'transform']) s[k] = undefined }], ['translate-none', set({ translate: 'none' })], ['scale-none', set({ scale: 'none' })], ['rotate-none', set({ rotate: 'none' })],
  ['bg-clip-text', set({ backgroundClip: 'text' })], ['bg-clip-border', set({ backgroundClip: 'border-box' })], ['backface-hidden', set({ backfaceVisibility: 'hidden' })], ['backface-visible', set({ backfaceVisibility: 'visible' })],
  ...['transform', 'transform-gpu', 'transform-cpu', 'transform-flat', 'appearance-none', 'isolate', 'isolation-auto', 'filter', 'backdrop-filter', 'will-change-auto', 'will-change-transform', 'will-change-scroll', 'will-change-contents'].map((x) => [x, NOTHING] as const),
  ['transition', moves('default')], ['transition-all', moves('all')], ['transition-colors', moves('colors')], ['transition-opacity', moves('opacity')], ['transition-shadow', moves('boxShadow')], ['transition-transform', moves('transform')], ['transition-none', set({ transitionProperty: 'none' })],
  ['ease-initial', eases('ease')],
  ...['spin', 'ping', 'pulse', 'bounce', 'none'].map((x) => [`animate-${x}`, set({ animationName: x })] as const),
  ...['none', 'auto', 'box-none', 'box-only'].map((x) => [`pointer-events-${x}`, set({ pointerEvents: x })] as const),
  ['select-none', set({ userSelect: 'none' })], ['select-text', set({ userSelect: 'text' })], ['select-all', set({ userSelect: 'text' })], ['select-auto', set({ userSelect: 'auto' })],
  ['space-x-reverse', set({ spaceXReverse: true })], ['space-y-reverse', set({ spaceYReverse: true })],
  ...['contain', 'cover', 'fill', 'none', 'scale-down'].map((x) => [`object-${x}`, set({ objectFit: x })] as const),
  ...['center', 'top', 'right', 'bottom', 'left', 'top-right', 'right-top', 'bottom-right', 'right-bottom', 'bottom-left', 'left-bottom', 'top-left', 'left-top'].flatMap((x) => [[`object-${x}`, set({ objectPosition: x.replace('-', ' ') })], [`origin-${x}`, set({ transformOrigin: x.replace('-', ' ') })]] as const),
])

const BOX: Record<string, string[]> = {
  p: ['padding'], px: ['paddingHorizontal'], py: ['paddingVertical'], pt: ['paddingTop'], pr: ['paddingRight'], pb: ['paddingBottom'], pl: ['paddingLeft'], ps: ['paddingStart'], pe: ['paddingEnd'],
  m: ['margin'], mx: ['marginHorizontal'], my: ['marginVertical'], mt: ['marginTop'], mr: ['marginRight'], mb: ['marginBottom'], ml: ['marginLeft'], ms: ['marginStart'], me: ['marginEnd'],
  gap: ['gap'], 'gap-x': ['columnGap'], 'gap-y': ['rowGap'],
  inset: ['top', 'right', 'bottom', 'left'], 'inset-x': ['left', 'right'], 'inset-y': ['top', 'bottom'], top: ['top'], right: ['right'], bottom: ['bottom'], left: ['left'], start: ['start'], end: ['end'], 'inset-s': ['start'], 'inset-e': ['end'],
  basis: ['flexBasis'], indent: ['textIndent'],
}
const SIZE: Record<string, [string[], 'w' | 'h']> = { w: [['width'], 'w'], h: [['height'], 'h'], size: [['width', 'height'], 'w'], 'min-w': [['minWidth'], 'w'], 'max-w': [['maxWidth'], 'w'], 'min-h': [['minHeight'], 'h'], 'max-h': [['maxHeight'], 'h'] }
const RADII: Record<string, string[]> = {
  '': ['borderRadius'], t: ['borderTopLeftRadius', 'borderTopRightRadius'], r: ['borderTopRightRadius', 'borderBottomRightRadius'], b: ['borderBottomLeftRadius', 'borderBottomRightRadius'], l: ['borderTopLeftRadius', 'borderBottomLeftRadius'],
  tl: ['borderTopLeftRadius'], tr: ['borderTopRightRadius'], br: ['borderBottomRightRadius'], bl: ['borderBottomLeftRadius'],
  s: ['borderTopStartRadius', 'borderBottomStartRadius'], e: ['borderTopEndRadius', 'borderBottomEndRadius'], ss: ['borderTopStartRadius'], se: ['borderTopEndRadius'], es: ['borderBottomStartRadius'], ee: ['borderBottomEndRadius'],
}
const EDGES: Record<string, string[]> = { '': ['Top', 'Right', 'Bottom', 'Left'], x: ['Left', 'Right'], y: ['Top', 'Bottom'], t: ['Top'], r: ['Right'], b: ['Bottom'], l: ['Left'], s: ['Start'], e: ['End'] }
const BLENDS = new Set(['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'plus-darker', 'plus-lighter'])

/** 数字，或 `px`（1 点）。 */
const pixels = (text: string): number | null => (text === 'px' ? 1 : number(text))
const number = (text: string): number | null => (/^\d+(\.\d+)?$/.test(text) ? Number(text) : null)
const radius = (step: string): Value | null => {
  if (step === 'none') return 0
  if (step === 'full') return 9999
  const key = step || 'sm'
  const base = scale<number>('radius', key, RADIUS)
  if (base !== undefined) return (env) => tokenValue(`radius-${key}`, env.dark) ?? base
  return arbitrary(step)
}
function fontSize(text: string): Apply | null {
  const cut = text[0] === '[' || text[0] === '(' ? /^([[(].*?[\])])(?:\/(.+))?$/.exec(text) : /^([^/]+)(?:\/(.+))?$/.exec(text)
  if (!cut) return null
  const [, name, line] = cut
  const own = scale<any>('fontSize', name, TEXT)
  let size: Value | null = null
  let height: ((env: Env, size: number) => any) | null = null
  if (own !== undefined) {
    const [px, lh] = Array.isArray(own) ? own : [own, undefined]
    const custom = Object.hasOwn(config.fontSize || {}, name)
    size = (env) => tokenValue(`text-${name}`, env.dark) ?? px
    height = (env, now) => {
      const raw = tokenText(`text-${name}--line-height`, env.dark)
      if (raw !== undefined) {
        const v = tokenValue(`text-${name}--line-height`, env.dark)
        return /(px|rem|pt)/.test(raw) && !/\/\s*[\d.]+(px|rem)/.test(raw) ? v : String(v)
      }
      return lh === undefined ? undefined : custom ? String(lh) : +((lh / px) * now).toFixed(3)
    }
  } else if (/^\[(length:|[\d.]|calc)|^\(length:/.test(name)) size = arbitrary(name)
  if (size === null) return null
  const leading = line ? lineHeight(line) : null
  if (line && !leading) return null
  return (sheet, env) => {
    const px = resolveIn(size, env)
    sheet.fontSize = px
    if (leading) leading(sheet, env)
    // 写了 `leading-*` 就用它的，不论先后。
    else if (height && sheet.leading === undefined) sheet.lineHeight = height(env, Number(px)) ?? sheet.lineHeight
  }
}
function lineHeight(text: string): Apply | null {
  const named = scale<number>('leading', text, LEADING)
  if (named !== undefined) return set({ lineHeight: String(named) })
  const n = number(text)
  if (n !== null) return set({ lineHeight: n * unit() })
  const v = arbitrary(text)
  return v === null ? null : each(['lineHeight'], /^\[[\d.]+\]$/.test(text) ? String(v) : v)
}
const time = (text: string) => (number(text) !== null ? Number(text) : /^\[([\d.]+)(m?s)\]$/.test(text) ? parseFloat(text.slice(1)) * (text.includes('ms') ? 1 : 1000) : null)
const percent = (text: string) => { const n = number(text); if (n !== null) return n / 100; const v = arbitrary(text); return typeof v === 'number' ? v : typeof v === 'string' && v.endsWith('%') ? parseFloat(v) / 100 : null }
const turn = (text: string, sign: number) => { const n = number(text); if (n !== null) return n * sign; const v = arbitrary(text); return v === null || typeof v === 'function' ? null : typeof v === 'number' ? v * sign : (/turn$/.test(v) ? parseFloat(v) * 360 : /rad$/.test(v) ? (parseFloat(v) * 180) / Math.PI : parseFloat(v)) * sign }

function track(text: string): string | null {
  const n = number(text)
  if (n !== null) return `repeat(${n}, minmax(0, 1fr))`
  const v = arbitrary(text)
  return v === null || typeof v === 'function' ? null : typeof v === 'number' ? `${v}px` : v
}

function utility(name: string): Apply | null {
  const known = KEYWORDS.get(name)
  if (known) return known
  const property = /^\[(font-feature|font-variation)-settings:(.+)\]$/.exec(name)
  if (property) {
    const v = raw(`[${property[2]}]`)
    const good = property[1] === 'font-feature' ? /^(normal$|["'])/ : /^(normal|(["'])\w{4}\2 -?[\d.]+(\s*,\s*(["'])\w{4}\4 -?[\d.]+)*)$/
    return good.test(v) ? set({ [property[1] === 'font-feature' ? 'fontFeatureSettings' : 'fontVariationSettings']: v }) : null
  }
  const sign = name[0] === '-' ? -1 : 1
  const text = sign < 0 ? name.slice(1) : name
  // 前缀从长到短试：`gap-x-2` 先认 `gap-x`。
  const bracket = text.search(/[[(]/)
  const head = bracket < 0 ? text : text.slice(0, bracket - 1)
  const cuts: number[] = bracket < 0 ? [] : [bracket - 1]
  for (let i = head.lastIndexOf('-'); i > 0; i = head.lastIndexOf('-', i - 1)) cuts.push(i)
  for (const at of cuts) {
    const made = prefixed(text.slice(0, at), text.slice(at + 1), sign)
    if (made) return made
  }
  return prefixed(text, '', sign)
}

function prefixed(prefix: string, rest: string, sign: number): Apply | null {
  if (rest && Object.hasOwn(BOX, prefix)) return each(BOX[prefix], prefix === 'basis' && Object.hasOwn(CONTAINERS, rest) ? CONTAINERS[rest] : spacing(rest, sign))
  if (rest && Object.hasOwn(SIZE, prefix)) return prefix === 'size' && ['screen', 'dvh', 'dvw'].includes(rest) ? null : each(SIZE[prefix][0], sizing(rest, SIZE[prefix][1]))
  const part = /^(rounded|border|divide)(?:-(\w{1,2}))?$/.exec(prefix)
  if (part?.[1] === 'rounded' && Object.hasOwn(RADII, part[2] || '')) return each(RADII[part[2] || ''], radius(rest))
  if (part?.[1] === 'border' && Object.hasOwn(EDGES, part[2] || '')) {
    const edges = EDGES[part[2] || '']
    const width = rest === '' ? 1 : number(rest) ?? (/^\[(length:|[\d.])|^\(length:/.test(rest) ? arbitrary(rest) : null)
    if (width !== null) return each(edges.map((e) => `border${e}Width`), width)
    return tint(edges.map((e) => `border${e}Color`), color(rest))
  }
  switch (prefix) {
    case 'bg': {
      const c = color(rest)
      if (c) return (sheet, env) => { sheet.backgroundColor = c(env) }
      const v = raw(rest)
      return v && /^(repeating-)?(linear|radial|conic)-gradient\(.*\)$/s.test(v) ? set({ backgroundImage: v }) : null
    }
    case 'bg-linear': case 'bg-conic': {
      const n = turn(rest, sign)
      const kind = prefix === 'bg-linear' ? 'linear' : 'conic'
      return n === null ? null : gradient(`${kind}-gradient(${kind === 'conic' ? 'from ' : ''}${n}deg,`)
    }
    case 'bg-radial': { const v = arbitrary(rest); return typeof v === 'string' ? gradient(`radial-gradient(${v},`) : null }
    case 'from': case 'via': case 'to': {
      if (/^\d+%$/.test(rest)) return (s) => { s[`${prefix}At`] = rest }
      return tint([prefix], color(rest))
    }
    case 'text': return fontSize(rest) || tint(['color'], color(rest))
    case 'text-shadow': {
      const v = shadow(rest, (key) => TEXT_SHADOWS[key])
      return v && (typeof v === 'function' ? (s, env) => { s.textShadowColor = v(env) } : (s) => { s.textShadow = v.layers; s.textShadowAlpha = v.alpha ?? 1 })
    }
    case 'font-features': { const v = raw(rest); return v && /^(normal$|["'])/.test(v) ? set({ fontFeatureSettings: v }) : null }
    case 'font': {
      const weight = scale<number>('fontWeight', rest, WEIGHTS)
      if (weight !== undefined) return set({ fontWeight: weight })
      const family = config.fontFamily?.[rest]
      if (family) return set({ fontFamily: family })
      if (rest === 'sans' || rest === 'mono' || rest === 'serif') return (sheet, env) => { sheet.fontFamily = tokenText(`font-${rest}`, env.dark) || rest }
      const v = arbitrary(rest)
      return v === null ? null : (sheet, env) => { const x = resolveIn(v, env); sheet[typeof x === 'number' ? 'fontWeight' : 'fontFamily'] = x }
    }
    case 'leading': { const own = lineHeight(rest); return own && ((sheet, env) => { own(sheet, env); sheet.leading = true }) }
    case 'tracking': {
      const n = scale<number>('tracking', rest, TRACKING)
      if (n !== undefined) return set({ letterSpacing: n === 0 ? 0 : `${n * sign}em` })
      return each(['letterSpacing'], arbitrary(rest))
    }
    case 'line-clamp': { const n = number(rest) ?? arbitrary(rest); return typeof n === 'number' ? set({ numberOfLines: n }) : null }
    case 'decoration': { const n = pixels(rest); return n !== null ? set({ textDecorationThickness: n }) : tint(['textDecorationColor'], color(rest)) }
    case 'underline-offset': { const n = pixels(rest); return n !== null ? set({ textUnderlineOffset: n * sign }) : each(['textUnderlineOffset'], arbitrary(rest)) }
    case 'align': return each(['verticalAlign'], arbitrary(rest))
    case 'flex': { const n = number(rest) ?? arbitrary(rest); return n === null || typeof n === 'function' ? null : set({ flex: FRACTION.test(rest) ? `1 1 ${spacing(rest)}` : n }) }
    case 'grow': case 'shrink': { const n = number(rest) ?? arbitrary(rest); return n === null ? null : each([prefix === 'grow' ? 'flexGrow' : 'flexShrink'], n) }
    case 'order': { const n = rest === 'first' ? -9999 : rest === 'last' ? 9999 : rest === 'none' ? 0 : number(rest) ?? arbitrary(rest); return typeof n === 'number' ? set({ order: String(n * sign) }) : null }
    case 'z': { const n = rest === 'auto' ? 'auto' : number(rest) ?? arbitrary(rest); return n === null || typeof n === 'function' ? null : set({ zIndex: typeof n === 'number' ? n * sign : n }) }
    case 'grid-cols': case 'grid-rows': case 'auto-cols': case 'auto-rows': {
      const v = track(rest)
      return v === null ? null : set({ [{ 'grid-cols': 'gridTemplateColumns', 'grid-rows': 'gridTemplateRows', 'auto-cols': 'gridAutoColumns', 'auto-rows': 'gridAutoRows' }[prefix]]: v })
    }
    case 'col-span': case 'row-span': { const n = number(rest) ?? arbitrary(rest); return n === null || typeof n === 'function' ? null : set({ [prefix === 'col-span' ? 'gridColumn' : 'gridRow']: `span ${n} / span ${n}` }) }
    case 'col-start': case 'col-end': case 'row-start': case 'row-end': { const n = rest === 'auto' ? 'auto' : number(rest) ?? arbitrary(rest); return n === null || typeof n === 'function' ? null : set({ [`grid${prefix[0] === 'c' ? 'Column' : 'Row'}${prefix.endsWith('start') ? 'Start' : 'End'}`]: typeof n === 'number' ? n * sign : n }) }
    case 'col': case 'row': { const v = arbitrary(rest); return v === null || typeof v === 'function' ? null : set({ [prefix === 'col' ? 'gridColumn' : 'gridRow']: v }) }
    case 'aspect': { const v = scale<number>('aspect', rest, {}) ?? (FRACTION.test(rest) ? rest : arbitrary(rest)); return v === null || typeof v === 'function' ? null : set({ aspectRatio: v }) }
    case 'opacity': { const n = percent(rest); return n === null ? null : set({ opacity: n }) }
    case 'mix-blend': return BLENDS.has(rest) ? set({ mixBlendMode: rest }) : null
    case 'object': { const v = arbitrary(rest); return typeof v === 'string' ? set({ objectPosition: v }) : null }
    case 'origin': { const v = arbitrary(rest); return typeof v === 'string' ? set({ transformOrigin: v }) : null }
    case 'tint': return tint(['tintColor'], color(rest))
    case 'fill': case 'stroke': { if (rest === 'none') return set({ [prefix]: 'none' }); const n = prefix === 'stroke' ? number(rest) ?? (/^\[(length:|number:|[\d.])/.test(rest) ? arbitrary(rest) : null) : null; return n !== null ? each(['strokeWidth'], n) : tint([prefix], color(rest)) }
    case 'accent': return tint(['accentColor'], color(rest))
    case 'caret': return tint(['caretColor'], color(rest))
    case 'cursor': return NOTHING
    case 'outline': {
      const n = rest === '' ? 1 : pixels(rest) ?? (/^\[(length:|[\d.])/.test(rest) ? arbitrary(rest) : null)
      return n !== null ? each(['outlineWidth'], n) : tint(['outlineColor'], color(rest))
    }
    case 'outline-offset': { const n = pixels(rest); return n !== null ? set({ outlineOffset: n * sign }) : each(['outlineOffset'], arbitrary(rest)) }
    case 'ring': case 'inset-ring': {
      const key = prefix === 'ring' ? 'ring' : 'insetRing'
      const n = rest === '' ? 1 : number(rest) ?? (/^\[(length:|[\d.])|^\((length|number):/.test(rest) ? arbitrary(rest) : null)
      return n !== null ? (sheet, env) => { sheet[key] = Number(resolveIn(n, env)) } : tint([`${key}Color`], color(rest))
    }
    case 'ring-offset': { const n = number(rest) ?? (/^\((length|number):|^\[(length:|[\d.])/.test(rest) ? arbitrary(rest) : null); return n !== null ? (s, env) => { s.ringOffset = Number(resolveIn(n, env)) } : tint(['ringOffsetColor'], color(rest)) }
    case 'shadow': case 'inset-shadow': {
      const inset = prefix === 'inset-shadow'
      const key = inset ? 'insetShadow' : 'shadow'
      const v = shadow(rest, (name) => scale<string>(key, name, inset ? INSET_SHADOWS : SHADOWS))
      if (!v) return null
      if (typeof v === 'function') return tint([`${key}Color`], v)
      const layers = inset && !v.layers.startsWith('inset') ? `inset ${v.layers}` : v.layers
      return (s) => { s[key] = layers; s[`${key}Alpha`] = v.alpha ?? 1; if (!inset) s.boxShadow = undefined }
    }
    case 'duration': case 'delay': { const n = rest === 'initial' ? 0 : time(rest); return n === null ? null : prefix === 'duration' ? set({ transitionDuration: n, transitionEased: true }) : set({ transitionDelay: n }) }
    case 'ease': {
      const spring = /^spring-\[([\d.]+),([\d.]+)(?:,([\d.]+))?\]$/.exec(rest)
      if (spring) return Number(spring[1]) && Number(spring[2]) ? eases(`spring(${spring.slice(1).filter(Boolean)})`) : null
      const curve = scale<number[]>('ease', rest, EASE)
      const v = curve ? `cubic-bezier(${curve})` : arbitrary(rest)
      return typeof v === 'string' ? eases(v) : null
    }
    case 'transition': { const v = arbitrary(rest); return typeof v === 'string' ? moves(v) : null }
    case 'animate': return null
    case 'translate': { const v = spacing(rest, sign); return v === null ? null : (s, env) => { s.tx = s.ty = resolveIn(v, env) } }
    case 'translate-x': case 'translate-y': { const v = spacing(rest, sign); return v === null ? null : (s, env) => { s[prefix === 'translate-x' ? 'tx' : 'ty'] = resolveIn(v, env) } }
    case 'scale': case 'scale-x': case 'scale-y': {
      const variable = /^\((?:number:)?--([\w-]+)\)$/.exec(rest) || /^\[(?:number:)?var\(--([\w-]+)\)\]$/.exec(rest)
      const n = percent(rest)
      if (n === null && !variable) return null
      return (s, env) => { const x = variable ? Number(tokenValue(variable[1], env.dark) ?? 1) : n * sign; if (prefix !== 'scale-y') s.sx = x; if (prefix !== 'scale-x') s.sy = x }
    }
    case 'rotate': { const n = turn(rest, sign); return n === null ? null : (s) => { s.rotate = n } }
    case 'rotate-x': case 'rotate-y': case 'rotate-z': { const n = turn(rest, sign); return n === null ? null : (s) => { s[`r${prefix.at(-1)}`] = n } }
    case 'skew': { const n = turn(rest, sign); return n === null ? null : (s) => { s.kx = s.ky = n } }
    case 'skew-x': case 'skew-y': { const n = turn(rest, sign); return n === null ? null : (s) => { s[prefix === 'skew-x' ? 'kx' : 'ky'] = n } }
    case 'perspective': { const n = rest === 'none' ? 'none' : scale<number>('perspective', rest, PERSPECTIVE) ?? arbitrary(rest); return n === null ? null : each(['perspective'], n) }
    case 'blur': case 'backdrop-blur': {
      const n = scale<number>('blur', rest, BLUR) ?? arbitrary(rest)
      return typeof n === 'number' ? filter(prefix === 'blur' ? 'filters' : 'backdrops', 'blur', `blur(${n}px)`) : null
    }
    case 'drop-shadow': {
      if (rest === 'none') return filter('filters', 'drop', '')
      const v = shadow(rest, (key) => scale<string>('dropShadow', key, DROP_SHADOWS))
      if (!v) return null
      if (typeof v === 'function') return tint(['dropShadowColor'], v)
      const put = filter('filters', 'drop', v.layers)
      return (s, env) => { put(s, env); s.dropShadowAlpha = v.alpha ?? 1 }
    }
    case 'will-change': return raw(rest) ? NOTHING : null
    case 'space-x': case 'space-y': { const v = spacing(rest, sign); return v === null ? null : each([prefix === 'space-x' ? 'spaceX' : 'spaceY'], v) }
    case 'divide-x': case 'divide-y': { const n = rest === '' ? 1 : number(rest); return n === null ? null : set({ [prefix === 'divide-x' ? 'divideX' : 'divideY']: n }) }
    case 'divide': return ['solid', 'dashed', 'dotted'].includes(rest) ? set({ divideStyle: rest }) : tint(['divideColor'], color(rest))
    case 'mask': case 'clip': { const v = raw(rest); return v ? set({ [prefix === 'mask' ? 'maskImage' : 'clipPath']: v }) : null }
  }
  const effect = /^(backdrop-)?(brightness|contrast|grayscale|hue-rotate|invert|opacity|saturate|sepia)$/.exec(prefix)
  if (effect) {
    const n = effect[2] === 'hue-rotate' ? turn(rest, sign) : rest === '' ? 1 : percent(rest)
    if (n !== null) return filter(effect[1] ? 'backdrops' : 'filters', effect[2], `${effect[2]}(${n}${effect[2] === 'hue-rotate' ? 'deg' : ''})`)
  }
  return null
}

// 变体 ---------------------------------------------------------------------

const STATES: Record<string, [number, number]> = {
  // [次序, 状态]
  hover: [20, STATE.hovered], 'focus-within': [19, STATE.focusWithin], focus: [21, STATE.focused], 'focus-visible': [22, STATE.focusVisible], active: [23, STATE.pressed], disabled: [25, STATE.disabled],
  checked: [14, STATE.checked], indeterminate: [15, STATE.indeterminate], selected: [16, STATE.selected],
  'aria-busy': [30, STATE.busy], 'aria-checked': [31, STATE.checked], 'aria-expanded': [32, STATE.expanded], 'aria-invalid': [33, STATE.invalid], 'aria-pressed': [34, STATE.ariaPressed], 'aria-selected': [35, STATE.selected],
}
const INTERACTIVE = STATE.pressed | STATE.hovered | STATE.focused | STATE.focusWithin | STATE.focusVisible
const PLACES: Record<string, [number, number]> = { first: [10, PLACE.first], last: [11, PLACE.last], only: [12, PLACE.only], odd: [13, PLACE.odd], even: [13.5, PLACE.even] }

type Variant = { order: number; deps: number; when: (s: Scope) => boolean }
const width = (text: string) => { const v = arbitrary(text); return typeof v === 'number' ? v : null }

function variantOf(name: string): Variant | null {
  const own = STATES[name]
  if (own) return { order: own[0], deps: DEPS.state, when: (s) => !!(s.states & own[1]) && !(own[1] & INTERACTIVE && s.states & STATE.disabled) }
  if (name === 'enabled') return { order: 24, deps: DEPS.state, when: (s) => !(s.states & STATE.disabled) }
  const place = PLACES[name]
  if (place) return { order: place[0], deps: DEPS.place, when: (s) => !!(s.place & place[1]) }
  if (name.startsWith('group-')) {
    const [body, label = ''] = name.slice(6).split('/')
    const state = STATES[body]
    if (state) return { order: 5 + state[0] / 100, deps: DEPS.group, when: (s) => { const g = s.group(label); return !!g && !!(g.states & state[1]) && !(state[1] & INTERACTIVE && g.states & STATE.disabled) } }
    if (body.startsWith('data-')) return { order: 6, deps: DEPS.group, when: (s) => { const v = s.group(label)?.data?.[body.slice(5)]; return v !== undefined && v !== false && v !== null } }
    return null
  }
  if (name.startsWith('data-')) return { order: 40, deps: DEPS.data, when: (s) => { const v = s.data?.[name.slice(5)]; return v !== undefined && v !== false && v !== null } }
  switch (name) {
    case 'motion-safe': return { order: 45, deps: DEPS.env, when: (s) => !s.env.reduceMotion }
    case 'motion-reduce': return { order: 46, deps: DEPS.env, when: (s) => s.env.reduceMotion }
    case 'portrait': return { order: 80, deps: DEPS.env, when: (s) => s.env.height >= s.env.width }
    case 'landscape': return { order: 81, deps: DEPS.env, when: (s) => s.env.width > s.env.height }
    case 'ltr': return { order: 82, deps: DEPS.env, when: (s) => !s.env.rtl }
    case 'rtl': return { order: 83, deps: DEPS.env, when: (s) => s.env.rtl }
    case 'dark': return { order: 90, deps: DEPS.env, when: (s) => s.env.dark }
    case 'pointer-coarse': return { order: 85, deps: 0, when: () => true }
    case 'pointer-fine': case 'terminal': case 'ios': case 'android': case 'web': case 'macos': case 'windows': case 'linux': return { order: 85, deps: 0, when: () => false }
    case 'weapp': return { order: 85, deps: 0, when: () => true }
  }
  const at = name[0] === '@'
  const body = at ? name.slice(1) : name
  const [query, label = ''] = at ? body.split('/') : [body]
  const max = query.startsWith('max-')
  const key = query.replace(/^(min|max)-/, '')
  const points = key[0] === '[' ? width(key) : at ? scale<number>('container', key, CONTAINERS) : scale<number>('breakpoints', key, BREAKPOINTS)
  if (points === undefined || points === null) return null
  const order = (at ? 65 : 50) + (max ? 5 - points / 1000 : 6 + points / 1000)
  if (at) return { order, deps: DEPS.container, when: (s) => { const w = s.container(label); return w !== null && (max ? w < points : w >= points) } }
  return { order, deps: DEPS.env, when: (s) => (max ? s.env.width < points : s.env.width >= points) }
}

// 类名串 --------------------------------------------------------------------

/** 冒号切开变体，方括号里的不算。 */
function variants(token: string): string[] {
  const out: string[] = []
  let level = 0
  let start = 0
  for (let i = 0; i < token.length; i++) {
    const c = token[i]
    if (c === '[' || c === '(') level++
    else if (c === ']' || c === ')') level--
    else if (c === ':' && !level) {
      out.push(token.slice(start, i))
      start = i + 1
    }
  }
  out.push(token.slice(start))
  return out
}

const cache = new Map<string, Rules>()

export function parseClasses(text: string): Rules {
  const known = cache.get(text)
  if (known) return known
  const made: Rules = { list: [], deps: 0, group: null, container: null, unknown: [] }
  for (const token of text.split(/\s+/)) {
    if (!token) continue
    if (/^group(\/[\w-]+)?$/.test(token)) {
      made.group = token.slice(6)
      continue
    }
    if (/^@container(\/[\w-]+)?$/.test(token)) {
      made.container = token.slice(11)
      continue
    }
    const parts = variants(token)
    let name = parts.pop()
    const important = name[0] === '!' || name.endsWith('!')
    if (important) name = name.replace(/^!|!$/, '')
    let placeholder = false
    let selection = false
    const found: Variant[] = []
    let bad = false
    for (const part of parts) {
      if (part === 'placeholder') placeholder = true
      else if (part === 'selection') selection = true
      else {
        const v = variantOf(part)
        if (v) found.push(v)
        else bad = true
      }
    }
    let apply = bad ? null : utility(name)
    if (!apply) {
      made.unknown.push(token)
      continue
    }
    if (placeholder || selection) {
      const inner = apply
      apply = (sheet, env) => {
        const only: Sheet = {}
        inner(only, env)
        if (placeholder && only.color) sheet.placeholderColor = only.color
        if (selection && only.backgroundColor) sheet.selectionColor = only.backgroundColor
      }
    }
    if (important && /^-?space-/.test(name)) {
      const inner = apply
      apply = (sheet, env) => { inner(sheet, env); sheet.spaceImportant = true }
    }
    const orders = found.map((v) => v.order).sort((a, b) => b - a)
    // 最高的变体先比，相同再比下一个；多一个变体的排在后面。
    const order = orders.reduce((sum, v, i) => sum + v / 100 ** i, 0)
    let deps = DEPS.env
    for (const v of found) deps |= v.deps
    made.list.push({ order, important, deps, when: found.map((v) => v.when), apply })
    made.deps |= deps
  }
  made.list = made.list.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => Number(a.important) - Number(b.important) || a.order - b.order || i - j).map(([r]) => r)
  if (cache.size > 4096) cache.clear()
  cache.set(text, made)
  return made
}

/** @param important 只要带 `!` 的，或只要不带的 */
export function applyRules(sheet: Sheet, rules: Rules, scope: Scope, important: boolean) {
  for (const rule of rules.list) if (rule.important === important && rule.when.every((w) => w(scope))) rule.apply(sheet, scope.env)
}
