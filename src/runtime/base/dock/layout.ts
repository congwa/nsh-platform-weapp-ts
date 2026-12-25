// 停靠布局：中间一棵树，左、右、下各一个可以收起的区域。每次改动返回新的布局，不改原来的。

export type Side = 'left' | 'right' | 'bottom'
export type Placement = 'center' | Side
export type Edge = 'left' | 'right' | 'top' | 'bottom'
export interface Split { type: 'split'; id?: number; axis: 'horizontal' | 'vertical'; children: DockNode[]; sizes?: (number | null)[] }
export interface Tabs { type: 'tabs'; id?: number; panels: string[]; activeIndex?: number }
export type DockNode = Split | Tabs
export interface Region { layout: DockNode; size?: number; open?: boolean; collapsible?: boolean }
export interface Layout { center: DockNode; left?: Region; right?: Region; bottom?: Region }
export interface Target { group: number; side?: Edge | null; index?: number | null; activate?: boolean | null; size?: number | null }
export interface Group { id: number; placement: Placement; panels: string[]; active: number; alone: boolean }

export const SIDES: Side[] = ['left', 'bottom', 'right']
export const PLACES: Placement[] = ['center', ...SIDES]
export const PANEL_MIN = 100
const DOCK_SIZE = 240

let nextId = 1
export const treeOf = (l: Layout, at: Placement): DockNode | null => (at === 'center' ? l.center : l[at]?.layout || null)
export function walk(node: DockNode | null, visit: (n: DockNode, parent: Split | null) => void, parent: Split | null = null) {
  if (!node) return
  visit(node, parent)
  if (node.type === 'split') for (const child of node.children) walk(child, visit, node)
}
export const panelsOf = (node: DockNode | null): string[] => {
  const out: string[] = []
  walk(node, (n) => n.type === 'tabs' && out.push(...n.panels))
  return out
}
const copy = (n: DockNode): DockNode => (n.type === 'tabs' ? { ...n, panels: [...n.panels] } : { ...n, children: n.children.map(copy), sizes: [...(n.sizes || [])] })
export const clone = (l: Layout): Layout => {
  const out: Layout = { center: copy(l.center) }
  for (const s of SIDES) if (l[s]) out[s] = { ...l[s], layout: copy(l[s].layout) }
  return out
}

/** 去掉空的组和只有一个孩子的分栏。中间的根一直是分栏。 */
function tidy(node: DockNode, root: boolean): DockNode | null {
  if (node.type === 'tabs') {
    if (!node.panels.length) return null
    return { ...node, activeIndex: Math.min(Math.max(0, node.activeIndex || 0), node.panels.length - 1) }
  }
  const children: DockNode[] = []
  const sizes: (number | null)[] = []
  node.children.forEach((child, i) => {
    const kept = tidy(child, false)
    if (!kept) return
    // 同方向的分栏并进来。
    if (kept.type === 'split' && kept.axis === node.axis) {
      children.push(...kept.children)
      sizes.push(...kept.children.map((_, k) => kept.sizes[k] ?? null))
    } else {
      children.push(kept)
      sizes.push(node.sizes?.[i] ?? null)
    }
  })
  if (!root && children.length < 2) return children[0] || null
  return { ...node, children, sizes }
}
/** 补上编号，同一个面板只留第一处，沿用 `prior` 里同一组的编号。 */
export function normalize(given: Partial<Layout> | null | undefined, prior?: Layout): Layout {
  const out: Layout = clone({ center: { type: 'split', axis: 'horizontal', children: [] }, ...Object.fromEntries(Object.entries(given || {}).filter(([, v]) => v)) } as Layout)
  const [ids, panels] = [new Set<number>(), new Set<string>()]
  for (const at of PLACES) walk(treeOf(out, at), (n) => {
    if (typeof n.id === 'number') nextId = Math.max(nextId, n.id + 1)
    if (n.id !== undefined && ids.has(n.id)) delete n.id
    if (n.id !== undefined) ids.add(n.id)
    if (n.type === 'tabs') n.panels = n.panels.filter((p) => !panels.has(p) && panels.add(p))
  })
  if (out.center.type === 'tabs') out.center = { type: 'split', axis: 'horizontal', children: [out.center], sizes: [null] }
  for (const at of PLACES) {
    const old: DockNode[] = []
    if (prior) walk(treeOf(prior, at), (n) => old.push(n))
    const adopt = (n: DockNode) => {
      if (n.id !== undefined) return
      const same = old.find((o) => !ids.has(o.id) && o.type === n.type && (n.type === 'tabs' ? (o as Tabs).panels.some((p) => n.panels.includes(p)) : (o as Split).axis === (n as Split).axis && panelsOf(o)[0] === panelsOf(n)[0]))
      n.id = same ? same.id : nextId++
      ids.add(n.id)
    }
    walk(treeOf(out, at), adopt)
  }
  return settle(out)
}
function settle(l: Layout): Layout {
  l.center = tidy(l.center, true)
  if (l.center.type === 'tabs') l.center = { type: 'split', id: nextId++, axis: 'horizontal', children: [l.center], sizes: [null] }
  for (const s of SIDES) {
    const region = l[s]
    if (!region) continue
    const size = typeof region.size === 'number' && isFinite(region.size) ? Math.max(PANEL_MIN, region.size) : DOCK_SIZE
    l[s] = { layout: tidy(region.layout, true), size, open: region.open ?? true, collapsible: region.collapsible ?? true }
    // 空的区域留着，拖进来还能用。
    l[s].layout ||= { type: 'split', id: nextId++, axis: 'horizontal', children: [], sizes: [] }
  }
  return l
}

export function groupsOf(l: Layout): Group[] {
  const out: Group[] = []
  for (const at of PLACES) {
    const here: Group[] = []
    walk(treeOf(l, at), (n) => n.type === 'tabs' && here.push({ id: n.id, placement: at, panels: n.panels, active: n.activeIndex || 0, alone: false }))
    for (const g of here) g.alone = here.length === 1
    out.push(...here)
  }
  return out
}
export function nodeOf(l: Layout, id: number): DockNode | null {
  let found: DockNode | null = null
  for (const at of PLACES) walk(treeOf(l, at), (n) => n.id === id && (found ||= n))
  return found
}
export const groupOf = (l: Layout, panel: string) => groupsOf(l).find((g) => g.panels.includes(panel)) || null

// 改动 ----------------------------------------------------------------------
// 下面的函数直接改传进来的（已经复制过的）布局，返回有没有变。

function take(l: Layout, panel: string) {
  for (const at of PLACES) walk(treeOf(l, at), (n) => {
    if (n.type !== 'tabs') return
    const i = n.panels.indexOf(panel)
    if (i < 0) return
    n.panels.splice(i, 1)
    if (i < (n.activeIndex || 0) || (n.activeIndex || 0) >= n.panels.length) n.activeIndex = Math.max(0, (n.activeIndex || 0) - 1)
  })
}
export function removePanel(l: Layout, panel: string) {
  if (!groupOf(l, panel)) return false
  take(l, panel)
  settle(l)
  return true
}
export function selectPanel(l: Layout, panel: string) {
  const g = groupOf(l, panel)
  if (!g) return false
  const node = nodeOf(l, g.id) as Tabs
  node.activeIndex = node.panels.indexOf(panel)
  return true
}
/** 移到一组里的某个位置，或者贴着它的一边分出新的一组。 */
export function movePanel(l: Layout, panel: string, { group, side, index, activate, size }: Target) {
  const node = nodeOf(l, group)
  if (!node) return false
  if (node.type === 'tabs' && !side) {
    const from = node.panels.indexOf(panel)
    take(l, panel)
    const to = Math.min(Math.max(0, index ?? node.panels.length), node.panels.length)
    const was = node.panels[node.activeIndex || 0]
    node.panels.splice(to, 0, panel)
    node.activeIndex = activate === false && from < 0 ? Math.max(0, node.panels.indexOf(was)) : to
    settle(l)
    return true
  }
  // 自己一个人的组贴着自己分，什么也没变。
  if (node.type === 'tabs' && node.panels.length === 1 && node.panels[0] === panel) return false
  take(l, panel)
  const made: Tabs = { type: 'tabs', id: nextId++, panels: [panel], activeIndex: 0 }
  const axis = side === 'top' || side === 'bottom' ? 'vertical' : 'horizontal'
  const first = side === 'left' || side === 'top'
  let parent: Split | null = null
  for (const at of PLACES) walk(treeOf(l, at), (n, p) => n === node && (parent = p))
  if (node.type === 'split' && (node.axis === axis || !node.children.length)) {
    node.axis = axis
    node.children.splice(first ? 0 : node.children.length, 0, made)
    node.sizes.splice(first ? 0 : node.sizes.length, 0, size ?? null)
  } else if (parent && parent.axis === axis) {
    const at = parent.children.indexOf(node) + (first ? 0 : 1)
    parent.children.splice(at, 0, made)
    parent.sizes.splice(at, 0, size ?? null)
  } else {
    const wrap: Split = { type: 'split', id: nextId++, axis, children: first ? [made, node] : [node, made], sizes: first ? [size ?? null, null] : [null, size ?? null] }
    if (parent) parent.children[parent.children.indexOf(node)] = wrap
    else for (const at of PLACES) if (treeOf(l, at) === node) at === 'center' ? (l.center = wrap) : (l[at].layout = wrap)
  }
  settle(l)
  return true
}
export function addPanel(l: Layout, panel: string, at: Placement = 'center', size?: number | null) {
  if (at !== 'center' && !l[at]) l[at] = { layout: { type: 'split', id: nextId++, axis: 'horizontal', children: [], sizes: [] }, size: size ?? DOCK_SIZE, open: true, collapsible: true }
  const first = groupsOf(l).find((g) => g.placement === at)
  return movePanel(l, panel, first ? { group: first.id, activate: true } : { group: treeOf(l, at).id, side: 'right' })
}
export function setSizes(l: Layout, id: number, sizes: (number | null)[]) {
  const node = nodeOf(l, id)
  if (node?.type !== 'split' || JSON.stringify(node.sizes) === JSON.stringify(sizes)) return false
  node.sizes = sizes
  return true
}
