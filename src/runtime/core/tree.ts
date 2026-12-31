// 节点树 → 视图层数据。
// 改动先记在 `dirty`（样式和字段）和 `kids`（子节点），提交时算出数据的差异，
// 按路径发给画着那段树的组件实例。

import { chainOf, elementOf, setStateRule, type Data, type Node, walk } from './node.ts'
import { applyStyle, isLive, toCss, type Env, type Live, type Sheet } from '../style/css.ts'
import { applyRules, DEPS, parseClasses, PLACE, STATE, type Rules, type Scope } from '../style/tailwind.ts'

export const env: Env = { dark: false, width: 375, height: 667, rtl: false, reduceMotion: false, fontScale: 1, insets: {}, snapMargin: 0, pixelRatio: 1 }

/** 应用的根节点。启动时设上。 */
export let root: Node = null
export const setRoot = (node: Node) => void (root = node)

/** 在屏幕上的树里的节点。 */
export const live = new Map<number, Node>()

const dirty = new Set<Node>()
/** 只有动画值变了：样式表不变，只重写 CSS。 */
const moved = new Set<Node>()
const kids = new Set<Node>()
const removed = new Set<Node>()

/** 提交之前运行，可以再改树（列表定下显示哪些行、浮层归位）。 */
export const beforeCommit: (() => void)[] = []
/**
 * 这些节点的子节点增减或换了先后：微信会把列表里的每个绑定重新设一遍。
 * 视图层自己改过的值（正在输入的字）要跟着发，返回要重算的节点。
 */
export const reapplied: ((parents: Set<Node>) => Node[])[] = []
/** 数据发出去、视图层画完之后运行。 */
export const afterCommit: (() => void)[] = []

let wake: () => void = () => {}
export const onWake = (fn: () => void) => void (wake = fn)
export const wakeUp = () => wake()

export function touch(node: Node) {
  dirty.add(node)
  wake()
}
export function touchMoved(node: Node) {
  moved.add(node)
  wake()
}
export function touchKids(node: Node) {
  kids.add(node)
  wake()
}
export function touchAll() {
  for (const node of live.values()) dirty.add(node)
  wake()
}

// 结构 ----------------------------------------------------------------------

export function place(parent: Node, list: Node[], previous: Node[], before: Node | null) {
  const next = new Set(list)
  for (const node of previous) {
    if (next.has(node) || node.parent !== parent) continue
    node.parent = null
    removed.add(node)
  }
  const old = new Set(previous)
  for (const node of list) {
    if (node.parent && node.parent !== parent) {
      const from = node.parent
      from.children = from.children.filter((c) => c !== node)
      touchKids(from)
    }
  }
  const rest = parent.children.filter((c) => !old.has(c) && !next.has(c))
  const at = before ? rest.indexOf(before) : -1
  rest.splice(at < 0 ? rest.length : at, 0, ...list)
  parent.children = rest
  for (const node of list) {
    // 画着的节点换了上级：容器查询、`group-*`、继承来的颜色要重新算。
    if (node.mounted && node.parent !== parent) walk(node, (n) => void (((n.rules && n.rules.deps & (DEPS.container | DEPS.group)) || n.own?.inherits || n.tag === 'input') && touch(n)))
    node.parent = parent
  }
  touchKids(parent)
}

export const append = (parent: Node, child: Node) => place(parent, [child], [], null)

export function detach(node: Node) {
  if (!node.parent) return
  const parent = node.parent
  parent.children = parent.children.filter((c) => c !== node)
  node.parent = null
  removed.add(node)
  touchKids(parent)
}

/** 节点离开屏幕上的树时运行。 */
export const onUnmount: ((node: Node) => void)[] = []

/** 离开了屏幕上的树。 */
function unmount(node: Node) {
  for (const child of node.children) unmount(child)
  if (!node.mounted) return
  node.mounted = false
  live.delete(node.id)
  observed.delete(node)
  transitions.delete(node)
  unbind(node)
  elementOf(node).detach?.(node)
  for (const hook of onUnmount) hook(node)
  node.data = null
}

// 样式 ----------------------------------------------------------------------

const STATE_STYLES: [string, number][] = [
  ['checkedStyle', STATE.checked], ['indeterminateStyle', STATE.indeterminate], ['selectedStyle', STATE.selected], ['expandedStyle', STATE.expanded], ['pressedStyle', STATE.ariaPressed],
  ['focusWithinStyle', STATE.focusWithin], ['focusStyle', STATE.focused], ['focusVisibleStyle', STATE.focusVisible], ['activeStyle', STATE.pressed], ['disabledStyle', STATE.disabled],
]

export const classOf = (node: Node): string => {
  const { class: own, classList } = node.props
  let text = typeof own === 'string' ? own : ''
  if (classList) for (const name of Object.keys(classList)) if (classList[name]) text += ' ' + name
  return text
}

const dataOf = (node: Node) => {
  let out: Record<string, unknown> | null = null
  for (const name of Object.keys(node.props)) if (name.startsWith('data-')) (out ||= {})[name.slice(5)] = node.props[name]
  return out
}

function placeOf(node: Node): number {
  const siblings = (node.parent?.children || []).filter((c) => c.tag !== 'raw' && !c.away)
  const at = siblings.indexOf(node)
  return (at === 0 ? PLACE.first : 0) | (at === siblings.length - 1 ? PLACE.last : 0) | (at % 2 ? PLACE.even : PLACE.odd) | (siblings.length === 1 ? PLACE.only : 0)
}

function scopeOf(node: Node, env: Env): Scope {
  return {
    env,
    states: node.states,
    place: node.rules.deps & DEPS.place ? placeOf(node) : 0,
    data: node.rules.deps & DEPS.data ? dataOf(node) : null,
    group(name) {
      for (let n = node.parent; n; n = n.parent) if (n.rules?.group === name) return { states: n.states, data: dataOf(n) }
      return null
    },
    container(name) {
      for (let n = node.parent; n; n = n.parent) if (n.rules && n.rules.container !== null && (!name || n.rules.container === name)) return n.rect ? n.rect.width : null
      return null
    },
  }
}

/** 上级的 `space-*`、`divide-*` 落在每个子节点上。 */
function spacing(parent: Node, node: Node, sheet: Sheet, { rtl }: Env) {
  const p = parent.sheet
  if (p.spaceX === undefined && p.spaceY === undefined && p.divideX === undefined && p.divideY === undefined) return
  const siblings = parent.children.filter((c) => c.tag !== 'raw' && !c.away)
  if (siblings[siblings.length - 1] === node) return
  if (p.spaceX !== undefined) sheet[!!p.spaceXReverse !== rtl ? 'marginLeft' : 'marginRight'] = p.spaceX
  if (p.spaceY !== undefined) sheet[p.spaceYReverse ? 'marginTop' : 'marginBottom'] = p.spaceY
  if (p.divideX !== undefined) sheet[rtl ? 'borderLeftWidth' : 'borderRightWidth'] = p.divideX
  if (p.divideY !== undefined) sheet.borderBottomWidth = p.divideY
  if (p.divideColor) for (const side of ['Right', 'Left', 'Bottom']) sheet[`border${side}Color`] = p.divideColor
  if (p.divideStyle) sheet.borderStyle = p.divideStyle
}

const INHERITED = ['color', 'fontSize', 'fontWeight', 'fontFamily', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform']
/** 画在别处的节点（浮层、单独的页面）不在上级里面，继承的文字样式要带过去。 */
function inherit(node: Node, sheet: Sheet) {
  for (let n = node.parent; n; n = n.parent) for (const key of INHERITED) if (n.sheet[key] !== undefined && !(key in sheet)) sheet[key] = plain(n.sheet[key])
}
const plain = (v: any) => (isLive(v) ? v.live() : v)

const warned = new Set<string>()
/** 每种问题只提醒一次。 */
export function warnOnce(key: string, message: string) {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(`[nsh] ${message}`)
}

/** 上级定下的方向：最近一个写了 `direction` 的，都没写时看系统语言。 */
export function rtlAbove(node: Node): boolean {
  for (let n = node.parent; n; n = n.parent) {
    const own = n.sheet?.direction
    if (own === 'rtl' || own === 'ltr') return own === 'rtl'
  }
  return env.rtl
}

export function sheetOf(node: Node): Sheet {
  const above = rtlAbove(node)
  const sheet = computeSheet(node, above === env.rtl ? env : { ...env, rtl: above })
  const own = sheet.direction
  // `start`、`end` 按自己的方向算；自己改了方向就按新的再算一遍。
  if ((own !== 'rtl' && own !== 'ltr') || (own === 'rtl') === above) return sheet
  return computeSheet(node, { ...env, rtl: own === 'rtl' })
}

function computeSheet(node: Node, env: Env): Sheet {
  const element = elementOf(node)
  const sheet: Sheet = { ...element.base }
  if (node.away) inherit(node, sheet)
  else if (node.parent && !node.parent.sheet.spaceImportant) spacing(node.parent, node, sheet, env)
  const { props } = node
  const text = classOf(node)
  const rules: Rules = (node.rules = parseClasses(text))
  for (const name of rules.unknown) warnOnce(`class:${name}`, `不认识的类名 ${name}`)
  const scope = scopeOf(node, env)
  if (props.__base) applyStyle(sheet, props.__base, env)
  if (rules.list.length) applyRules(sheet, rules, scope, false)
  if (props.style) applyStyle(sheet, props.style, env)
  if (!node.away && node.parent?.sheet.spaceImportant) spacing(node.parent, node, sheet, env)
  if (rules.list.length) applyRules(sheet, rules, scope, true)
  for (const [name, state] of STATE_STYLES) {
    if (props[name] && node.states & state && (state === STATE.disabled || !(node.states & STATE.disabled))) applyStyle(sheet, props[name], env)
  }
  // 组件的动作（面板滑动）不让应用的样式盖掉。
  if (props.__live) applyStyle(sheet, props.__live, env)
  // 淡入淡出乘上应用写的不透明度。
  if (props.__fade) sheet.opacity = props.__fade(sheet.opacity)
  // 段落里的视图和图片跟着文字排。只加点按和读屏的外壳（`__shell`）自己没有盒子，排在文字里的是它里面的。
  const shelled = !!node.parent?.props.__shell && isText(node.parent.parent)
  if (props.__shell && isText(node.parent)) sheet.display = 'contents'
  else if (node.parent && !node.away && (shelled || (isText(node.parent) && !isText(node))) && node.tag !== 'raw' && sheet.position !== 'absolute' && sheet.display !== 'none') {
    sheet.display = isText(node) ? 'inline-block' : sheet.display === 'grid' ? 'inline-grid' : 'inline-flex'
    if (sheet.flexDirection === undefined) sheet.flexDirection = 'column'
    if (sheet.maxWidth === undefined) sheet.maxWidth = '100%'
  }
  return sheet
}

/** 节点的状态变了：自己的、`group` 里面的样式跟着变。 */
export function setStates(node: Node, states: number, on: boolean) {
  const next = on ? node.states | states : node.states & ~states
  if (next === node.states) return
  node.states = next
  if (!node.mounted) return
  if (node.rules && (node.rules.deps & DEPS.state || STATE_STYLES.some(([name, state]) => states & (state | STATE.disabled) && node.props[name]))) touch(node)
  regroup(node)
}
/** `group` 变了，里面 `group-*` 的样式跟着变。 */
function regroup(node: Node) {
  if (node.rules && node.rules.group !== null) for (const child of node.children) walk(child, (n) => void (n.rules && n.rules.deps & DEPS.group && touch(n)))
}
const PROJECTED = STATE.checked | STATE.indeterminate | STATE.disabled | STATE.selected | STATE.expanded | STATE.focused | STATE.pressed
const ARIA: Record<string, number> = { selected: STATE.selected, checked: STATE.checked, busy: STATE.busy, expanded: STATE.expanded, pressed: STATE.ariaPressed, invalid: STATE.invalid }
setStateRule((node, name) => {
  if (name === 'disabled') {
    setStates(node, STATE.disabled, !!node.props.disabled)
    // 外面的视图被禁用，里面的输入框也不能输入。
    for (const child of node.children) walk(child, (n) => void (n.tag === 'input' && n.mounted && touch(n)))
  }
  // 能不能选中由里面的文字写给微信。
  else if (name === 'selectable' && node.tag === 'view') for (const child of node.children) walk(child, (n) => void (isText(n) && n.mounted && touch(n)))
  // 组件的状态投到它的部件上。
  else if (name === '__states') {
    const states = node.props.__states || 0
    setStates(node, PROJECTED & ~states, false)
    setStates(node, states, true)
  } else if (name === 'accessibilityState') {
    const state = node.props.accessibilityState || {}
    for (const key of Object.keys(ARIA)) setStates(node, ARIA[key], state[key] === true)
    setStates(node, STATE.indeterminate, state.checked === 'mixed')
    if ('disabled' in state) setStates(node, STATE.disabled, !!state.disabled || !!node.props.disabled)
  } else if (name.startsWith('data-') && node.mounted) regroup(node)
})

/** 值得跟踪按下状态的节点：样式会因此改变。 */
export const tracksPress = (node: Node) => !!node.props.activeStyle || !!(node.rules && (node.rules.deps & DEPS.state || node.rules.group !== null))

/** 容器的宽度变了。 */
export function containerChanged(node: Node) {
  for (const child of node.children) walk(child, (n) => void (n.rules && n.rules.deps & DEPS.container && touch(n)))
}

/** 继承来的文字颜色（SVG 的 `currentColor`、画布要用算好的值）。 */
export function inheritedColor(node: Node): string {
  for (let n: Node | null = node; n; n = n.parent) {
    const c = n.sheet.color
    if (c !== undefined && c !== 'inherit') return isLive(c) ? String(c.live()) : c
  }
  return '#000000'
}

// 动画值 --------------------------------------------------------------------

const bound = new Map<Node, Set<Live>>()
/** 动画值 → 用着它的节点。 */
export const users = new Map<Live, Set<Node>>()
/** 动画值开始或不再被用。 */
export let onUse: (value: Live, used: boolean) => void = () => {}
export const setOnUse = (fn: typeof onUse) => void (onUse = fn)

function unbind(node: Node) {
  const old = bound.get(node)
  if (!old) return
  bound.delete(node)
  for (const value of old) {
    const set = users.get(value)
    set?.delete(node)
    if (set && !set.size) {
      users.delete(value)
      onUse(value, false)
    }
  }
}

function bind(node: Node, sheet: Sheet) {
  let found: Set<Live> | null = null
  const look = (v: any, depth = 0) => {
    if (typeof v !== 'object' || v === null) return
    if (isLive(v)) (found ||= new Set()).add(v)
    else if (Array.isArray(v) && depth < 3) v.forEach((x) => look(x, depth + 1))
    else if (depth === 1) Object.values(v).forEach((x) => look(x, depth + 1))
  }
  for (const key in sheet) look(sheet[key])
  const old = bound.get(node)
  if (!found && !old) return
  if (found && old && found.size === old.size && [...found].every((v) => old.has(v))) return
  const keep = found || new Set<Live>()
  if (old) for (const v of old) if (!keep.has(v)) { users.get(v)?.delete(node); if (!users.get(v)?.size) { users.delete(v); onUse(v, false) } }
  for (const v of keep) {
    if (old?.has(v)) continue
    if (!users.has(v)) {
      users.set(v, new Set())
      onUse(v, true)
    }
    users.get(v).add(node)
  }
  if (keep.size) bound.set(node, keep)
  else bound.delete(node)
}

// 数据 ----------------------------------------------------------------------

/** 正在用 CSS 过渡播放的动画：节点 → 属性 → `时长 曲线`。 */
export const transitions = new Map<Node, Map<string, { css: string; pace: string; run: object }>>()
/** 新出现的节点播放的进入动画（`LayoutAnimation`）。 */
export let entering = ''
export const setEntering = (css: string) => void (entering = css)

const boxed = (node: Node | null) => node?.sheet?.pointerEvents === 'box-none' || node?.sheet?.pointerEvents === 'box-only'
/**
 * CSS 的 `pointer-events`，空的是跟着上级。`box-none` 只是自己不接触摸，里面照常；`box-only` 里面都不接；
 * `none` 连里面一起不接，除非里面写了 `auto`。
 */
function pointerOf(node: Node): string {
  const own = node.sheet.pointerEvents
  if (node.away ? !own : !own && !boxed(node.parent)) return ''
  if (own === 'none' || own === 'box-none') return 'none'
  let open = !!own
  for (let n = node; !n.away && n.parent; ) {
    n = n.parent
    const value = n.sheet?.pointerEvents
    if (value === 'box-only' || (value === 'none' && !open)) return 'none'
    if (value === 'auto') open = true
  }
  return 'auto'
}

function cssOf(node: Node): string {
  let css = toCss(node.sheet, env, isText(node))
  const pointer = pointerOf(node)
  if (pointer) css += `;pointer-events:${pointer}`
  if (node.tail) css += ';' + node.tail
  if (node.stacks) css += ';isolation:isolate'
  const playing = transitions.get(node)
  if (playing) css += ';transition:' + [...playing].map(([name, { css }]) => `${name} ${css}`).join(',')
  return css
}

/** 自己的字段，不含 `c`。 */
function describe(node: Node): Data {
  const element = elementOf(node)
  const sheet = (node.sheet = sheetOf(node))
  bind(node, sheet)
  const kind = typeof element.kind === 'function' ? element.kind(node) : element.kind
  const out: Data = { i: node.id, k: kind, s: '' }
  element.describe?.(node, out, sheet)
  node.tail = out.s
  out.s = cssOf(node)
  const { parent } = node
  if (parent && !node.away && !parent.stacks && sheet.zIndex !== undefined && sheet.zIndex !== 'auto') {
    parent.stacks = true
    if (parent.mounted) dirty.add(parent)
  }
  if (element.measured || element.placed || node.own?.watched || node.hears('onLayout') || (node.rules && node.rules.container !== null)) observed.add(node)
  else observed.delete(node)
  return out
}

const shown = (node: Node) => (elementOf(node).children?.(node) || node.children).filter((c) => !c.away)

export const isText = (node: Node | null) => !!node && !!elementOf(node).text

/** 单行文本用 `nowrap`（换行变空格），连着的空格换成不合并的。 */
function wordsOf(raw: Node): string {
  const { text } = raw.props
  if (!/^ |  /.test(text)) return text
  let n = raw.parent
  while (isText(n?.parent)) n = n.parent
  return n?.sheet?.numberOfLines === 1 ? text.replace(/^ | (?= )/g, '\u00a0') : text
}

/** 全部子节点都是文字时，直接放在 `x` 里。 */
function plainText(node: Node): string | null {
  if (!isText(node)) return null
  let out = ''
  for (const child of node.children) {
    if (child.tag !== 'raw') return null
    out += wordsOf(child)
  }
  return out
}

/** 画在别处的节点出现了（`elements/surfaces.ts` 接手）。 */
let onAway: (node: Node) => void = () => {}
export const setOnAway = (fn: typeof onAway) => void (onAway = fn)

/** 子节点的编号。 */
const keyOf = (node: Node) => `n${node.id.toString(36)}`

/** 要画的子节点，都已经有数据。 */
function childNodes(node: Node): Node[] {
  const out: Node[] = []
  for (const child of node.children) if (child.away && !child.mounted) onAway(child)
  const text = isText(node)
  for (const child of shown(node)) {
    if (child.tag === 'raw') {
      if (!text) continue
      const x = wordsOf(child)
      if (!child.mounted || child.data.x !== x) child.data = { i: child.id, k: 'x', x }
      child.mounted = true
      live.set(child.id, child)
    } else if (!child.mounted) {
      const data = mount(child)
      if (entering && node.data?.o?.length) data.s += entering
    }
    out.push(child)
  }
  return out
}

/** 子节点分成两份：`c` 是编号 → 内容，`o` 是先后。增删、挪动时其余的不用重发。从来没有过子节点的两个都不带。 */
function fill(data: Data, list: Node[]) {
  data.c = {}
  for (const child of list) data.c[keyOf(child)] = child.data
  data.o = list.map(keyOf)
}

/** 第一次出现：算出整棵子树的数据。 */
export function mount(node: Node): Data {
  node.mounted = true
  live.set(node.id, node)
  dirty.delete(node)
  kids.delete(node)
  const data = (node.data = describe(node))
  const x = plainText(node)
  if (x !== null) data.x = x
  elementOf(node).attach?.(node)
  if (x === null || !node.children.length) {
    const list = childNodes(node)
    if (list.length) fill(data, list)
    if (node.stacks) data.s = cssOf(node)
  }
  else for (const child of node.children) child.mounted = false
  return data
}

const equal = (a: any, b: any): boolean => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((k) => equal(a[k], b[k]))
}

// 提交 ----------------------------------------------------------------------

export interface Host { setData(data: Record<string, any>, callback?: () => void): void }
/** 画着 `node` 的组件实例，和它在实例数据里的路径。 */
export type Locate = (node: Node) => { host: Host; path: string } | null

/** 组件实例自己领走的子树：节点编号 → 实例。 */
export const islands = new Map<number, Host>()
/** 该由组件实例领走、但实例还没有准备好时变了的子树。 */
const stale = new Set<number>()

/** 一个组件实例画这么多层，和 `src/cli/wxml.ts` 一致。 */
export const LEVELS = 10
/** 去掉的子节点留下的空位，最多比现有的多这么多。 */
const MAX_GONE = 50

interface Place { host: Host; path: string; level: number }
function find(node: Node): Place | null {
  const own = islands.get(node.id)
  if (own) return { host: own, path: 'n', level: 1 }
  const { parent } = node
  const at = parent && !node.away && parent.data ? find(parent) : null
  if (!at) {
    if (node.away || !parent) stale.add(node.id)
    return null
  }
  const inline = isText(parent)
  if (inline ? node.tag !== 'raw' && !isText(node) : at.level >= LEVELS) {
    stale.add(node.id)
    return null
  }
  const key = keyOf(node)
  return parent.data.c?.[key] === node.data ? { host: at.host, path: `${at.path}.c.${key}`, level: inline ? at.level : at.level + 1 } : null
}
const locate: Locate = find
export const locateHost = (node: Node): Host | null => find(node)?.host || null

/** 组件实例准备好了，由它画 `id` 这棵子树。 */
export function adopt(id: number, host: Host) {
  islands.set(id, host)
  const node = live.get(id)
  if (stale.delete(id) && node) push(host, { n: node.data })
}
export function abandon(id: number, host: Host) {
  if (islands.get(id) === host) islands.delete(id)
}

const resizes: (() => void)[] = []
export const onResize = (fn: () => void) => void resizes.push(fn)
export const resized = () => resizes.forEach((fn) => fn())

interface Patch { node: Node; key: string; value: any }

let committing = false
export let pending = 0
const settledWaits: (() => void)[] = []

/** 视图层追上之后调用（量尺寸之前）。 */
export function whenPainted(fn: () => void) {
  settledWaits.push(fn)
  wake()
}

const refreshed = new Set<Node>()
/** 画完后要量大小的节点（`services/measure.ts`）。 */
export const observed = new Set<Node>()
/** 发送过的次数：变了才需要重新量。 */
export let revision = 0

export function commit() {
  if (committing || !root) return
  committing = true
  const patches: Patch[] = []
  try {
    for (let round = 0; round < 50; round++) {
      for (const hook of beforeCommit) hook()
      if (!dirty.size && !kids.size && !moved.size && !removed.size) break
      for (const node of removed) if (!node.parent) unmount(node)
      removed.clear()
      const changedKids = [...kids]
      kids.clear()
      for (const node of changedKids) if (node.mounted) updateKids(node, patches)
      const changed = [...dirty]
      dirty.clear()
      for (const node of changed) if (node.mounted) update(node, patches)
      const slid = [...moved]
      moved.clear()
      for (const node of slid) {
        if (!node.mounted || refreshed.has(node)) continue
        patch(patches, node, 's', cssOf(node))
      }
      refreshed.clear()
    }
    const parents = new Set(patches.filter((p) => p.key === 'c' || /^o\b/.test(p.key)).map((p) => p.node))
    if (parents.size) for (const hook of reapplied) for (const node of hook(parents)) if (node.mounted && node.data) update(node, patches)
    refreshed.clear()
    send(patches)
  } finally {
    committing = false
  }
}

function patch(patches: Patch[], node: Node, key: string, value: any) {
  if (equal(node.data[key], value)) return
  node.data[key] = value
  patches.push({ node, key, value })
}

function update(node: Node, patches: Patch[]) {
  if (node.tag === 'raw') {
    const x = wordsOf(node)
    if (node.data) patch(patches, node, 'x', x)
    return
  }
  const before = node.sheet
  const next = describe(node)
  refreshed.add(node)
  for (const key of Object.keys(next)) patch(patches, node, key, next[key])
  for (const key of Object.keys(node.data)) if (!(key in next) && key !== 'c' && key !== 'o' && key !== 'x') patch(patches, node, key, null)
  const after = node.sheet
  if (before.color !== after.color) for (const child of node.children) walk(child, (n) => (n.sheet.color !== undefined ? false : void (n.own?.inherits && dirty.add(n))))
  if (before.direction !== after.direction) for (const child of node.children) walk(child, (n) => void dirty.add(n))
  if (before.pointerEvents !== after.pointerEvents) for (const child of node.children) walk(child, (n) => void ((n.parent === node || n.sheet?.pointerEvents || boxed(n.parent)) && dirty.add(n)))
  for (const key of ['spaceX', 'spaceY', 'divideX', 'divideY', 'divideColor', 'spaceImportant']) {
    if (before[key] === after[key]) continue
    for (const child of node.children) dirty.add(child)
    break
  }
}

/**
 * 手指按着的节点和它的上级，各被几根手指按着。
 * 元素离开页面后，微信不再送来这根手指的移动和抬起：按着时去掉的节点先藏起来，抬手再去掉。
 */
const gripped = new Map<string, number>()
/** 还留着这种节点的上级。 */
const keeping = new Set<Node>()
onUnmount.push((node) => void keeping.delete(node))
const HIDDEN = 'display:none'

/** 手指按在 `node` 上。返回的函数在抬手时调用。 */
export function grip(node: Node | undefined): () => void {
  const keys = chainOf(node || null).map(keyOf)
  for (const key of keys) gripped.set(key, (gripped.get(key) || 0) + 1)
  return () => {
    for (const key of keys.splice(0)) {
      const left = (gripped.get(key) || 0) - 1
      if (left > 0) gripped.set(key, left)
      else gripped.delete(key)
    }
    if (!keeping.size) return
    for (const parent of keeping) kids.add(parent)
    keeping.clear()
    wake()
  }
}

function updateKids(node: Node, patches: Patch[]) {
  if (isText(node) || node.sheet.flexDirection === 'row') dirty.add(node)
  const x = plainText(node)
  if (x !== null && node.children.length) {
    clear(node, patches)
    patch(patches, node, 'x', x)
    return
  }
  if (node.data.x) patch(patches, node, 'x', '')
  const list = childNodes(node)
  // 子节点的先后变了，按位置定样式的要重算。
  if (node.sheet.spaceX !== undefined || node.sheet.spaceY !== undefined || node.sheet.divideX !== undefined || node.sheet.divideY !== undefined) for (const child of node.children) dirty.add(child)
  else for (const child of node.children) if (child.rules && child.rules.deps & DEPS.place) dirty.add(child)
  const kept = isText(node) || !gripped.size ? [] : (node.data.o || []).filter((key: string) => gripped.has(key) && node.data.c[key] && !list.some((child) => keyOf(child) === key))
  if (!list.length && !kept.length) return clear(node, patches)
  if (!node.data.o) return resend(node, list, patches)
  const c: Record<string, Data | null> = node.data.c
  const o: string[] = node.data.o
  const next = list.map(keyOf)
  for (const key of kept) {
    // 留在原来的前一个后面：挪动元素也会打断触摸。
    next.splice(next.indexOf(o[o.indexOf(key) - 1]) + 1, 0, key)
    keeping.add(node)
    if (c[key].s === HIDDEN) continue
    c[key] = { ...c[key], s: HIDDEN }
    patches.push({ node, key: `c.${key}`, value: c[key] })
  }
  const here = new Set(next)
  for (const key of o) {
    if (here.has(key)) continue
    c[key] = null
    patches.push({ node, key: `c.${key}`, value: null })
  }
  for (const child of list) {
    const key = keyOf(child)
    if (c[key] === child.data) continue
    c[key] = child.data
    patches.push({ node, key: `c.${key}`, value: child.data })
  }
  // `setData` 不能删字段，去掉的留下 null：攒多了整个重发一次。
  if (Object.keys(c).length > next.length * 2 + MAX_GONE) {
    for (const key of Object.keys(c)) if (!c[key]) delete c[key]
    patches.push({ node, key: 'c', value: c })
  }
  if (o.length === next.length && o.every((key, i) => key === next[i])) return
  node.data.o = next
  const added = next.length - o.length
  if (added > 0 && added * 5 < next.length && o.every((key, i) => key === next[i])) for (let i = o.length; i < next.length; i++) patches.push({ node, key: `o[${i}]`, value: next[i] })
  else patches.push({ node, key: 'o', value: next })
}

/** 子节点都没有了。 */
function clear(node: Node, patches: Patch[]) {
  if (node.data.o?.length) resend(node, [], patches)
}
function resend(node: Node, list: Node[], patches: Patch[]) {
  fill(node.data, list)
  patches.push({ node, key: 'c', value: node.data.c }, { node, key: 'o', value: node.data.o })
}

/**
 * 由别的实例领走、领走后又变过的子树。改动只发给了那个实例，外面的实例里还是旧内容；
 * 外面的先后变了时，微信可能把旧内容再传进去，所以要一起补发。
 */
const drifted = new Set<Node>()
onUnmount.push((node) => void drifted.delete(node))
function refresh(parent: Node, patches: Patch[]) {
  for (const node of [...drifted]) {
    if (!node.mounted || node.away || !node.parent) continue
    // 中间隔着别的实例时，由那个实例的子树带上。
    let n = node.parent
    while (n !== parent && n.parent && !n.away && !islands.has(n.id)) n = n.parent
    if (n !== parent || node.parent.data.c?.[keyOf(node)] !== node.data) continue
    patches.push({ node: node.parent, key: `c.${keyOf(node)}`, value: node.data })
  }
}

function send(patches: Patch[]) {
  // 这一次要改的也算：内层先收到新内容，外层随后又会传旧的。
  for (const { node: from } of patches) if (from.mounted) for (let n = from; n && !n.away; n = n.parent) if (n.parent && islands.has(n.id)) drifted.add(n)
  if (drifted.size) for (const node of new Set(patches.filter((p) => p.key === 'o').map((p) => p.node))) refresh(node, patches)
  const resent = new Set<Node>()
  for (const p of patches) if (p.key === 'c') resent.add(p.node)
  const fresh = new Set<Data>()
  for (const p of patches) if (p.key.startsWith('c.') && p.value) fresh.add(p.value)
  if (drifted.size) for (const node of drifted) for (let n = node; n; n = n.parent) if (fresh.has(n.data) || (n !== node && resent.has(n))) { drifted.delete(node); break }
  const batches = new Map<Host, Record<string, any>>()
  const seen = new Map<Node, { host: Host; path: string } | null>()
  for (const { node, key, value } of patches) {
    if (!node.mounted) continue
    // 上级整段重发时已经带上了；别的实例领走的子树仍要单独发。
    let covered = false
    for (let n: Node = node; n && !islands.has(n.id); n = n.parent) {
      if ((n !== node && resent.has(n)) || fresh.has(n.data)) {
        covered = true
        break
      }
    }
    if (covered) continue
    if (!seen.has(node)) seen.set(node, locate(node))
    const at = seen.get(node)
    if (!at) continue
    if (!batches.has(at.host)) batches.set(at.host, {})
    batches.get(at.host)[`${at.path}.${key}`] = value
  }
  for (const [host, data] of batches) push(host, data)
  if (!pending) painted()
}

/** 直接发给某个实例的数据，算进「画完」。 */
export function push(host: Host, data: Record<string, any>) {
  pending++
  revision++
  let done = false
  const finish = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    pending--
    if (!pending) painted()
  }
  // 实例已经销毁时没有回调。
  const timer = setTimeout(finish, 500)
  host.setData(data, finish)
}

let painting = false
function painted() {
  if (painting) return
  painting = true
  try {
    for (const fn of settledWaits.splice(0)) fn()
    for (const hook of afterCommit) hook()
  } finally {
    painting = false
  }
}

export function resetTree() {
  for (const set of [dirty, moved, kids, removed]) set.clear()
  live.clear()
  observed.clear()
  islands.clear()
  stale.clear()
  drifted.clear()
  gripped.clear()
  keeping.clear()
  bound.clear()
  users.clear()
  transitions.clear()
  settledWaits.length = 0
  pending = 0
  root = null
}

export { chainOf }
