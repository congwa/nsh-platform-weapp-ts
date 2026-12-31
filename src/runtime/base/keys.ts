// 组件的键盘操作：给节点登记按键，焦点在它里面时生效；几项合成一个停靠点、用方向键走动。

import { disabled, focus, focused, focusIn, keysOf, rtlOf, setStop, step, type Press } from '../core/focus.ts'
import { contains, walk } from '../core/node.ts'
import { device } from '../services/config.ts'
import { computed, hear, untracked, type Accessor, type Node } from './parts.ts'

/** 按键 → 做什么；返回 false 时当作没有登记，按键继续往外走。 */
export type Table = Record<string, () => any>
interface Options {
  /** 左右方向键不跟着书写方向换。 */
  fixed?: boolean
  /** 没有快捷键接的字（按首字母找）。返回 true 表示接了。 */
  typed?: (text: string) => boolean
}
/** 按住时只算一次的键。 */
const ONCE = /(^|\+)(enter|space|escape|tab|f\d+|delete|backspace)$/

const flipped = (stroke: string) => stroke.replace(/(left|right)$/, (side) => (side === 'left' ? 'right' : 'left'))
/** `table` 可以是函数：每次按键时现取，没有时返回空。焦点在里面套着的弹出层里时不算在这里。 */
export function onKeys(node: Node, table: Table | (() => Table | null), { fixed, typed }: Options = {}) {
  const answer = ({ stroke, repeat, text }: Press) =>
    untracked(() => {
      if (text !== undefined) return !!typed?.(text)
      const list = typeof table === 'function' ? table() : table
      const key = !fixed && rtlOf(node) ? flipped(stroke) : stroke
      if (!list || !Object.hasOwn(list, key)) return false
      return repeat && ONCE.test(key) ? true : list[key]() !== false
    })
  keysOf.set(node, [...(keysOf.get(node) || []), answer])
}

/** 按 Tab 走开：关上，焦点从触发器去下一个（上一个）停靠点。面板里的 Tab 只在面板里走。 */
export function tabOut(popup: Node, trigger: () => Node | null, close: () => void): Table {
  if (popup.props.__modal) return {}
  const leave = (back: boolean) => () => {
    step(back, trigger(), popup)
    close()
  }
  return { tab: leave(false), 'shift+tab': leave(true) }
}
/** `mod` 键：苹果设备上是 Command。 */
export const mod = () => (device.platform === 'mac' ? 'cmd+' : 'ctrl+')

// 列表里走动 ----------------------------------------------------------------

const PAGE = 10
/** 在能选的 `count` 项里从第 `at` 项（没有时是 -1）走一步，上下绕回，翻页停在两头。 */
export function stepIn(count: number, at: number, by: string, page = PAGE): number {
  const last = count - 1
  if (by === 'home') return 0
  if (by === 'end') return last
  if (at < 0) return by === 'down' || by === 'pagedown' ? 0 : last
  if (by === 'down') return at === last ? 0 : at + 1
  if (by === 'up') return at === 0 ? last : at - 1
  return by === 'pagedown' ? Math.min(last, at + page) : Math.max(0, at - page)
}
/** 上下、Home、End、翻页。 */
export const listKeys = (go: (by: string) => any): Table => Object.fromEntries(['up', 'down', 'home', 'end', 'pageup', 'pagedown'].map((by) => [by, () => go(by)]))

const TYPING_MS = 1000
/** 按打的字找：停一会儿重新算；一直是同一个字时找下一个。`labels` 是能选的各项，返回第几项。 */
export function typeahead(fold: (text: string) => string) {
  let typed = ''
  let when = 0
  return {
    /** 正在打字：空格也算字，不是按下。 */
    typing: () => !!typed && Date.now() - when <= TYPING_MS,
    find(text: string, labels: string[], at: number): number {
      if (Date.now() - when > TYPING_MS) typed = ''
      if (text === ' ' && !typed) return -1
      when = Date.now()
      typed += fold(text)
      const first = [...typed][0]
      const repeated = [...typed].every((c) => c === first)
      const start = at < 0 ? 0 : repeated ? at + 1 : at
      for (let k = 0; k < labels.length; k++) {
        const i = (start + k) % labels.length
        if (fold(labels[i]).startsWith(repeated ? first : typed)) return i
      }
      return -1
    },
  }
}

// 合成一个停靠点 ------------------------------------------------------------

export type Axis = 'horizontal' | 'vertical'
interface Item { current?: () => boolean; disabled: () => boolean; activate?: () => void }
export interface Roving {
  join(node: Node, item: Item): void
  /** 组件的根视图建好以后接上按键。 */
  attach(root: Node): void
}
const ROW = { left: -1, right: 1 }
const COLUMN = { up: -1, down: 1 }

/**
 * 标签页、单选、切换按钮组、工具栏：Tab 只停一次，停在选中的那项（没有选中的是第一项）；
 * 方向键绕着走，跳过禁用的。`activate` 是走到以后做的（选中、切换标签页），工具栏只移动。
 */
export function roving(axis: () => Axis | undefined | null, { ends = true, remembers = false } = {}): Roving {
  const items = new WeakMap<Node, Item>()
  let root: Node = null
  /** 工具栏记着上次离开的那项。 */
  let last: Node = null
  const off = (node: Node) => disabled(node) || untracked(items.get(node).disabled)
  const enabled = () => {
    const out: Node[] = []
    if (root) walk(root, (n) => (n.tag === 'overlay' ? false : void (items.has(n) && !off(n) && out.push(n))))
    return out
  }
  const stop = () => {
    const list = enabled()
    const now = focused()
    if (list.includes(now)) return now
    return (remembers ? list.includes(last) && last : list.find((n) => untracked(() => items.get(n).current?.()))) || list[0]
  }
  const go = (to: (list: Node[], at: number) => Node) => () => {
    const now = focused()
    if (!items.has(now)) return false
    const list = enabled()
    const next = to(list, list.indexOf(now))
    if (!next || next === now) return
    focus(next)
    next.reveal({ vertical: 'nearest', animated: false })
    if (focused() === next) items.get(next).activate?.()
  }
  return {
    join(node, item) {
      items.set(node, item)
      setStop(node, {
        here: () => stop() === node,
        heir: () => {
          if (!remembers || !root) return null
          const all: Node[] = []
          walk(root, (n) => void (items.has(n) && all.push(n)))
          const at = all.indexOf(node)
          return [...all.slice(at + 1), ...all.slice(0, at).reverse()].find((n) => !off(n)) || null
        },
      })
      hear(node, 'onFocus', () => void (last = node))
    },
    attach(node) {
      root = node
      const way = untracked(axis)
      const table: Table = {}
      for (const [key, by] of Object.entries({ ...(way === 'vertical' ? {} : ROW), ...(way === 'horizontal' ? {} : COLUMN) })) {
        table[key] = go((list, at) => (at < 0 ? list[by < 0 ? list.length - 1 : 0] : list[(at + by + list.length) % list.length]))
      }
      if (ends) Object.assign(table, { home: go((list) => list[0]), end: go((list) => list[list.length - 1]) })
      onKeys(node, table)
    },
  }
}

export { computed, contains, focus, focused, focusIn, type Accessor }
