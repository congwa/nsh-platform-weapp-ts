// `nsh:rt`：编译后的 TSX 调用的函数。

import { batch, cleanup, computed, getOwner, memos, renderEffect, root as rootOwner, runWithOwner, signal, signals, untracked } from './reactive.ts'
import { elementOf, elements, isNode, Node, setStatesFor } from './node.ts'
import { URL } from '../realm/url.ts'
import { loadFont } from '../services/assets.ts'
import { config } from '../services/config.ts'
import { live, place, root, touch, touchKids, warnOnce } from './tree.ts'

export type Child = any

const HANDLER = /^on[A-Z]/
/** 其他平台的专有属性。 */
const FOREIGN = new Set(['ios', 'android', 'macos', 'windows', 'desktop', 'web'])
/** 处理函数有没有，会影响视图层数据的事件。 */
const SHAPING = /^on(Pan|Pinch|Rotation|Touch|Refresh|Layout|.*Responder)/

/** 只有效果做不出来的元素：里面的内容照常显示，说明在 README 里。 */
const PLAIN = new Set(['shader', 'shadereffect', 'shadertransition', 'screeneffect', 'screentransition', 'tabbar'])

export function element(tag: string) {
  const node = new Node(tag)
  if (elements[tag]?.away) node.away = true
  else if (!elements[tag] && !PLAIN.has(tag)) warnOnce(`tag:${tag}`, `小程序平台没有元素 <${tag}>，显示为空的视图`)
  return node
}

export function text(value: any): Node {
  const node = new Node('raw')
  node.props.text = String(value)
  return node
}

function setText(node: Node, value: string) {
  if (node.props.text === value) return
  node.props.text = value
  if (node.mounted) touch(node)
  else if (node.parent) touchKids(node.parent)
}

export function ref(target: any, node: any, name?: string) {
  if (signals.has(target)) {
    target.set(node)
    return true
  }
  if (memos.has(target)) throw new TypeError('ref 不能是只读的 computed')
  if (typeof target === 'function') {
    untracked(() => target(node))
    return true
  }
  if (typeof name === 'string') throw new TypeError(`ref={${name}}：这个变量不能赋值，也不是信号或函数`)
  return false
}

export function prop(node: Node, name: string, value: any) {
  if (name === 'children' || FOREIGN.has(name)) return
  if (name === 'ref') {
    ref(value, node)
    return
  }
  if (HANDLER.test(name)) {
    const had = node.handlers.has(name)
    if (typeof value === 'function') node.handlers.set(name, value)
    else node.handlers.delete(name)
    if (node.mounted && had !== node.handlers.has(name) && SHAPING.test(name)) touch(node)
    return
  }
  // `<Tooltip>` 放进这个节点里，自己浮出来；别的内容在触摸屏上不显示。
  if (name === 'tooltip') {
    if (typeof value === 'function') insertInto(node, () => tips(value()))
    else if (isNode(value) && value.tag === 'hint') place(node, [value], [], null)
    return
  }
  if (node.shared) {
    node.shared.app[name] = value
    value = node.shared.parts.reduce((app, own) => merged(name, own[name], app), value)
  }
  if (value === undefined || value === null) {
    if (!(name in node.props)) return
    delete node.props[name]
  } else {
    if (node.props[name] === value && (typeof value !== 'object' || node.mounted)) return
    node.props[name] = value
  }
  setStatesFor(node, name)
  if (elementOf(node).prop?.(node, name, value) === true) return
  if (node.mounted) touch(node)
}

const tips = (value: any): any =>
  isNode(value) ? (value.tag === 'hint' ? value : null) : Array.isArray(value) ? value.map(tips) : typeof value === 'function' ? () => tips(value()) : null

/** 组件库自己的处理函数：不占用应用的 `onX`。`first`：排在已有的前面。 */
export function hear(node: Node, name: string, fn: (...args: any[]) => any, first = false) {
  if (!node.extra) node.extra = new Map()
  const had = node.hears(name)
  if (!node.extra.has(name)) node.extra.set(name, [])
  const list = node.extra.get(name)
  if (first) list.unshift(fn)
  else list.push(fn)
  if (node.mounted && !had) touch(node)
}

/** 有一边写了就算的状态；别的状态以组件的为准。 */
const EITHER = new Set(['disabled', 'selected', 'busy', 'hasPopup', 'invalid'])
/** 同一个属性组件和应用都给了：以组件的为准，组件没给的用应用的。 */
function merged(name: string, own: any, app: any) {
  if (name === 'disabled') return own || app
  if (name !== 'accessibilityState' || !own || !app) return own ?? app
  const out = { ...app }
  for (const key of Object.keys(own)) out[key] = EITHER.has(key) ? own[key] || app[key] : own[key] ?? app[key]
  return out
}

/**
 * 应用的元素接下组件给插槽的属性和处理函数；元素自己也是组件（按钮）时，插槽的组件先听到。应用以后改自己的属性，也还是合在一起；归属释放（换了元素、
 * 组件没了）时还给应用。
 */
export function share(node: Node, own: Record<string, any>) {
  const shared = (node.shared ||= { app: { ...node.props }, parts: [] })
  const part: Record<string, any> = {}
  shared.parts.push(part)
  const give = (name: string, value: any) => {
    part[name] = value
    prop(node, name, shared.app[name])
  }
  for (const name of Object.keys(own)) {
    const value = own[name]
    if (HANDLER.test(name) || name === '__hold') {
      hear(node, name, value, true)
      cleanup(() => {
        const left = node.extra.get(name).filter((fn) => fn !== value)
        if (left.length) node.extra.set(name, left)
        else node.extra.delete(name)
        if (node.mounted) touch(node)
      })
    } else if (typeof value === 'function') renderEffect(() => give(name, value()))
    else give(name, value)
  }
  cleanup(() => {
    shared.parts = shared.parts.filter((p) => p !== part)
    for (const name of Object.keys(part)) prop(node, name, shared.app[name])
  })
}

/** 提示是一个元素：单独放，跟着自己读的东西换，不随别的属性重建。 */
export const bindProp = (node: Node, name: string, read: () => any) => (name === 'tooltip' ? insertInto(node, () => tips(read())) : renderEffect(() => prop(node, name, read())))

// 子节点 --------------------------------------------------------------------

const dynamic = (value: any, depth = 0): boolean => typeof value === 'function' || (depth < 64 && Array.isArray(value) && value.some((v) => dynamic(v, depth + 1)))
/** 数组可能原地改过再通知，不能按引用判断没变。 */
const itemEquals = (a: any, b: any) => !Array.isArray(a) && Object.is(a, b)
/** 列表的行自己持有的 memo，直接读。 */
const owned = new WeakSet<Function>()

const itemMemo = (fn: () => any): any => computed(() => memoize(fn()), { equals: itemEquals })
function memoize(value: any, depth = 0): any {
  if (typeof value === 'function') return owned.has(value) ? value : itemMemo(value)
  if (depth < 64 && Array.isArray(value) && dynamic(value, depth)) return value.map((v) => memoize(v, depth + 1))
  return value
}
function own(value: any, depth = 0): any {
  if (typeof value === 'function') {
    if (owned.has(value)) return value
    const memo = itemMemo(value)
    owned.add(memo)
    return memo
  }
  if (depth < 64 && Array.isArray(value) && dynamic(value, depth)) return value.map((v) => own(v, depth + 1))
  return value
}

function flatten(value: any, out: (Node | string)[]) {
  if (value === null || value === undefined || typeof value === 'boolean') return
  if (isNode(value)) out.push(value)
  else if (Array.isArray(value)) for (const item of value) flatten(item, out)
  else if (typeof value === 'function') flatten(value(), out)
  else if (typeof value === 'object' || typeof value === 'symbol') warnOnce('child', '子节点只能是元素、文字、数组或函数，别的不显示')
  else out.push(String(value))
}

/** 把 `value` 放进 `parent` 的 `before` 之前，换掉上一次放的 `previous`。 */
function show(parent: Node, value: any, previous: Node[], before: Node | null): Node[] {
  const items: (Node | string)[] = []
  flatten(value, items)
  const spare = previous.filter((n) => n.tag === 'raw')
  const next = items.map((item) => {
    if (typeof item !== 'string') return item
    const node = spare.shift()
    if (!node) return text(item)
    setText(node, item)
    return node
  })
  if (next.length !== previous.length || next.some((n, i) => n !== previous[i] || n.parent !== parent)) place(parent, next, previous, before)
  return next
}

/** @param clear 归属释放时把放进去的拿走 */
export function insertInto(parent: Node, value: any, before: Node | null = null, clear = false) {
  let previous: Node[] = []
  const put = (v: any) => void (previous = show(parent, v, previous, before))
  if (clear) cleanup(() => put(null))
  const run = (v: any) => {
    if (typeof v === 'function') {
      v = v()
      if (typeof v === 'function') {
        renderEffect(() => run(v))
        return
      }
    }
    if (Array.isArray(v) && dynamic(v)) {
      const items = memoize(v)
      renderEffect(() => put(items))
    } else put(v)
  }
  renderEffect(() => run(value))
}
export const insert = (parent: Node, value: any, before: Node | null = null) => insertInto(parent, value, before)

export function append(parent: Node, child: any) {
  if (isNode(child)) place(parent, [child], [], null)
  else insert(parent, child)
}

/** 编译器打包的静态子树：`[标签, 属性, ...子节点]`。 */
type Desc = [string, Record<string, any> | null, ...any[]] | string
export const template = (desc: Desc) => ({ desc })
function make(desc: Desc): Node {
  if (typeof desc === 'string') return text(desc)
  const node = element(desc[0])
  const props = desc[1]
  if (props) for (const name of Object.keys(props)) prop(node, name, props[name])
  const children = desc.slice(2).map((d) => make(d))
  if (children.length) place(node, children, [], null)
  return node
}
export const clone = (t: { desc: Desc }) => make(t.desc)

export const component = (Component: (props: any) => any, props: any) => untracked(() => Component(props))

export function cond(when: () => any, then?: any, otherwise?: any) {
  const condition = computed(() => Boolean(when()))
  return computed(() => {
    const render = condition() ? then : otherwise
    return typeof render === 'function' ? untracked(render) : undefined
  })
}

interface Row { item: any; index: any; dispose(): void; output: any }

export function each(source: () => any, render: (item: any, index: any) => any, by?: 'index' | ((item: any, index: number) => any)) {
  /** `key="index"`：按位置留住每一行。 */
  const key = by === 'index' ? (_: any, i: number) => i : by
  let rows = new Map<any, Row[]>()
  cleanup(() => {
    for (const list of rows.values()) for (const row of list) row.dispose()
  })
  const make = (value: any, position: number): Row => {
    const item = signal(value, { equals: false })
    const index = signal(position)
    return rootOwner((dispose) => {
      try {
        return { item, index, dispose, output: own(render(item, index)) }
      } catch (error) {
        dispose()
        throw error
      }
    })
  }
  return computed(() => {
    const given = source()
    const items: any[] = given ? Array.from(given as any) : []
    return untracked(() =>
      batch(() => {
        const next = new Map<any, Row[]>()
        try {
          return items.map((value, i) => {
            const k = key ? key(value, i) : value
            const reused = rows.get(k)?.shift()
            const row = reused || make(value, i)
            if (reused) {
              if (key && !Object.is(untracked(row.item), value)) row.item.set(value)
              row.index.set(i)
            }
            if (!next.has(k)) next.set(k, [])
            next.get(k).push(row)
            return row.output
          })
        } finally {
          // 有一行抛错时也要做：已经排好的留下，其余的释放。
          const old = rows
          rows = next
          for (const list of old.values()) for (const row of list) row.dispose()
        }
      }),
    )
  }, { equals: false })
}

// 属性对象 ------------------------------------------------------------------

const given = (source: any) => {
  const value = typeof source === 'function' ? source() : source
  return typeof value === 'object' && value !== null ? value : undefined
}
const sourceOf = (sources: any[], name: PropertyKey) => {
  for (let i = sources.length - 1; i >= 0; i--) {
    const source = given(sources[i])
    if (source !== undefined && name in source) return source
  }
}

/** 每次读取都从来源取值；赋值盖在来源之上，不改来源。 */
export function merge(...sources: any[]): any {
  const assigned = Object.create(null)
  const props: any = new Proxy(assigned, {
    get: (_, name) => sourceOf(sources, name)?.[name],
    has: (_, name) => sourceOf(sources, name) !== undefined,
    ownKeys: () => [...new Set(sources.flatMap((source) => Reflect.ownKeys(given(source) ?? {})))],
    getOwnPropertyDescriptor(_, name) {
      const source = sourceOf(sources, name)
      const property = source && Object.getOwnPropertyDescriptor(source, name)
      return property && { ...property, configurable: true }
    },
    set(_, name, value, receiver) {
      const source = sourceOf(sources, name)
      const property = source && Object.getOwnPropertyDescriptor(source, name)
      if (property && !('value' in property)) return Reflect.set(source, name, value)
      if (sources[sources.length - 1] !== assigned) sources.push(assigned)
      return Reflect.set(assigned, name, value, receiver === props ? assigned : receiver)
    },
  })
  return props
}

/** 展开的属性。`skip` 是写在它后面的属性，以那些为准。 */
/** @param only 只要这些属性 */
export function spread(node: Node, source: any, skip: Record<string, any> = {}, only?: Set<string>) {
  let keys: string[] = []
  let hint = false
  const outside = getOwner()
  renderEffect(() => {
    const props = given(source) ?? {}
    const next = Object.keys(props).filter((key) => !Object.prototype.hasOwnProperty.call(skip, key) && (!only || only.has(key) || key.startsWith('data-')))
    for (const key of keys) if (!next.includes(key)) prop(node, key, undefined)
    for (const key of next) if (key !== 'children' && key !== 'tooltip') prop(node, key, props[key])
    if (!hint && next.includes('tooltip')) {
      hint = true
      runWithOwner(outside, () => bindProp(node, 'tooltip', () => given(source)?.tooltip))
    }
    keys = next
  })
}

// 启动 ----------------------------------------------------------------------

let dispose: (() => void) | null = null
let latest: [(props: any) => any, any] | null = null

/** `mount(App)`：换掉上一次的。 */
export function mount(App: (props: any) => any, props?: any) {
  latest = [App, props]
  dispose?.()
  let stop: (() => void) | null = null
  const unmount = () => {
    const release = stop
    stop = null
    if (dispose === unmount) dispose = null
    release?.()
  }
  rootOwner((release) => {
    stop = release
    dispose = unmount
    insertInto(root, component(App, props && typeof props === 'object' ? props : {}), null, true)
  })
  return unmount
}
export const unmountApp = () => dispose?.()
/** 页面重新打开时：再挂一次上次的应用。 */
export const mountAgain = () => void (latest && mount(...latest))

/** 组件库内部用的写法：`h('view', { class: 'p-4', onPress }, …)`。函数属性会跟踪。 */
export function h(type: string | ((props: any) => any), props?: Record<string, any> | null, ...children: Child[]): any {
  if (typeof type === 'function') {
    const own = children.length ? merge(props || {}, { get children() { return children.length === 1 ? children[0] : children } }) : props || {}
    return component(type, own)
  }
  const node = element(type)
  if (props) {
    for (const name of Object.keys(props)) {
      if (name === 'rest') spread(node, props.rest)
      else if (name !== 'ref' && typeof props[name] === 'function' && !HANDLER.test(name)) bindProp(node, name, props[name])
      else prop(node, name, props[name])
    }
  }
  if (children.length === 1) append(node, children[0])
  else if (children.length) insert(node, children)
  return node
}

export const nodeById = (id: number) => live.get(id) || null

/** `import.meta.url`。 */
export const metaUrl = (file: string) => new URL(file, config.baseUrl).href
/** 打包进来的字体。返回字体名。 */
export function font(uri: string, family: string) {
  loadFont(family, uri).catch((error) => console.warn(`[nsh] ${error.message}`))
  return family
}
export { setup } from './env.ts'
export { installTranslations as i18n } from '../api/i18n.ts'
export { List as list } from '../elements/list.ts'
/** 官方用它核对运行时版本。 */
export const target = (_version: string) => {}
