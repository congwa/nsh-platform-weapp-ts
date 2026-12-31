// 界面树的节点。应用拿到的 `ref` 就是它；命令式方法由各元素登记到 `commands`。

import { batch, getOwner, listen, type Owner } from './reactive.ts'
import type { Sheet } from '../style/css.ts'
import type { Rules } from '../style/tailwind.ts'

/** 视图层的数据：`setData` 发送的就是它。字段见 `src/cli/wxml.ts`。 */
export type Data = Record<string, any>

export interface Rect { left: number; top: number; width: number; height: number }

let serial = 0

export class Node {
  id = ++serial
  tag: string
  parent: Node | null = null
  children: Node[] = []
  props: Record<string, any> = {}
  handlers = new Map<string, (...args: any[]) => any>()
  /** 组件库加在应用节点上的处理函数，和应用自己的都运行。 */
  extra: Map<string, ((...args: any[]) => any)[]> | null = null
  /** 应用的元素放在组件的插槽里：应用自己写的属性，和各个组件给它的（里层的在后面）。 */
  shared: { app: Record<string, any>; parts: Record<string, any>[] } | null = null
  owner: Owner | null = getOwner()
  /** `STATE` 的组合。 */
  states = 0
  data: Data | null = null
  sheet: Sheet = {}
  /** 元素自己加在样式后面的 CSS。 */
  tail = ''
  rules: Rules | null = null
  mounted = false
  /** 有子节点写了 `zIndex`：它们只在这里面排先后。 */
  stacks = false
  /** 元素自己的状态（滚动位置、输入内容、列表的行……）。 */
  own: any = null
  /** 最近一次量到的位置和大小。 */
  rect: Rect | null = null
  /** 这个节点画在别处（浮层、单独的页面），不在上级的 `c` 里。 */
  away = false

  constructor(tag: string) {
    this.tag = tag
  }

  hears(name: string) {
    return this.handlers.has(name) || !!this.extra?.has(name)
  }

  focus() { command(this, 'focus') }
  blur() { command(this, 'blur') }
  clearSelection() { command(this, 'clearSelection') }
  selectAll() { command(this, 'selectAll') }
  setSelection(start: number, end = start) { command(this, 'setSelection', { start, end }) }
  insertText(text: string) { command(this, 'insertText', text) }
  commitComposition() {}
  measure() { return command(this, 'measure') }
  measureScrollPosition() { return command(this, 'measureScrollPosition') }
  reveal(options?: any) { command(this, 'reveal', options) }
  animateLayout(transition?: any) { command(this, 'animateLayout', transition) }
  scrollTo(options: any) { command(this, 'scrollTo', options) }
  scrollToEnd(options?: any) { command(this, 'scrollToEnd', options) }
  scrollToIndex(options: any) { command(this, 'scrollToIndex', options) }
  scrollToOffset(options: any) { command(this, 'scrollTo', { x: options?.offset, y: options?.offset, animated: options?.animated }) }
  zoomTo(options: any) { command(this, 'zoomTo', options) }
  seek(seconds: number) { command(this, 'seek', seconds) }
  command(name: string, args?: any) { command(this, 'native', { name, args }) }
  reload() { command(this, 'reload') }
  goBack() { command(this, 'webBack') }
  goForward() { command(this, 'webForward') }
  stopLoading() {}
  injectJavaScript() { command(this, 'injectJavaScript') }
  postMessage(data: string) { command(this, 'postMessage', data) }
  sendInput() { command(this, 'sendInput') }
  load(options: any) {
    for (const [name, value] of Object.entries(options?.headers || {})) if (!/^[!#$%&'*+.^\w`|~-]+$/.test(name) || /[\r\n\0]/.test(String(value))) throw new TypeError(`WebView load: 请求头 ${JSON.stringify(name)} 无效`)
    command(this, 'load', options)
  }
  evaluate(code: string, { timeout }: { timeout?: number } = {}) {
    if (typeof code !== 'string') return Promise.reject(new TypeError('WebView evaluate: 脚本要是字符串'))
    if (timeout !== undefined && !(timeout > 0 && timeout < Infinity)) return Promise.reject(new RangeError(`WebView evaluate: timeout ${timeout} 无效`))
    return Promise.reject(Object.assign(new Error('小程序的 web-view 不能执行脚本'), { code: 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM' }))
  }
}

export type Command = (node: Node, argument?: any) => any
/** 命令 → 按元素种类登记的实现；`*` 是所有元素。 */
const commands = new Map<string, Map<string, Command>>()

export function defineCommands(tag: string, list: Record<string, Command>) {
  for (const [name, run] of Object.entries(list)) {
    if (!commands.has(name)) commands.set(name, new Map())
    commands.get(name).set(tag, run)
  }
}

function command(node: Node, name: string, argument?: any) {
  const own = commands.get(name)
  const run = own?.get(node.tag) || own?.get('*')
  return run?.(node, argument)
}

/** 元素的种类：决定用哪段模板、数据里多哪些字段。 */
export interface Element {
  /** 模板的种类（`n.k`）。 */
  kind: string | ((node: Node) => string)
  /** 底层样式，类名和 `style` 盖在它上面。 */
  base?: Sheet
  text?: boolean
  /** 总是画在别处：浮层、弹层。 */
  away?: boolean
  /** 算好样式后，填上自己的字段；可以改 `sheet`。 */
  describe?(node: Node, out: Data, sheet: Sheet): void
  /** 画哪些子节点，默认全部。 */
  children?(node: Node): Node[]
  /** 属性变了。返回 true 表示不用重算样式。 */
  prop?(node: Node, name: string, value: any): boolean | void
  /** 需要知道自己的大小：画完后量，变了就调用。 */
  measured?(node: Node, before: Rect | null): void
  /** 每次量完都调用，不管大小变没变。 */
  placed?(node: Node): void
  /** 点在它上面（输入框据此聚焦）。 */
  tapped?(node: Node): void
  attach?(node: Node): void
  detach?(node: Node): void
}

export const elements: Record<string, Element> = Object.create(null)
export const defineElement = (tag: string, element: Element) => void (elements[tag] = element)
export const elementOf = (node: Node): Element => elements[node.tag] || elements.view

export const isNode = (value: any): value is Node => value instanceof Node

export const listens = (node: Node, ...names: string[]) => names.some((name) => node.hears(name))

/** 发一个事件：组件的处理函数先运行，应用的后运行。应用有返回值时以它的为准。 */
export function emit(node: Node, name: string, ...payload: any[]) {
  const fn = node.handlers.get(name)
  const extra = node.extra?.get(name)
  if (!extra) return fn && listen(node.owner, () => fn(...payload))
  return batch(() => {
    let result: any
    for (const own of [...extra]) {
      const answer = listen(node.owner, () => own(...payload))
      if (result === undefined) result = answer
    }
    return (fn && listen(node.owner, () => fn(...payload))) ?? result
  })
}

/** 从 `node` 到根。 */
export function chainOf(node: Node | null): Node[] {
  const out: Node[] = []
  for (let n = node; n; n = n.parent) out.push(n)
  return out
}

export const contains = (outer: Node, inner: Node | null) => {
  for (let n = inner; n; n = n.parent) if (n === outer) return true
  return false
}

export function walk(node: Node, visit: (node: Node) => void | false) {
  if (visit(node) === false) return
  for (const child of node.children) walk(child, visit)
}

/** 属性决定的状态：`disabled` 和 `accessibilityState`。 */
export let setStatesFor: (node: Node, name: string) => void = () => {}
export const setStateRule = (fn: typeof setStatesFor) => void (setStatesFor = fn)
