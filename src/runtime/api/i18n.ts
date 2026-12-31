// `nsh/i18n`。

import { signal, untracked } from '../core/reactive.ts'
import { chosenLocale, locale, localeSettings, setShownIn } from '../core/env.ts'

type Table = Record<string, string>
let translations = new Map<string, Table>()
const version = signal(0)

/** `zh-Hans-CN` → `zh-Hans` → `zh`。 */
function* shorter(tag: string) {
  for (let t = tag; t; t = t.includes('-') ? t.slice(0, t.lastIndexOf('-')) : '') yield t
}
function lookup(tag: string, key: string): string | undefined {
  for (const t of shorter(tag)) {
    const text = translations.get(t)?.[key]
    if (typeof text === 'string') return text
  }
  return translations.get('en')?.[key]
}
const known = (tag: string) => [...shorter(tag)].some((t) => translations.has(t))
// 有翻译但都不是用户的语言时，显示的是英文。
setShownIn((languages) => (translations.size ? (languages.find(known) ?? 'en') : languages[0]))

/** `nsh:rt` 的 `i18n(json)`：打包时收进来的翻译。 */
export function installTranslations(json: string) {
  const next = new Map<string, Table>()
  for (const [tag, table] of Object.entries(JSON.parse(json).translations ?? {})) if (table && typeof table === 'object') next.set(tag, { ...(table as Table) })
  translations = next
  version.update((n) => n + 1)
}

export function t(key: string, options?: any): string {
  version()
  const { locale: asked, ...args } = options || {}
  const tag = String(asked ?? localeSettings().languages.find(known) ?? locale())
  const text = lookup(tag, String(key))
  if (text === undefined) return `${tag}.${key}`
  return text.replace(/%\{([^{}]+)\}/g, (all, name) => (Object.prototype.hasOwnProperty.call(args, name) ? String(args[name]) : all))
}
export function setLocale(tag: string | null) {
  if (tag === null || tag === undefined) {
    chosenLocale.set(null)
    return
  }
  if (typeof tag !== 'string' || !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(tag)) throw new RangeError('setLocale: 要给 BCP 47 语言标签（"zh-CN"）或 null')
  chosenLocale.set(tag)
}
export const availableLocales = () => {
  version()
  return [...translations.keys()].sort()
}
export function addTranslations(map: Record<string, Table>) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) throw new TypeError('addTranslations: 要给 { [语言]: { [键]: 文字 } }')
  const next = new Map(untracked(() => translations))
  for (const [tag, table] of Object.entries(map)) {
    if (!table || typeof table !== 'object' || Object.values(table).some((v) => typeof v !== 'string')) throw new TypeError('addTranslations: 每种语言要给 { [键]: 文字 }')
    next.set(tag, { ...next.get(tag), ...table })
  }
  translations = next
  version.update((n) => n + 1)
}
