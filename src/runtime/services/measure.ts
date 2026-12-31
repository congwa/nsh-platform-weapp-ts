// 量节点的位置和大小：微信只提供异步的 `SelectorQuery`。

import { batch } from '../core/reactive.ts'
import { afterCommit, containerChanged, locateHost, observed, onResize, revision, whenPainted, type Host } from '../core/tree.ts'
import { defineCommands, elementOf, emit, type Node, type Rect } from '../core/node.ts'

const TIMEOUT_MS = 500

export interface Bounds { origin: { x: number; y: number }; size: { width: number; height: number } }

/** 量出这些节点在页面里的位置，记在 `node.rect`。 */
export function measureAll(nodes: Iterable<Node>): Promise<void> {
  const groups = new Map<Host, Node[]>()
  for (const node of new Set(nodes)) {
    const host = node.mounted ? locateHost(node) : null
    if (!host) continue
    if (!groups.has(host)) groups.set(host, [])
    groups.get(host).push(node)
  }
  return Promise.all(
    [...groups].map(
      ([host, list]) =>
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, TIMEOUT_MS)
          const query = wx.createSelectorQuery().in(host)
          for (const node of list) {
            query.select(`#n${node.id}`).boundingClientRect()
            if (node.tag !== 'scroll') continue
            query.select(`#w${node.id}`).boundingClientRect()
            if (node.own?.percent) query.select(`#z${node.id}`).boundingClientRect()
          }
          query.exec((found: any[] = []) => {
            clearTimeout(timer)
            let i = 0
            for (const node of list) {
              const r = found[i++]
              if (r) node.rect = { left: r.left, top: r.top, width: r.width, height: r.height }
              if (node.tag !== 'scroll') continue
              const w = found[i++]
              const z = node.own?.percent ? found[i++] : null
              if (w && node.own) node.own.tall = w.height
              if (r && w && node.own) node.own.content = { width: Math.max(!z ? w.width : node.own.rtl ? w.right - z.left : z.right - w.left, r.width), height: Math.max(w.height, r.height) }
            }
            resolve()
          })
        }),
    ),
  ).then(() => {})
}

const boundsOf = (r: Rect): Bounds => ({ origin: { x: r.left, y: r.top }, size: { width: r.width, height: r.height } })
/** 相对上级；滚动区里的加上已经滚过的距离。 */
function inParent(node: Node): Bounds {
  const { rect, parent } = node
  const outer = node.away ? null : parent?.rect
  if (!outer) return boundsOf(rect)
  const { offset = { x: 0, y: 0 }, rtl, list, content } = parent.own || {}
  // 从右到左的列表从右边数起。
  const x = rtl && list && content ? Math.max(0, content.width - outer.width) - offset.x : offset.x
  return { origin: { x: rect.left - outer.left + x, y: rect.top - outer.top + offset.y }, size: { width: rect.width, height: rect.height } }
}
export const pageBounds = (node: Node): Bounds => boundsOf(node.rect || { left: 0, top: 0, width: 0, height: 0 })

export async function measure(node: Node): Promise<{ bounds: Bounds; pagePosition: { x: number; y: number } } | null> {
  // `ref` 里就量，还没有画过：等这次更新画出来。
  if (!node.rect) await new Promise<void>((done) => (node.mounted ? whenPainted(done) : setTimeout(() => whenPainted(done), 0)))
  await measureAll(node.parent ? [node, node.parent] : [node])
  if (!node.rect) return null
  return { bounds: inParent(node), pagePosition: { x: node.rect.left, y: node.rect.top } }
}

// 提交之后重新量 --------------------------------------------------------------

const reported = new WeakMap<Node, string>()
let measured = -1
let running = false

async function survey() {
  if (running || measured === revision || !observed.size) return
  running = true
  measured = revision
  const list = [...observed].filter((n) => n.mounted)
  const before = new Map(list.map((n) => [n, n.rect]))
  const parents = list.filter((n) => n.hears('onLayout') && n.parent).map((n) => n.parent)
  try {
    await measureAll([...list, ...parents])
  } finally {
    running = false
  }
  batch(() => {
    for (const node of list) {
      if (!node.mounted || !node.rect) continue
      const old = before.get(node)
      if (!old || Math.abs(old.width - node.rect.width) > 0.1 || Math.abs(old.height - node.rect.height) > 0.1) {
        if (node.rules && node.rules.container !== null) containerChanged(node)
        elementOf(node).measured?.(node, old || null)
        node.own?.watched?.(node, old || null)
      }
      elementOf(node).placed?.(node)
      if (!node.hears('onLayout')) continue
      const bounds = inParent(node)
      const key = [bounds.origin.x, bounds.origin.y, bounds.size.width, bounds.size.height].map((n) => Math.round(n * 10)).join()
      if (reported.get(node) === key) continue
      reported.set(node, key)
      emit(node, 'onLayout', { bounds })
    }
  })
  void survey()
}
afterCommit.push(() => void survey())
/** 布局可能变了，但没有发过数据（图片装好、窗口变了）。 */
export function remeasure() {
  measured = -1
  void survey()
}
onResize(remeasure)

defineCommands('*', { measure })
