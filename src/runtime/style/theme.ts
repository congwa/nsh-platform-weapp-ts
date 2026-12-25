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
  apply(theme || base)
  themeVersion.update((n) => n + 1)
}

export const tokenText = (name: string, isDark: boolean): string | undefined => {
  const value = (isDark ? dark : light)[name]
  return value === undefined ? undefined : String(value)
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
  const calc = /^calc\((.*)\)$/s.exec(text.trim())
  return calc ? arithmetic(calc[1], rem) : null
}

/** 只有数字、长度和四则运算的 `calc()`。 */
function arithmetic(text: string, rem: number): number | null {
  const tokens = text.replace(/calc\(/g, '(').match(/-?[\d.]+(?:px|pt|rem|em)?|[()*/+-]/g)
  if (!tokens || tokens.join('') !== text.replace(/calc\(/g, '(').replace(/\s+/g, '')) return null
  let i = 0
  const atom = (): number => {
    if (tokens[i] === '(') {
      i++
      const v = sum()
      i++
      return v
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
