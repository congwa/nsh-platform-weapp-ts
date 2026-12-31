// 根节点、`stack`、`screen`、`modal`、`overlay`。

import { batch } from '../core/reactive.ts'
import { chainOf, defineElement, emit, isNode, type Node } from '../core/node.ts'
import { setLayers } from '../core/focus.ts'
import { afterCommit, env, revision, touch } from '../core/tree.ts'
import { safeArea } from '../core/env.ts'
import { untracked } from '../core/reactive.ts'
import { measureAll, pageBounds } from '../services/measure.ts'
import { dropFloat, floats, MOTION_MS, screenOf, stacks, transition } from '../services/pages.ts'
import { pressHooks } from '../input/touch.ts'
import { common } from './view.ts'

export const background = () => (env.dark ? '#000000' : '#ffffff')

defineElement('root', {
  kind: 'v',
  base: { width: '100%', height: '100%', overflow: 'hidden', flexDirection: 'column', fontSize: 14 },
  describe(node, out, sheet) {
    common(node, out)
    sheet.color = env.dark ? '#ffffff' : '#000000'
    sheet.backgroundColor = background()
    if (env.rtl) sheet.direction = 'rtl'
  },
})

defineElement('stack', {
  kind: 'v',
  base: { overflow: 'hidden' },
  attach(node) {
    node.own = { screens: [] }
    stacks.add(node)
  },
  // 铺满窗口与否决定用不用原生页面。
  measured: (node) => touch(node),
  detach: (node) => void stacks.delete(node),
})

defineElement('screen', {
  kind: 'v',
  describe(node, out, sheet) {
    const own = screenOf(node)
    common(node, out)
    if (own.paged) Object.assign(sheet, { width: '100%', height: '100%' })
    else Object.assign(sheet, { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 })
    if (node.props.contentBackground !== false && sheet.backgroundColor === undefined) sheet.backgroundColor = background()
    if (!own.paged && !node.away && node.parent) {
      const screens: Node[] = node.parent.own?.screens || []
      // 盖住的屏留着，滚动位置不丢。
      if (screens.length > 1 && screens.indexOf(node) < screens.length - 2) sheet.visibility = 'hidden'
    }
    out.s = own.motion
  },
  children: (node) => {
    const head = (n: Node) => n.tag === 'headeritem'
    return [...node.children.filter(head), ...node.children.filter((n) => !head(n))]
  },
})
defineElement('headeritem', { kind: 'v' })
// `Tooltip` 放浮层的地方。
defineElement('hint', { kind: 'v', base: { display: 'none' } })

// 弹层 ----------------------------------------------------------------------

const still = (node: Node) => node.props.animation === 'none'
const soft = (node: Node) => env.reduceMotion || node.props.animation === 'fade'

defineElement('modal', {
  kind: 'v',
  away: true,
  describe(node, out, sheet) {
    node.own ||= { entering: true, shown: false }
    common(node, out)
    Object.assign(sheet, { position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10 })
    if (node.own.entering && !still(node)) out.s = `animation:${soft(node) ? 'nsh-appear' : 'nsh-rise'} ${MOTION_MS}ms ease-out`
  },
  attach(node) {
    node.own.timer = setTimeout(() => {
      Object.assign(node.own, { entering: false, shown: true, timer: null })
      batch(() => emit(node, 'onShow'))
    }, still(node) ? 0 : MOTION_MS + 50)
  },
  detach(node) {
    clearTimeout(node.own.timer)
    if (!node.own.shown) emit(node, 'onShow')
    dropFloat(node, still(node) ? '' : soft(node) ? 'nsh-vanish' : 'nsh-sink')
    setTimeout(() => batch(() => emit(node, 'onDismiss')), still(node) ? 0 : MOTION_MS)
  },
})

// 浮层 ----------------------------------------------------------------------

type Side = 'top' | 'bottom' | 'left' | 'right'
interface Box { left: number; top: number; width: number; height: number }
interface Floating { at: { left: number; top: number } | null; side: Side | null; anchor?: Box; key: string; fresh: any; asked: any[] }

const anchorOf = (node: Node): Node | null => (isNode(node.props.anchor) ? node.props.anchor : null)
function anchorBox(node: Node): Box | null {
  const { anchor } = node.props
  if (!anchor) return null
  if (isNode(anchor)) return anchor.mounted ? anchor.rect : null
  if ('origin' in anchor) return { left: anchor.origin.x, top: anchor.origin.y, width: anchor.size.width, height: anchor.size.height }
  return { left: anchor.x, top: anchor.y, width: 0, height: 0 }
}

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
export function placeBox(anchor: Box, size: { width: number; height: number }, area: Box, side: Side, align: string, offset: number, rtl: boolean, flip = true) {
  const [right, bottom] = [area.left + area.width, area.top + area.height]
  const room = (s: Side) => (s === 'top' ? anchor.top - area.top : s === 'bottom' ? bottom - anchor.top - anchor.height : s === 'left' ? anchor.left - area.left : right - anchor.left - anchor.width) - offset
  const vertical = side === 'top' || side === 'bottom'
  const need = vertical ? size.height : size.width
  if (flip && room(side) < need && room(OPPOSITE[side]) > room(side)) side = OPPOSITE[side]
  const along = (start: number, length: number, own: number, flip: boolean) => (align === 'center' ? start + (length - own) / 2 : (align === 'end') !== flip ? start + length - own : start)
  let left = side === 'left' ? anchor.left - offset - size.width : side === 'right' ? anchor.left + anchor.width + offset : along(anchor.left, anchor.width, size.width, rtl)
  let top = side === 'top' ? anchor.top - offset - size.height : side === 'bottom' ? anchor.top + anchor.height + offset : along(anchor.top, anchor.height, size.height, false)
  // 伸出屏幕时推回来。
  left = Math.max(area.left, Math.min(left, right - size.width))
  top = Math.max(area.top, Math.min(top, bottom - size.height))
  return { left, top, side, available: vertical ? { width: area.width, height: Math.max(0, room(side)) } : { width: Math.max(0, room(side)), height: area.height } }
}

/** 看不见的输入框聚焦不了：浮层放好、显示出来之后再聚焦（`elements/input.ts`）。 */
const refocus = (node: Node) => {
  for (const child of node.children) {
    if (child.tag === 'input' && child.own?.focus) touch(child)
    refocus(child)
  }
}
function position(node: Node) {
  const own: Floating = node.own
  const p = node.props
  // 正在关的留在打开时的那一边；触发器先没了的，按它最后的位置放。
  const leaving = !!p.closing && !!own?.side
  const anchor = anchorBox(node) || (leaving && own.anchor)
  if (!node.mounted || !node.rect || !anchor || !own) return
  own.anchor = anchor
  const inset = untracked(safeArea)
  const m = p.margin ?? env.snapMargin
  const area = { left: inset.left + m, top: inset.top + m, width: env.width - inset.left - inset.right - 2 * m, height: env.height - inset.top - inset.bottom - 2 * m }
  const { left, top, side, available } = placeBox(anchor, node.rect, area, leaving ? own.side : p.placement || 'bottom', p.align || 'center', p.offset || 0, env.rtl, !leaving)
  const key = [left, top, side, node.rect.width, node.rect.height].join()
  if (own.key === key) return
  if (!own.at) {
    // 先放好再开始过渡，不从角上飞过来。
    own.fresh = setTimeout(() => {
      own.fresh = null
      if (!node.mounted) return
      touch(node)
      refocus(node)
      batch(() => node.props.__ready?.())
    }, 30)
  }
  Object.assign(own, { key, at: { left, top }, side })
  Object.assign(node.rect, { left, top })
  touch(node)
  batch(() => emit(node, 'onPosition', { placement: side, bounds: pageBounds(node), available }))
}

setLayers(floats)

const PLACING = ['anchor', 'placement', 'align', 'offset', 'margin']
const moved = new Set<Node>()
const heard = new Map<Node, (() => void)[]>()
async function follow(node: Node) {
  const anchor = anchorOf(node)
  await measureAll(anchor?.mounted ? [node, anchor] : [node])
  position(node)
}
defineElement('overlay', {
  kind: 'v',
  away: true,
  describe(node, out, sheet) {
    const own: Floating = (node.own ||= { at: null, side: null, key: '', fresh: null, asked: [] })
    const asked = PLACING.map((name) => node.props[name])
    // 只换了锚点或方位时，画面上没有别的变化，也要重新放。
    if (asked.some((v, i) => v !== own.asked[i])) moved.add(node)
    own.asked = asked
    common(node, out)
    sheet.position = 'fixed'
    sheet.zIndex ??= 10
    if (!node.props.anchor) return
    for (const key of ['right', 'bottom', 'marginLeft', 'marginRight']) delete sheet[key]
    sheet.left = own.at ? own.at.left : 0
    sheet.top = own.at ? own.at.top : 0
    // 量好、放好之前不显示。
    if (!own.at) out.s = 'visibility:hidden;transition:none'
    else if (own.fresh) out.s = 'transition:none'
  },
  attach(node) {
    if (!node.props.anchor) node.own.fresh = setTimeout(() => batch(() => node.props.__ready?.()), 30)
    // 锚点跟着外面的滚动区移动。
    const anchor = anchorOf(node)
    const stops: (() => void)[] = []
    for (const n of chainOf(anchor)) {
      if (n.tag !== 'scroll' || !n.own?.heard) continue
      const fn = () => void follow(node)
      n.own.heard.add(fn)
      stops.push(() => n.own?.heard.delete(fn))
    }
    heard.set(node, stops)
  },
  measured: (node) => void follow(node),
  detach(node) {
    clearTimeout(node.own?.fresh)
    for (const stop of heard.get(node) || []) stop()
    heard.delete(node)
    dropFloat(node)
  },
})
let followed = -1
afterCommit.push(() => {
  const all = followed !== revision
  followed = revision
  for (const node of floats()) if (node.tag === 'overlay' && node.props.anchor && (all || moved.has(node))) void follow(node)
  moved.clear()
})

/** 按在浮层、它的锚点和它里面的浮层以外。 */
pressHooks.push((chain, x, y) => {
  for (const node of [...floats()].reverse()) {
    if (node.tag !== 'overlay' || node.props.closing || !node.hears('onPressOutside')) continue
    const anchor = anchorOf(node)
    if (chain.includes(node) || (anchor && chain.includes(anchor))) continue
    emit(node, 'onPressOutside', { pagePosition: { x, y } })
  }
})

export { transition }
