// `Editor`：代码编辑器。
//
// 文字、光标、选区都由自己画，只画看得见的行。打字交给一个看不见的输入框：
// 它的内容和上次比，多出来的字、删掉的字在光标处做一遍（`sink`）。

import { colorScheme, fontScale, reduceMotion, token } from '../../core/env.ts'
import { each } from '../../core/rt.ts'
import { warnOnce } from '../../core/tree.ts'
import { scrollTo } from '../../input/scroll.ts'
import { Clipboard } from '../../services/device.ts'
import { measureAll } from '../../services/measure.ts'
import { formatColor, parseColor, withAlpha } from '../../style/color.ts'
import { highlight, languageOf, loadLanguage, tokenStyle, type Lines, type Token } from '../code/index.ts'
import { MOST_TOKENS } from '../diff/layout.ts'
import { grab } from '../grab.ts'
import { afterAnswer, api, cleanup, computed, effect, host, NO_REF, part, show, signal, untracked, type Accessor, type Node, type Props, type Sheet } from '../parts.ts'
import { overscan, sameRange, slots } from '../slots.ts'
import { sink } from '../sink.ts'
import { completions } from './completion.ts'
import { EditLog } from './edit-log.ts'
import { Layout, type Font, type Piece } from './layout.ts'
import { addFolds, findAll, foldsOf, high, low, mapped, Model, replacement, type Edit, type Fold, type Match, type Position, type Sel } from './model.ts'
import { rulesOf } from './rules.ts'

/** 比它长的行不着色。 */
const LONG_LINE = 20000
/** 记这么多份没有传回来的文本。 */
const UNECHOED = 200
const MATCH = ['#fbbf24', '#d97706']
const WARNING = ['#d97706', '#fbbf24']
const INFO = ['#2563eb', '#60a5fa']
const RULER = 14
type Range = { start: Position; end: Position }
/** 应用给的一段；跟着编辑走，直到应用给出新的。 */
interface Mark { item: any; from: number; to: number }
interface Tags { severity: string | null; unnecessary: boolean; deprecated: boolean }
interface Span { text: string; token: Token | null; tags: Tags | null; looks: number[]; font: Font | null; label: number | null }

const same = (a: any, b: any) => a === b || JSON.stringify(a) === JSON.stringify(b)
const alpha = (color: any, by: number) => formatColor(withAlpha(parseColor(String(color)) || [0, 0, 0, 0], by))
const lf = (text: any) => String(text ?? '').replace(/\r\n?/g, '\n')
const cased = (name: string) => name[0].toUpperCase() + name.slice(1)

export function Editor(props: Props): Node {
  const once = <T>(read: () => T) => untracked(read)
  const tone = (pair: string[]) => pair[colorScheme() === 'dark' ? 1 : 0]
  const looks = (...names: (string | false | null | undefined)[]) => ({
    class: () => names.map((n) => n && props.classes?.[n]).filter(Boolean).join(' '),
    style: () => names.map((n) => n && props.styles?.[n]).filter(Boolean),
  })

  // 文本 ----------------------------------------------------------------------
  const m = new Model(once(() => lf(props.value ?? props.defaultValue)), once(() => rulesOf(props.language)))
  const textRev = signal(0)
  const selRev = signal(0)
  const markRev = signal(0)
  const bump = (s: typeof textRev) => s.update((n) => n + 1)
  effect(() => {
    m.rules = rulesOf(props.language)
    m.tab = Math.max(1, props.tabSize ?? m.rules.size)
    m.hard = props.hardTabs ?? m.rules.hard
    m.autoClose = props.autoClose ?? true
    m.autoIndent = props.autoIndent ?? true
    untracked(() => bump(textRev))
  })
  let known: string | null | undefined
  /** 报告过、应用还没有传回来的文本。传回来的是较早的一份时，后面的还在路上，不能盖掉。 */
  let unechoed: string[] = []
  let echoes = false
  const echoed = (value: string) => {
    if (value === m.text) {
      if (unechoed.length) echoes = true
      unechoed = []
      return true
    }
    // 应用还没有传回来过时，只认最早的一份：不传回来的应用照样能换文本。
    const at = echoes ? unechoed.indexOf(value) : unechoed[0] === value ? 0 : -1
    if (at >= 0) {
      echoes = true
      unechoed.splice(0, at + 1)
      return true
    }
    unechoed = []
    return false
  }
  const take = (value: string | null | undefined) => {
    known = value
    if (value != null && !echoed(lf(value))) act(() => m.replaceAll(lf(value)), { quiet: true, whole: true })
  }
  effect(() => {
    const value = props.value
    untracked(() => take(value))
  })
  /** 应用在同一次操作里先换文本、再调用方法：先把新文本装上。 */
  const caughtUp = <T extends Record<string, any>>(methods: T): T =>
    Object.fromEntries(Object.entries(methods).map(([name, run]) => [name, (...args: any[]) => {
      const value = once(() => props.value)
      if (value !== known) untracked(() => take(value))
      return run(...args)
    }])) as T

  /** 隐藏输入框里的字对不上光标前的文字时，清空它。 */
  const keys = sink()
  const holds = (text: string) => m.main.a === m.main.h && m.text.endsWith(text, m.main.h)

  const spot = (p: Position) => m.offset(p)
  const marksOf = (list: any[] | null | undefined, range: (item: any) => Range): Mark[] => (list || []).map((item) => {
    const [a, b] = [spot(range(item).start), spot(range(item).end)]
    return { item, from: Math.min(a, b), to: Math.max(a, b) }
  })
  let decorations: Mark[] = []
  let diagnostics: Mark[] = []
  let blocks: Mark[] = []
  let ranges: Mark[] | null = null
  let folded: Mark[] = []
  let scope: [number, number][] | null = null
  let link: Mark | null = null
  const lineSpan = (f: Fold): Range => ({ start: { line: f.startLine, column: Infinity }, end: { line: f.endLine, column: Infinity } })
  const given = (read: () => void) => effect(() => {
    read()
    untracked(() => bump(markRev))
  })
  given(() => void (decorations = marksOf(props.decorations, (d) => d.range)))
  given(() => void (diagnostics = marksOf(props.diagnostics, (d) => d.range)))
  given(() => void (blocks = marksOf(props.blocks, (b) => ({ start: { line: b.line, column: 0 }, end: { line: b.line, column: Infinity } }))))
  given(() => void (ranges = props.foldRanges ? marksOf(props.foldRanges, lineSpan) : null))

  /** 上次报告以后的改动（`onChange` 的 `edits`）。 */
  const log = new EditLog(m)
  m.onEdit = (edits, before) => {
    let shift = 0
    for (const e of edits) {
      log.changes.push({ from: e.from + shift, to: e.to + shift, len: e.text.length })
      shift += e.text.length - (e.to - e.from)
    }
    const keep = (x: Mark): Mark => ({ item: x.item, from: mapped(x.from, edits, x.from < x.to), to: Math.max(mapped(x.from, edits, x.from < x.to), mapped(x.to, edits, false)) })
    decorations = decorations.map(keep)
    diagnostics = diagnostics.map(keep)
    blocks = blocks.map((x) => ({ item: x.item, from: mapped(x.from, edits, false), to: mapped(x.from, edits, false) }))
    if (ranges) ranges = ranges.map(keep)
    folded = folded.map(keep).filter((f) => m.lineAt(f.to) > m.lineAt(f.from))
    if (scope) scope = scope.map(([a, b]) => [mapped(a, edits, false), mapped(b, edits, true)])
    link = null
    complete.edited(edits)
    recolor(edits, before)
  }

  /** 做一件会改文本或选区的事，然后通知应用。`whole`：整段文本换掉；`history`：撤销或重做。 */
  function act(run: () => unknown, o: { quiet?: boolean; follow?: boolean; whole?: boolean; history?: boolean } = {}) {
    const [text, sels, folds, logged] = [m.text, m.sels, foldKey(), log.changes.length]
    run()
    const [changed, moved] = [m.text !== text, m.sels !== sels]
    if (o.whole) changed && complete.quit()
    else complete.follow(log.changes.slice(logged), !!o.history)
    if (o.quiet) log.reset(m)
    if (moved || changed) openFolds()
    if (changed) bump(textRev)
    if (moved || changed) bump(selRev)
    if (changed && !o.quiet) {
      if (known != null) unechoed = [...unechoed.slice(1 - UNECHOED), m.text]
      const edits = log.take(m)
      props.onChange?.({ value: m.text, edits })
    }
    if (moved) props.onSelectionChange?.({ selections: selections() })
    if (foldKey() !== folds) props.onFoldChange?.({ folds: foldList() })
    if (moved || changed) {
      keys.settle(holds)
      complete.moved(changed)
    }
    if ((moved || changed) && o.follow !== false && !o.quiet) afterAnswer(() => reveal(m.main.h))
    return changed || moved
  }
  const selections = () => m.sels.map((s) => ({ anchor: m.position(s.a), head: m.position(s.h) }))
  const readOnly = () => once(() => !!props.readOnly)

  // 着色 ----------------------------------------------------------------------
  let marks: Lines = []
  const colorRev = signal(0)
  let painting: any
  cleanup(() => clearTimeout(painting))
  const paint = () => {
    clearTimeout(painting)
    const id = once(() => languageOf(props.language))
    if (!id || !once(() => props.highlighting ?? true)) marks = []
    else {
      const loading = loadLanguage(id)
      if (loading) return void loading.then(() => (painting = setTimeout(paint)))
      const long = m.text.length > LONG_LINE && m.text.split('\n').some((line) => line.length > LONG_LINE)
      marks = highlight(id, long ? m.text.split('\n').map((line) => (line.length > LONG_LINE ? '' : line)).join('\n') : m.text) || []
    }
    bump(colorRev)
  }
  effect(() => {
    void [props.language, props.highlighting]
    untracked(paint)
  })
  /** 长文本不能每打一个字都全部重新着色：先让旧的颜色跟着文本走，停一下再着色。 */
  function recolor(edits: Edit[], before: { text: string; starts: number[] }) {
    if (m.text.length < 12000) return paint()
    for (const e of [...edits].reverse()) {
      let line = before.starts.length - 1
      while (before.starts[line] > e.from) line--
      const removed = before.text.slice(e.from, e.to).split('\n').length - 1
      const added = e.text.split('\n').length - 1
      const column = e.from - before.starts[line]
      const shift = e.text.length - (e.to - e.from)
      const own = marks[line] || []
      const next = removed || added ? own.filter(([, to]) => to <= column) : own.filter(([from, to]) => to <= column || from >= column + e.to - e.from || (from < column && to > column + e.to - e.from)).map(([from, to, name]): [number, number, Token] => (to <= column ? [from, to, name] : from >= column ? [from + shift, to + shift, name] : [from, to + shift, name]))
      while (marks.length <= line + removed) marks.push([])
      marks.splice(line, removed + 1, next, ...Array.from({ length: added }, () => []))
    }
    clearTimeout(painting)
    painting = setTimeout(paint, 160)
  }

  // 折叠 ----------------------------------------------------------------------
  const foldable = computed<Fold[]>(() => {
    textRev()
    markRev()
    if (!(props.folding ?? true)) return []
    return ranges ? ranges.map((r) => ({ startLine: m.lineAt(r.from), endLine: m.lineAt(r.to) })).filter((f) => f.endLine > f.startLine) : foldsOf(m)
  })
  const foldRev = signal(0)
  const foldList = (): Fold[] => folded.map((f) => ({ startLine: m.lineAt(f.from), endLine: m.lineAt(f.to) })).sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine)
  const foldKey = () => JSON.stringify(foldList())
  const setFolds = (list: Fold[], tell = true) => {
    const before = foldKey()
    const seen = new Set<string>()
    folded = marksOf(list.filter((f) => f.endLine > f.startLine && f.startLine >= 0 && f.startLine < m.lines && !seen.has(`${f.startLine},${f.endLine}`) && seen.add(`${f.startLine},${f.endLine}`)), lineSpan)
    if (foldKey() === before) return
    // 光标在折起来的地方时，移到首行的末尾。
    const hides = (pos: number) => folded.find((f) => pos > f.from && pos <= f.to)
    if (m.sels.some((s) => hides(s.h) || hides(s.a))) {
      m.select(m.sels.map((s) => ({ a: hides(s.a)?.from ?? s.a, h: hides(s.h)?.from ?? s.h })))
      keys.settle(holds)
      bump(selRev)
      props.onSelectionChange?.({ selections: selections() })
    }
    bump(foldRev)
    if (tell) props.onFoldChange?.({ folds: foldList() })
  }
  /** 光标到了折叠里面：打开它。 */
  function openFolds() {
    const hit = (f: Mark) => m.sels.some((s) => (s.h > f.from && s.h <= f.to) || (s.a > f.from && s.a <= f.to))
    if (!folded.some(hit)) return
    folded = folded.filter((f) => !hit(f))
    bump(foldRev)
  }
  const show1 = (line: number) => {
    const pos = m.starts[line]
    if (!folded.some((f) => pos > f.from && pos <= f.to)) return
    setFolds(foldList().filter((f) => !(line > f.startLine && line <= f.endLine)))
  }
  const foldAt = (line: number) => once(foldable).filter((f) => f.startLine <= line && f.endLine >= line).pop()
  const isFolded = (line: number) => folded.some((f) => m.lineAt(f.from) === line)
  const inside = (outer: Fold) => once(foldable).filter((f) => f.startLine >= outer.startLine && f.endLine <= outer.endLine)
  const fold = (line: number, how: 'fold' | 'unfold' | 'toggle', deep = false) => {
    const f = once(foldable).find((x) => x.startLine === line) || (how !== 'toggle' ? foldAt(line) : undefined) || foldList().find((x) => x.startLine === line)
    if (!f) return
    const on = how === 'toggle' ? !isFolded(f.startLine) : how === 'fold'
    const list = deep ? [f, ...inside(f)] : [f]
    setFolds(on ? addFolds(foldList(), list) : foldList().filter((x) => !list.some((y) => y.startLine === x.startLine)))
  }

  // 排版 ----------------------------------------------------------------------
  const font = computed(() => ({ fontSize: props.fontSize ?? 13, fontFamily: props.fontFamily || String(token('font-mono') || 'ui-monospace, Menlo, Consolas, monospace'), fontWeight: 'normal' }), { equals: same })
  const lh = computed(() => Math.max(1, (props.lineHeight ?? 20) * fontScale()))
  const view = signal({ width: 0, height: 0 }, { equals: same })
  const room = signal(0)
  const labels = signal<ReadonlyMap<number, number>>(new Map())
  const pieces = computed(() => {
    textRev()
    markRev()
    const out = new Map<number, Piece[]>()
    decorations.forEach((d, index) => {
      const { fontFamily, fontSize, fontWeight, label } = d.item
      const own: Font | null = fontFamily || fontSize || fontWeight ? { fontFamily, fontSize, fontWeight } : null
      if (!own && !label && !d.item.class && !d.item.style && !d.item.token) return
      for (let line = m.lineAt(d.from); line <= m.lineAt(d.to); line++) {
        const start = m.starts[line]
        const [from, to] = [Math.max(0, d.from - start), Math.min(m.end(line), d.to) - start]
        if (to <= from && !label) continue
        if (!out.has(line)) out.set(line, [])
        out.get(line).push({ from, to, index, font: own, label: label || null })
      }
    })
    return out
  })
  const focused = signal(false)
  const opened = computed<ReadonlySet<number>>(() => {
    markRev()
    selRev()
    if (!focused()) return new Set()
    return new Set(decorations.map((d, i) => (d.item.label && d.from < d.to && m.sels.some((s) => high(s) >= d.from && low(s) <= d.to) ? i : -1)).filter((i) => i >= 0))
  }, { equals: (a, b) => a.size === b.size && [...a].every((i) => b.has(i)) })
  const layout = computed(() => {
    textRev()
    markRev()
    foldRev()
    return new Layout({
      model: m, font: font(), scale: fontScale(), lineHeight: lh(), width: props.softWrap ? room() : 0, folded: foldList(), pieces: pieces(), labels: labels(), open: opened(),
      blocks: blocks.map((b, index) => ({ index, line: m.lineAt(b.from), above: b.item.placement === 'above', height: Math.max(0, +b.item.height || 0) })),
    })
  })
  const grows = () => props.minRows != null || props.maxRows != null
  const beyond = computed(() => {
    const by = props.scrollBeyondLastLine ?? true
    if (grows() || by === false) return 0
    const most = Math.max(0, view().height - lh())
    return by === true ? most : Math.min(most, Number(by) * lh())
  })
  const extent = () => layout().height + beyond()
  /** 内容比编辑器矮时，下面的空白也能点。 */
  const filled = () => Math.max(extent(), view().height)

  // 滚动 ----------------------------------------------------------------------
  let scroller: Node = null
  let side: Node = null
  let box: Node = null
  const scrollY = signal(0)
  const scrollX = signal(0)
  const range = computed<[number, number]>(() => {
    const l = layout()
    const height = view().height || lh() * 40
    return overscan([l.rowAt(scrollY()), Math.min(l.rows.length, l.rowAt(scrollY() + height) + 1)], l.rows.length)
  }, { equals: sameRange })
  const visible = slots(range)
  let pending: (() => void) | null = null
  const goTo = (x: number, y: number, animated = false) => untracked(() => {
    y = Math.min(Math.max(0, extent() - view().height), Math.max(0, y))
    if (Math.abs(y - scrollY()) >= 0.5) {
      if (!animated) scrollY.set(y)
      scrollTo(scroller, 0, y, animated && !reduceMotion())
    }
    if (side?.mounted && Math.abs(x - scrollX()) >= 0.5) {
      if (!animated) scrollX.set(Math.max(0, x))
      scrollTo(side, Math.max(0, x), 0, animated && !reduceMotion())
    }
  })
  const pointOf = (pos: number) => untracked(() => {
    const l = layout()
    const { line, column } = m.position(pos)
    const row = l.rows[l.rowOf(line, column)]
    return { row, x: row.line === line ? l.xOf(row, column) : l.xOf(row, row.to), y: row.top }
  })
  /** 让一个位置看得见。 */
  function reveal(pos: number, center = false) {
    untracked(() => {
      if (!view().height) return void (pending = () => reveal(pos, center))
      const { x, y, row } = pointOf(pos)
      const [top, height] = [scrollY(), view().height]
      const spare = Math.min(Math.max(0, props.cursorSurroundingLines ?? 1) * lh(), Math.max(0, (height - row.height) / 2))
      const to = center ? y - (height - row.height) / 2 : y - spare < top ? y - spare : y + row.height + spare > top + height ? y + row.height + spare - height : top
      const [left, width] = [scrollX(), room()]
      goTo(x < left + 8 ? x - 24 : x > left + width - 16 ? x - width + 32 : left, to)
    })
  }
  effect(() => {
    if (!view().height || !pending) return
    const go = pending
    pending = null
    afterAnswer(go)
  })
  // 键盘弹出来，编辑器变矮：光标还要看得见。
  let tall = 0
  effect(() => {
    const { height } = view()
    if (height < tall && untracked(focused)) afterAnswer(() => reveal(m.main.h))
    tall = height
  })

  // 打字 ----------------------------------------------------------------------
  let field: Node | null = null
  const typed = ({ value: text }: { value: string }) => {
    const { gone, length, added, word } = keys.read(lf(text), holds)
    if (readOnly() || (!gone && !added) || (added && complete.typing(added, gone))) return keys.settle(holds)
    act(() => {
      if (word) m.run('deleteWordLeft')
      else if (length && (added || gone > 1)) m.replaceBefore(length, added)
      else if (!added) for (let i = 0; i < gone; i++) m.backspace()
      else if (added.length > 1 && added.includes('\n')) m.insert(added)
      else m.type(added)
    })
    complete.typed(added, gone)
  }
  const input = () =>
    part({
      tag: 'input', multiline: true, __keep: true, ref: (n: Node) => void (field = n),
      value: keys.value, onChange: typed, autoCorrect: false, autoCapitalize: 'none', caret: false, autoFocus: once(() => props.autoFocus),
      accessibilityLabel: () => props.accessibilityLabel,
      onFocus() {
        focused.set(true)
        props.onFocus?.()
        afterAnswer(() => reveal(m.main.h))
      },
      onBlur() {
        focused.set(false)
        keys.fill()
        complete.quit()
        props.onBlur?.()
      },
      __base: () => {
        selRev()
        const l = layout()
        const { line, column } = m.position(m.main.h)
        return { position: 'absolute', left: 0, right: 0, top: l.rows[l.rowOf(line, column)].top, height: lh(), opacity: 0, zIndex: -1, pointerEvents: 'none', color: 'transparent' }
      },
    })
  const focus = () => {
    if (!readOnly()) afterAnswer(() => field?.focus())
  }

  // 点按 ----------------------------------------------------------------------
  const posAt = (x: number, y: number) => untracked(() => {
    const l = layout()
    const row = l.rows[l.rowAt(Math.max(0, y))]
    return m.starts[row.line] + (y < 0 ? row.from : l.columnAt(row, x))
  })
  const inRoom = (y: number) => once(() => !!props.renderBlock && layout().rooms.some((r) => y >= r.top && y < r.top + r.height))
  const pageRect = () => box?.rect || { left: 0, top: 0, width: 0, height: 0 }
  const menuFor = (e: any) => {
    if (!props.onContextMenu) return
    const s = m.main
    const page = pageRect()
    const [a, b] = [pointOf(low(s)), pointOf(high(s))]
    const wide = a.row !== b.row
    const rect = { x: page.left + (wide ? 0 : a.x), y: page.top + a.y, width: wide ? page.width : b.x - a.x, height: b.y + b.row.height - a.y }
    if (s.a === s.h) props.onContextMenu({ position: m.position(s.h), x: e.pagePosition.x, y: e.pagePosition.y })
    else props.onContextMenu({ position: m.position(posAt(e.position.x, e.position.y)), x: rect.x + rect.width / 2, y: rect.y, selection: rect })
  }
  const pickWord = (pos: number) => act(() => {
    const [a, h] = m.wordAt(pos)
    m.select([{ a, h }])
  }, { follow: false })
  const press = (e: any) => {
    const { x, y } = e.position
    if (inRoom(y)) return
    const pos = posAt(x, y)
    const clicks = e.clickCount || 1
    const on = once(focused) && m.main.a !== m.main.h && pos > low(m.main) && pos < high(m.main)
    if (clicks === 2) pickWord(pos)
    else if (clicks > 2) act(() => {
      const line = m.lineAt(pos)
      m.select([{ a: m.starts[line], h: Math.min(m.text.length, m.end(line) + 1) }])
    }, { follow: false })
    else if (!on) act(() => m.select([{ a: pos, h: pos }]), { follow: false })
    m.seal()
    focus()
    if (clicks > 1 || on) menuFor(e)
    const { row } = pointOf(pos)
    if (props.onTextPress && y < row.top + row.height && x <= once(() => layout().xOf(row, row.to))) {
      props.onTextPress({ position: m.position(pos), offset: pos, range: wordRange(pos), pagePosition: e.pagePosition, modifiers: e.modifiers, clicks })
    }
  }
  const hold = (e: any) => {
    if (inRoom(e.position.y)) return
    pickWord(posAt(e.position.x, e.position.y))
    focus()
    menuFor(e)
  }
  const wordRange = (pos: number): Range => {
    const [a, b] = m.wordAt(pos)
    return { start: m.position(a), end: m.position(b) }
  }

  // 查找 ----------------------------------------------------------------------
  effect(() => {
    const on = !!props.search?.inSelection
    untracked(() => {
      if (!on) scope = null
      else if (!scope) {
        const picked = m.sels.filter((s) => s.a !== s.h).map((s): [number, number] => [low(s), high(s)])
        const line = m.lineAt(m.main.h)
        scope = picked.length ? picked : [[m.starts[line], m.end(line)]]
      }
      bump(markRev)
    })
  })
  const query = computed(() => (props.search?.query ? { ...props.search } : null), { equals: same })
  const found = computed(() => {
    textRev()
    markRev()
    return findAll(m.text, query(), query()?.inSelection ? scope : null)
  })
  const current = computed(() => {
    selRev()
    const at = found().matches.findIndex((x) => x.from === low(m.main) && x.to === high(m.main))
    return at < 0 ? null : at
  })
  const result = computed(() => ({ count: found().matches.length, current: current(), error: found().error }), { equals: same })
  let told: any = { count: 0, current: null, error: null }
  effect(() => {
    const next = result()
    if (same(told, next)) return
    told = next
    untracked(() => props.onSearchChange?.({ result: next }))
  })
  const step = (by: 1 | -1) => {
    const { matches } = once(found)
    if (!matches.length) return
    const next = by > 0 ? matches.find((x) => x.from >= high(m.main) && !(x.from === low(m.main) && x.to === high(m.main))) || matches[0] : [...matches].reverse().find((x) => x.to <= low(m.main) && x.from < low(m.main)) || matches[matches.length - 1]
    act(() => m.select([{ a: next.from, h: next.to }]))
    focused() || afterAnswer(() => reveal(next.from))
  }
  const swap = (x: Match, text: string) => ({ from: x.from, to: x.to, text: replacement(x, text, !!once(query)?.regex) })

  // 命令 ----------------------------------------------------------------------
  let definitions = 0
  const boundsAt = (from: number, to: number) => {
    const page = pageRect()
    const [a, b] = [pointOf(from), pointOf(to)]
    const outer = root.rect || { left: 0, top: 0 }
    const one = (x: number, y: number, width: number, height: number) => ({
      bounds: { origin: { x: page.left - outer.left + x, y: page.top - outer.top + y }, size: { width, height } },
      pageBounds: { origin: { x: page.left + x, y: page.top + y }, size: { width, height } },
    })
    if (a.row === b.row) return [one(a.x, a.y, b.x - a.x, a.row.height)]
    const l = once(layout)
    const rows = l.rows.slice(l.rows.indexOf(a.row), l.rows.indexOf(b.row) + 1)
    return rows.map((r) => {
      const start = r === a.row ? a.x : 0
      return one(start, r.top, (r === b.row ? b.x : l.xOf(r, r.to)) - start, r.height)
    })
  }
  const caretBounds = async () => {
    await measureAll([root, box].filter((n) => n?.mounted))
    return root.rect && once(view).height ? { ...boundsAt(m.main.h, m.main.h)[0] } : null
  }
  let copied = ''
  const edits = /^(delete|newline|indent|outdent|toggle|sort|transform|trim|moveLines|duplicateLines|join|transpose|undo$|redo$|cut$|paste$)/
  const run = (name: string) => {
    if (edits.test(name) && readOnly()) return
    switch (name) {
      case 'fold': case 'unfold': return m.sels.forEach((s) => fold(m.lineAt(s.h), name))
      case 'foldRecursive': case 'unfoldRecursive': return m.sels.forEach((s) => fold(m.lineAt(s.h), name === 'foldRecursive' ? 'fold' : 'unfold', true))
      case 'foldAll': return setFolds(addFolds(foldList(), once(foldable)))
      case 'unfoldAll': return setFolds([])
      case 'foldSelection': return setFolds(addFolds(foldList(), m.sels.map((s) => ({ startLine: m.lineAt(low(s)), endLine: m.lineAt(high(s)) }))))
      case 'findNext': return step(1)
      case 'findPrevious': return step(-1)
      case 'findWithSelection': {
        const [a, b] = m.main.a === m.main.h ? m.wordAt(m.main.h) : [low(m.main), high(m.main)]
        if (b > a) props.onFindWithSelection?.({ query: m.text.slice(a, b) })
        return
      }
      case 'copy': case 'cut': {
        const { text, whole } = m.copied()
        copied = whole ? text : ''
        void Clipboard.writeText(text)
        if (name === 'cut') act(() => (whole ? m.run('deleteLine') : m.insert('')))
        return
      }
      case 'paste': return void Clipboard.readText().then((text) => {
        text = lf(text)
        if (!text) return
        props.onPaste?.({ text, html: null, files: [], tooLarge: [], uris: [] })
        if ((props.pasteBehavior ?? 'insert') === 'insert') act(() => m.paste(text, text === copied))
      })
      case 'showCompletions': return complete.ask('invoked')
      case 'goToDefinition': {
        const pos = m.main.h
        return void props.onDefinitionRequest?.({ id: ++definitions, position: m.position(pos), offset: pos, range: wordRange(pos), trigger: 'key' })
      }
      case 'showCodeActions': return void caretBounds().then((bounds) => props.onCodeActionRequest?.({ range: { start: m.position(low(m.main)), end: m.position(high(m.main)) }, position: m.position(m.main.h), bounds }))
    }
    const page = Math.max(1, Math.floor(once(view).height / once(lh)) - 1)
    act(() => m.run(name, page) === null && warnOnce(`editor.run:${name}`, `Editor.run：没有命令 ${name}`), { history: name === 'undo' || name === 'redo' })
  }

  // 补全 ----------------------------------------------------------------------
  const complete = completions(props, {
    model: m, act, looks, focused, readOnly,
    anchor: async (pos: number) => {
      await measureAll([box].filter((n) => n?.mounted))
      return boundsAt(pos, pos)[0].pageBounds
    },
    cell: () => layout().cell, lineHeight: lh, font,
    changed: () => bump(selRev),
  })

  // 画 ------------------------------------------------------------------------
  const rowOf = (index: number) => (index < 0 ? undefined : layout().rows[index])
  const place = (index: Accessor<number>): Sheet => {
    const row = rowOf(index())
    return row ? { position: 'absolute', left: 0, right: 0, top: row.top, height: row.height } : { display: 'none' }
  }
  const activeLines = computed(() => {
    selRev()
    textRev()
    return m.sels.map((s) => m.lineAt(s.h))
  }, { equals: same })
  const severity = (name: string) => (name === 'warning' ? tone(WARNING) : name === 'info' ? tone(INFO) : name === 'hint' ? token('muted-foreground') : token('destructive'))

  // 行号栏 ----
  const strip = computed(() => {
    markRev()
    return decorations.some((d) => d.item.gutter) ? props.gutterDecorationsWidth ?? 3 : 0
  })
  /** 应用给的行号文字：只问看得见的行、第一行和最后一行。 */
  const numbers = computed<Map<number, string> | null>(() => {
    const read = props.lineNumbers
    if (typeof read !== 'function') return null
    textRev()
    const rows = layout().rows
    const lines = new Set([0, m.lines - 1])
    for (let i = range()[0]; i < range()[1]; i++) if (rows[i]?.first) lines.add(rows[i].line)
    return untracked(() => new Map([...lines].map((line) => [line, String(read(line) ?? '')])))
  }, { equals: (a, b) => a === b || (!!a && !!b && a.size === b.size && [...a].every(([line, text]) => b.get(line) === text)) })
  let widestNumber: { fn: any; lines: number; texts: Map<number, string>; width: number } | null = null
  const numberWidth = computed(() => {
    textRev()
    if (!(props.lineNumbers ?? true)) return 0
    const l = layout()
    const texts = numbers()
    if (!texts) return Math.ceil(l.cell * Math.max(2, String(m.lines).length))
    // 只在文字、函数或行数变了时变窄：跟着滚动变宽变窄，折行也会跟着变。
    const now = Math.max(...[...texts].map(([, text]) => l.width(text, {})))
    const kept = widestNumber && widestNumber.fn === props.lineNumbers && widestNumber.lines === m.lines && [...texts].every(([line, text]) => (widestNumber.texts.get(line) ?? text) === text)
    widestNumber = { fn: props.lineNumbers, lines: m.lines, texts, width: kept ? Math.max(widestNumber.width, now) : now }
    return Math.ceil(Math.max(l.cell * 2, widestNumber.width))
  })
  const foldWidth = () => ((props.folding ?? true) ? lh() : 0)
  const gutterMarks = (index: Accessor<number>) => each(
    computed(() => {
      textRev()
      markRev()
      const row = rowOf(index())
      if (!row) return []
      const end = row.folded ? foldList().find((f) => f.startLine === row.line)?.endLine ?? row.line : row.line
      return decorations.flatMap((d, i) => {
        if (!d.item.gutter) return []
        const [a, b] = [m.lineAt(d.from), m.lineAt(d.to)]
        if (d.item.gutter.placement === 'before') return a >= row.line && a <= end && row.first ? [{ i, how: 'top' }] : a === m.lines && row.last ? [{ i, how: 'bottom' }] : []
        // 到下一行行首为止的范围不算那一行。
        const last = b > a && d.to === m.starts[b] ? b - 1 : b
        return a <= end && last >= row.line ? [{ i, how: 'row' }] : []
      })
    }, { equals: same }),
    (item: any) => {
      const { i, how } = untracked(item) as { i: number; how: string }
      return part({
        pointerEvents: 'none', class: () => (markRev(), decorations[i]?.item.gutter?.class), style: () => (markRev(), decorations[i]?.item.gutter?.style),
        __base: () => ({ position: 'absolute', left: 0, width: strip(), backgroundColor: token('foreground'), ...(how === 'row' ? { top: 0, bottom: 0 } : how === 'top' ? { top: -1, height: 2 } : { bottom: -1, height: 2 }) }),
      })
    },
    (item: any) => `${item.i}${item.how}`,
  )
  const gutterRow = (index: Accessor<number>) => {
    const info = computed(() => {
      textRev()
      foldRev()
      const row = rowOf(index())
      if (!row?.first) return { number: '', active: false, line: -1, fold: null as boolean | null }
      const can = foldable().some((f) => f.startLine === row.line) || isFolded(row.line)
      return { number: numbers() ? numbers().get(row.line) ?? '' : String(row.line + 1), active: activeLines().includes(row.line), line: row.line, fold: can ? isFolded(row.line) : null }
    }, { equals: same })
    return part(
      { __base: () => ({ ...place(index), flexDirection: 'row', alignItems: 'center', paddingLeft: strip() }) },
      gutterMarks(index),
      show(() => props.lineNumbers ?? true, () => part({
        tag: 'text', class: () => looks('lineNumber', info().active && 'activeLineNumber').class(), style: () => looks('lineNumber', info().active && 'activeLineNumber').style(),
        __base: () => ({ width: numberWidth(), textAlign: 'right', lineHeight: lh() / fontScale(), color: token(info().active ? 'foreground' : 'muted-foreground') }),
        focusable: false,
        onPress: () => {
          const { line } = untracked(info)
          if (line >= 0) props.onLineNumberPress?.({ line })
        },
      }, () => info().number)),
      show(() => props.folding ?? true, () => part(
        { __base: () => ({ width: lh(), height: lh(), alignItems: 'center', justifyContent: 'center' }), focusable: false, onPress: () => untracked(info).fold !== null && fold(untracked(info).line, 'toggle') },
        show(() => info().fold !== null, () => part({
          ...looks('foldMarker'),
          __base: () => {
            const size = Math.round(lh() * 0.3)
            const by = -Math.round((size * Math.SQRT2) / 4)
            return { width: size, height: size, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: token('muted-foreground'), transform: info().fold ? [{ translateX: by }, { rotate: '-45deg' }] : [{ translateY: by }, { rotate: '45deg' }] }
          },
        })),
      )),
    )
  }
  const gutter = () => part(
    { ...looks('gutter'), __base: { flexShrink: 0, alignSelf: 'stretch', paddingLeft: 12, paddingRight: 4 } },
    part({ __base: () => ({ position: 'relative', width: strip() + numberWidth() + foldWidth(), height: layout().height }) }, each(visible.list, (slot: any) => gutterRow(visible.item(untracked(slot))))),
  )

  // 一行文字 ----
  const spansOf = (index: number): Span[] => {
    const l = layout()
    const row = l.rows[index]
    if (!row) return []
    const text = m.line(row.line)
    const own = l.o.pieces.get(row.line) || []
    const start = m.starts[row.line]
    const problems = diagnostics.filter((d) => d.to >= start && d.from <= start + text.length).map((d) => ({ from: d.from - start, to: d.to - start, item: d.item }))
    let tokens = (marks[row.line] || []).filter(([a, b]) => b > row.from && a < row.to)
    if (tokens.length > MOST_TOKENS) tokens = []
    let next = 0
    const out: Span[] = []
    for (const s of l.segments(row.line, row.from, row.cut ?? row.to)) {
      if (s.label) {
        out.push({ text: text.slice(s.from, s.to), token: null, tags: null, looks: [], font: own.find((p) => p.font && p.from <= s.from && p.to >= s.to)?.font || null, label: s.label.index })
        continue
      }
      const cuts = new Set([s.from, s.to])
      for (const [a, b] of tokens) cuts.add(a).add(b)
      for (const p of [...own, ...problems]) cuts.add(p.from).add(p.to)
      const at = [...cuts].filter((c) => c >= s.from && c <= s.to).sort((a, b) => a - b)
      for (let i = 0; i + 1 < at.length; i++) {
        const [a, b] = [at[i], at[i + 1]]
        const over = own.filter((p) => p.from <= a && p.to >= b && !p.label)
        const hits = problems.filter((p) => p.from <= a && p.to >= b).map((p) => p.item)
        const given = [...over].reverse().map((p) => decorations[p.index].item.token).find(Boolean)
        const tagged = (name: string) => hits.some((d) => d.tags?.includes(name))
        const worst = ['error', 'warning', 'info', 'hint'].find((name) => hits.some((d) => (d.severity ?? 'error') === name && !(name === 'hint' && d.tags?.length))) || null
        const sized = over.filter((p) => p.font)
        while (next < tokens.length && tokens[next][1] <= a) next++
        const token = tokens[next]?.[0] <= a ? tokens[next][2] : null
        out.push({
          text: l.expand(text, a, b), token: given || token,
          tags: hits.length ? { severity: worst, unnecessary: tagged('unnecessary'), deprecated: tagged('deprecated') } : null,
          looks: over.map((p) => p.index), font: sized.length ? Object.assign({}, ...sized.map((p) => Object.fromEntries(Object.entries(p.font).filter(([, v]) => v != null)))) : null, label: null,
        })
      }
    }
    return out
  }
  const spanView = (s: Span) => {
    const item = (i: number) => decorations[i]?.item
    if (s.label !== null) {
      const i = s.label
      return part(
        { pointerEvents: 'none', onLayout: ({ bounds }: any) => Math.abs((untracked(labels).get(i) ?? -1) - bounds.size.width) >= 0.5 && labels.set(new Map(untracked(labels)).set(i, bounds.size.width)), __base: () => ({ verticalAlign: 'middle', lineHeight: 'normal', ...(s.font || {}) }) },
        part({ class: () => item(i)?.labelClass, style: () => item(i)?.labelStyle }, part({ tag: 'text', __base: { numberOfLines: 1 } }, item(i)?.label || '')),
      )
    }
    const { tags } = s
    const names = tags ? [tags.severity && `diagnostic${cased(tags.severity)}`, tags.unnecessary && 'unnecessaryText', tags.deprecated && 'deprecatedText'] : []
    const own = looks(...names)
    if (!s.token && !tags && !s.looks.length && !s.font) return s.text
    return part({
      tag: 'text',
      class: () => [own.class(), ...s.looks.map((i) => item(i)?.class)].filter(Boolean).join(' '),
      style: () => [...own.style(), ...s.looks.map((i) => item(i)?.style)].filter(Boolean),
      __base: () => ({
        ...(s.token ? tokenStyle(s.token) : {}), ...(s.font || {}),
        ...(tags?.unnecessary ? { color: token('muted-foreground') } : {}),
        ...(tags?.severity ? { textDecorationLine: tags.deprecated ? 'underline line-through' : 'underline', textDecorationStyle: 'wavy', textDecorationColor: severity(tags.severity), textDecorationThickness: 1 } : tags?.deprecated ? { textDecorationLine: 'line-through' } : {}),
      }),
    }, s.text)
  }
  const lineRow = (index: Accessor<number>) => {
    const spans = computed(() => {
      textRev()
      markRev()
      colorRev()
      return spansOf(index())
    }, { equals: same })
    const over = computed(() => {
      textRev()
      markRev()
      const row = rowOf(index())
      if (!row) return []
      return decorations.flatMap((d, i) => {
        if (!d.item.lineClass && !d.item.lineStyle) return []
        const [a, b] = [m.lineAt(d.from), m.lineAt(d.to)]
        return row.line >= a && row.line <= (b > a && d.to === m.starts[b] ? b - 1 : b) ? [i] : []
      })
    }, { equals: same })
    const item = (i: number) => (markRev(), decorations[i]?.item)
    return part(
      {
        class: () => [looks('line').class(), ...over().map((i) => item(i)?.lineClass)].filter(Boolean).join(' '),
        style: () => [...looks('line').style(), ...over().map((i) => item(i)?.lineStyle)].filter(Boolean),
        __base: () => ({ ...place(index), lineHeight: (rowOf(index())?.height ?? lh()) / fontScale() }),
      },
      part({ tag: 'text', pointerEvents: 'box-none', __base: { position: 'absolute', top: 0, left: 0, noWrap: true, numberOfLines: 1, overflow: 'visible' } }, () => spans().map(spanView), show(() => rowOf(index())?.cut, () => part({ tag: 'text', __base: () => ({ color: token('muted-foreground') }) }, '⋯')), show(() => rowOf(index())?.folded, () =>
        part({ tag: 'text', ...looks('foldPlaceholder'), __base: () => ({ color: token('muted-foreground') }), focusable: false, onPress: () => fold(untracked(() => rowOf(index()).line), 'unfold') }, ' ⋯ '))),
    )
  }

  // 底下和上面的色块 ----
  interface Rect { x: number; y: number; w: number; h: number; key: string }
  const rects = (read: () => Rect[], draw: (r: Accessor<Rect>, key: string) => Node) => each(computed(read, { equals: same }), (r: Accessor<Rect>) => draw(r, untracked(r).key), (r: any, i: any) => `${r.key}${i}`)
  const at = (r: Accessor<Rect>): Sheet => ({ position: 'absolute', left: r().x, top: r().y, width: r().w, height: r().h })
  /** 看得见的行里，`[from, to)` 占的方块；跨行时行尾多出一点，表示选中了换行。 */
  const areas = (from: number, to: number, key: string, newline = false): Rect[] => {
    const l = layout()
    const [first, last] = range()
    const out: Rect[] = []
    for (let i = first; i < last; i++) {
      const row = l.rows[i]
      if (!row) break
      const start = m.starts[row.line]
      const [a, b] = [Math.max(from, start + row.from), Math.min(to, start + row.to)]
      const past = newline && row.last && to > start + row.to && from <= start + row.to
      if (a > b || (a === b && !past)) continue
      const x = l.xOf(row, a - start)
      out.push({ x, y: row.top, w: l.xOf(row, b - start) - x + (past ? l.cell / 2 : 0), h: row.height, key })
    }
    return out
  }
  const active = () => rects(() => {
    if (!(props.activeLine ?? true)) return []
    const l = layout()
    const [first, last] = range()
    return l.rows.slice(first, last).filter((r) => activeLines().includes(r.line)).map((r) => ({ x: 0, y: r.top, w: 0, h: r.height, key: 'l' }))
  }, (r) => part({ ...looks('activeLine'), pointerEvents: 'none', __base: () => ({ position: 'absolute', left: 0, right: 0, top: r().y, height: r().h, backgroundColor: alpha(token('muted'), 0.6) }) }))
  const guides = () => rects(() => {
    if (!(props.indentGuides ?? true)) return []
    textRev()
    const l = layout()
    const [first, last] = range()
    const depth = (line: number) => {
      const text = m.line(line)
      return text.trim() ? m.columns(text.match(/^[ \t]*/)[0]) : -1
    }
    const near = (line: number, by: number) => {
      for (let i = line + by, n = 0; i >= 0 && i < m.lines && n < 200; i += by, n++) if (depth(i) >= 0) return depth(i)
      return 0
    }
    const open: (Rect | null)[] = []
    const out: Rect[] = []
    for (let i = first; i < last; i++) {
      const row = l.rows[i]
      if (!row) break
      const own = depth(row.line)
      const levels = Math.ceil((own >= 0 ? own : Math.min(near(row.line, -1), near(row.line, 1))) / m.tab)
      open.length = Math.max(levels, 0)
      for (let level = 0; level < levels; level++) {
        const last1 = open[level]
        if (last1 && last1.y + last1.h === row.top) last1.h += row.height
        else out.push((open[level] = { x: level * m.tab * l.cell, y: row.top, w: 1, h: row.height, key: 'g' }))
      }
    }
    return out
  }, (r) => part({ ...looks('indentGuide'), pointerEvents: 'none', __base: () => ({ ...at(r), backgroundColor: token('border') }) }))
  const matchAreas = () => rects(() => {
    const now = current()
    const l = layout()
    const [first, last] = range()
    if (!l.rows[first]) return []
    const [from, to] = [m.starts[l.rows[first].line], m.end(l.rows[Math.min(last, l.rows.length) - 1].line)]
    return found().matches.flatMap((x, i) => (x.to >= from && x.from <= to ? areas(x.from, x.to, i === now ? 'c' : 'm') : []))
  }, (r, key) => part({ ...looks('searchMatch', key === 'c' && 'currentSearchMatch'), pointerEvents: 'none', __base: () => ({ ...at(r), backgroundColor: alpha(tone(MATCH), key === 'c' ? 0.55 : 0.25) }) }))
  const picked = () => rects(() => {
    selRev()
    textRev()
    return m.sels.flatMap((s) => (s.a === s.h ? [] : areas(low(s), high(s), 's', true)))
  }, (r) => part({ ...looks('selection'), pointerEvents: 'none', __base: () => ({ ...at(r), backgroundColor: token('selection') ?? alpha(token('primary'), 0.22) }) }))
  const pairs = () => rects(() => {
    selRev()
    textRev()
    if (!focused()) return []
    return m.sels.flatMap((s) => (s.a === s.h ? (m.brackets(s.h) || []).flatMap((i) => areas(i, i + 1, 'b')) : []))
  }, (r) => part({ ...looks('matchingBracket'), pointerEvents: 'none', __base: () => ({ ...at(r), borderWidth: 1, borderColor: alpha(token('muted-foreground'), 0.6) }) }))
  const spaces = () => show(() => props.showWhitespaces, () => rects(() => {
    textRev()
    const l = layout()
    const [first, last] = range()
    return l.rows.slice(first, last).flatMap((row) => {
      const text = m.line(row.line)
      const out: Rect[] = []
      for (let i = row.from; i < row.to; i++) if (text[i] === ' ' || text[i] === '\t') out.push({ x: l.xOf(row, i), y: row.top, w: l.xOf(row, i + 1) - l.xOf(row, i), h: row.height, key: text[i] === ' ' ? '·' : '→' })
      return out
    })
  }, (r, key) => part({ tag: 'text', ...looks('whitespace'), pointerEvents: 'none', __base: () => ({ ...at(r), lineHeight: r().h / fontScale(), textAlign: key === '·' ? 'center' : 'left', color: alpha(token('muted-foreground'), 0.6) }) }, key)))
  const columnsAt = () => rects(() => (props.rulers || []).map((n: number) => ({ x: n * layout().cell, y: 0, w: 1, h: layout().height, key: 'r' })), (r) => part({ ...looks('ruler'), pointerEvents: 'none', __base: () => ({ ...at(r), backgroundColor: token('border') }) }))
  const linkMark = () => rects(() => {
    markRev()
    selRev()
    return link ? areas(link.from, link.to, 'k') : []
  }, (r) => part({ ...looks('definitionLink'), pointerEvents: 'none', __base: () => ({ position: 'absolute', left: r().x, top: r().y + r().h - 1, width: r().w, height: 1, backgroundColor: token('primary') }) }))

  // 光标 ----
  const lit = signal(true)
  effect(() => {
    selRev()
    textRev()
    untracked(() => lit.set(true))
    if (!focused() || reduceMotion()) return
    const timer = setInterval(() => lit.set(!untracked(lit)), 530)
    return () => clearInterval(timer)
  })
  const carets = () => rects(() => {
    selRev()
    textRev()
    layout()
    if (!focused()) return []
    return m.sels.map((s) => {
      const p = pointOf(s.h)
      return { x: p.x, y: p.y, w: 2, h: p.row.height, key: 'c' }
    })
  }, (r) => part({ ...looks('caret'), pointerEvents: 'none', __base: () => ({ position: 'absolute', left: r().x - 1, top: r().y, width: 2, height: r().h, backgroundColor: token('foreground') }), __live: () => (lit() ? {} : { opacity: 0 }) }))
  /** 选区两端能拖的圆点。 */
  const handles = () => show(() => (selRev(), textRev(), focused() && m.main.a !== m.main.h), () => (['Start', 'End'] as const).map((end) => {
    let still = 0
    let from = { x: 0, y: 0 }
    const spotAt = computed(() => {
      selRev()
      textRev()
      layout()
      const p = pointOf(end === 'Start' ? low(m.main) : high(m.main))
      return { x: p.x, y: p.y, h: p.row.height }
    }, { equals: same })
    const drag = grab({
      enabled: () => true,
      rail: () => box,
      start() {
        const s = untracked(spotAt)
        still = end === 'Start' ? high(m.main) : low(m.main)
        from = { x: s.x, y: s.y + s.h / 2 }
      },
      move(delta) {
        const pos = posAt(from.x + delta.x, from.y + delta.y)
        if (pos !== still) act(() => m.select([...m.sels.slice(0, -1), { a: still, h: pos }]))
      },
      end: () => menuFor({ position: { x: from.x, y: from.y } }),
    })
    return part(
      { ...drag, __base: () => ({ position: 'absolute', left: spotAt().x - 16, width: 32, height: spotAt().h + 16, top: spotAt().y - (end === 'Start' ? 16 : 0), alignItems: 'center', justifyContent: end === 'Start' ? 'flex-start' : 'flex-end' }) },
      part({ ...looks('selectionHandle', `selectionHandle${end}`), pointerEvents: 'none', __base: () => ({ width: 10, height: 10, borderRadius: 5, marginTop: 6, marginBottom: 6, backgroundColor: token('primary') }) }),
      part({ pointerEvents: 'none', __base: () => ({ position: 'absolute', left: 15, width: 2, height: spotAt().h, top: end === 'Start' ? 16 : 0, backgroundColor: token('primary') }) }),
    )
  }))
  const blockViews = () => each(
    computed(() => {
      const [first, last] = range()
      const l = layout()
      const [top, bottom] = [l.rows[first]?.top ?? 0, (l.rows[last - 1]?.top ?? 0) + lh()]
      return l.rooms.filter((r) => r.top + r.height >= top && r.top <= bottom + r.height).map((r) => ({ ...r, id: String(blocks[r.index]?.item.id) }))
    }, { equals: same }),
    (item: any) => {
      const { index } = untracked(item) as any
      return part(
        { pointerEvents: () => (props.renderBlock ? 'auto' : 'none'), __base: () => ({ position: 'absolute', left: 0, right: 0, top: item().top, height: item().height, overflow: 'hidden' }) },
        () => props.renderBlock && untracked(() => part({ __base: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } }, props.renderBlock({ placement: 'below', ...blocks[index].item }))),
      )
    },
    (item: any) => item.id,
  )
  const ghost = () => show(() => complete.ghost(), () => {
    const p = computed(() => {
      selRev()
      textRev()
      layout()
      const q = pointOf(m.main.h)
      return { x: q.x, y: q.y }
    }, { equals: same })
    // 触屏没有 Tab：点一下就插入。
    return part({ tag: 'text', ...looks('inlineCompletion'), focusable: false, onPress: () => complete.takeGhost(), __base: () => ({ position: 'absolute', left: p().x, top: p().y, whiteSpace: 'pre', color: token('muted-foreground'), backgroundColor: token('background') }) }, () => complete.ghost())
  })

  const widest = computed(() => {
    const l = layout()
    // 只量看得见的行：滚到更长的行时再变宽。
    const [first, last] = range()
    let most = 0
    if (m.lines < 2000) for (const row of l.rows) most = Math.max(most, l.xOf(row, row.to))
    else for (let i = first; i < last; i++) if (l.rows[i]) most = Math.max(most, l.xOf(l.rows[i], l.rows[i].to))
    return most + l.cell * 2
  })
  const area = () => part(
    {
      ref: (n: Node) => void (box = n), focusable: false, onPress: press, onLongPress: hold,
      __base: () => ({ position: 'relative', height: filled(), minWidth: '100%', ...(props.softWrap ? {} : { width: widest() }) }),
    },
    active(), columnsAt(), guides(), matchAreas(), picked(), pairs(),
    each(visible.list, (slot: any) => lineRow(visible.item(untracked(slot)))),
    spaces(), linkMark(),
    show(() => (textRev(), !m.text && props.placeholder), () => part({ tag: 'text', ...looks('placeholder'), pointerEvents: 'none', __base: () => ({ position: 'absolute', top: 0, left: 0, color: token('muted-foreground') }) }, () => props.placeholder)),
    carets(), ghost(), handles(), blockViews(),
  )
  const content = () => part({ ...looks('content'), __base: { paddingLeft: 4, minWidth: '100%', flexGrow: 1 } }, area())
  const text = show(() => props.softWrap,
    () => part({ __base: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }, onLayout: ({ bounds }: any) => room.set(Math.max(0, bounds.size.width - 4)) }, content()),
    () => part({
      tag: 'scroll', horizontal: true, bounces: false, scrollbar: false, ref: (n: Node) => void (side = n),
      __base: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
      onLayout: ({ bounds }: any) => room.set(bounds.size.width),
      onScroll: ({ offset }: any) => scrollX.set(offset.x),
    }, content()))

  // 右边的概览 ----
  const ruler = () => show(() => (markRev(), decorations.some((d) => d.item.overviewRuler)), () => {
    const inset = () => (typeof props.scrollbarInset === 'number' ? { top: props.scrollbarInset, bottom: props.scrollbarInset, right: props.scrollbarInset } : { top: 0, bottom: 0, right: 0, ...(props.scrollbarInset || {}) })
    const track = () => Math.max(0, view().height - inset().top - inset().bottom)
    const spots = computed(() => {
      textRev()
      markRev()
      const l = layout()
      const scale = track() / Math.max(1, track(), extent())
      return decorations.flatMap((d, i) => {
        if (!d.item.overviewRuler) return []
        const [a, b] = [m.lineAt(d.from), m.lineAt(d.to)]
        const last = b > a && d.to === m.starts[b] ? b - 1 : b
        const [first, end] = [l.rows[l.rowOf(a, 0)], l.rows[l.rowOf(last, Infinity)]]
        const height = Math.max(6, (end.top + end.height - first.top) * scale)
        return [{ i, top: Math.min(first.top * scale, Math.max(0, track() - height)), height }]
      })
    }, { equals: same })
    return part(
      { ...looks('overviewRuler'), pointerEvents: 'none', __base: () => ({ position: 'absolute', top: inset().top, bottom: inset().bottom, right: inset().right, width: RULER }) },
      each(spots, (spotted: any) => {
        const own = () => (markRev(), decorations[(spotted() as any).i]?.item.overviewRuler)
        const lane = () => ({ left: ['0%', '33.33%'], center: ['33.33%', '33.33%'], right: ['66.66%', '33.33%'], full: ['0%', '100%'] })[(own()?.lane ?? 'center') as 'left']
        return part({ class: () => own()?.class, style: () => own()?.style, __base: () => ({ position: 'absolute', left: lane()[0], width: lane()[1], top: spotted().top, height: spotted().height, backgroundColor: token('foreground') }) })
      }, (s: any) => s.i),
    )
  })

  const scrolled = () => scrollY.set(Math.max(0, scroller.own.offset.y))
  const shownRows = () => Math.min(props.maxRows ?? Infinity, Math.max(props.minRows ?? 1, 1))
  const grown = () => Math.min(props.maxRows != null ? props.maxRows * lh() : Infinity, Math.max(shownRows() * lh(), layout().height))
  const root: Node = host(
    props,
    {
      skip: { ...NO_REF, onScroll: 1, onContextMenu: 1, onFocus: 1, onBlur: 1 },
      __base: () => ({ position: 'relative', overflow: 'hidden', flexDirection: 'column', color: token('foreground'), ...font(), lineHeight: lh() / fontScale() }),
    },
    part(
      {
        tag: 'scroll', ref: (n: Node) => void (scroller = n), __base: () => (grows() ? { height: grown() } : { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 0 }),
        onLayout: ({ bounds }: any) => view.set(bounds.size),
      },
      part(
        { __base: () => ({ position: 'relative', flexDirection: 'row', alignItems: 'flex-start', flexShrink: 0, height: filled() }) },
        show(() => (props.lineNumbers ?? true) || (props.folding ?? true) || strip() > 0, gutter), text, show(() => !props.readOnly, input),
      ),
    ),
    ruler(), complete.menu(),
  )
  effect(() => {
    if (view().height) untracked(() => scroller.own?.heard.add(scrolled))
  })
  let toldScroll = ''
  effect(() => {
    if (!view().height || !props.onScroll) return
    const event = { offset: { x: scrollX(), y: scrollY() }, contentSize: { width: view().width + (props.softWrap ? 0 : Math.max(0, widest() + 4 - room())), height: extent() }, size: view() }
    const key = JSON.stringify(event)
    if (key === toldScroll) return
    toldScroll = key
    untracked(() => props.onScroll(event))
  })

  // 方法 ----------------------------------------------------------------------
  const lineOk = (method: string, line: number) => {
    if (line >= 0 && line < m.lines) return true
    warnOnce(`editor.${method}:${line}`, `Editor.${method}：没有第 ${line} 行（一共 ${m.lines} 行）`)
    return false
  }
  const onLine = (method: string, go: (line: number) => void) => (line: number) => void (lineOk(method, line) && go(line))
  const read = <T>(fn: () => T) => async () => untracked(fn)
  const editsOf = (list: { range: Range; text: string }[]): Edit[] => (list || []).map((e) => ({ from: spot(e.range.start), to: spot(e.range.end), text: lf(e.text) }))
  api(props, root, caughtUp({
    focus, blur: () => field?.blur(),
    value: read(() => m.text),
    setValue: (text: string) => void act(() => m.replaceAll(lf(text)), { follow: false, whole: true }),
    edit: (list: any[]) => void act(() => m.apply(editsOf(list)), { follow: false }),
    insert: (text: string) => void act(() => m.insert(lf(text))),
    selections: read(selections),
    setSelections: (list: { anchor: Position; head: Position }[]) => void (list?.length && act(() => m.select(list.map((s): Sel => ({ a: spot(s.anchor), h: spot(s.head) }))))),
    run,
    replace(text: string) {
      const x = once(found).matches[once(current) ?? -1]
      if (!x || readOnly()) return step(1)
      const e = swap(x, lf(text))
      act(() => m.apply([e], [{ a: x.from < x.to ? e.from : e.from + e.text.length, h: e.from + e.text.length }]))
      // 从换好的末尾往后找，不会选中换进来的字；末尾正好剩一个空的匹配时跳过它，`[ ]*$` 每行只停一次。
      const [{ matches }, from] = [once(found), high(m.main)]
      if (!matches.length) return
      const next = matches.findIndex((r) => r.from >= from)
      const at = matches[Math.max(0, next)]
      const to = at.from === from && at.to === from ? matches[(next + 1) % matches.length] : at
      act(() => m.select([{ a: to.from, h: to.to }]))
      focused() || afterAnswer(() => reveal(to.from))
    },
    async replaceAll(text: string) {
      const { matches } = once(found)
      if (matches.length && !readOnly()) act(() => m.apply(matches.map((x) => swap(x, lf(text)))), { follow: false })
      return { count: readOnly() ? 0 : matches.length }
    },
    fold: onLine('fold', (l) => fold(l, 'fold')), unfold: onLine('unfold', (l) => fold(l, 'unfold')),
    foldRecursive: onLine('foldRecursive', (l) => fold(l, 'fold', true)), unfoldRecursive: onLine('unfoldRecursive', (l) => fold(l, 'unfold', true)),
    foldLevel(level: number) {
      const all = once(foldable)
      const depth = (f: Fold) => all.filter((x) => x !== f && x.startLine <= f.startLine && x.endLine >= f.endLine).length + 1
      setFolds(addFolds(foldList(), all.filter((f) => depth(f) === level)))
    },
    foldRange: (f: Fold) => setFolds(addFolds(foldList(), [f])),
    folds: read(foldList),
    setFolds: (list: Fold[]) => setFolds(list || []),
    scrollToLine: onLine('scrollToLine', (l) => {
      show1(l)
      afterAnswer(() => reveal(m.starts[l]))
    }),
    revealLineAtTop: onLine('revealLineAtTop', (l) => {
      const go = () => goTo(once(scrollX), pointOf(m.starts[l]).y)
      if (once(view).height) afterAnswer(go)
      else pending = go
    }),
    goToLine: onLine('goToLine', (l) => {
      act(() => m.select([{ a: m.starts[l], h: m.starts[l] }]), { follow: false })
      afterAnswer(() => reveal(m.starts[l], true))
    }),
    revealPosition(p: Position, center: boolean) {
      show1(m.position(spot(p)).line)
      afterAnswer(() => reveal(spot(p), center))
    },
    canUndo: async () => m.canUndo, canRedo: async () => m.canRedo,
    caretBounds,
    async rangeBounds(r: Range) {
      await measureAll([root, box].filter((n) => n?.mounted))
      return root.rect && once(view).height ? boundsAt(spot(r.start), spot(r.end)) : []
    },
    async offsetAt(p: { x: number; y: number }) {
      await measureAll([box].filter((n) => n?.mounted))
      return box?.rect ? posAt(p.x - box.rect.left, p.y - box.rect.top) : null
    },
    scrollOffset: read(() => ({ x: scrollX(), y: scrollY() })),
    setScrollOffset(p: { x: number; y: number }) {
      pending = null
      goTo(p?.x || 0, p?.y || 0)
    },
    visibleRange: read(() => {
      const l = layout()
      const [a, b] = [l.rows[l.rowAt(scrollY())], l.rows[l.rowAt(scrollY() + Math.max(0, view().height - 1))]]
      return { start: { line: a.line, column: a.from }, end: { line: b.line, column: b.to } }
    }),
    selectedText: read(() => m.text.slice(low(m.main), high(m.main))),
    offsetToPosition: async (offset: number) => m.position(Math.min(m.text.length, Math.max(0, offset))),
    positionToOffset: async (p: Position) => spot(p),
    showCompletions: () => complete.ask('invoked'),
    presentCompletions: complete.present, hideCompletions: complete.close,
    presentInlineCompletion: complete.presentGhost, hideInlineCompletion: complete.clearGhost,
    presentDefinitionLink(id: number, r: Range) {
      if (id !== definitions) return
      link = { item: null, from: spot(r.start), to: spot(r.end) }
      bump(markRev)
    },
    hideDefinitionLink() {
      link = null
      bump(markRev)
    },
  }))
  return root
}
