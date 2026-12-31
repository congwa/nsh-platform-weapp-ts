// `DockArea`：标签组、分栏和停靠区。窄的时候一次只显示一组，停靠区是抽屉和底部面板。
//
// 布局是应用的数据：每次改动用 `onLayoutChange` 报出去。每个面板只创建一次，挪到哪里都是同一个节点，状态不丢。

import { keymap } from '../../api/keymap.ts'
import { root as ownerRoot } from '../../core/reactive.ts'
import { windowSize } from '../../core/env.ts'
import { warnOnce } from '../../core/tree.ts'
import { each } from '../../core/rt.ts'
import { measureAll } from '../../services/measure.ts'
import { mainOffset, scrollTo } from '../../input/scroll.ts'
import { grab } from '../grab.ts'
import { fading, keyboardLift, panelMaxHeight, sheetMotion } from '../popup.ts'
import { ResizablePanel, ResizablePanelGroup } from '../resizable.ts'
import { edgeSpeed, ROLL_MS } from '../autoscroll.ts'
import { api, afterAnswer, bits, clamp, cleanup, computed, effect, FILL, getOwner, host, look, NO_REF, part, runWithOwner, show, signal, untracked, type Accessor, type Node, type Props } from '../parts.ts'
import {
  addPanel, clone, groupOf, groupsOf, movePanel, nodeOf, normalize, PANEL_MIN, panelsOf, PLACES, removePanel, selectPanel, setSizes, SIDES, treeOf,
  type DockNode, type Edge, type Group, type Layout, type Placement, type Side, type Split, type Target,
} from './layout.ts'

/** 比它窄就用紧凑的样子。 */
const COMPACT = 600
const HANDLE = 1
const GROW = { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 0 }

interface Tab { panel: string; group: number; index: number; active: boolean; closable: boolean; zoomed: boolean }
interface Box { left: number; top: number; width: number; height: number }
interface Strip { group: number | null; bar: Node | null; scroll: Node | null; content: Node | null; tabs: Map<string, Node> }
interface Drop { group: number; side: Edge | null; index: number; box: Box; line: boolean }

const same = (a: any, b: any) => a === b || JSON.stringify(a) === JSON.stringify(b)

export function DockArea(props: Props): Node {
  const owner = getOwner()
  const own = signal<Layout>(untracked(() => normalize(props.defaultLayout)))
  let passed: Layout | undefined
  const layout = computed<Layout>(() => (props.layout ? (passed = normalize(props.layout, passed)) : own()), { equals: same })
  const groups = computed(() => groupsOf(layout()), { equals: same })
  const size = signal({ width: 0, height: 0 }, { equals: same })
  const compact = computed<boolean>(() => props.compact ?? (size().width || windowSize().width) < COMPACT)
  const zoomed = signal<number | null>(null)
  /** 紧凑时显示的那一组。 */
  const current = signal<number | null>(null)
  /** 紧凑时盖在上面的停靠区。 */
  const presented = signal<Side | null>(null)

  // 改动 ----
  let pending: Layout | null = null
  const latest = () => pending || untracked(layout)
  const edit = (change: (l: Layout) => boolean) => {
    const before = latest()
    const next = clone(before)
    if (!change(next) || same(next, before)) return false
    if (untracked(() => props.layout)) {
      pending = next
      afterAnswer(() => (pending = null))
    } else own.set(next)
    props.onLayoutChange?.({ layout: clone(next) })
    const left = new Set(PLACES.flatMap((at) => panelsOf(treeOf(next, at))))
    for (const at of PLACES) for (const panel of panelsOf(treeOf(before, at))) if (!left.has(panel)) props.onPanelRemove?.({ panel })
    return true
  }
  const flag = (panel: string, name: 'closable' | 'zoomable' | 'visible') => ((props.panels || []) as any[]).find((p) => p.id === panel)?.[name] ?? true
  const visible = (panel: string) => flag(panel, 'visible')
  const shownIn = (g: Group | null | undefined) => (!g ? null : visible(g.panels[g.active]) ? g.panels[g.active] : g.panels.find(visible) ?? null)
  const last = (g: Group) => g.alone && g.panels.filter(visible).length <= 1
  const closable = (panel: string) => {
    const g = groups().find((x) => x.panels.includes(panel))
    return !!g && !props.locked && flag(panel, 'closable') && !last(g)
  }
  const draggable = (panel: string) => {
    const g = groups().find((x) => x.panels.includes(panel))
    return !!g && !props.locked && zoomed() === null && (compact() || !(last(g) && g.placement === 'center'))
  }
  const has = (at: Placement) => at === 'center' || !!layout()[at]
  const empty = (at: Placement) => !panelsOf(treeOf(layout(), at)).some(visible)
  const isOpen = (at: Side) => has(at) && (compact() ? presented() === at : !!layout()[at].open)
  const setOpen = (at: Side, open: boolean) => {
    if (!untracked(() => has(at))) return
    if (!untracked(compact)) edit((l) => l[at].open !== open && ((open || l[at].collapsible) ? ((l[at].open = open), true) : false))
    else if (open) presented.set(at)
    else if (untracked(presented) === at) presented.set(null)
  }
  const select = (panel: string) => {
    current.set(groupOf(latest(), panel)?.id ?? null)
    edit((l) => selectPanel(l, panel))
  }
  const close = (panel: string) => void (untracked(() => closable(panel)) && edit((l) => removePanel(l, panel)))
  const zoom = (id: number | null) => {
    if (untracked(zoomed) === id) return
    zoomed.set(id)
    const g = id === null ? null : untracked(groups).find((x) => x.id === id)
    props.onZoomChange?.({ panel: g ? g.panels[g.active] : null })
  }

  // 报告 ----
  effect(() => {
    compact()
    untracked(() => presented.set(null))
  })
  effect(() => {
    const at = presented()
    if (at && (!has(at) || empty(at))) untracked(() => presented.set(null))
  })
  let opened: boolean[] | null = null
  effect(() => {
    const now = SIDES.map(isOpen)
    const before = opened || untracked(() => SIDES.map((s) => !!layout()[s]?.open))
    opened = now
    untracked(() => SIDES.forEach((placement, i) => before[i] !== now[i] && props.onDockOpenChange?.({ placement, open: now[i] })))
  })
  let told = new Map<string, boolean>()
  effect(() => {
    const now = new Map<string, boolean>()
    for (const g of groups()) g.panels.forEach((p, i) => now.set(p, i === g.active && (g.placement === 'center' || !!layout()[g.placement]?.open)))
    const [off, on]: string[][] = [[], []]
    for (const p of [...now.keys()].sort()) if (now.get(p) !== told.get(p) && (now.get(p) || told.has(p))) (now.get(p) ? on : off).push(p)
    told = now
    untracked(() => {
      for (const panel of off) props.onPanelActiveChange?.({ panel, active: false })
      for (const panel of on) props.onPanelActiveChange?.({ panel, active: true })
    })
  })
  effect(() => void (zoomed() !== null && !groups().some((g) => g.id === zoomed()) && untracked(() => zoom(null))))

  // 面板：每个只创建一次 ----
  const made = new Map<string, { node: Node; dispose(): void }>()
  const panelNode = (id: string): Node => {
    if (!made.has(id)) runWithOwner(owner, () => ownerRoot((dispose) => {
      const node = untracked(() => part({ __base: { ...GROW, display: 'flex', flexDirection: 'column' } }, () => props.renderPanel?.({ id })))
      made.set(id, { node, dispose })
    }))
    return made.get(id).node
  }
  effect(() => {
    const here = new Set(groups().flatMap((g) => g.panels))
    for (const [id, m] of made) if (!here.has(id)) {
      made.delete(id)
      m.dispose()
    }
  })
  cleanup(() => made.forEach((m) => m.dispose()))
  /** `here`：节点现在放在这里。放大的那一组另有一份标签组，还原时要放回来。 */
  const slot = (id: string, on: () => boolean, here: () => boolean) => part({ __base: { ...FILL, display: 'flex', flexDirection: 'column' }, __live: () => (on() ? {} : { display: 'none' }) }, () => (here() ? panelNode(id) : null))

  // 标签 ----
  const strips = new Set<Strip>()
  const drag = signal<{ panel: string; from: number | null; at: { x: number; y: number }; drop: Drop | null } | null>(null)
  // 拖动途中被锁定或放大：取消。
  effect(() => void ((props.locked || zoomed() !== null) && untracked(drag) && drag.set(null)))
  const dragging = computed(() => !!drag())
  // 拖动途中按 Escape（按着什么修饰键都算）：取消，松手什么也不变。
  effect(() => {
    if (!dragging()) return
    for (let held = 0; held < 16; held++) {
      const mods = ['ctrl+', 'alt+', 'shift+', 'cmd+'].filter((_, i) => held & (1 << i)).join('')
      keymap.bind(`${mods}escape`, () => drag.set(null), { overFocused: true })
    }
  })
  /** `from` 是量的时候标签栏滚到哪里。 */
  let zones: { strip: Strip; bar: Box | null; view: Box | null; from: number; content: Box | null; tabs: [string, Box][] }[] = []
  const tabOf = (panel: string): Tab | null => {
    const g = groups().find((x) => x.panels.includes(panel))
    return g ? { panel, group: g.id, index: Math.max(0, g.panels.filter(visible).indexOf(panel)), active: shownIn(g) === panel, closable: closable(panel), zoomed: zoomed() === g.id } : null
  }
  const startDrag = (panel: string, from: number | null, at: { x: number; y: number }) => {
    if (!untracked(() => draggable(panel))) return
    drag.set({ panel, from, at, drop: null })
    zones = []
    const list = [...strips].filter((s) => (s.group === null) === untracked(compact))
    void measureAll([node, ...list.flatMap((s) => [s.bar, s.scroll, s.content, ...s.tabs.values()].filter(Boolean))]).then(() => {
      if (node.rect) area.set({ left: node.rect.left, top: node.rect.top })
      zones = list.map((strip) => ({ strip, bar: strip.bar?.rect || null, view: strip.scroll?.rect || null, from: strip.scroll ? mainOffset(strip.scroll) : 0, content: strip.content?.rect || null, tabs: [...strip.tabs].filter(([, n]) => n.rect).map(([p, n]) => [p, n.rect] as [string, Box]) }))
      const d = untracked(drag)
      if (d) dragTo(d.at)
    })
  }
  const inside = (b: Box | null, x: number, y: number) => !!b && x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height
  const area = signal({ left: 0, top: 0 })
  /** 就是现在的位置：放下去什么也不变。 */
  const moved = (panel: string, to: Drop) => {
    const g = groupOf(latest(), panel)
    return g?.id === to.group && g.panels.indexOf(panel) === to.index ? null : to
  }
  const resolve = (panel: string, from: number | null, { x, y }: { x: number; y: number }): Drop | null => {
    for (const { strip, bar, view, from: seen, content, tabs } of zones) {
      if (inside(bar, x, y)) {
        const shift = strip.scroll ? seen - mainOffset(strip.scroll) : 0
        const others = tabs.filter(([p]) => p !== panel).map(([p, b]): [string, Box] => [p, { ...b, left: b.left + shift }]).sort((a, b) => a[1].left - b[1].left)
        const index = others.filter(([, b]) => b.left + b.width / 2 < x).length
        const [prev, next] = [others[index - 1], others[index]]
        const at = prev && next ? (prev[1].left + prev[1].width + next[1].left) / 2 : prev ? prev[1].left + prev[1].width : next ? next[1].left : bar.left
        const box = { left: clamp(at - 1, (view || bar).left, (view || bar).left + (view || bar).width - 2), top: bar.top, width: 2, height: bar.height }
        if (strip.group !== null) return moved(panel, { group: strip.group, side: null, index, box, line: true })
        // 紧凑时标签来自几组，放进旁边那个标签的组里。
        const beside = prev || next
        if (!beside) return null
        const g = untracked(groups).find((q) => q.panels.includes(beside[0]))
        return moved(panel, { group: g.id, side: null, index: g.panels.filter((p) => p !== panel).indexOf(beside[0]) + (prev ? 1 : 0), box, line: true })
      }
      if (strip.group === null || !inside(content, x, y)) continue
      const [w, h] = [content.width, content.height]
      const [fx, fy] = [(x - content.left) / w, (y - content.top) / h]
      const side: Edge | null = fx < 0.35 ? 'left' : fx > 0.65 ? 'right' : fy < 0.35 ? 'top' : fy > 0.65 ? 'bottom' : null
      const panels = untracked(groups).find((g) => g.id === strip.group)?.panels || []
      if (from === strip.group && (!side || panels.length === 1)) return null
      const wide = side === 'left' || side === 'right'
      const tall = side === 'top' || side === 'bottom'
      const box = { left: content.left + (side === 'right' ? w / 2 : 0), top: content.top + (side === 'bottom' ? h / 2 : 0), width: wide ? w / 2 : w, height: tall ? h / 2 : h }
      return { group: strip.group, side, index: panels.length, box, line: false }
    }
    return null
  }
  const dragTo = (at: { x: number; y: number }) => {
    const d = untracked(drag)
    if (!d) return
    drag.set({ ...d, at, drop: resolve(d.panel, d.from, at) })
    roll()
  }
  /** 拖到标签栏左右边上时，标签栏自己滚。 */
  let rolling: any = null
  const roll = () => {
    clearTimeout(rolling)
    rolling = null
    const d = untracked(drag)
    const zone = d && zones.find((z) => z.view && inside(z.bar, d.at.x, d.at.y))
    if (!zone) return
    const { view, strip: { scroll }, from, tabs } = zone
    const most = Math.max(0, Math.max(0, ...tabs.map(([, b]) => b.left + b.width)) + from - view.left - view.width)
    const now = mainOffset(scroll)
    const to = clamp(now + edgeSpeed(d.at.x - view.left, view.width) * 0.25 * (ROLL_MS / 16), 0, most)
    if (Math.abs(to - now) < 0.5) return
    scrollTo(scroll, to, 0, false)
    rolling = setTimeout(() => dragTo(untracked(drag)?.at ?? d.at), ROLL_MS)
  }
  cleanup(() => clearTimeout(rolling))
  const dropIt = () => {
    clearTimeout(rolling)
    rolling = null
    const d = untracked(drag)
    drag.set(null)
    // 拖出窗口才有 `onPanelDropOutside`，手机上没有窗口外面。
    if (!d?.drop) return
    const { group, side, index } = d.drop
    edit((l) => movePanel(l, d.panel, { group, side, index, activate: true }))
    current.set(groupOf(latest(), d.panel)?.id ?? null)
  }

  const strip = (group: number | null, panels: Accessor<string[]>, value: (panel: string) => Tab | null, shown: Accessor<string | null>) => {
    const mine: Strip = { group, bar: null, scroll: null, content: null, tabs: new Map() }
    strips.add(mine)
    cleanup(() => strips.delete(mine))
    const holder = computed(() => (shown() === null ? null : value(shown())))
    const slotOf = (name: string, grow: boolean) => () => {
      const render = props[name]
      const tab = render && holder()
      return tab ? (grow ? part({ __base: { flexGrow: 1, flexShrink: 0 } }, untracked(() => render(tab))) : untracked(() => render(tab))) : null
    }
    const tab = (read: Accessor<string>) => {
      const panel = untracked(read)
      const now = computed(() => value(panel), { equals: same })
      let node: Node
      let armed = false
      effect(() => void (now()?.active && size().width && afterAnswer(() => node.reveal({ horizontal: 'nearest', vertical: 'nearest' }))))
      return (node = part(
        {
          role: 'tab', ...look(props, 'tab'), accessibilityState: () => ({ selected: !!now()?.active }), __states: () => bits({ selected: !!now()?.active }), __base: { flexShrink: 0 },
          ref: (n: Node) => {
            mine.tabs.set(panel, n)
            cleanup(() => mine.tabs.get(panel) === n && mine.tabs.delete(panel))
          },
          onPress: () => select(panel),
          // 按住之后才拖得动，不挡住左右滚。
          onPressIn: () => void (armed = false),
          __hold: () => void (armed = untracked(() => draggable(panel))),
          onMoveShouldSetResponder: () => armed,
          onResponderGrant: (e: any) => startDrag(panel, group, { x: e.pageX, y: e.pageY }),
          onResponderMove: (e: any) => dragTo({ x: e.pageX, y: e.pageY }),
          onResponderRelease: dropIt,
          onResponderTerminate: () => drag.set(null),
          onResponderTerminationRequest: () => false,
        },
        () => {
          const v = now()
          return v ? untracked(() => (props.renderTab ? props.renderTab(v) : part({ tag: 'text' }, v.panel))) : null
        },
      ))
    }
    const bar = part(
      { role: 'tablist', ...look(props, 'tabBar'), __base: { display: 'flex', flexDirection: 'row', flexShrink: 0 }, ref: (n: Node) => void (mine.bar = n) },
      slotOf('renderTabBarPrefix', false),
      part({ tag: 'scroll', horizontal: true, scrollbar: false, __base: { flexShrink: 1, minWidth: 0 }, ref: (n: Node) => void (mine.scroll = n) }, part({ __base: { display: 'flex', flexDirection: 'row' } }, each(panels, tab, (p: string) => p))),
      slotOf('renderToolbar', true),
    )
    return { bar, mine }
  }
  const body = (mine: Strip, panels: Accessor<string[]>, shown: Accessor<string | null>, here: () => boolean, ...more: any[]) =>
    part(
      { role: 'tabpanel', ...look(props, 'content'), __base: { ...GROW, position: 'relative', overflow: 'hidden' }, ref: (n: Node) => void (mine.content = n) },
      each(panels, (p: Accessor<string>) => {
        const id = untracked(p)
        return slot(id, () => shown() === id, here)
      }, (p: string) => p),
      ...more,
    )
  const frame = (...children: any[]) => part({ ...look(props, 'group'), __base: { ...GROW, display: 'flex', flexDirection: 'column' } }, ...children)

  const tabGroup = (id: number, large = false) => {
    const group = computed(() => groups().find((g) => g.id === id) || null, { equals: same })
    const panels = computed(() => group()?.panels || [], { equals: same })
    const shown = computed(() => shownIn(group()))
    const { bar, mine } = strip(id, computed(() => panels().filter(visible), { equals: same }), tabOf, shown)
    return frame(bar, body(mine, panels, shown, computed(() => large || zoomed() !== id)))
  }

  // 分栏 ----
  const view = (id: number): any => {
    const kind = computed(() => nodeOf(layout(), id)?.type)
    return () => {
      const k = kind()
      return k ? untracked(() => (k === 'split' ? splitView(id) : tabGroup(id))) : null
    }
  }
  const splitView = (id: number) => {
    const split = computed(() => nodeOf(layout(), id) as Split | null, { equals: same })
    const slots = computed(() => {
      const s = split()
      if (s?.type !== 'split') return []
      const list = s.children.map((child: DockNode, i) => ({ id: child.id, size: s.sizes[i] ?? null, visible: panelsOf(child).some(visible), grows: false }))
      const end = [...list].reverse().find((x) => x.visible)
      if (end) end.grows = true
      return list
    }, { equals: same })
    return ResizablePanelGroup({
      style: { flex: 1, minWidth: 0, minHeight: 0 },
      get axis() { return split()?.axis },
      get handleClass() { return props.handleClass },
      get handleStyle() { return props.handleStyle },
      get handleThumbClass() { return props.handleThumbClass },
      get handleThumbStyle() { return props.handleThumbStyle },
      get handleAccessibilityLabel() { return props.handleAccessibilityLabel },
      ...(props.renderHandle ? { renderHandle: props.renderHandle } : {}),
      onResize: ({ sizes }: { sizes: number[] }) => {
        const rest = [...sizes]
        const next = untracked(slots).map((s) => (s.visible ? rest.shift() ?? s.size : s.size))
        edit((l) => setSizes(l, id, next))
      },
      // 用到时才建：要在这一组里面建，才找得到它。
      get children() { return each(slots, (s: Accessor<any>) =>
        ResizablePanel({
          get size() { return s().grows ? null : s().size },
          minSize: PANEL_MIN,
          get visible() { return s().visible },
          children: view(untracked(s).id),
        }), (s: any) => s.id) },
    })
  }
  const region = (at: Placement) => {
    const root = computed(() => treeOf(layout(), at)?.id)
    const none = computed(() => !panelsOf(treeOf(layout(), at)).length)
    return part({ __base: { ...GROW, display: 'flex', flexDirection: 'column' } }, () => {
      if (none()) return at === 'center' && props.renderEmpty ? untracked(() => part({ __base: { ...GROW, display: 'flex', flexDirection: 'column' } }, props.renderEmpty('center'))) : null
      const id = root()
      return id === undefined ? null : untracked(() => view(id))
    })
  }
  const infoOf = (placement: Side) => {
    const r = layout()[placement]
    return r && { placement, open: isOpen(placement), size: r.size, collapsible: r.collapsible }
  }
  const header = (at: Side) => {
    const info = computed(() => infoOf(at), { equals: same })
    return () => {
      const i = info()
      return i && props.renderDock ? untracked(() => props.renderDock(i)) : null
    }
  }

  // 宽的时候 ----
  const pulling = signal<{ at: Side; size: number } | null>(null)
  const dockFrame = (at: Side) =>
    show(() => has(at), () => {
      const across = at !== 'bottom'
      const room = () => (across ? size().width - SIDES.filter((s) => s !== at && s !== 'bottom' && has(s) && layout()[s].open && !empty(s)).reduce((n, s) => n + layout()[s].size, 0) - PANEL_MIN : size().height - PANEL_MIN)
      const fit = (n: number) => clamp(n, PANEL_MIN, Math.max(PANEL_MIN, room()))
      const length = () => {
        const p = pulling()
        return p?.at === at ? (p.size < PANEL_MIN && layout()[at].collapsible ? Math.max(0, p.size) : fit(p.size)) : fit(layout()[at].size)
      }
      const sign = at === 'left' ? 1 : -1
      let from = 0
      const handle = part(
        {
          role: 'splitter', accessibilityLabel: () => props.handleAccessibilityLabel, hitSlop: 8,
          __base: { position: 'absolute', zIndex: 1, ...(across ? { flexDirection: 'row', top: 0, bottom: 0, [at === 'left' ? 'right' : 'left']: 0 } : { left: 0, right: 0, top: 0 }) },
          ...grab({
            enabled: () => !props.locked,
            rail: () => null,
            start: () => {
              from = untracked(length)
              pulling.set({ at, size: from })
            },
            move: (d) => pulling.set({ at, size: from + (across ? d.x : d.y) * sign }),
            end: () => {
              const p = untracked(pulling)
              if (!p) return
              pulling.set(null)
              // 没有挪动：停靠区留着自己的大小，显示的可能是挤小了的。
              if (p.size === from) return
              if (latest()[at].collapsible && p.size < PANEL_MIN / 2) setOpen(at, false)
              else edit((l) => ((l[at].size = Math.round(untracked(() => fit(p.size)))), true))
            },
            cancel: () => pulling.set(null),
          }),
        },
        part({ ...look(props, 'handle'), __base: across ? { width: HANDLE, height: '100%' } : { height: HANDLE, width: '100%' } }),
      )
      return part(
        { ...look(props, 'dock'), __base: () => ({ position: 'relative', display: 'flex', flexDirection: 'column', flexShrink: 1, minWidth: 0, minHeight: 0, overflow: 'hidden', [across ? 'width' : 'height']: length() }), __live: () => (isOpen(at) && !empty(at) ? {} : { display: 'none' }) },
        header(at), region(at), handle,
      )
    })
  const full = () => [
    part({ __base: { ...GROW, display: 'flex', flexDirection: 'row' }, __live: () => (zoomed() === null ? {} : { display: 'none' }) },
      dockFrame('left'),
      part({ __base: { ...GROW, display: 'flex', flexDirection: 'column' } }, region('center'), dockFrame('bottom')),
      dockFrame('right')),
    () => {
      const id = zoomed()
      return id === null ? null : untracked(() => tabGroup(id, true))
    },
  ]

  // 窄的时候 ----
  const drawer = (at: Side) =>
    show(() => has(at), () => {
      const open = () => presented() === at
      const motion = sheetMotion(open, () => at)
      const close = () => setOpen(at, false)
      const bottom = at === 'bottom'
      effect(() => void (open() && keymap.bind('escape', close)))
      // 面板的节点留着，只是不显示。
      return part(
        { __base: { ...FILL, overflow: 'hidden', zIndex: 2 }, __live: () => (motion.shown() ? {} : { display: 'none' }), pointerEvents: () => (open() ? 'auto' : 'none') },
        part({ ...look(props, 'backdrop'), __base: FILL, __fade: fading(motion.fade), onPress: close, focusable: false, accessibilityElementsHidden: true }),
        part(
          {
            role: 'dialog', ...look(props, bottom ? 'sheet' : 'drawer'),
            __base: () => ({
              position: 'absolute', display: 'flex', flexDirection: 'column',
              ...(bottom ? { left: 0, right: 0, bottom: 0, height: layout()[at]?.size, maxHeight: Math.min(size().height || Infinity, keyboardLift() > 0 ? panelMaxHeight() : Infinity) } : { top: 0, bottom: 0, [at]: 0, width: layout()[at]?.size, maxWidth: '100%' }),
            }),
            __live: { translate: [motion.x, motion.y] },
            onLayout: ({ bounds }: any) => motion.laidOut(bounds.size),
          },
          header(at), region(at),
        ),
      )
    })
  const narrow = () => {
    const centers = computed(() => groups().filter((g) => g.placement === 'center'), { equals: same })
    const group = computed(() => centers().find((g) => g.id === current()) || centers()[0] || null, { equals: same })
    const shown = computed(() => shownIn(group()))
    const panels = computed(() => centers().flatMap((g) => g.panels), { equals: same })
    const tabs = computed(() => panels().filter(visible), { equals: same })
    const value = (p: string) => {
      const t = tabOf(p)
      return t && { ...t, index: tabs().indexOf(p), active: shown() === p }
    }
    const { bar, mine } = strip(null, tabs, value, shown)
    return [
      frame(bar, body(mine, panels, shown, () => true, () => (!panels().length && props.renderEmpty ? untracked(() => part({ __base: { ...FILL, display: 'flex', flexDirection: 'column' } }, props.renderEmpty('center'))) : null))),
      ...SIDES.map(drawer),
    ]
  }

  // 拖动时的指示 ----
  const indicator = () => {
    const d = drag()
    const drop = d?.drop
    if (!drop) return null
    const at = untracked(area)
    const place = { position: 'absolute', left: drop.box.left - at.left, top: drop.box.top - at.top, width: drop.box.width, height: drop.box.height, zIndex: 3 }
    return untracked(() => (drop.line ? part({ __base: { ...place, borderRadius: 1, backgroundColor: 'var(--ring)' } as any, pointerEvents: 'none' }) : part({ ...look(props, 'dropIndicator'), __base: place as any, pointerEvents: 'none' }, () => props.renderDropIndicator?.({ group: drop.group, side: drop.side, index: drop.index }))))
  }
  const preview = () => {
    const panel = computed(() => drag()?.panel ?? null)
    return () => {
      const id = panel()
      if (!id || !props.renderDragPreview) return null
      return untracked(() => {
        const tab = tabOf(id)
        return tab && part({ __base: () => ({ position: 'absolute', left: (drag()?.at.x ?? 0) - area().left + 8, top: (drag()?.at.y ?? 0) - area().top + 8, zIndex: 4 }), pointerEvents: 'none' }, props.renderDragPreview(tab))
      })
    }
  }

  const node = host(
    props,
    {
      skip: NO_REF,
      __base: { position: 'relative', display: 'flex', flexDirection: 'row', minWidth: 0, minHeight: 0, overflow: 'hidden' },
      onLayout: ({ bounds }: any) => size.set(bounds.size),
    },
    () => (compact() ? untracked(narrow) : untracked(full)),
    indicator, preview(),
  )
  const need = (method: string, ok: boolean, what: string) => {
    if (!ok) warnOnce(`DockArea.${method}`, `DockArea.${method}：布局里没有 ${what}`)
    return ok
  }
  const knows = (method: string, panel: string) => need(method, !!groupOf(latest(), panel), `面板 ${panel}`)
  api(props, node, {
    layout: async () => clone(latest()),
    addPanel: (panel: string, placement?: Placement | null, length?: number | null) => void edit((l) => addPanel(l, panel, placement || 'center', length)),
    removePanel: (panel: string) => void (knows('removePanel', panel) && edit((l) => removePanel(l, panel))),
    closePanel: (panel: string) => void (knows('closePanel', panel) && close(panel)),
    movePanel: (panel: string, target: Target) => void (knows('movePanel', panel) && need('movePanel', !!nodeOf(latest(), target.group), `组 ${target.group}`) && edit((l) => movePanel(l, panel, target))),
    splitAt: (group: number, panel: string, side: Edge) => void (need('splitAt', !!nodeOf(latest(), group), `组 ${group}`) && edit((l) => movePanel(l, panel, { group, side }))),
    selectPanel: (panel: string) => void (knows('selectPanel', panel) && select(panel)),
    selectTab: (group: number, index: number) => {
      const panel = groupsOf(latest()).find((g) => g.id === group)?.panels[index]
      if (need('selectTab', !!panel, `组 ${group} 的第 ${index} 个标签`)) select(panel)
    },
    toggleDock: (at: Side) => setOpen(at, !untracked(() => isOpen(at))),
    setDockOpen: setOpen,
    setDockSize: (at: Side, length: number) => void (need('setDockSize', !!latest()[at], `停靠区 ${at}`) && edit((l) => ((l[at].size = Math.max(PANEL_MIN, length)), true))),
    toggleZoom: (group?: number | null) => {
      if (group == null || untracked(zoomed) === group) return zoom(null)
      const g = groupsOf(latest()).find((x) => x.id === group)
      if (need('toggleZoom', !!g, `组 ${group}`) && untracked(() => flag(g.panels[g.active], 'zoomable'))) zoom(group)
    },
    zoomedGroup: async () => untracked(zoomed),
    groupOf: async (panel: string) => groupOf(latest(), panel)?.id ?? null,
  })
  return node
}
