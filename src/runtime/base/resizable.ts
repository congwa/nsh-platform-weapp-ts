// 能拖着改大小的分栏、多列视图、标题栏。

import { horizontalSizeClass } from '../api/device.ts'
import { safeArea } from '../core/env.ts'
import { keyboard } from '../core/focus.ts'
import { each } from '../core/rt.ts'
import { onKeys } from './keys.ts'
import { bits, cleanup, clamp, computed, context, drawn, effect, host, look, kept, part, show, signal, untracked, type Props, type Sheet } from './parts.ts'

type Axis = 'horizontal' | 'vertical'
const MIN = 100
/** 分隔线的宽度，和它两边能按到的范围。 */
const LINE = 1
const REACH = 4
const SLOP = 10
/** 方向键一次挪多远。 */
const STEP = 10

interface PanelProps { size: number | null; min: number; max: number; fixed: boolean; visible: boolean }
interface Panel { id: number; props: PanelProps; start: number; length: number; dragged: number | null; report(size: number): void }
interface Drag { index: number; from: number; before: number[]; held: (number | null)[]; flexible: Panel | null; mins: number[] }

/** 分隔条 `index` 前面那一块变成 `size` 以后，每一块多大：挤到最小的往后推，满了的给下一块。 */
export function sizesAt(sizes: number[], panels: { min: number; max: number; fixed: boolean }[], index: number, size: number): number[] {
  const out = [...sizes]
  if (index >= sizes.length - 1 || size === sizes[index]) return out
  const whole = sizes.reduce((a, b) => a + b, 0)
  const own = panels[index]
  const takes = (j: number) => !panels[j].fixed || j === index + 1
  if (size > sizes[index]) {
    out[index] = clamp(size, own.min, own.max)
    let need = out[index] - sizes[index]
    for (let j = index + 1; j < out.length && need > 0; j++) {
      if (!takes(j)) continue
      const given = Math.min(need, Math.max(0, out[j] - panels[j].min))
      out[j] -= given
      need -= given
    }
  } else {
    let room = 0
    for (let j = index + 1; j < out.length; j++) if (takes(j)) room += Math.max(0, panels[j].max - sizes[j])
    const wanted = Math.max(size, sizes[index] - room)
    out[index] = clamp(wanted, own.min, own.max)
    let need = out[index] - wanted
    for (let j = index - 1; j >= 0 && need > 0; j--) {
      if (panels[j].fixed) continue
      const given = Math.min(need, Math.max(0, out[j] - panels[j].min))
      out[j] -= given
      need -= given
    }
    let gained = sizes[index] - wanted - need
    for (let j = index + 1; j < out.length && gained > 0; j++) {
      if (!takes(j)) continue
      const given = Math.min(gained, Math.max(0, panels[j].max - out[j]))
      out[j] += given
      gained -= given
    }
  }
  const over = out.reduce((a, b) => a + b, 0) - whole
  if (over > 0) out[index] = Math.max(own.min, out[index] - over)
  return out
}

class Group {
  axis: () => Axis
  report: (sizes: number[]) => void
  tick = signal(0)
  panels: Panel[] = []
  expected: number[] | null = null
  room = 0
  drag: Drag | null = null
  next = 0
  constructor(axis: () => Axis, report: (sizes: number[]) => void) {
    this.axis = axis
    this.report = report
  }
  changed() {
    untracked(() => this.tick.set(this.tick() + 1))
  }
  /** 显示着的，按位置排。 */
  get shown() {
    return this.panels.filter((p) => p.props.visible).sort((a, b) => (a.length && b.length ? a.start - b.start : 0) || a.id - b.id)
  }
  wanted = (p: Panel) => p.dragged ?? p.props.size
  /** 最小的加起来放不下时按比例缩。 */
  minOf(p: Panel) {
    const shown = this.shown
    const total = shown.reduce((sum, q) => sum + q.props.min, 0)
    const room = this.room - LINE * (shown.length - 1)
    return this.room > 0 && total > room && total > 0 ? p.props.min * (Math.max(0, room) / total) : p.props.min
  }
  sheet(p: Panel): Sheet {
    this.tick()
    const horizontal = this.axis() === 'horizontal'
    if (!p.props.visible) return { display: 'none' }
    const wanted = this.wanted(p)
    const min = this.minOf(p)
    const [low, high] = horizontal ? ['minWidth', 'maxWidth'] : ['minHeight', 'maxHeight']
    const limits: Sheet = { [low]: min, ...(p.props.max < Infinity ? { [high]: p.props.max } : {}) }
    if (wanted === null) return { flexGrow: 1, flexShrink: 1, flexBasis: 0, ...limits }
    const basis = clamp(wanted, min, p.props.max)
    if (p.props.fixed) return { flexGrow: 0, flexShrink: 0, flexBasis: basis, ...limits }
    return { flexGrow: this.shown.every((q) => this.wanted(q) !== null) ? basis : 0, flexShrink: 1, flexBasis: basis, ...limits }
  }
  sizes(): number[] | null {
    if (this.expected) return [...this.expected]
    const shown = this.shown
    return shown.length && shown.every((p) => p.length > 0) ? shown.map((p) => p.length) : null
  }
  /** 每条分隔线的位置。 */
  lines(): { index: number; at: number }[] {
    this.tick()
    const shown = this.shown
    const sizes = this.sizes()
    if (!sizes || shown.length < 2 || sizes.length !== shown.length || shown.some((p) => !p.length)) return []
    let at = shown[0].start
    return shown.slice(1).map((p, index) => {
      const gap = p.start - shown[index].start - shown[index].length
      at += sizes[index]
      const middle = at + gap / 2
      at += gap
      return { index, at: middle }
    })
  }
  place(p: Panel, start: number, length: number) {
    p.start = start
    p.length = length
    if (!this.drag) this.expected = null
    this.changed()
  }
  resized(room: number) {
    const was = this.room
    this.room = room
    if (was && was !== room) {
      this.end()
      this.expected = null
    }
    this.changed()
  }
  start(index: number) {
    const before = this.sizes()
    const shown = this.shown
    if (!before || index >= shown.length - 1) return
    const free = shown.filter((p) => this.wanted(p) === null)
    this.drag = { index, from: before[index], before, held: shown.map((p) => p.dragged), flexible: free.length === 1 ? free[0] : null, mins: shown.map((p) => this.minOf(p)) }
  }
  move(by: number) {
    const { drag } = this
    if (!drag) return
    const shown = this.shown
    this.expected = sizesAt(drag.before, shown.map((p, i) => ({ min: drag.mins[i], max: p.props.max, fixed: p.props.fixed && this.wanted(p) !== null })), drag.index, drag.from + by)
    shown.forEach((p, i) => {
      if (p !== drag.flexible) p.dragged = this.expected[i] === drag.before[i] ? drag.held[i] : this.expected[i]
    })
    this.changed()
  }
  end() {
    const { drag } = this
    if (!drag) return
    this.drag = null
    this.tell(drag.before, this.expected || drag.before)
  }
  tell(before: number[], now: number[]) {
    const changed = this.shown.map((p, i) => [p, i] as const).filter(([, i]) => Math.abs(now[i] - before[i]) > 0.01)
    if (!changed.length) return
    for (const [p, i] of changed) p.report(now[i])
    this.report(now)
  }
  reset(index: number) {
    const pair = this.shown.slice(index, index + 2)
    if (pair.length < 2 || pair.every((p) => p.dragged === null)) return
    const before = this.sizes()
    for (const p of pair) p.dragged = null
    this.expected = null
    this.changed()
    if (before) setTimeout(() => {
      const now = this.sizes()
      if (now && !this.drag && now.length === before.length) this.tell(before, now)
    }, 120)
  }
}
const GroupContext = context<Group | null>(null)

export function ResizablePanelGroup(props: Props) {
  const axis = () => (props.axis === 'vertical' ? 'vertical' : 'horizontal') as Axis
  const group = new Group(axis, (sizes) => props.onResize?.({ sizes }))
  const along = (size: any) => (untracked(axis) === 'horizontal' ? size.width : size.height)
  const handle = (line: () => { index: number; at: number }) => {
    const state = signal<'idle' | 'pressed' | 'dragging'>('idle')
    const index = () => untracked(line).index
    let from = 0
    const at = (e: any) => (untracked(axis) === 'horizontal' ? e.pageX : e.pageY)
    const finish = () => {
      if (untracked(state) === 'idle') return
      state.set('idle')
      group.end()
    }
    /** 系统收走了手指：回到开始时的大小，不通知。 */
    const cancel = () => {
      if (untracked(state) === 'dragging') group.move(0)
      finish()
    }
    effect(() => void (props.disabled && untracked(finish)))
    const styled = () => props.handleThumbClass != null || props.handleThumbStyle != null
    const step = (by: number) => () => {
      if (state() !== 'idle') return
      group.start(index())
      group.move(by)
      group.end()
    }
    const node = part(
      {
        // 官方只在 Windows 和 Linux 上让它得到焦点，macOS 上不停。
        focusable: () => keyboard.clicks && !props.disabled,
        role: 'splitter', accessibilityLabel: () => props.handleAccessibilityLabel, hitSlop: () => (axis() === 'horizontal' ? { left: SLOP, right: SLOP } : { top: SLOP, bottom: SLOP }),
        __states: () => bits({ pressed: state() !== 'idle' }),
        __base: () => (axis() === 'horizontal'
          ? { position: 'absolute', top: 0, bottom: 0, left: line().at - REACH - LINE / 2, width: LINE + 2 * REACH, flexDirection: 'row', justifyContent: 'center' }
          : { position: 'absolute', left: 0, right: 0, top: line().at - REACH - LINE / 2, height: LINE + 2 * REACH, flexDirection: 'column', justifyContent: 'center' }),
        onStartShouldSetResponder: () => !untracked(() => props.disabled),
        onResponderGrant(e: any) {
          from = at(e)
          state.set('pressed')
          group.start(index())
          return true
        },
        onResponderMove(e: any) {
          const by = at(e) - from
          if (by && untracked(state) === 'pressed') state.set('dragging')
          if (untracked(state) === 'dragging') group.move(by)
        },
        onResponderTerminationRequest: () => false,
        onResponderRelease: finish,
        onResponderTerminate: cancel,
        onPress: (e: any) => void (e?.clickCount === 2 && !untracked(() => props.disabled) && group.reset(index())),
      },
      part(
        { ...look(props, 'handle'), __base: () => ({ [axis() === 'horizontal' ? 'width' : 'height']: LINE }) },
        drawn(() => props.renderHandle, () => ({ index: line().index, axis: axis(), state: state() }), () => null),
        show(styled, () =>
          part(
            { pointerEvents: 'none', __base: () => ({ position: 'absolute', width: 0, height: 0, ...(axis() === 'horizontal' ? { left: LINE / 2, top: '50%' } : { top: LINE / 2, left: '50%' }) }) },
            part({ __base: { position: 'absolute', left: 0, top: 0, translate: ['-50%', '-50%'] } }, part(look(props, 'handleThumb'))),
          ),
        ),
      ),
    )
    onKeys(node, () => (untracked(axis) === 'horizontal' ? { left: step(-STEP), right: step(STEP) } : { up: step(-STEP), down: step(STEP) }), { fixed: true })
    return node
  }
  return host(
    props,
    {
      skip: { disabled: 1 },
      __base: () => ({ width: '100%', height: '100%', ...(axis() === 'horizontal' ? { flexDirection: 'row', columnGap: LINE } : { flexDirection: 'column', rowGap: LINE }) }),
      onLayout: ({ bounds }: any) => group.resized(along(bounds.size)),
    },
    GroupContext.Provider({ value: group, get children() { return props.children } }),
    each(() => group.lines(), handle, (l) => l.index),
  )
}

export function ResizablePanel(props: Props) {
  const group = GroupContext()
  const visible = () => props.visible ?? true
  if (!group) return host(props, { __live: () => (visible() ? {} : { display: 'none' }) }, () => props.children)
  const read = (): PanelProps => {
    const max = typeof props.maxSize === 'number' && isFinite(props.maxSize) ? Math.max(0, props.maxSize) : Infinity
    return { size: typeof props.size === 'number' ? props.size : null, min: Math.min(Math.max(0, props.minSize ?? MIN), max), max, fixed: !!props.fixed, visible: visible() }
  }
  const panel: Panel = { id: group.next++, props: untracked(read), start: 0, length: 0, dragged: null, report: (size) => props.onResize?.({ size }) }
  group.panels.push(panel)
  effect(() => {
    const next = read()
    const old = panel.props
    if (old.size !== next.size) panel.dragged = null
    if (old.visible !== next.visible) Object.assign(group, { drag: null, expected: null })
    panel.props = next
    group.changed()
  })
  cleanup(() => {
    group.panels = group.panels.filter((p) => p !== panel)
    Object.assign(group, { drag: null, expected: null })
    group.changed()
  })
  // 里面的分栏是另一组。
  return host(
    props,
    {
      __live: () => group.sheet(panel),
      onLayout: ({ bounds }: any) => {
        const horizontal = untracked(group.axis) === 'horizontal'
        group.place(panel, horizontal ? bounds.origin.x : bounds.origin.y, horizontal ? bounds.size.width : bounds.size.height)
      },
    },
    GroupContext.Provider({ value: null, get children() { return props.children } }),
  )
}

// 多列视图 ------------------------------------------------------------------

const widthOf = (given: any, ideal: number) => {
  const ok = (v: any) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : undefined)
  const raw = typeof given === 'number' ? { ideal: given } : given || {}
  const max = ok(raw.max) ?? Infinity
  const min = ok(raw.min)
  const size = clamp(ok(raw.ideal) ?? ideal, min ?? 0, max)
  return { size, min: Math.min(min ?? Math.min(MIN, size), max), max }
}

/** 窗口窄的时候只显示一列，宽的时候并排。 */
export function SplitView(props: Props) {
  const compact = () => horizontalSizeClass() === 'compact'
  const content = kept(() => props.content)
  const triple = computed(() => content() != null)
  const visibility = () => props.columnVisibility ?? 'automatic'
  const at = () => (visibility() === 'detailOnly' ? 2 : visibility() === 'doubleColumn' && triple() ? 1 : 0)
  const beside = (column: number) => (column === 0 ? (visibility() === 'doubleColumn' ? !triple() : visibility() !== 'detailOnly') : column === 1 ? visibility() !== 'detailOnly' : true)
  const column = (index: number, slot: () => any, width?: () => { size: number; min: number; max: number }) =>
    ResizablePanel({
      get visible() { return compact() ? at() === index : beside(index) },
      get size() { return compact() || !width ? null : width().size },
      get minSize() { return compact() ? 0 : width ? width().min : MIN },
      get maxSize() { return compact() || !width || width().max === Infinity ? null : width().max },
      get children() { return part({ __base: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gridTemplateRows: 'minmax(0,1fr)', position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } }, slot) },
    })
  return host(
    props,
    { __base: { position: 'relative', overflow: 'hidden', minWidth: 0, minHeight: 0 } },
    ResizablePanelGroup({
      get disabled() { return compact() },
      get children() {
        return [
          column(0, kept(() => props.sidebar), () => widthOf(props.sidebarWidth, 200)),
          show(triple, () => column(1, content, () => widthOf(props.contentWidth, 320))),
          column(2, kept(() => props.detail)),
        ]
      },
    }),
  )
}

/** 微信的窗口没有标题栏按钮：高度是安全区的上边。 */
export const TitleBar = (props: Props) =>
  host(props, { __base: () => ({ flexDirection: 'row', alignItems: 'center', flexShrink: 0, minHeight: safeArea().top }) }, () => props.children)
