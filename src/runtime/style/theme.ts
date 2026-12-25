// 应用的主题令牌（`nsh.json` 的 `theme`）和 Tailwind 配置（`tailwind`）。

import { signal } from '../core/reactive.ts'
import { formatColor, parseColor } from './color.ts'
import { DEFAULT_THEME } from './default-theme.ts'

type Vars = Record<string, string | number>
export interface ThemeFile { cssVars?: { theme?: Vars; light?: Vars; dark?: Vars } }

const flat = (section: any): Vars => {
  const { syntax, ...rest } = section || {}
  for (const [name, spec] of Object.entries<any>(syntax || {})) {
    if (spec?.color !== undefined) rest[`syntax-${name}`] = spec.color
    if (spec?.font_style) rest[`syntax-${name}-italic`] = spec.font_style === 'italic' ? 1 : 0
    if (spec?.font_weight) rest[`syntax-${name}-font-weight`] = spec.font_weight
  }
  return rest
}

let light: Vars = {}
let dark: Vars = {}
let base: ThemeFile | null = null
const values = new Map<string, string | number | undefined>()
/** 主题换过几次：读它就会跟着变。 */
export const themeVersion = signal(0)

function apply(theme: ThemeFile | null) {
  const vars = theme?.cssVars || {}
  const over = (name: 'theme' | 'light' | 'dark') => ({ ...flat((DEFAULT_THEME.cssVars as any)[name]), ...flat(vars[name]) })
  const [common, l, d] = [over('theme'), over('light'), over('dark')]
  light = { ...common, ...d, ...l }
  dark = { ...common, ...l, ...d }
  values.clear()
}

apply(null)
/** 打包时带上的主题。 */
export function installTheme(theme: ThemeFile | null) {
  base = theme
  apply(theme)
}
export function setTheme(theme: ThemeFile | null) {
  if (theme) check(theme)
  apply(theme || base)
  themeVersion.update((n) => n + 1)
}

export const tokenText = (name: string, isDark: boolean): string | undefined => {
  const value = (isDark ? dark : light)[name]
  return value === undefined ? undefined : String(value)
}

/** 有读不懂的值就拒绝整个主题，现在用的保持不变。 */
function check(theme: ThemeFile) {
  const plain = (v: any) => typeof v === 'object' && v !== null && !Array.isArray(v)
  if (!plain(theme) || ('cssVars' in theme && !plain(theme.cssVars))) throw new TypeError('setTheme: cssVars 要是对象')
  const bad: string[] = []
  const sections = Object.entries<any>(theme.cssVars || {})
  for (const [section, vars] of sections) {
    if (!plain(vars)) throw new TypeError(`setTheme: cssVars.${section} 要是对象`)
    const common: any = theme.cssVars.theme
    const named = (name: string) => vars[name] ?? common?.[name] ?? tokenText(name, section === 'dark')
    for (const [name, value] of Object.entries<any>(vars)) {
      if (name === 'syntax') continue
      if (typeof value !== 'string') {
        if (typeof value !== 'number') bad.push(name)
        continue
      }
      // 字体名、阴影这些原样留着；写成颜色或算式的要算得出来。
      const text = value.trim()
      if (/^(#|[a-z-]+\()/i.test(text) && !/^var\(/.test(text) && !parseColor(text, named) && length(substitute(text, named)) === null) bad.push(`${name}: ${value}`)
    }
  }
  if (bad.length) throw new TypeError(`setTheme: 读不懂 ${bad.join('；')}`)
}

/** 令牌的值：颜色是 CSS 颜色，长度是点数，其余原样。 */
export function tokenValue(name: string, isDark: boolean): string | number | undefined {
  const key = (isDark ? 'd' : 'l') + name
  if (!values.has(key)) values.set(key, resolve(name, isDark))
  return values.get(key)
}

function resolve(name: string, isDark: boolean) {
  const raw = (isDark ? dark : light)[name]
  if (raw === undefined || typeof raw === 'number') return raw
  const vars = (x: string) => tokenText(x, isDark)
  const color = parseColor(raw, vars)
  if (color) return formatColor(color)
  const text = substitute(raw, vars)
  const n = length(text)
  return n === null ? text : n
}

export function substitute(text: string, vars: (name: string) => string | undefined): string {
  for (let i = 0; i < 20 && text.includes('var('); i++) text = text.replace(/var\(--([\w-]+)(?:,([^()]*))?\)/g, (_, name, fallback) => vars(name) ?? fallback ?? '')
  return text
}

/** `12px`、`0.5rem`、`calc(10px * 0.8)` → 点数；不是长度时为 null。 */
export function length(text: string, rem = 16): number | null {
  const plain = /^(-?[\d.]+(?:e-?\d+)?)(px|pt|rem|em)?$/.exec(text.trim())
  if (plain) return parseFloat(plain[1]) * (plain[2] === 'rem' || plain[2] === 'em' ? rem : 1)
  return /^(calc|min|max|clamp)\(.*\)$/s.test(text.trim()) ? arithmetic(text.trim(), rem) : null
}

/** 只有数字、长度的 `calc()`、`min()`、`max()`、`clamp()`。 */
function arithmetic(text: string, rem: number): number | null {
  const tokens = text.replace(/calc\(/g, '(').match(/-?[\d.]+(?:px|pt|rem|em)?|(?:min|max|clamp)\(|[()*/+,-]/g)
  if (!tokens || tokens.join('') !== text.replace(/calc\(/g, '(').replace(/\s+/g, '')) return null
  let i = 0
  const atom = (): number => {
    if (tokens[i] === '(') {
      i++
      const v = sum()
      i++
      return v
    }
    if (/^[a-z]+\($/.test(tokens[i] || '')) {
      const name = tokens[i]
      const list: number[] = []
      do {
        i++
        list.push(sum())
      } while (tokens[i] === ',')
      if (tokens[i++] !== ')') return NaN
      return name === 'min(' ? Math.min(...list) : name === 'max(' ? Math.max(...list) : list.length === 3 ? Math.max(list[0], Math.min(list[1], list[2])) : NaN
    }
    return length(tokens[i++] || '', rem) ?? NaN
  }
  const product = (): number => {
    let v = atom()
    while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * atom() : v / atom()
    return v
  }
  const sum = (): number => {
    let v = product()
    for (;;) {
      if (tokens[i] === '+') { i++; v += product() }
      else if (tokens[i] === '-') { i++; v -= product() }
      else if (/^-\d/.test(tokens[i] || '')) v += product()
      else return v
    }
  }
  const v = sum()
  return Number.isFinite(v) && i >= tokens.length ? v : null
}
