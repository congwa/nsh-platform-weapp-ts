// 文档的结构：官方的写法（数据，或者带函数的）转成 ProseMirror 的 `Schema`。

import { Schema, type Attrs, type Mark, type MarkSpec, type Node, type NodeSpec } from 'prosemirror-model'
import type { Dom } from './dom.ts'

/** 属性落在 HTML 的哪里：属性名、`{ attribute }`、`{ style }`，`false` 是不管。 */
type Place = string | { attribute?: string; style?: string } | false
export interface Attr {
  default?: any
  validate?: string | null
  parseHTML?: Place | null
  renderHTML?: Place | null
  /** 拆开段落时带不带到新的一段。 */
  keepOnSplit?: boolean | null
  rendered?: boolean | null
  allowed?: string[]
}
type Pairs<T> = [string, T][]
export type Spec = Record<string, any> & { attrs?: Record<string, Attr> | Pairs<Attr> }
export interface SchemaSpec { nodes: Record<string, Spec> | Pairs<Spec>; marks?: Record<string, Spec> | Pairs<Spec>; topNode?: string }
/** `toDOM` 的写法：`['p', { class: 'x', title: { attr: 'title' } }, 0]`。 */
export type Output = any

export function pairs<T>(value: Record<string, T> | Pairs<T> | null | undefined): Pairs<T> {
  if (value == null) return []
  if (!Array.isArray(value)) {
    if (typeof value !== 'object') throw new Error('Expected an object or an array of [name, spec] pairs')
    return Object.entries(value)
  }
  for (const item of value) if (!Array.isArray(item) || typeof item[0] !== 'string') throw new Error('Expected [name, spec] pairs')
  return value
}

const TYPES = new Set(['string', 'number', 'boolean', 'any'])
function convertAttrs(attrs: Pairs<Attr>) {
  const out: Record<string, any> = {}
  for (const [name, a] of attrs) {
    if (a?.validate != null && !TYPES.has(a.validate)) throw new Error(`Unknown attribute type ${a.validate}`)
    placeOf(a?.parseHTML, 'parseHTML')
    placeOf(a?.renderHTML, 'renderHTML')
    out[name] = {
      ...(a && 'default' in a && a.default !== undefined ? { default: a.default } : {}),
      ...(a?.validate && a.validate !== 'any' ? { validate: (v: unknown) => { if (typeof v !== a.validate) throw new RangeError(`Expected value of type ${a.validate} for attribute ${name}, got ${v === null ? 'null' : typeof v}`) } } : {}),
    }
  }
  return out
}

/** `[是样式, 名字]`；`false` 是不管，`null` 是没有写。 */
function placeOf(place: Place | null | undefined, key: string): [boolean, string] | false | null {
  if (place == null) return null
  if (place === false) return false
  if (typeof place === 'string') return [false, place]
  if (typeof place.attribute === 'string' && place.style === undefined) return [false, place.attribute]
  if (typeof place.style === 'string' && place.attribute === undefined) return [true, place.style]
  throw new Error(`${key} must be {"attribute": name} or {"style": property}`)
}

function typed(kind: string | null | undefined, raw: string): any {
  if (kind === 'number') return raw.trim() && Number.isFinite(+raw) ? +raw : undefined
  if (kind === 'boolean') return raw !== 'false'
  return raw
}
const guess = (raw: string) => (raw === 'true' ? true : raw === 'false' ? false : /^[+-]?(\d+|\d*\.\d+)$/.test(raw) ? +raw : raw)

/** HTML 元素上写着的属性值。 */
function parsedAttrs(attrs: Pairs<Attr>, dom: Dom, own: Attrs | null | undefined): Attrs | null {
  let out: Record<string, any> | null = own ? { ...own } : null
  for (const [name, a] of attrs) {
    const place = placeOf(a?.parseHTML, 'parseHTML')
    if (place === false) continue
    const raw = place ? (place[0] ? dom.style.getPropertyValue(place[1]) || null : dom.getAttribute(place[1])) : dom.getAttribute(name)
    if (raw === null || (a.allowed && !a.allowed.includes(raw.trim()))) continue
    const value = a.validate === 'number' || a.validate === 'boolean' ? typed(a.validate, raw) : guess(raw)
    if (value !== undefined) (out ||= {})[name] = value
  }
  return out
}

function convertRules(rules: any, attrs: Pairs<Attr>): any[] {
  if (rules == null) return []
  if (!Array.isArray(rules)) throw new Error('parseDOM must be an array')
  return rules.map((r) => {
    if (typeof r !== 'object' || !r) throw new Error('parseDOM rules must be objects')
    const { attrs: fixed, getAttrs, ...rest } = r
    const read = typeof getAttrs === 'function'
      ? getAttrs
      : getAttrs
        ? (dom: Dom) => {
            const out: Record<string, any> = { ...fixed }
            for (const [name, from] of Object.entries(getAttrs as Record<string, string>)) {
              const raw = dom.getAttribute(from)
              const value = raw === null ? undefined : typed(attrs.find(([n]) => n === name)?.[1].validate, raw)
              if (value !== undefined) out[name] = value
            }
            return out
          }
        : () => fixed
    if (r.style != null) return { ...rest, getAttrs: (value: string) => (typeof getAttrs === 'function' ? getAttrs(value) : fixed) }
    const plain = r.ignore || r.skip
    return {
      ...rest,
      getAttrs(dom: Dom) {
        const own = read(dom)
        if (own === false) return false
        if (plain) return own
        const all = parsedAttrs(attrs, dom, own)
        return attrs.some(([name, a]) => !('default' in (a || {})) && all?.[name] === undefined) ? false : all
      },
    }
  })
}

/** 官方写法里各种属性的默认值和 ProseMirror 的一样；多出来的字段原样留在 `spec` 上。 */
const convert = (spec: Spec) => {
  const attrs = pairs(spec.attrs)
  const out: any = {}
  for (const key of Object.keys(spec)) if (spec[key] !== null) out[key] = spec[key]
  return { ...out, attrs: convertAttrs(attrs), own: attrs, parseDOM: convertRules(spec.parseDOM, attrs), ...(typeof spec.leafText === 'string' ? { leafText: () => spec.leafText } : {}) }
}
export function buildSchema(spec: SchemaSpec): Schema {
  const map = (list: Pairs<Spec>) => Object.fromEntries(list.map(([name, s]) => [name, convert(s || {})]))
  return new Schema({ nodes: map(pairs(spec.nodes)) as Record<string, NodeSpec>, marks: map(pairs(spec.marks)) as Record<string, MarkSpec>, ...(spec.topNode ? { topNode: spec.topNode } : {}) })
}
/** `Schema` 用过的写法，能再改了用（加上 mention）。 */
export const specOf = (schema: Schema): SchemaSpec => {
  const back = (map: any): Pairs<Spec> => {
    const out: Pairs<Spec> = []
    map.forEach((name: string, s: any) => out.push([name, sources.get(s) || s]))
    return out
  }
  return { nodes: back(schema.spec.nodes), marks: back(schema.spec.marks), topNode: schema.topNodeType.name }
}
const sources = new WeakMap<object, Spec>()
/** 记下转换前的写法。 */
export function remember(schema: Schema, spec: SchemaSpec): Schema {
  for (const [name, s] of pairs(spec.nodes)) sources.set(schema.nodes[name].spec, s || {})
  for (const [name, s] of pairs(spec.marks)) sources.set(schema.marks[name].spec, s || {})
  return schema
}
export const makeSchema = (spec: SchemaSpec): Schema => remember(buildSchema(spec), spec)

export const ownAttrs = (type: { spec: any }): Pairs<Attr> => type.spec.own || []

/** 节点在纯文本里是什么；没有写时是 null。 */
export function renderText(node: Node): string | null {
  const render = node.type.spec.renderText
  if (typeof render === 'function') return String(render(node))
  if (typeof render !== 'string') return null
  return render.replace(/\{\{|\}\}|\{([^}]*)\}/g, (all, name) => (all === '{{' ? '{' : all === '}}' ? '}' : (node.attrs[name] == null ? '' : textOf(node.attrs[name]))))
}
export const textOf = (value: any) => (typeof value === 'string' ? value : JSON.stringify(value))

/** 拆开段落时新的一段带着的属性。 */
export const splitAttrs = (type: { spec: any }, attrs: Attrs): Record<string, any> => {
  const out = { ...attrs }
  for (const [name, a] of ownAttrs(type)) if (a?.keepOnSplit === false) delete out[name]
  return out
}
export const splitMarks = (marks: readonly Mark[] | null | undefined) => (marks || []).filter((m) => m.type.spec.keepOnSplit !== false)
