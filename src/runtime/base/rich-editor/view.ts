// `RichEditor`：富文本的画面。
//
// 块由微信排版，编辑中的文字在哪里换行由 `flow.ts` 定，光标和选区照着它画。
// 打字交给一个看不见的输入框（`sink`），和代码编辑器一样。

import { AllSelection, NodeSelection, Selection, TextSelection, type EditorState } from 'prosemirror-state'
import { Slice, type Node as Doc, type ResolvedPos } from 'prosemirror-model'
import { fontScale, locale, reduceMotion, token } from '../../core/env.ts'
import { each } from '../../core/rt.ts'
import { chainOf, env, warnOnce, whenPainted } from '../../core/tree.ts'
import { scrollTo } from '../../input/scroll.ts'
import { Clipboard, ImageApi } from '../../services/device.ts'
import { measureAll } from '../../services/measure.ts'
import { fenceLanguage, highlight, loadLanguage, tokenStyle } from '../code/index.ts'
import { Checkbox } from '../controls.ts'
import { clusters } from '../editor/model.ts'
import { grab } from '../grab.ts'
import { floating } from '../popup.ts'
import { afterAnswer, api, bits, cleanup, computed, effect, host, NO_REF, kept, part, show, signal, untracked, type Accessor, type Node, type Props } from '../parts.ts'
import { sink, type Keys } from '../sink.ts'
import { Blocks, DOC, type Block } from './blocks.ts'
import { createRichEditor } from './api.ts'
import type { Decoration } from './decor.ts'
import { draggedRange, dropped, dropTarget } from './drop.ts'
import { Flow } from './flow.ts'
import { baseKeys } from './keys.ts'
import { RichDecorationViewProps, RichNodeViewProps } from './node-view.ts'
import { colorAlpha } from './paint.ts'
import { cssStyle, faceOf, firstLine, hiddenIn, markLook, nodeLook, piecesOf, runsOf, samePieces, sheetFor, within, type Colored, type Font, type Looks, type Piece } from './pieces.ts'
import { coreOf, nodeOf, type Box, type Geometry, type Point, type RichEditorSession } from './session.ts'
import { roleOf } from './starter.ts'
import { cellSheet, grips, gridOf, isCellSelection, selectedCells } from './table-view.ts'
import { cellAround } from './tables.ts'
import { fragmentToHtml } from './html.ts'
import { fragmentToText } from './text.ts'

const WORD = /^[\p{L}\p{N}_]/u
/** 顶层的块超过这么多时，只建看得见的一段。 */
const WINDOWED = 300
const STEP = 16
const AHEAD = 1.5
const CARET = 1.5
const KNOB = 16
const EDGE = 48
const CLOSED = '\u25b8'
const OPEN = '\u25be'
const FONTS = ['fontSize', 'fontWeight', 'fontFamily', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform']

const same = (a: any, b: any) => a === b || JSON.stringify(a) === JSON.stringify(b)
const holds = (b: Box, p: Point) => p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height
const union = (list: Box[]): Box | null => {
  if (!list.length) return null
  const [x, y] = [Math.min(...list.map((b) => b.x)), Math.min(...list.map((b) => b.y))]
  return { x, y, width: Math.max(...list.map((b) => b.x + b.width)) - x, height: Math.max(...list.map((b) => b.y + b.height)) - y }
}
/** 同一段里编号重复的，后面的加上序号。 */
const viewKey = (seen: Map<string, number>, id: string) => {
  const n = seen.get(id) || 0
  seen.set(id, n + 1)
  return n ? `${id}#${n}` : id
}
type Hit = { pos: number; up: boolean; node: boolean }

export function RichEditor(props: Props) {
  let own: RichEditorSession | null = null
  const given = computed(() => {
    if (props.editor) return props.editor as RichEditorSession
    return untracked(() => (own ||= createRichEditor({ schema: props.schema, content: props.content, plugins: props.plugins?.map((plugin: any) => (typeof plugin === 'string' ? { plugin } : plugin)) })))
  })
  return computed(() => {
    const session = given()
    return untracked(() => view(props, session))
  })
}

function view(props: Props, session: RichEditorSession): Node {
  const core = coreOf(session)
  const { schema } = core
  const once = <T>(read: () => T) => untracked(read)
  const [layer, bubble] = [kept(() => props.contentLayer), kept(() => props.bubbleMenu)]
  const looks = (...names: (string | false | null | undefined)[]) => ({
    class: () => names.map((n) => n && props.classes?.[n]).filter(Boolean).join(' '),
    style: () => names.map((n) => n && props.styles?.[n]).filter(Boolean),
  })
  const look = (): Looks => ({ classes: props.classes, styles: props.styles })
  const tint = () => token('selection') ?? colorAlpha(token('primary'), 0.22)
  const editable = () => (props.editable ?? true) && (core.shown(), core.editable) && core.state.plugins.every((p) => (p.props.editable as any)?.call(p, core.state) !== false)

  /** 隐藏输入框里的字对不上光标前的文字时，清空它。 */
  const keys = sink()

  // 状态 ----------------------------------------------------------------------
  const tree = new Blocks(core.state.doc)
  const docRev = signal(0)
  const selRev = signal(0)
  const decoRev = signal(0)
  const layRev = signal(0)
  const focused = signal(false)
  const bump = (s: typeof docRev) => s.update((n) => n + 1)
  let state: EditorState = core.state
  let decorations: Decoration[] = []
  let sets: any[] = []
  let scrolls = (state as any).scrollToSelection
  /** 光标在折行处，停在上一行的末尾。 */
  let up = false
  const decorate = () => {
    const now = core.state.plugins.map((p) => (p.props.decorations as any)?.call(p, core.state)).filter(Boolean)
    if (now.length === sets.length && now.every((s, i) => s === sets[i])) return
    if (now.some((s) => s.list.length) || decorations.length) {
      decorations = now.flatMap((s) => s.list)
      bump(decoRev)
    }
    sets = now
  }
  decorate()
  const sameSelection = (a: Selection, b: Selection) => a.eq(b)
  function sync() {
    const old = state
    state = core.state
    const doc = old.doc !== state.doc
    const moved = doc || !sameSelection(old.selection, state.selection)
    if (doc) {
      tree.sync(state.doc)
      bump(docRev)
    }
    decorate()
    if (moved) {
      keys.settle(written)
      up = false
      menu.set(false)
      bump(selRev)
    }
    if ((state as any).scrollToSelection !== scrolls) {
      scrolls = (state as any).scrollToSelection
      follow()
    }
    if (doc) {
      survey()
      props.onChange?.({ change: { revision: core.revision } })
    }
    if (moved) {
      const { anchor, head, from, to, empty } = state.selection
      props.onSelectionChange?.({ selection: { kind: state.selection.toJSON().type, anchor, head, from, to, empty } })
      showHidden()
    }
  }
  effect(() => {
    core.shown()
    untracked(sync)
  })
  const act = (tr: any, by = 'user') => core.dispatch(tr.setMeta('origin', by))
  const choose = (selection: Selection) => {
    if (sameSelection(selection, core.state.selection)) return
    act(core.state.tr.setSelection(selection).setMeta('pointer', true))
  }

  // 量 ------------------------------------------------------------------------
  // 每块、每段文字、每个行内节点都登记自己的视图；一次量完，换成相对内容左上角的位置。
  const nodes = new Map<string, Node>()
  const boxes = new Map<string, Box>()
  /** 一段文字上次量到几行、多高。 */
  const real = new Map<number, { lines: number; height: number }>()
  const flows = new Map<number, Accessor<Flow | null>>()
  const keep = (key: string) => (n: Node) => {
    nodes.set(key, n)
    survey()
  }
  const drop = (key: string) => cleanup(() => {
    nodes.delete(key)
    boxes.delete(key)
  })
  let scroller: Node = null
  let content: Node = null
  let origin = { x: 0, y: 0, scroll: 0 }
  const size = signal({ width: 0, height: 0 }, { equals: same })
  const tall = signal(0)
  const scrollY = signal(0)
  const outer = signal<Font>({}, { equals: same })
  let running = false
  let again = false
  function survey() {
    if (running) {
      again = true
      return
    }
    running = true
    whenPainted(async () => {
      again = false
      const keys = [...nodes]
      try {
        if (content?.mounted) await measureAll([content, scroller, ...keys.map(([, n]) => n)].filter((n) => n?.mounted))
      } finally {
        running = false
      }
      if (content?.mounted && content.rect) once(() => store(keys))
      if (again) survey()
    })
  }
  function store(keys: [string, Node][]) {
    const { left, top } = content.rect
    origin = { x: left, y: top, scroll: scroller.own?.offset.y || 0 }
    let changed = tall() !== content.rect.height
    for (const [key, node] of keys) {
      if (!node.mounted || !node.rect || nodes.get(key) !== node) continue
      const box = { x: node.rect.left - left, y: node.rect.top - top, width: node.rect.width, height: node.rect.height }
      const old = boxes.get(key)
      if (old && Math.abs(old.x - box.x) < 0.3 && Math.abs(old.y - box.y) < 0.3 && Math.abs(old.width - box.width) < 0.3 && Math.abs(old.height - box.height) < 0.3) continue
      boxes.set(key, box)
      changed = true
      if (key[0] !== 't') continue
      const flow = flows.get(+key.slice(1))?.()
      // 改了宽度以后，量到的是照旧宽度换行的高度。
      if (flow && old?.width === box.width) real.set(+key.slice(1), { lines: flow.lines.length, height: box.height })
    }
    const font: Font = {}
    for (const n of chainOf(content)) for (const key of FONTS) if (n.sheet?.[key] !== undefined && !(key in font)) (font as any)[key] = n.sheet[key]
    outer.set(font)
    tall.set(content.rect.height)
    if (scroller.rect) size.set({ width: scroller.rect.width, height: scroller.rect.height })
    if (changed) {
      for (const b of tree.of(DOC)) if (boxes.has(`b${b.id}`)) heights.set(b.id, boxes.get(`b${b.id}`).height)
      bump(layRev)
    }
    settled(changed)
  }
  const boxOf = (id: number) => boxes.get(`b${id}`)
  const shift = (): Point | null => (content?.rect ? { x: origin.x, y: origin.y - ((scroller.own?.offset.y || 0) - origin.scroll) } : null)

  // 滚动 ----------------------------------------------------------------------
  const inRange = (y: number) => Math.min(Math.max(0, once(tall) - once(size).height), Math.max(0, y))
  const goTo = (y: number, animated = false) => {
    const to = inRange(y)
    if (Math.abs(to - once(scrollY)) < 0.5) return
    if (!animated) scrollY.set(to)
    scrollTo(scroller, 0, to, animated && !once(reduceMotion))
  }
  type Go = (changed: boolean) => boolean
  let wanted: Go | null = null
  /** 动画滚动的终点：到了再核对一次，路上新建的内容会改变位置。 */
  let landing: { at: number; go: Go } | null = null
  /** 位置量好以后再滚；`go` 返回 false 时还没有量到，或量到的还在变，等下一次。 */
  const later = (go: Go) => {
    wanted = go
    landing = null
    survey()
  }
  let tries = 0
  function settled(changed: boolean) {
    if (!wanted || !once(size).height) return
    const go = wanted
    if (go(changed) || (!changed && ++tries > 3)) {
      tries = 0
      if (wanted === go) wanted = null
    } else survey()
  }
  const margins = () => {
    const m = props.scrollMargin
    return typeof m === 'number' ? { top: m, bottom: m } : { top: Number(m?.top) || 0, bottom: Number(m?.bottom) || 0 }
  }
  function targetOf(s: Selection): Box | null {
    if (s instanceof NodeSelection) return nodeBox(s.from)
    if (s instanceof AllSelection) return null
    const cell = isCellSelection(s) ? tree.idAt((s as any).$headCell.pos) : undefined
    return cell !== undefined ? boxOf(cell) || null : caretBox(s.head, up)
  }
  function follow() {
    let moved = false
    later((changed) => {
      const { selection } = core.state
      if (core.prop('handleScrollToSelection', (f) => f(core.view))) return true
      const box = targetOf(selection)
      if (!box) {
        const at = blockAround(selection.head)
        if (at < 0 || boxOf(tree.of(DOC)[at].id)) return true
        // 所在的那一块还没有建：先滚过去。建了还没量到的，等一下就有。
        if (!built(at)) goTo(estimate(at) - once(size).height / 2)
        moved = true
        return false
      }
      const { height } = once(size)
      const top = once(scrollY)
      let { top: above, bottom: below } = once(margins)
      const room = Math.max(0, height - box.height)
      if (above + below > room) [above, below] = [(above * room) / (above + below), (below * room) / (above + below)]
      if (box.y - above < top) goTo(box.y - above)
      else if (box.y + box.height + below > top + height) goTo(box.y + box.height + below - height)
      sideways(selection, box)
      // 滚过之后，上面新建的内容量出来，位置还会变。
      const still = Math.abs(once(scrollY) - top) < 0.5
      if (still) return !(moved && changed)
      moved = true
      return false
    })
  }
  /** 表格横着滚过去时，把光标所在的格子滚出来。 */
  function sideways(selection: Selection, caret: Box) {
    const $cell = cellAround(selection.$head)
    const id = $cell ? tree.idAt($cell.before(-1)) : undefined
    const [view, scroll] = [boxes.get(`s${id}`), nodes.get(`s${id}`)]
    if (!view || !scroll?.own) return
    const own = boxOf(tree.idAt($cell.pos))
    const target = own && own.width <= view.width ? own : caret
    const by = target.x < view.x ? target.x - view.x : target.x + target.width > view.x + view.width ? target.x + target.width - view.x - view.width : 0
    if (Math.abs(by) > 0.5) scrollTo(scroll, Math.max(0, scroll.own.offset.x + by), 0, false)
  }
  const scrolled = () => {
    scrollY.set(Math.max(0, scroller.own.offset.y))
    if (!landing) return
    if (scroller.own.dragging) landing = null
    else if (Math.abs(once(scrollY) - landing.at) <= 1) later(landing.go)
  }
  let height = 0
  effect(() => {
    const next = size().height
    // 键盘弹出来，编辑器变矮：光标还要看得见。
    if (next < height && untracked(focused)) afterAnswer(follow)
    height = next
  })
  let toldScroll = ''
  let toldSize = ''
  effect(() => {
    if (!size().height) return
    const event = { offset: { x: 0, y: scrollY() }, contentSize: { width: size().width, height: tall() }, size: size() }
    const [key, extent] = [JSON.stringify(event), JSON.stringify(event.contentSize)]
    untracked(() => {
      if (key !== toldScroll) props.onScroll?.(event)
      if (extent !== toldSize) props.onContentSizeChange?.({ contentSize: event.contentSize })
    })
    ;[toldScroll, toldSize] = [key, extent]
  })

  // 只建看得见的一段 ----
  const heights = new Map<number, number>()
  const gap = () => {
    const list = tree.of(DOC)
    for (let i = 0; i + 1 < list.length; i++) {
      const [a, b] = [boxOf(list[i].id), boxOf(list[i + 1].id)]
      if (a && b) return Math.max(0, b.y - a.y - a.height)
    }
    return 0
  }
  const pitches = () => {
    const list = tree.of(DOC)
    const known = list.map((b) => heights.get(b.id)).filter((h) => h !== undefined)
    const usual = known.length ? known.reduce((n, h) => n + h, 0) / known.length : 24
    const by = gap()
    return list.map((b) => (heights.get(b.id) ?? usual) + by)
  }
  /** 第 `at` 块大约从哪里开始。 */
  const estimate = (at: number) => pitches().slice(0, at).reduce((n, h) => n + h, 0)
  const blockAround = (pos: number) => tree.of(DOC).findIndex((b) => pos >= tree.pos(b.id) && pos <= tree.pos(b.id) + b.node.nodeSize)
  const range = computed<{ start: number; end: number; above: number; below: number }>(() => {
    docRev()
    const list = tree.of(DOC)
    if (list.length <= WINDOWED) return { start: 0, end: list.length, above: 0, below: 0 }
    layRev()
    selRev()
    const all = pitches()
    const view = size().height || 1000
    const [top, bottom] = [scrollY() - view * AHEAD, scrollY() + view * (1 + AHEAD)]
    let [y, start, end] = [0, -1, list.length]
    for (let i = 0; i < all.length; i++) {
      if (start < 0 && y + all[i] >= top) start = i
      if (y > bottom) {
        end = i
        break
      }
      y += all[i]
    }
    start = Math.floor(Math.max(0, start) / STEP) * STEP
    end = Math.min(list.length, Math.ceil(end / STEP) * STEP)
    for (const pos of [core.state.selection.from, core.state.selection.to]) {
      const at = blockAround(pos)
      if (at < 0 || at < start - STEP * 4 || at > end + STEP * 4) continue
      start = Math.min(start, Math.floor(at / STEP) * STEP)
      end = Math.min(list.length, Math.max(end, Math.ceil((at + 1) / STEP) * STEP))
    }
    const by = gap()
    const sum = (from: number, to: number) => Math.max(0, all.slice(from, to).reduce((n, h) => n + h, 0) - by)
    return { start, end, above: sum(0, start), below: sum(end, list.length) }
  }, { equals: same })
  const built = (at: number) => at >= once(range).start && at < once(range).end

  // 文字在哪里 ----------------------------------------------------------------
  const flowAt = (pos: number) => {
    const b = tree.textAt(pos)
    const flow = b && once(() => flows.get(b.id)?.() || null)
    const box = b && boxes.get(`t${b.id}`)
    return flow && box ? { flow, box, start: tree.pos(b.id) + 1, id: b.id } : null
  }
  const place = (box: Box, at: Box): Box => ({ ...at, x: at.x + box.x, y: at.y + box.y })
  function caretBox(pos: number, end = false): Box | null {
    const at = flowAt(pos)
    return at && place(at.box, at.flow.caret(pos - at.start, end))
  }
  /** 一段范围盖住的方块。 */
  function areas(from: number, to: number): Box[] {
    const out: Box[] = []
    for (const [id, flow] of flows) {
      const start = tree.pos(id) + 1
      const box = boxes.get(`t${id}`)
      const [a, b] = [Math.max(0, from - start), Math.min(tree.get(id)?.node.content.size ?? 0, to - start)]
      if (box && a < b) out.push(...(once(flow)?.rects(a, b) || []).map((r) => place(box, r)))
    }
    return out
  }
  function nodeBox(pos: number): Box | null {
    const id = tree.idAt(pos)
    if (id !== undefined) return boxOf(id) || null
    return union(areas(pos, pos + 1))
  }
  function selectionBox(): Box | null {
    const s = core.state.selection
    if (s instanceof NodeSelection) return nodeBox(s.from)
    if (isCellSelection(s)) return union([...selectedCells(s)].map((pos) => boxOf(tree.idAt(pos))).filter(Boolean))
    return union(areas(s.from, s.to)) || caretBox(s.head, up)
  }
  const isAtom = (b: Block) => !b.node.isTextblock && (b.node.isLeaf || b.node.isAtom)
  function hit(p: Point): Hit | null {
    const list = [...tree.all()]
    const at = list.find((b) => isAtom(b) && boxOf(b.id) && holds(boxOf(b.id), p))
    if (at) return { pos: tree.pos(at.id), up: false, node: true }
    // 点在格子里，就在这个格子里找。
    const cell = list.filter((b) => /cell/.test(roleOf(b.node) || '') && boxOf(b.id) && holds(boxOf(b.id), p)).sort((a, b) => a.node.nodeSize - b.node.nodeSize)[0]
    const [from, to] = cell ? [tree.pos(cell.id), tree.pos(cell.id) + cell.node.nodeSize] : [0, Infinity]
    let best: { dx: number; dy: number; id: number } | null = null
    for (const id of flows.keys()) {
      const [box, start] = [boxes.get(`t${id}`), tree.pos(id)]
      if (!box || start < from || start >= to) continue
      const dy = p.y < box.y ? box.y - p.y : Math.max(0, p.y - box.y - box.height)
      const dx = p.x < box.x ? box.x - p.x : Math.max(0, p.x - box.x - box.width)
      if (!best || dy < best.dy || (dy === best.dy && dx < best.dx)) best = { dx, dy, id }
    }
    if (!best) return null
    const box = boxes.get(`t${best.id}`)
    const flow = once(() => flows.get(best.id)())
    const start = tree.pos(best.id) + 1
    if (!flow) return { pos: start, up: false, node: false }
    const found = flow.hit(p.x - box.x, p.y - box.y)
    return { pos: start + found.pos, up: found.up, node: false }
  }
  /** 这一点正好在行内的一个应用画的节点上。 */
  const inlineAt = (p: Point, pos: number) => [pos - 1, pos].find((q) => {
    const node = q >= 0 ? core.state.doc.nodeAt(q) : null
    return !!node && node.isInline && !node.isText && NodeSelection.isSelectable(node) && areas(q, q + 1).some((b) => holds(b, p))
  })

  // 光标不留在合上的折叠块里 ----
  const opens = new Map<number, ReturnType<typeof signal<boolean>>>()
  const openOf = (b: Block) => {
    if (!opens.has(b.id)) opens.set(b.id, signal(b.node.attrs.open !== false))
    return opens.get(b.id)
  }
  function showHidden() {
    const { doc, selection } = core.state
    for (const b of tree.all()) {
      if (b.node.type.spec.render !== 'details' || once(openOf(b))) continue
      const body = tree.of(b.id).find((c) => c.node.type.name === 'detailsContent')
      const start = body ? tree.pos(body.id) : -1
      if (!body || !(selection.from > start && selection.from < start + body.node.nodeSize)) continue
      return act(core.state.tr.setSelection(Selection.near(doc.resolve(start - 1), -1)))
    }
  }

  // 打字 ----------------------------------------------------------------------
  let field: Node | null = null
  /** 光标往前跨过藏起来的字，落在哪里。 */
  function pastHidden($head: ResolvedPos): number {
    const ranges = decorations.length ? hiddenIn($head.parent, $head.start(), decorations) : []
    return $head.start() + ranges.reduceRight((at, [from, to]) => (from < at && at <= to ? from : at), $head.parentOffset)
  }
  function press(name: string) {
    // 光标和段落开头之间只有藏起来的字，退格就当它在开头。
    const { state } = core
    const { $head, empty } = state.selection
    const edge = name === 'Backspace' && empty && state.selection instanceof TextSelection && $head.parentOffset && pastHidden($head) === $head.start()
    const here: EditorState = edge ? Object.create(state, { selection: { value: TextSelection.create(state.doc, $head.start()) }, storedMarks: { value: null } }) : state
    const view = edge ? Object.create(core.view, { state: { value: here } }) : core.view
    const event = { key: name, keyCode: { Enter: 13, Backspace: 8 }[name] || 0, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} }
    if (core.prop('handleKeyDown', (f) => f(view, event))) return
    const command = baseKeys[name]
    if (command && core.run((_, dispatch) => command(here, dispatch && ((tr) => dispatch(tr.scrollIntoView()))))) return
    if (name === 'Backspace') erase(() => 1)
  }
  /** 删掉光标前的；`count` 从光标前的几个字里算出删几个。 */
  function erase(count: (before: string[]) => number) {
    const { selection, tr } = core.state
    if (!(selection instanceof TextSelection) || !selection.empty) return
    const { $head } = selection
    const end = pastHidden($head)
    const before = end - $head.start()
    const units: string[] = []
    $head.parent.forEach((child, offset) => {
      const text = child.isText ? child.text.slice(0, Math.max(0, before - offset)) : offset < before ? '\ufffc' : ''
      if (text) units.push(...(child.isText ? clusters(text) : ['\ufffc'.repeat(child.nodeSize)]))
    })
    const n = units.slice(units.length - Math.min(units.length, count(units))).join('').length
    if (n) act(tr.delete(end - n, end).scrollIntoView(), 'input')
  }
  function write(text: string, from?: number, to?: number) {
    const s = core.state.selection
    const [a, b] = [from ?? s.from, to ?? s.to]
    if (core.prop('handleTextInput', (f) => f(core.view, a, b, text))) return
    act((from === undefined ? core.state.tr.insertText(text) : core.state.tr.insertText(text, a, b)).scrollIntoView(), 'input')
  }
  /** 光标前面就是这几个字。 */
  function written(text: string) {
    const { $head, empty } = core.state.selection
    return empty && $head.parent.textBetween(Math.max(0, $head.parentOffset - text.length), $head.parentOffset, null, '\ufffc') === text
  }
  const typed = ({ value: text }: { value: string }) => {
    const { doc } = core.state
    const change = keys.read(String(text ?? '').replace(/\r\n?/g, '\n'), written)
    if (change.gone || change.added) replay(change)
    // 事务交给应用时，文档要等应用交回来才变。
    if (core.view.direct || !once(editable)) keys.settle(written, core.state.doc === doc)
  }
  function replay({ gone, length, added, word }: Keys) {
    if (!once(editable)) return void (added && props.onReadonlyInput?.())
    const { selection } = core.state
    if (word && selection.empty && selection.$head.parentOffset) {
      return erase((before) => {
        let n = 0
        while (/^\s$/.test(before[before.length - 1 - n] || '')) n++
        while (WORD.test(before[before.length - 1 - n] || '')) n++
        return n || 1
      })
    }
    if (gone && added && length && selection.empty && selection.$head.parentOffset >= length) {
      // 输入法把打过的字换成了别的。
      if (!added.includes('\n')) return write(added, selection.head - length, selection.head)
      act(core.state.tr.delete(selection.head - length, selection.head), 'input')
    } else for (let i = 0; i < gone; i++) press('Backspace')
    added.split('\n').forEach((line, i) => {
      if (i) press('Enter')
      if (line) write(line)
    })
  }
  const lit = signal(true)
  effect(() => {
    selRev()
    docRev()
    untracked(() => lit.set(true))
    if (!focused() || reduceMotion()) return
    const timer = setInterval(() => lit.set(!untracked(lit)), 530)
    return () => clearInterval(timer)
  })
  const at = computed(() => {
    selRev()
    layRev()
    return selectionBox() || { x: 0, y: 0, width: 0, height: 20 }
  }, { equals: same })
  const inCode = () => (selRev(), !!core.state.selection.$from.parent.type.spec.code)
  const input = () => part({
    tag: 'input', multiline: true, __keep: true, ref: (n: Node) => void (field = n), value: keys.value, onChange: typed, caret: false, autoFocus: once(() => props.autoFocus),
    autoCorrect: () => !!props.autoCorrect && !inCode(), autoCapitalize: () => (inCode() ? 'none' : props.autoCapitalize ?? 'none'),
    accessibilityLabel: () => props.accessibilityLabel || props.placeholder || '',
    onFocus() {
      focused.set(true)
      core.setFocused(true)
      props.onFocus?.()
      follow()
    },
    onBlur() {
      focused.set(false)
      core.setFocused(false)
      menu.set(false)
      keys.fill()
      props.onBlur?.()
    },
    __base: () => ({ position: 'absolute', left: 0, right: 0, top: at().y, height: 20, opacity: 0, zIndex: -1, pointerEvents: 'none', color: 'transparent' }),
  })
  const focus = () => afterAnswer(() => field?.focus())

  // 复制和粘贴 ----------------------------------------------------------------
  let copied: { text: string; slice: Slice } | null = null
  const copy = () => {
    let slice = core.state.selection.content()
    for (const p of core.state.plugins) slice = (p.props.transformCopied as any)?.call(p, slice, core.view) ?? slice
    const text = core.prop('clipboardTextSerializer', (f) => f(slice, core.view) as string) || fragmentToText(slice.content)
    copied = { text, slice }
    void Clipboard.writeText(text)
  }
  const actions = {
    cut() {
      copy()
      act(core.state.tr.deleteSelection().scrollIntoView())
    },
    copy,
    paste: () => void Clipboard.readText().then((text) => {
      if (!text || !once(editable)) return
      const mine = copied?.text === text ? copied.slice : undefined
      core.paste(text, mine ? fragmentToHtml(mine.content) : '', false, mine)
      follow()
    }),
    selectAll: () => choose(new AllSelection(core.state.doc)),
  }
  const menu = signal(false)
  /** 选区变化会关掉菜单：等它处理完再打开。 */
  const openMenu = () => afterAnswer(() => menu.set(true))
  const LABELS: Record<string, [string, string]> = { cut: ['剪切', 'Cut'], copy: ['复制', 'Copy'], paste: ['粘贴', 'Paste'], selectAll: ['全选', 'Select All'] }
  /** 系统的编辑菜单不会为自己画的文字出现，照着画一个。 */
  const editMenu = () => show(menu, () => {
    const items = computed(() => {
      selRev()
      const { selection, doc } = core.state
      const some = !selection.empty
      const can = editable()
      return [some && can && 'cut', some && 'copy', can && 'paste', selection.to - selection.from < doc.content.size - 2 && 'selectAll'].filter(Boolean) as (keyof typeof actions)[]
    }, { equals: same })
    return part(
      {
        tag: 'overlay', ...floating({}, () => anchor, { placement: once(bubble) ? 'bottom' : 'top', offset: 10, margin: 8 }), role: 'menu',
        __base: () => ({ flexDirection: 'row', borderRadius: 8, borderWidth: 1, borderColor: token('border'), backgroundColor: token('popover') ?? token('background'), overflow: 'hidden' }),
      },
      each(items, (name: any) => {
        const action = untracked(name) as keyof typeof actions
        return part({
          role: 'menuitem', activeStyle: { opacity: 0.5 }, __base: { paddingLeft: 12, paddingRight: 12, height: 38, justifyContent: 'center' },
          onPress() {
            menu.set(false)
            actions[action]()
            if (action === 'selectAll') openMenu()
          },
        }, part({ tag: 'text', __base: () => ({ fontSize: 14, color: token('popover-foreground') ?? token('foreground'), numberOfLines: 1 }) }, () => LABELS[action][/^zh/i.test(locale()) ? 0 : 1]))
      }),
    )
  })

  // 点按 ----------------------------------------------------------------------
  const wordAt = (pos: number): [number, number] => {
    const $at = core.state.doc.resolve(pos)
    const start = $at.start()
    const text = $at.parent.textBetween(0, $at.parent.content.size, undefined, '\ufffc')
    const kind = (i: number) => (i < 0 || i >= text.length ? 0 : /\s/.test(text[i]) ? 1 : WORD.test(text[i]) || /[\ud800-\udfff]/.test(text[i]) ? 3 : 2)
    const off = pos - start
    const side = Math.max(kind(off), kind(off - 1) === 3 ? 3 : kind(off) || kind(off - 1))
    if (!side) return [pos, pos]
    let [from, to] = [off, off]
    while (kind(from - 1) === side) from--
    while (kind(to) === side) to++
    return [start + from, start + to]
  }
  const pick = (h: Hit, p: Point, clicks: number) => {
    const { doc } = core.state
    const node = h.node ? h.pos : inlineAt(p, h.pos)
    if (node !== undefined) {
      if (NodeSelection.isSelectable(doc.nodeAt(node))) choose(NodeSelection.create(doc, node))
      return
    }
    const $at = doc.resolve(h.pos)
    if (clicks === 1) {
      choose(TextSelection.near($at))
      if (up !== h.up) {
        up = h.up
        bump(selRev)
      }
    } else choose(TextSelection.create(doc, ...(clicks === 2 ? wordAt(h.pos) : [$at.start(), $at.end()] as [number, number])))
  }
  const tap = (e: any) => {
    const clicks = e.clickCount || 1
    const h = hit(e.position)
    const before = core.state.selection
    if (once(editable)) focus()
    if (!h) return
    const click = { button: 0, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, target: null, preventDefault() {} }
    // 点在行尾的空白处不算点到前面的链接。
    const near = h.node || areas(Math.max(0, h.pos - 1), h.pos + 1).some((b) => holds(b, e.position))
    if (clicks === 1 && near && core.prop('handleClick', (f) => f(core.view, h.pos, click))) return
    const was = once(menu)
    if (clicks === 1 && !before.empty && !h.node && before instanceof TextSelection && h.pos >= before.from && h.pos <= before.to && areas(before.from, before.to).some((b) => holds(b, e.position))) return menu.set(!was)
    pick(h, e.position, clicks)
    if (clicks > 1 || (once(focused) && before.empty && before.eq(core.state.selection))) clicks > 1 || !was ? openMenu() : menu.set(false)
  }
  const hold = (e: any) => {
    const h = hit(e.position)
    if (!h) return
    pick(h, e.position, 2)
    if (once(editable)) focus()
    openMenu()
  }
  const between = (anchor: number, head: number) => {
    const { doc } = core.state
    const [$a, $h] = [doc.resolve(anchor), doc.resolve(head)]
    return core.prop('createSelectionBetween', (f) => f(core.view, $a, $h) as Selection) || TextSelection.between($a, $h)
  }

  // 拖一块 --------------------------------------------------------------------
  const target = signal<number | null>(null)
  let drag: { slice: Slice; source: [number, number]; page: Point } | null = null
  let rolling: any = null
  const dragTo = (page: Point) => {
    const s = shift()
    if (!drag || !s) return
    drag.page = page
    target.set(dropTarget(core.state, tree, boxOf, { x: page.x - s.x, y: page.y - s.y }, drag.slice))
    // 拖到边上，跟着滚。
    const y = page.y - s.y - once(scrollY)
    const by = y < EDGE ? (y - EDGE) / 4 : y > once(size).height - EDGE ? (y - once(size).height + EDGE) / 4 : 0
    clearTimeout(rolling)
    if (by) rolling = setTimeout(() => {
      goTo(once(scrollY) + Math.max(-16, Math.min(16, by)))
      if (drag) dragTo(drag.page)
    }, 16)
  }
  const stopDrag = () => {
    clearTimeout(rolling)
    drag = null
    target.set(null)
  }
  cleanup(stopDrag)
  const geometry: Geometry = {
    coordsAtPos: (pos, side) => caretBox(pos, side < 0),
    posAtCoords: (p) => hit(p)?.pos ?? null,
    selectionRect: selectionBox,
    nodeRect: nodeBox,
    shift, focus, blur: () => field?.blur(),
    dragBlock(pos, page) {
      const node = core.state.doc.nodeAt(pos)
      if (!node || node.isInline || !once(editable)) return
      const source = draggedRange(core.state, pos)
      if (source[1] - source[0] === node.nodeSize && NodeSelection.isSelectable(node)) choose(NodeSelection.create(core.state.doc, pos))
      const $at = core.state.doc.resolve(source[0])
      const slice = new Slice($at.parent.content.cut(source[0] - $at.start(), source[1] - $at.start()), 0, 0)
      drag = { slice, source, page }
      dragTo(page)
    },
    dragTo,
    endDrag() {
      const to = once(target)
      const mine = drag
      stopDrag()
      if (!mine || to === null) return
      if (core.prop('handleDrop', (f) => f(core.view, { preventDefault() {} }, mine.slice, true))) return
      const tr = dropped(core.state, mine.slice, to, mine.source)
      if (tr) core.dispatch(tr)
      focus()
    },
  }
  core.geometry.push(geometry)
  cleanup(() => void core.geometry.splice(core.geometry.indexOf(geometry), 1))

  // 画：一段文字 ----------------------------------------------------------------
  const chosen = computed<{ node: number; focused: number[] }>(() => {
    selRev()
    docRev()
    const { selection } = core.state
    const node = selection instanceof NodeSelection ? tree.idAt(selection.from) ?? -1 : -1
    if (!focused() || !editable()) return { node, focused: [] }
    const list = [...tree.all()].filter((b) => {
      const start = tree.pos(b.id)
      return selection.from < start + b.node.nodeSize && selection.to > start
    })
    const mode = props.focusMode
    const deepest = selection.$from.depth
    return { node, focused: list.filter((b) => mode !== 'shallowest' && mode !== 'deepest' ? true : mode === 'shallowest' ? b.parent === DOC : tree.chain(b.id).length === deepest).map((b) => b.id) }
  }, { equals: same })
  const near = (b: Block) => {
    const pos = tree.pos(b.id)
    return decorations.length ? decorations.filter((d) => d.to >= pos && d.from <= pos + b.node.nodeSize) : []
  }
  const outerLook = (b: Block) => {
    const own = nodeLook(look(), b.node)
    decoRev()
    if (decorations.length) {
      docRev()
      const pos = tree.pos(b.id)
      for (const d of near(b)) if (d.kind === 'node' && d.from === pos && d.to === pos + b.node.nodeSize ) {
        if (d.attrs.class) own.cls.push(d.attrs.class)
        const style = cssStyle(d.attrs.style)
        if (style) own.style.push(style)
      }
    }
    return own
  }
  const viewed = (n: Doc) => core.nodeViews.has(n.type.name)
  const pixel = (n: number) => Math.round(n * 2) / 2
  /** 语法加载好了，代码块要重新着色。 */
  const grammars = signal(0)
  const colorsOf = (n: Doc): Colored => {
    if (!core.highlight || !n.type.spec.code) return []
    const id = fenceLanguage(n.attrs.language || core.highlight.defaultLanguage)
    grammars()
    void loadLanguage(id)?.then(() => bump(grammars))
    const out: Colored = []
    let at = 0
    const lines = highlight(id, n.textContent)
    n.textContent.split('\n').forEach((line, i) => {
      for (const [a, b, t] of lines?.[i] || []) out.push([at + a, at + b, t])
      at += line.length + 1
    })
    return out
  }
  const placeholder = (b: Block): string | null => {
    if (b.node.content.size || ((props.showOnlyWhenEditable ?? true) && !editable())) return null
    const own = props.placeholders?.[b.node.type.name]
    const label = own ?? props.placeholder
    if (!label) return null
    docRev()
    const { doc, selection } = core.state
    if (own === undefined || own === null) {
      let some = false
      doc.descendants((n) => ((some ||= n.isInline), !some))
      if (some) return null
    }
    const pos = tree.pos(b.id)
    if (!props.includeChildren && b.parent !== DOC) return null
    if (props.showOnlyCurrent ?? true) {
      selRev()
      if (selection.anchor < pos || selection.anchor > pos + b.node.nodeSize) return null
    }
    return label
  }
  /** 图片外面那一层的类名限定的高度；图片按比例缩进去。 */
  const tallest = ({ cls, style }: { cls: string[]; style: any[] }) => {
    if (!cls.length && !style.length) return Infinity
    const sheet = sheetFor(cls.join(' '), style)
    const length = (v: any) => (typeof v === 'number' ? v : (/^([\d.]+)(px|rem)?$/.exec(String(v ?? '')) || []).slice(1).reduce((n: number, x, i) => (i ? (x === 'rem' ? n * 16 : n) : +x), NaN))
    const around = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((n, k) => n + (length(sheet[k]) || 0), 0)
    const most = Math.min(...[sheet.height, sheet.maxHeight].map(length).filter((v) => v >= 0))
    return Math.max(0, most - around)
  }
  const pictureOf = (n: () => Doc) => {
    const src = () => String(n().attrs.src || '')
    const number = (v: any) => (v === null || v === undefined || !Number.isFinite(parseFloat(v)) ? null : parseFloat(v))
    const natural = signal<{ width: number; height: number } | null>(null)
    effect(() => {
      const uri = src()
      if (uri && (number(n().attrs.width) === null || number(n().attrs.height) === null)) ImageApi.getSize(uri).then((s) => uri === untracked(src) && natural.set(s), () => {})
    })
    const box = () => {
      const [w, h, own] = [number(n().attrs.width), number(n().attrs.height), natural()]
      const ratio = own && own.width > 0 && own.height > 0 ? own.width / own.height : 0
      const [width, height] = w !== null && h !== null ? [w, h] : w !== null ? [w, ratio ? w / ratio : 0] : h !== null ? [h * ratio, h] : own ? [own.width, own.height] : [0, 0]
      const most = tallest(nodeLook(look(), n()))
      return height > most ? { width: (width * most) / height, height: most } : { width, height }
    }
    // 比一行宽的图片等比缩小。
    return part({ tag: 'image', src, accessibilityLabel: () => n().attrs.alt || undefined, __base: () => ({ ...box(), maxWidth: '100%', ...(box().width && box().height ? { aspectRatio: box().width / box().height, height: undefined } : {}) }), onLoad: () => survey() })
  }
  /** 装饰里的组件只建一次，位置跟着文档走。 */
  const decorationView = ({ id, view }: Decoration) => {
    const pos = () => {
      for (const p of core.state.plugins) for (const d of (p.props.decorations as any)?.call(p, core.state)?.list || []) if (d.id === id) return d.from as number
      return null
    }
    return once(() => view(new RichDecorationViewProps({ session, pos })))
  }
  const nodeView = (n: () => Doc, pos: () => number | null, selected: () => boolean) => {
    const { render, extension } = core.nodeViews.get(once(n).type.name)
    return render(new RichNodeViewProps({ session, node: n, selected, pos, extension }))
  }

  /** `i` 是在小段里的序号。 */
  interface Row { key: string; piece: Exclude<Piece, { kind: 'hidden' }> | null; text: string; i: number }
  const words = (item: Accessor<Block>): Node => {
    const { id } = once(item)
    const pieces = computed(() => {
      const b = item()
      decoRev()
      if (decorations.length) docRev()
      return piecesOf(b.node, tree.pos(id) + 1, near(b), colorsOf(b.node), viewed)
    }, { equals: samePieces })
    const font = computed(() => {
      docRev()
      return tree.chain(id).reduce((f: Font, b) => {
        const own = outerLook(b)
        return own.cls.length || own.style.length ? within(f, sheetFor(own.cls.join(' '), own.style)) : f
      }, outer())
    }, { equals: same })
    /** 格子的宽度跟着文字走，换行交给微信，这里只算光标。 */
    const free = computed(() => {
      docRev()
      const cell = tree.chain(id).reverse().find((b) => /cell/.test(roleOf(b.node) || ''))
      return !!cell && !cell.node.attrs.colwidth?.some(Boolean)
    })
    const width = computed(() => {
      layRev()
      const own = boxes.get(`t${id}`)?.width
      if (own !== undefined) return own
      // 新的一段还没有量：和旁边的一样宽。
      const beside = tree.of(once(item).parent).find((b) => b.id !== id && b.node.isTextblock && boxes.has(`t${b.id}`))
      return beside ? boxes.get(`t${beside.id}`).width : 0
    })
    const leaves = computed(() => {
      layRev()
      return pieces().map((p, i) => (p.kind === 'widget' || (p.kind === 'leaf' && p.text === null) ? boxes.get(`i${id}:${i}`) : undefined)).map((b) => b && { width: b.width, height: b.height })
    }, { equals: same })
    const seen = computed(() => (layRev(), real.get(id)), { equals: same })
    const flow = computed(() => {
      if (!width()) return null
      const own = font()
      const runs = runsOf(pieces(), own, look(), (i) => leaves()[i])
      const face = faceOf(own)
      const last = seen()
      if (face.lineHeight === null && last && runs.every((r) => r.text !== null)) face.lineHeight = last.height / last.lines
      const out = new Flow(runs, face, width())
      if (last?.lines === out.lines.length) out.settle(last.height)
      return out
    })
    flows.set(id, flow)
    cleanup(() => {
      if (flows.get(id) !== flow) return
      flows.delete(id)
      real.delete(id)
    })
    const mine = computed(() => chosen().focused.includes(id))
    const forced = computed(() => !free() && !!flow() && (mine() || flow().lines.some((l) => !l.hard)))
    const rows = computed<Row[]>(() => {
      const list = pieces()
      const drawn = forced() ? flow().drawn() : null
      let [texts, leaf] = [0, 0]
      const out: Row[] = []
      const seen = new Map<string, number>()
      list.forEach((p, i) => {
        if (p.kind === 'hidden') return
        if (drawn?.breaks.has(i)) out.push({ key: `n${i}`, piece: null, text: '\n', i })
        const text = p.kind === 'fill' ? '\u200b' : p.kind === 'widget' ? '' : drawn ? drawn.texts[i] ?? '' : p.text ?? ''
        if (p.kind === 'text' || p.kind === 'fill') out.push({ key: `t${texts++}`, piece: p, text, i })
        else out.push({ key: p.kind === 'leaf' ? `l${leaf++}:${p.node.type.name}` : p.view ? viewKey(seen, p.view.id) : `w${i}`, piece: p, text, i })
      })
      return out
    })
    // 换行变了，高度和量到的不一样：重新量。
    effect(() => {
      const f = flow()
      const loose = free()
      if (f && (loose || Math.abs((boxes.get(`t${id}`)?.height ?? -1) - f.height) > 0.5)) untracked(survey)
    })
    const label = computed(() => placeholder(item()))
    const picked = computed(() => {
      selRev()
      docRev()
      const { selection: s } = core.state
      const start = tree.pos(id) + 1
      if (s.empty || s instanceof NodeSelection || isCellSelection(s)) return []
      const [a, b] = [Math.max(0, s.from - start), Math.min(once(item).node.content.size, s.to - start)]
      return a < b ? flow()?.rects(a, b) || [] : []
    }, { equals: same })
    const caret = computed(() => {
      selRev()
      docRev()
      const { selection: s } = core.state
      const by = s.head - tree.pos(id) - 1
      if (!focused() || !editable() || !(s instanceof TextSelection) || !s.empty || by < 0 || by > item().node.content.size) return null
      const f = flow()
      if (!f) return null
      const box = f.caret(by, up)
      const face = f.runs.find((r) => r.docSize && by > r.doc && by <= r.doc + r.docSize)?.face || faceOf(font())
      const tall = Math.min(box.height, Math.round(face.size * 1.2))
      return { x: box.x - CARET / 2, y: pixel(box.y + (box.height - tall) / 2), height: pixel(tall) }
    }, { equals: same })
    drop(`t${id}`)
    return part(
      { ref: keep(`t${id}`), __base: { position: 'relative' } },
      each(picked, (box: Accessor<Box>) => part({ ...looks('selection'), pointerEvents: 'none', __base: () => ({ position: 'absolute', left: box().x, top: box().y, width: box().width, height: box().height, backgroundColor: tint() }) }), (_: any, i: any) => i),
      part(
        // 空段落的占位文字照常换行。
        { tag: 'text', pointerEvents: 'box-none', __base: () => ({ position: 'relative', ...(forced() && !label() ? { noWrap: true } : {}) }) },
        each(rows, (row: Accessor<Row>) => word(id, item, row), (r: any) => r.key),
        show(label, () => part({ tag: 'text', ...looks('placeholder'), __base: () => ({ color: token('muted-foreground') }) }, label)),
      ),
      show(caret, () => part({ ...looks('caret'), pointerEvents: 'none', __base: () => ({ position: 'absolute', left: caret()?.x ?? 0, top: caret()?.y ?? 0, width: CARET, height: caret()?.height ?? 0, backgroundColor: token('foreground') }), __live: () => (lit() ? {} : { opacity: 0 }) })),
    )
  }
  const word = (id: number, item: Accessor<Block>, row: Accessor<Row>): Node => {
    const first = once(row)
    if (!first.piece || first.piece.kind === 'fill' || first.piece.kind === 'text') {
      const own = computed(() => {
        const p = row().piece
        if (p?.kind !== 'text') return { cls: '', style: [] as any[], token: null }
        const marks = markLook(look(), p.marks)
        return { cls: [...marks.cls, ...p.classes].join(' '), style: [...marks.style, ...p.styles], token: p.token }
      }, { equals: same })
      return part({ tag: 'text', class: () => own().cls, style: () => own().style, __base: () => (own().token ? tokenStyle(own().token) : {}) }, () => row().text)
    }
    // 行内的节点按它在小段里的序号登记。
    const measured = (n: Node) => {
      let key = ''
      const update = () => {
        const next = `i${id}:${row().i}`
        if (next === key) return
        if (key && nodes.get(key) === n) nodes.delete(key)
        key = next
        nodes.set(key, n)
        survey()
      }
      effect(() => {
        row()
        layRev()
        untracked(update)
      })
      cleanup(() => void (nodes.get(key) === n && nodes.delete(key)))
    }
    if (first.piece.kind === 'widget') return part({ class: () => (row().piece as any)?.name || '', ref: measured }, first.piece.view ? decorationView(first.piece.view) : null)
    const node = () => (row().piece as Extract<Piece, { kind: 'leaf' }>).node
    const own = computed(() => nodeLook(look(), node()), { equals: same })
    const looked = { class: () => own().cls.join(' '), style: () => own().style }
    if (first.piece.text !== null) return part({ tag: 'text', ...looked }, () => row().text)
    const pos = () => (tree.get(id) ? tree.pos(id) + 1 + (once(row).piece?.doc ?? 0) : null)
    if (viewed(once(node))) {
      const selected = computed(() => {
        selRev()
        docRev()
        row()
        const { selection: s } = core.state
        return s instanceof NodeSelection && s.from === pos()
      })
      return part({ ...looked, ref: measured }, nodeView(node, pos, selected))
    }
    if (once(node).type.spec.render === 'image') return part({ ...looked, ref: measured }, pictureOf(node))
    return part({ ...looked, ref: measured })
  }

  // 画：一块 --------------------------------------------------------------------
  const kids = (id: number, only?: string) => each(computed(() => (docRev(), only ? tree.of(id).filter((b) => b.node.type.name === only) : tree.of(id)), { equals: (a, b) => a?.length === b.length && a.every((x, i) => x === b[i]) }), (item: Accessor<Block>) => block(item), (b: any) => b.id)
  const block = (item: Accessor<Block>): Node => {
    const first = once(item)
    const { id, parent } = first
    const { type } = first.node
    const { render } = type.spec
    const role = roleOf(first.node)
    const custom = viewed(first.node)
    const table = role === 'table' && !custom
    const cell = !custom && /cell/.test(role || '')
    const task = render === 'task'
    const marker = tree.get(parent)?.node.type.spec.listMarker as string | undefined
    drop(`b${id}`)
    const own = computed(() => outerLook(item()), { equals: same })
    const active = computed(() => ({ selected: chosen().node === id, focused: chosen().focused.includes(id) }), { equals: same })
    const outside = () => tree.get(parent)?.node
    const grid = () => {
      docRev()
      const above = outside()
      return above ? cellSheet(above, tree.pos(id) - tree.pos(parent) - 1, role === 'header_cell') : {}
    }
    const inner = () => {
      if (custom) return nodeView(() => item().node, () => (tree.get(id) ? tree.pos(id) : null), () => active().selected)
      if (type.isTextblock) return words(item)
      if (render === 'details') return folded(item)
      if (first.node.isLeaf || first.node.isAtom) return render === 'image' ? pictureOf(() => item().node) : null
      return kids(id)
    }
    const node = part(
      {
        ref: keep(`b${id}`),
        class: () => [...own().cls, active().selected && props.classes?.selectedNode, active().focused && props.classes?.focusedNode].filter(Boolean).join(' '),
        style: () => [...own().style, active().selected && props.styles?.selectedNode, active().focused && props.styles?.focusedNode].filter(Boolean),
        __base: () => (table ? (docRev(), gridOf(item().node)) : cell ? grid() : { ...(marker ? { position: 'relative' } : {}), ...(task ? { flexDirection: 'row' } : {}) }),
      },
      marker && !custom ? bullet(item, marker) : null,
      cell ? show(() => (selRev(), docRev(), selectedCells(core.state.selection).has(tree.pos(id))), () => part({ ...looks('selectedCell'), pointerEvents: 'none', __base: () => ({ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', backgroundColor: tint() }) })) : null,
      task ? [box(item), part({ __base: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } }, inner())] : inner(),
    )
    if (!table) return node
    drop(`s${id}`)
    return part({
      tag: 'scroll', horizontal: true, scrollbar: false, testID: 'rich-editor-table-scroll', ref: keep(`s${id}`), __base: { width: '100%', flexShrink: 0 },
      onScroll() {
        survey()
        props.onTableScroll?.()
      },
    }, node)
  }
  const box = (item: Accessor<Block>) => {
    const checked = () => !!item().node.attrs.checked
    const marked = () => checked() && !!(props.classes?.taskCheckmark || props.styles?.taskCheckmark)
    return part(
      { ...looks('taskCheckbox'), __states: () => bits({ checked: checked() }), __base: { flexShrink: 0 } },
      Checkbox({
        get checked() { return checked() },
        get disabled() { return !editable() },
        style: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
        onChange({ checked: next }: any) {
          const pos = tree.pos(once(item).id)
          if (once(editable) && core.state.doc.nodeAt(pos)) act(core.state.tr.setNodeAttribute(pos, 'checked', next))
        },
        indicator: show(marked, () => part({ tag: 'text', ...looks('taskCheckmark'), accessibilityElementsHidden: true, __base: () => ({ fontSize: 12, lineHeight: 14, fontWeight: 'bold', color: token('foreground') }) }, '\u2713')),
      }),
    )
  }
  const bullet = (item: Accessor<Block>, kind: string) => {
    const { id, parent } = once(item)
    const name = kind === 'ordered' ? 'orderedMarker' : 'bulletMarker'
    const text = computed(() => {
      docRev()
      const list = tree.get(parent)
      if (!list) return ''
      const depth = tree.chain(parent).filter((b) => b.node.type.spec.listMarker === kind).length - 1
      if (kind !== 'ordered') return ['•', '◦', '▪'][depth % 3]
      const from = Number(list.node.attrs[list.node.type.spec.listMarkerStart || 'start']) || 0
      const n = (list.node.attrs[list.node.type.spec.listMarkerStart || 'start'] == null ? 1 : from) + tree.of(parent).findIndex((b) => b.id === id)
      return `${n < 1 || depth % 3 === 0 ? n : depth % 3 === 1 ? alphabetic(n) : roman(n)}.`
    })
    const beside = () => {
      const inside = item().node.firstChild
      return inside ? firstLine(nodeLook(look(), inside).cls.join(' ')) : ''
    }
    return part({
      tag: 'text', pointerEvents: 'none', accessibilityElementsHidden: true, class: () => [beside(), props.classes?.[name]].filter(Boolean).join(' '), style: () => props.styles?.[name],
      __base: { position: 'absolute', top: 0, right: '100%', width: 32, paddingRight: 6, textAlign: 'right' },
    }, text)
  }
  const folded = (item: Accessor<Block>) => {
    const { id } = once(item)
    const open = openOf(once(item))
    cleanup(() => void opens.delete(id))
    return [
      part(
        { __base: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 } },
        part({
          role: 'button', accessibilityLabel: () => item().node.firstChild?.textContent.trim() || 'Details', accessibilityState: () => ({ expanded: open() }), hitSlop: 6, __base: { flexShrink: 0 },
          onPress() {
            open.set(!once(open))
            showHidden()
            survey()
          },
        }, part({ tag: 'text', __base: () => ({ color: token('muted-foreground') }) }, () => (open() ? OPEN : CLOSED))),
        part({ __base: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } }, kids(id, 'detailsSummary')),
      ),
      show(open, () => kids(id, 'detailsContent')),
    ]
  }

  // 画：浮在内容上的 --------------------------------------------------------------
  const spotted = (pos: number): Box | null => (selRev(), docRev(), layRev(), caretBox(pos))
  /** 选区两端能拖的圆点。 */
  const handles = () => show(() => {
    selRev()
    docRev()
    const { selection: s } = core.state
    return !s.empty && s instanceof TextSelection && (focused() || !editable())
  }, () => (['Start', 'End'] as const).map((end) => {
    let still = 0
    let from = { x: 0, y: 0 }
    const box = computed(() => {
      selRev()
      const s = core.state.selection
      return spotted(end === 'Start' ? s.from : s.to) || { x: 0, y: -1000, width: 0, height: 0 }
    }, { equals: same })
    const pull = grab({
      enabled: () => true,
      rail: () => content,
      start() {
        const s = core.state.selection
        still = end === 'Start' ? s.to : s.from
        const b = once(box)
        from = { x: b.x, y: b.y + b.height / 2 }
        menu.set(false)
      },
      move(delta) {
        const h = hit({ x: from.x + delta.x, y: from.y + delta.y })
        if (!h || h.node || h.pos === still) return
        choose(between(still, h.pos))
        follow()
      },
      end: openMenu,
    })
    return part(
      { ...pull, __base: () => ({ position: 'absolute', left: box().x - 16, width: 32, height: box().height + KNOB, top: box().y - (end === 'Start' ? KNOB : 0), alignItems: 'center', justifyContent: end === 'Start' ? 'flex-start' : 'flex-end' }) },
      part({ pointerEvents: 'none', __base: () => ({ position: 'absolute', left: 15, width: 2, height: box().height, top: end === 'Start' ? KNOB : 0, backgroundColor: token('primary') }) }),
      part({ ...looks('selectionHandle', `selectionHandle${end}`), pointerEvents: 'none', __base: () => ({ width: 10, height: 10, borderRadius: 5, marginTop: 6, marginBottom: 6, backgroundColor: token('primary') }) }),
    )
  }))
  const dropLine = () => show(() => target() !== null, () => {
    const line = computed(() => {
      const pos = target()
      layRev()
      docRev()
      if (pos === null) return null
      const id = tree.idAt(pos)
      const next = id === undefined ? undefined : boxOf(id)
      if (next) return { x: next.x, y: next.y, width: next.width }
      const before = [...tree.all()].filter((b) => tree.pos(b.id) + b.node.nodeSize === pos).map((b) => boxOf(b.id)).find(Boolean)
      return before ? { x: before.x, y: before.y + before.height, width: before.width } : null
    }, { equals: same })
    return part({ ...looks('dropCursor'), testID: 'rich-editor-drop-cursor', pointerEvents: 'none', __base: () => ({ position: 'absolute', left: line()?.x ?? 0, top: (line()?.y ?? -10) - CARET / 2, width: line()?.width ?? 0, height: CARET, backgroundColor: token('foreground') }) })
  })
  let anchor: Node = null
  const anchorView = () => part({ pointerEvents: 'none', ref: (n: Node) => void (anchor = n), __base: () => ({ position: 'absolute', left: at().x, top: at().y, width: at().width, height: at().height }) })
  const handlesOfTable = grips(core, tree, boxOf, (id) => boxes.get(`s${id}`), looks('tableGrip'), () => void (selRev(), docRev(), layRev()), editable, ({ table, row, column, box: b }) => {
    const s = shift()
    if (s) props.onTableMenu?.({ table, row, column, bounds: { origin: { x: b.x + s.x, y: b.y + s.y }, size: { width: b.width, height: b.height } } })
  })

  const columnGap = () => {
    const cls = String(props.classes?.content || '').split(/\s+/).filter((c) => /^gap-(?!x-)/.test(c.slice(c.lastIndexOf(':') + 1).replace(/^!/, '')))
    const { gap: all, rowGap } = Object.assign({}, ...[props.styles?.content].flat(3).filter(Boolean)) as any
    return { cls: cls.join(' '), style: { ...(all === undefined ? {} : { gap: all }), ...(rowGap === undefined ? {} : { rowGap }) } }
  }
  const spacer = (read: () => number) => show(() => read() > 0, () => part({ __base: () => ({ flexShrink: 0, height: read(), visibility: 'hidden' }) }))
  const shownBlocks = computed(() => {
    docRev()
    const { start, end } = range()
    return tree.of(DOC).slice(start, end)
  }, { equals: (a, b) => a?.length === b.length && a.every((x, i) => x === b[i]) })
  const root: Node = host(
    props,
    {
      skip: { ...NO_REF, onScroll: 1, onFocus: 1, onBlur: 1, accessibilityLabel: 1 },
      class: () => props.classes?.root,
      __base: () => ({ position: 'relative', overflow: 'hidden', flexDirection: 'column', color: token('foreground') }),
    },
    part(
      { tag: 'scroll', ref: (n: Node) => void (scroller = n), keyboardShouldPersistTaps: 'always', __base: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minHeight: 0 }, onLayout: () => survey() },
      part(
        { ...looks('content'), ref: (n: Node) => void (content = n), focusable: false, onPress: tap, onLongPress: hold, onLayout: () => survey(), __base: { position: 'relative', minHeight: '100%' } },
        part(
          { class: () => columnGap().cls, style: () => columnGap().style, __base: { flexShrink: 0 } },
          spacer(() => range().above), each(shownBlocks, (item: Accessor<Block>) => block(item), (b: any) => b.id), spacer(() => range().below),
        ),
        handlesOfTable, dropLine(), handles(), anchorView(),
        show(() => !!layer(), () => part({ pointerEvents: 'box-none', __base: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } }, layer)),
        show(() => !!bubble(), () => part({ tag: 'overlay', ...floating({}, () => anchor, { placement: 'top', align: 'center', margin: 8 }), placement: () => props.bubbleMenuPlacement ?? 'top', offset: () => props.bubbleMenuOffset ?? 8 }, bubble)),
        editMenu(), show(editable, input),
      ),
    ),
  )
  effect(() => {
    if (size().height) untracked(() => scroller.own?.heard.add(scrolled))
  })
  effect(() => {
    // 字号、窗口宽度变了，字体和宽度都要重新算。
    fontScale()
    void env.width
    untracked(survey)
  })

  // 方法 ----------------------------------------------------------------------
  const inside = (name: string, ...at: number[]) => {
    const { size } = core.state.doc.content
    if (at.every((pos) => pos >= 0 && pos <= size)) return true
    warnOnce(`RichEditor.${name}`, `RichEditor.${name}：位置 ${at.join('、')} 超出范围（文档是 0 到 ${size}）`)
    return false
  }
  api(props, root, {
    focus, blur: () => field?.blur(),
    docJson: async () => session.doc,
    stateJson: async () => session.state,
    selection: async () => {
      const { anchor, head, from, to, empty } = core.state.selection
      return { kind: core.state.selection.toJSON().type, anchor, head, from, to, empty }
    },
    scrollOffset: async () => ({ x: 0, y: once(scrollY) }),
    setScrollOffset: (p: Point) => Number.isFinite(p?.y) && later(() => (goTo(p.y), true)),
    scrollToPosition(pos: number, options?: { block?: string; animated?: boolean } | null) {
      if (!inside('scrollToPosition', pos)) return
      let animated = options?.animated ?? true
      const place = (y: number, tall: number) => {
        const { height } = once(size)
        const [top, end] = [once(scrollY), y + tall - height]
        return inRange({ start: y, center: (y + end) / 2, end }[options?.block || ''] ?? Math.min(Math.max(top, Math.min(y, end)), Math.max(y, end)))
      }
      later(function go(changed): boolean {
        const at = blockAround(pos)
        const box = nodeBox(pos) || caretBox(pos) || (at >= 0 ? boxOf(tree.of(DOC)[at].id) : null)
        if (!box) {
          if (at < 0) return true
          if (!built(at)) goTo(place(estimate(at), pitches()[at]))
          return false
        }
        const to = place(box.y, box.height)
        if (Math.abs(to - once(scrollY)) < 0.5) return !changed
        // 还在量的时候不开始动画，不然中途换终点。
        if (animated && changed) return false
        const glide = animated && !once(reduceMotion)
        animated = false
        goTo(to, glide)
        if (glide) landing = { at: to, go }
        return glide
      })
    },
    async setDocJson(doc: any) {
      const next = nodeOf(schema, doc)
      core.dispatch(core.state.tr.replaceWith(0, core.state.doc.content.size, next.content).setMeta('origin', 'api').setMeta('preventClearDocument', true))
    },
    insertText: (text: string) => void act(core.state.tr.insertText(String(text)).scrollIntoView(), 'api'),
    setSelection(anchor: number, head: number) {
      if (!inside('setSelection', anchor, head)) return
      const { doc } = core.state
      const node = anchor === head ? doc.nodeAt(head) : null
      act(core.state.tr.setSelection(node && !node.isInline && NodeSelection.isSelectable(node) ? NodeSelection.create(doc, head) : TextSelection.between(doc.resolve(anchor), doc.resolve(head))).scrollIntoView(), 'api')
    },
  })
  return root
}

function alphabetic(n: number): string {
  let out = ''
  for (; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(97 + ((n - 1) % 26)) + out
  return out
}
function roman(n: number): string {
  let out = ''
  for (const [value, digits] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (n >= value) {
    out += digits
    n -= value
  }
  return out
}
