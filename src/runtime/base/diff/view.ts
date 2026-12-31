// 差异视图：左右并排或上下排的两段文字，或一个补丁。
//
// 只画看得见的行；行号一列、文字一列，文字那列可以横着滚，两边一起动。

import { colorScheme, fontScale, reduceMotion, token } from '../../core/env.ts'
import { each } from '../../core/rt.ts'
import { warnOnce } from '../../core/tree.ts'
import { scrollTo } from '../../input/scroll.ts'
import { textWidth } from '../../services/text.ts'
import { formatColor, parseColor, withAlpha } from '../../style/color.ts'
import { highlight, loadLanguage, tokenStyle, type Lines, type Mark, type Token } from '../code/index.ts'
import { afterAnswer, api, computed, effect, host, NO_REF, part, show, signal, untracked, cleanup, type Accessor, type Node, type Props, type Sheet } from '../parts.ts'
import { overscan, sameRange, slots } from '../slots.ts'
import { expandTabs, fileRows, Geometry, lineAt, MOST_TOKENS, rowsOf, widthOf, wrapStarts, type Expansions, type Kind, type Row } from './layout.ts'
import { acceptHunk, DiffModel, inlineOf, revertHunk, type Inline } from './model.ts'
import { describe, fileOf, fileOfHunk, fromPatch, fromTexts, hunkOf, lastBefore, lastNumber, lineOf, linesOf, nameOf, numberOf, runsOf, SIDES, textLine, type Side, type Source } from './source.ts'

const [ADDED, DELETED] = [['#16a34a', '#4ade80'], ['#dc2626', '#f87171']]
const BAR = 3
const PAD = 8
const QUIET_MS = 500
type Column = Side | 'both'
type Tint = 'context' | 'added' | 'deleted' | 'filler'
type LineRange = { side: Side; start: number; end: number }
type Annotation = { id: string; side: Side; line: number }
/** 应用的标记落在一行里的一段。 */
type Piece = { start: number; end: number; item: any }
interface Span { text: string; token: Token | null; changed: boolean; looks: any[] }
type Target = { hunk: number } | { file: number } | { side: Side; line: number; above: number } | { end: true }

const other = (side: Side): Side => (side === 'old' ? 'new' : 'old')
const TINTS: Record<Kind, [Tint, Tint]> = { context: ['context', 'context'], added: ['filler', 'added'], deleted: ['deleted', 'filler'], modified: ['deleted', 'added'] }
const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b)
const alpha = (color: any, by: number) => formatColor(withAlpha(parseColor(String(color)) || [0, 0, 0, 0], by))

export function DiffView(props: Props) {
  const tone = (pair: string[]) => pair[colorScheme() === 'dark' ? 1 : 0]
  const split = computed(() => (props.layout ?? 'split') === 'split')
  const inline = (): Inline => props.inline ?? 'word-alt'
  const indicators = () => props.indicators ?? 'bars'
  const inset = computed(() => {
    const given = props.contentInset
    const at = (v: any) => (Number.isFinite(+v) ? Math.max(0, +v) : 0)
    return typeof given === 'number' ? { top: at(given), right: at(given), bottom: at(given), left: at(given) } : { top: at(given?.top || 0), right: at(given?.right || 0), bottom: at(given?.bottom || 0), left: at(given?.left || 0) }
  }, { equals: same })
  const looks = (...names: (string | false | null | undefined)[]) => ({
    class: () => names.map((n) => n && props.classes?.[n]).filter(Boolean).join(' '),
    style: () => names.map((n) => n && props.styles?.[n]).filter(Boolean),
  })

  // 字体 ----------------------------------------------------------------------
  const font = () => ({ fontSize: props.fontSize ?? 13, fontFamily: props.fontFamily || String(token('font-mono') || 'ui-monospace, Menlo, Consolas, monospace') })
  const lh = computed(() => Math.max(1, (props.lineHeight ?? 20) * fontScale()))
  /** 一个 `0` 多宽。 */
  const column = computed(() => {
    const { fontSize, fontFamily } = font()
    return textWidth('0'.repeat(50), { fontSize: fontSize * fontScale(), fontFamily }) / 50
  })

  // 内容 ----------------------------------------------------------------------
  /** 撤回、保留一处改动后，应用把新的文字给回来之前先画出来。 */
  const edited = signal<{ old: string; new: string } | null>(null)
  const given = computed(() => {
    const [old, fresh, patch] = [props.oldValue ?? null, props.newValue ?? null, props.patch ?? null]
    return { old, new: fresh, patch: old === null && fresh === null ? patch : null }
  }, { equals: same })
  const source = computed<Source>(() => {
    const { old, new: fresh, patch } = given()
    const texts = edited() || { old: old ?? '', new: fresh ?? '' }
    const ignore = !!props.ignoreWhitespace
    if (patch !== null) return fromPatch(String(patch), props.language, ignore)
    return fromTexts(texts.old, texts.new, props.language, ignore)
  })
  const expansions = signal<Expansions>(new Map())
  const collapsed = signal<ReadonlySet<string>>(new Set())
  /** 文字或算法变了：收起的、选中的都不再对得上。 */
  const texts = computed(() => {
    const { model, patch, sections } = source()
    return { patch, old: model.old, new: model.new, ignore: !!props.ignoreWhitespace, paths: sections.map((f) => f.path) }
  }, { equals: same })
  let first = true
  effect(() => {
    const { paths } = texts()
    if (first) return void (first = false)
    untracked(() => {
      if (expansions().size) expansions.set(new Map())
      collapsed.set(new Set([...collapsed()].filter((p) => paths.includes(p))))
      nav = null
      select(null)
    })
  })
  effect(() => {
    given()
    untracked(() => edited() && edited.set(null))
  })
  const stats = computed(() => source().model.stats(), { equals: same })
  effect(() => {
    const now = stats()
    untracked(() => props.onStatsChange?.({ stats: now }))
  })

  // 行 ------------------------------------------------------------------------
  const rows = computed<Row[]>(() => {
    const s = source()
    if (s.sections.length) return fileRows(s, split(), !!props.renderFileHeader, collapsed())
    return rowsOf(s.model, { split: split(), context: props.contextLines ?? 3, all: !!props.expandAll, headers: [], expansions: expansions() })
  })
  const widest = computed(() => {
    const s = source()
    const most = (side: Side) => {
      let n = 0
      for (let i = 0; i < linesOf(s, side); i++) n = Math.max(n, widthOf(lineOf(s, side, i)))
      return n
    }
    return { old: most('old'), new: most('new') }
  })
  const room = signal(0)
  const wrapAt = computed(() => (props.softWrap && room() > 2 * PAD ? Math.max(1, Math.floor((room() - 2 * PAD) / column())) : 0))
  const counts = computed(() => {
    const list = rows()
    const at = wrapAt()
    if (!at || (widest().old <= at && widest().new <= at)) return list.map(() => 1)
    const s = source()
    const n = (side: Side, line: number | undefined) => (line === undefined ? 1 : wrapStarts(expandTabs(lineOf(s, side, line)), at).length)
    return list.map((r) => (r.type !== 'line' ? 1 : split() ? Math.max(n('old', r.old), n('new', r.new)) : r.new !== undefined ? n('new', r.new) : n('old', r.old)))
  })

  // 批注 ----------------------------------------------------------------------
  const annotations = () => (props.annotations || []) as Annotation[]
  const heights = signal<ReadonlyMap<string, number>>(new Map())
  const placed = computed(() => {
    const at = new Map<string, { row: number; offset: number }>()
    const extra = new Map<number, number>()
    const list = annotations()
    if (!list.length || !props.renderAnnotation) return { at, extra }
    const where = new Map<string, number>()
    rows().forEach((row, i) => {
      for (const side of SIDES) if (lineAt(row, side) !== undefined) where.set(side + lineAt(row, side), i)
    })
    // 还没量过的按已经量过的平均高度算，滚到时不会跳很远。
    const known = [...heights().values()].filter((h) => h > 0)
    const guess = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0
    const stacks = new Map<string, number>()
    for (const a of list) {
      const row = where.get(a.side + a.line)
      if (row === undefined) continue
      const stack = row + (split() ? a.side : '')
      const offset = stacks.get(stack) || 0
      at.set(a.id, { row, offset })
      const below = offset + (heights().get(a.id) ?? guess)
      stacks.set(stack, below)
      extra.set(row, Math.max(extra.get(row) || 0, below))
    }
    return { at, extra }
  })
  const geometry = computed(() => new Geometry(counts(), placed().extra, lh()))
  const topOf = (row: number) => geometry().top(row)

  // 滚动 ----------------------------------------------------------------------
  let root: Node = null
  const view = signal({ width: 0, height: 0 }, { equals: same })
  const scrollY = signal(0)
  const extent = () => geometry().height + inset().top + inset().bottom
  const scrollMax = () => Math.max(0, extent() - view().height)
  const range = computed<[number, number]>(() => {
    const g = geometry()
    const y = Math.max(0, scrollY() - inset().top)
    const height = view().height || lh() * 40
    const shown: [number, number] = [g.rowAt(y), Math.min(g.count, g.rowAt(y + height) + 1)]
    return overscan(shown, g.count)
  }, { equals: sameRange })
  const visible = slots(range)
  /** 看得见的那些行里符合的。 */
  const among = <T>(pick: (row: Row, index: number) => T | null) => computed(() => {
    const [from, to] = range()
    const list = rows()
    const out: T[] = []
    for (let i = from; i < Math.min(to, list.length); i++) {
      const v = pick(list[i], i)
      if (v !== null) out.push(v)
    }
    return out
  }, { equals: same })

  /** 正在去、或者刚到的地方：批注量出高度后接着对准它；用户一滚就不管了。 */
  let nav: { target: Target; y: number; aiming: boolean; arrived: boolean } | null = null
  let quiet: any
  let pending: (() => void) | null = null
  cleanup(() => clearTimeout(quiet))
  const settle = () => {
    clearTimeout(quiet)
    quiet = setTimeout(() => nav && (nav.aiming = false), QUIET_MS)
  }
  const offsetOf = (target: Target): number | null => untracked(() => {
    const list = rows()
    let y: number
    if ('end' in target) return scrollMax()
    if ('hunk' in target) y = list.findIndex((r) => r.type === 'line' && r.hunk === target.hunk)
    else if ('file' in target) y = list.findIndex((r) => r.type === 'file' && r.file === target.file)
    else y = list.findIndex((r) => lineAt(r, target.side) === target.line)
    if (y < 0) return null
    return Math.min(scrollMax(), Math.max(0, topOf(y) - ('above' in target ? target.above : 0) + inset().top))
  })
  const goTo = (target: Target, animated: boolean) => {
    // 还没有布局时先记着，量出大小再去。
    if (!untracked(view).height) return void (pending = () => goTo(target, false))
    const y = offsetOf(target)
    if (y === null) return
    nav = { target, y, aiming: true, arrived: Math.abs(untracked(scrollY) - y) < 1 }
    settle()
    if (!animated || untracked(reduceMotion)) scrollY.set(y)
    scrollTo(root, 0, y, animated && !untracked(reduceMotion))
  }
  effect(() => {
    if (!view().height || !pending) return
    const go = pending
    pending = null
    afterAnswer(go)
  })
  /** 上面的批注变高变矮时，看着的那一行不动。 */
  let seen: { row: number; top: number } | null = null
  effect(() => {
    const g = geometry()
    untracked(() => {
      const y = scrollY() - inset().top
      const moved = seen && seen.row < g.count ? g.top(seen.row) - seen.top : 0
      if (nav?.aiming) {
        const to = offsetOf(nav.target)
        if (to !== null && Math.abs(to - nav.y) >= 0.5) {
          nav.y = to
          settle()
          afterAnswer(() => nav && scrollTo(root, 0, nav.y, !nav.arrived && !untracked(reduceMotion)))
        }
      } else if (Math.abs(moved) >= 0.5 && y > 0 && placed().extra.size) {
        const to = scrollY() + moved
        afterAnswer(() => {
          scrollY.set(to)
          scrollTo(root, 0, to, false)
        })
      }
      watch()
    })
  })
  const watch = () => untracked(() => {
    const y = scrollY() - inset().top
    const row = geometry().rowAt(Math.max(0, y))
    seen = y > 0 ? { row, top: topOf(row) } : null
  })
  const scrolled = () => {
    const y = Math.max(0, root.own.offset.y)
    scrollY.set(y)
    watch()
    if (!nav) return
    const there = Math.abs(nav.y - y) < 1
    if (there) nav.arrived = true
    else if (nav.arrived && !nav.aiming) nav = null
  }

  // 着色 ----------------------------------------------------------------------
  const marks = signal<Record<Side, Lines>>({ old: [], new: [] }, { equals: false })
  const done = new Map<string, Lines | null>()
  let mounted = true
  cleanup(() => void (mounted = false))
  effect(() => {
    const { segments } = source()
    const on = props.highlighting ?? true
    untracked(() => {
      if (!on) return marks.set({ old: [], new: [] })
      const paint = () => {
        const used = new Set<string>()
        const out = { old: [], new: [] } as Record<Side, Lines>
        for (const side of SIDES) {
          for (const s of segments[side]) {
            const key = s.language + '\n' + s.text
            used.add(key)
            if (!done.has(key)) done.set(key, highlight(s.language, s.text))
            done.get(key)?.forEach((line, i) => (out[side][s.at + i] = line))
          }
        }
        for (const key of done.keys()) if (!used.has(key)) done.delete(key)
        marks.set(out)
      }
      const waiting = [...segments.old, ...segments.new].map((s) => loadLanguage(s.language)).filter(Boolean)
      if (waiting.length) void Promise.all(waiting).then(() => mounted && untracked(source).segments === segments && paint())
      else paint()
    })
  })

  // 一行里的内容 ----------------------------------------------------------------
  const pieces = computed(() => {
    const s = source()
    const out: Record<Side, Map<number, Piece[]>> = { old: new Map(), new: new Map() }
    const items = (props.decorations || []) as any[]
    const order = (p: Piece) => [Math.min(p.item.range.start.line, p.item.range.end.line), p.start]
    for (const item of items) {
      const side = item.side as Side
      let [a, b] = [item.range.start, item.range.end]
      if (b.line < a.line || (b.line === a.line && b.column < a.column)) [a, b] = [b, a]
      const file = s.sections.length ? s.sections.findIndex((f) => f.path === item.path) : 0
      if (file < 0 || !out[side]) continue
      const last = b.column === 0 && b.line > a.line ? b.line - 1 : b.line
      for (const [at, from, count] of runsOf(s, side, file)) {
        for (let l = Math.max(a.line, from); l <= Math.min(last, from + count - 1); l++) {
          const line = at + l - from
          const length = lineOf(s, side, line).length
          const start = l === a.line ? Math.min(a.column, length) : 0
          const end = Math.max(start, l === b.line ? Math.min(b.column, length) : length)
          if (!out[side].has(line)) out[side].set(line, [])
          out[side].get(line).push({ start, end, item })
        }
      }
    }
    for (const side of SIDES) for (const list of out[side].values()) list.sort((x, y) => x.start - y.start || order(x)[0] - order(y)[0] || y.end - x.end)
    return out
  })
  const partners = computed(() => {
    const s = source()
    const known = new Map<number, Map<string, number>>()
    return (hunk: number, side: Side, line: number) => {
      if (!known.has(hunk)) {
        const map = new Map<string, number>()
        for (const p of s.model.pairs(hunk)) if (p.old !== undefined && p.new !== undefined) map.set('old' + p.old, p.new).set('new' + p.new, p.old)
        known.set(hunk, map)
      }
      return known.get(hunk).get(side + line)
    }
  })
  /** 一格画哪边的哪一行。 */
  const cellOf = (index: number, at: Column): { side: Side; line: number | undefined; tint: Tint; row: Row & { type: 'line' } } | null => {
    const row = rows()[index]
    if (row?.type !== 'line') return null
    const side = at !== 'both' ? at : row.new === undefined ? 'old' : 'new'
    return { side, line: row[side], tint: TINTS[row.kind][side === 'old' ? 0 : 1], row }
  }
  const contentOf = (index: number, at: Column) => {
    const cell = cellOf(index, at)
    if (!cell || cell.line === undefined) return cell && { ...cell, lines: [] as Span[][], lineLooks: [] as any[] }
    const s = source()
    const { side, line, row } = cell
    const text = lineOf(s, side, line)
    let mate = row[other(side)]
    if (mate === undefined && row.hunk !== undefined) mate = partners()(row.hunk, side, line)
    const mode = inline()
    const changed = row.hunk === undefined || mate === undefined || mode === 'none' ? [] : side === 'old' ? inlineOf(text, lineOf(s, 'new', mate), mode)[0] : inlineOf(lineOf(s, 'old', mate), text, mode)[1]
    const own = pieces()[side].get(line) || []
    const spans = cut(text, marks()[side][line] || [], changed, own)
    const starts = wrapAt() ? wrapStarts(expandTabs(text), wrapAt()) : [0]
    return { ...cell, lines: starts.length > 1 ? wrapSpans(spans, starts) : [spans], lineLooks: own.map((p) => p.item) }
  }

  // 选中的行 --------------------------------------------------------------------
  const selection = signal<LineRange | null>(null, { equals: same })
  const select = (next: LineRange | null) => {
    if (same(untracked(selection), next)) return
    selection.set(next)
    props.onLineSelectionChange?.({ range: next })
  }
  const lineInfo = (side: Side, line: number) => untracked(() => {
    const s = source()
    if (!(line >= 0 && line < linesOf(s, side))) return null
    return { side, line, number: numberOf(s, side, line), file: s.sections.length ? fileOf(s, side, line) : null }
  })
  const press = (index: number, side: Side, either: boolean) => {
    const row = untracked(rows)[index]
    if (lineAt(row, side) === undefined && either) side = other(side)
    const line = lineAt(row, side)
    if (line === undefined) return
    select({ side, start: line, end: line })
    props.onLineNumberPress?.({ line: lineInfo(side, line) })
  }
  const chosen = (index: Accessor<number>, at: Column) => computed(() => {
    const s = selection()
    if (!s || (at !== 'both' && at !== s.side)) return false
    const line = lineAt(rows()[index()], s.side)
    return line !== undefined && line >= s.start && line <= s.end
  })
  const highlighted = (index: Accessor<number>, at: Column) => show(chosen(index, at), () =>
    part({ ...looks('lineSelected'), pointerEvents: 'none', __base: () => ({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: token('selection') ?? alpha(token('primary'), 0.22) }) }))

  // 画 ------------------------------------------------------------------------
  const tintColor = (tint: Tint | undefined): string | undefined => {
    if (tint === 'filler') return alpha(token('muted'), 0.5)
    if (!(props.background ?? true)) return undefined
    return tint === 'added' ? alpha(tone(ADDED), 0.12) : tint === 'deleted' ? alpha(tone(DELETED), 0.12) : undefined
  }
  const numberWidth = computed(() => Math.ceil(column() * Math.max(2, String(Math.max(1, lastNumber(source(), 'old'), lastNumber(source(), 'new'))).length) + 0.5))
  const signWidth = () => (indicators() === 'classic' ? column() * 2 : 0)
  const numbersShown = () => props.lineNumbers ?? true
  const gutterWidth = (at: Column) => {
    const n = at === 'both' ? 2 : 1
    return (numbersShown() ? numberWidth() * n + PAD * (n + 1) : 0) + signWidth() + BAR
  }
  const place = (index: Accessor<number>): Sheet => (index() < 0 ? { display: 'none' } : { position: 'absolute', left: 0, right: 0, top: topOf(index()), height: geometry().heights[index()] || 0 })
  const tinted = (tint: () => Tint | undefined, name: string) => (tint() === 'added' ? `${name}Added` : tint() === 'deleted' ? `${name}Deleted` : null)

  const gutterRow = (index: Accessor<number>, at: Column) => {
    const cell = computed(() => cellOf(index(), at), { equals: (a: any, b) => a?.line === b?.line && a?.tint === b?.tint && a?.row === b?.row })
    const tint = () => cell()?.tint
    const number = (side: Side) => {
      const line = () => {
        const c = cell()
        return c ? (at === 'both' ? c.row[side] : c.line) : undefined
      }
      return part(
        {
          tag: 'text',
          class: () => looks('lineNumber', tinted(tint, 'lineNumber')).class(), style: () => looks('lineNumber', tinted(tint, 'lineNumber')).style(),
          __base: () => ({ width: numberWidth(), marginLeft: PAD, textAlign: 'right', color: token('muted-foreground'), lineHeight: props.lineHeight ?? 20 }),
          onPress: () => press(untracked(index), side, at === 'both'),
        },
        () => (line() === undefined ? '' : String(numberOf(source(), side, line()))),
      )
    }
    const mark = (kind: 'bars' | 'classic') => show(() => indicators() === kind && (kind === 'classic' || tint() === 'added' || tint() === 'deleted'), () => {
      const color = () => (tint() === 'added' ? tone(ADDED) : tint() === 'deleted' ? tone(DELETED) : token('muted-foreground'))
      const own = { class: () => looks(tinted(tint, 'indicator')).class(), style: () => looks(tinted(tint, 'indicator')).style() }
      return kind === 'bars'
        ? part({ ...own, __base: () => ({ position: 'absolute', top: 0, right: 0, bottom: 0, width: BAR, backgroundColor: color() }) })
        : part({ tag: 'text', ...own, __base: () => ({ marginLeft: PAD, width: signWidth(), color: color(), lineHeight: props.lineHeight ?? 20 }) }, () => (tint() === 'added' ? '+' : tint() === 'deleted' ? '−' : ''))
    })
    return part(
      {
        __base: () => ({ ...place(index), flexDirection: 'row', alignItems: 'flex-start', backgroundColor: tintColor(tint()) }),
        testID: () => {
          const c = cell()
          return c?.line === undefined ? undefined : `diff-line:${c.side}:${numberOf(source(), c.side, c.line)}`
        },
        onPress: () => press(untracked(index), at === 'old' ? 'old' : 'new', at === 'both'),
      },
      show(numbersShown, () => (at === 'both' ? [number('old'), number('new')] : number(at))),
      mark('classic'), mark('bars'), highlighted(index, at),
    )
  }

  const spanView = (span: Span, tint: Tint) => {
    const which = span.changed ? (tint === 'deleted' ? 'wordDeleted' : 'wordAdded') : null
    if (!span.token && !which && !span.looks.length) return span.text
    return part(
      {
        tag: 'text',
        __base: () => ({ ...(span.token ? tokenStyle(span.token) : {}), ...(which ? { backgroundColor: alpha(tone(tint === 'deleted' ? DELETED : ADDED), 0.3) } : {}) }),
        class: () => [which && props.classes?.[which], ...span.looks.map((d) => d.class)].filter(Boolean).join(' '),
        style: () => [which && props.styles?.[which], ...span.looks.map((d) => d.style)].filter(Boolean),
      },
      span.text,
    )
  }
  const lineRow = (index: Accessor<number>, at: Column) => {
    const content = computed(() => contentOf(index(), at), { equals: same })
    const tint = () => content()?.tint
    const names = () => ['line', tint() === 'filler' ? 'filler' : tinted(tint, 'line')]
    return part(
      {
        __base: () => ({ ...place(index), backgroundColor: tintColor(tint()) }),
        class: () => [looks(...names()).class(), ...(content()?.lineLooks || []).map((d: any) => d.lineClass)].filter(Boolean).join(' '),
        style: () => [...looks(...names()).style(), ...(content()?.lineLooks || []).map((d: any) => d.lineStyle)].filter(Boolean),
        onPress: () => {
          if (!untracked(() => props.selectLineOnPress)) return
          const c = untracked(content)
          if (c) press(untracked(index), c.side, false)
        },
      },
      () => {
        const c = content()
        return untracked(() => (c?.lines || []).map((spans, i) =>
          part({ tag: 'text', selectable: true, __base: () => ({ position: 'absolute', left: PAD, top: i * lh(), noWrap: true, lineHeight: props.lineHeight ?? 20 }) }, spans.map((s) => spanView(s, c.tint)))))
      },
      highlighted(index, at),
    )
  }

  const sides: Partial<Record<Side, Node>> = {}
  let sideX = 0
  const contentWidth = (): Sheet => (props.softWrap ? { width: '100%' } : { width: column() * (Math.max(widest().old, widest().new) + 2) + 2 * PAD, minWidth: '100%' })
  const side = (at: Column) => {
    const scroller = part(
      {
        tag: 'scroll', horizontal: true, scrollbar: false, bounces: false, __base: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
        onLayout: ({ bounds }: any) => at !== 'old' && room.set(bounds.size.width),
        onScroll: ({ offset }: any) => {
          if (at === 'both' || Math.abs(offset.x - sideX) < 0.5) return
          sideX = offset.x
          const mate = sides[other(at)]
          if (mate?.mounted) scrollTo(mate, sideX, 0, false)
        },
      },
      part({ ...looks('content'), __base: () => ({ position: 'relative', height: geometry().height, ...contentWidth() }) }, each(visible.list, (slot: any) => lineRow(visible.item(untracked(slot)), at))),
    )
    if (at !== 'both') sides[at] = scroller
    return part(
      { ...looks('side'), __base: () => ({ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, flexDirection: 'row', overflow: 'hidden', ...(at === 'old' ? { borderRightWidth: 1, borderColor: token('border') } : {}) }) },
      part({ ...looks('gutter'), __base: () => ({ position: 'relative', flexShrink: 0, width: gutterWidth(at), height: geometry().height, backgroundColor: token('background') }) }, each(visible.list, (slot: any) => gutterRow(visible.item(untracked(slot)), at))),
      scroller,
    )
  }

  // 分隔行、文件头、说明按画出来的内容认：补丁前面的文件变了时，后面的只挪位置，不重建。
  // 应用自己画的拿得到全部信息，任何一项变了都重建。
  const band = (item: Accessor<{ index: number }>): Sheet => ({ position: 'absolute', left: 0, right: 0, top: topOf(item().index), height: lh() })
  const FLEX: Sheet = { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }
  const gaps = each(among((row, index) => (row.type === 'gap' ? { row, index } : null)), (item: any) => {
    const { row } = untracked(item) as { row: Row & { type: 'gap' } }
    const info = { gap: row.gap, lines: row.lines, first: row.first, last: row.last, header: row.header }
    if (untracked(() => props.renderSeparator)) return part({ __base: () => ({ ...band(item), flexDirection: 'row' }) }, part({ __base: { ...FLEX, flexDirection: 'row', alignItems: 'stretch' } }, () => props.renderSeparator?.(info)))
    return part(
      { ...looks('separator'), __base: () => ({ ...band(item), flexDirection: 'row', alignItems: 'center', paddingHorizontal: PAD, backgroundColor: token('muted'), color: token('muted-foreground') }), onPress: () => row.header === null && expand((untracked(item) as any).row.gap, 'all') },
      part({ tag: 'text' }, row.header ?? `⋯ ${row.lines}`),
    )
  }, ({ row }: any) => {
    if (props.renderSeparator) return JSON.stringify(row)
    const { sections } = source()
    const file = sections[lastBefore(sections, row.gap, (f) => f.headerAt)]
    return JSON.stringify([file?.path, row.gap - (file?.headerAt ?? 0), row.lines, row.header])
  })

  const files = each(among((row, index) => (row.type === 'file' ? { file: describe(source(), row.file, collapsed()), index } : null)), (item: any) => {
    const { file } = untracked(item) as any
    if (untracked(() => props.renderFileHeader)) return part({ __base: () => ({ ...band(item), flexDirection: 'row' }) }, part({ __base: { ...FLEX, flexDirection: 'row', alignItems: 'stretch' } }, () => props.renderFileHeader?.(file)))
    const count = (text: string, pair: string[]) => part({ tag: 'text', __base: () => ({ marginLeft: PAD, color: tone(pair) }) }, text)
    return part(
      { ...looks('fileHeader'), __base: () => ({ ...band(item), flexDirection: 'row', alignItems: 'center', paddingHorizontal: PAD, backgroundColor: token('secondary'), color: token('secondary-foreground'), borderBottomWidth: 1, borderColor: token('border') }), onPress: () => fold(file.path, null) },
      part({ tag: 'text', __base: () => ({ color: token('muted-foreground') }) }, file.collapsed ? '▸' : '▾'),
      part({ tag: 'text', __base: { ...FLEX, numberOfLines: 1, marginLeft: PAD, fontWeight: 500 } }, nameOf(file)),
      count(`+${file.added}`, ADDED), count(`−${file.deleted}`, DELETED),
    )
  }, ({ file }: any) => JSON.stringify(props.renderFileHeader ? file : [file.path, file.oldPath, file.added, file.deleted, file.collapsed]))

  const summaries = each(among((row, index) => (row.type === 'summary' ? { text: row.text, index } : null)), (item: any) => part(
    { __base: () => ({ ...band(item), justifyContent: 'center', paddingHorizontal: PAD, backgroundColor: token('background'), color: token('muted-foreground') }) },
    part({ tag: 'text', __base: { numberOfLines: 1 } }, untracked(() => item().text)),
  ), (item: any) => item.text)

  const actions = show(() => props.renderHunkActions, () => each(
    among((row, index) => {
      if (row.type !== 'line' || row.hunk === undefined) return null
      const above = rows()[index - 1]
      return above?.type === 'line' && above.hunk === row.hunk ? null : { index, hunk: hunkOf(source(), row.hunk) }
    }),
    (item: any) => {
      const { index, hunk } = untracked(item) as any
      return part({ ...looks('hunkActions'), __base: () => ({ position: 'absolute', right: PAD, top: topOf(index) }) }, () => props.renderHunkActions?.(hunk))
    },
    (item: any) => JSON.stringify(item),
  ))

  const shownCards = new Set<string>()
  const cards = each(
    computed(() => {
      const { at } = placed()
      const [from, to] = range()
      return annotations().filter((a) => {
        const spot = at.get(a.id)
        if (!spot) shownCards.delete(a.id)
        else if (spot.row >= from && spot.row < to) shownCards.add(a.id)
        return spot && shownCards.has(a.id)
      }).map((a) => ({ ...a, split: split() }))
    }, { equals: same }),
    (item: any) => {
      const a = untracked(item) as Annotation & { split: boolean }
      return part(
        {
          ...looks('annotation'),
          __base: () => {
            const spot = placed().at.get(a.id)
            const top = spot ? topOf(spot.row) + geometry().heights[spot.row] + spot.offset : 0
            return { position: 'absolute', top, ...(!a.split ? { left: 0, right: 0 } : { width: '50%', left: a.side === 'old' ? 0 : '50%' }) }
          },
          onLayout: ({ bounds }: any) => {
            const was = untracked(heights).get(a.id)
            if (was !== undefined && Math.abs(was - bounds.size.height) < 0.5) return
            heights.set(new Map(untracked(heights)).set(a.id, bounds.size.height))
          },
        },
        () => props.renderAnnotation?.({ id: a.id, side: a.side, line: a.line }),
      )
    },
    (item: any) => JSON.stringify(item),
  )

  const adder = show(() => props.renderAddAnnotation && selection(), () => {
    const at = (): Column => (split() ? selection()?.side ?? 'new' : 'both')
    return part(
      {
        ...looks('addAnnotation'), pointerEvents: 'box-none',
        __base: () => {
          const s = selection()
          const row = s ? rows().findIndex((r) => lineAt(r, s.side) === s.end) : -1
          return row < 0 ? { display: 'none' } : { position: 'absolute', top: topOf(row), height: lh(), width: gutterWidth(at()), left: at() === 'new' ? '50%' : 0, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' }
        },
      },
      () => {
        const s = selection()
        return s && untracked(() => props.renderAddAnnotation?.(s))
      },
    )
  })

  root = host(
    props,
    {
      tag: 'scroll', skip: { ...NO_REF, onScroll: 1, onLayout: 1 },
      __base: () => ({ color: token('foreground'), ...font(), lineHeight: props.lineHeight ?? 20 }),
      onLayout: (event: any) => {
        view.set(event.bounds.size)
        props.onLayout?.(event)
      },
      onScrollDragStart: () => nav && (nav.aiming = false),
    },
    part({ __base: () => ({ flexShrink: 0, height: inset().top }) }),
    part(
      { __base: () => ({ position: 'relative', flexShrink: 0, height: geometry().height, marginLeft: inset().left, marginRight: inset().right }) },
      part({ __base: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row' } }, show(split, () => [side('old'), side('new')], () => side('both'))),
      gaps, files, summaries, actions, cards, adder,
    ),
    part({ __base: () => ({ flexShrink: 0, height: inset().bottom }) }),
  )
  effect(() => {
    if (view().height) untracked(() => root.own?.heard.add(scrolled))
  })

  // 通知 ----------------------------------------------------------------------
  /** 值变了才通知；还没有布局时不通知。 */
  const report = <T>(name: string, read: () => T, tell: (value: T) => any) => {
    let told: string
    effect(() => {
      if (!view().height || !props[name]) return
      const value = read()
      const key = JSON.stringify(value)
      if (key === told) return
      told = key
      untracked(() => props[name](tell(value)))
    })
  }
  report('onScroll', () => ({ offset: { x: 0, y: scrollY() }, contentSize: { width: view().width, height: extent() }, size: view() }), (v) => v)
  const spans = () => {
    const out: { hunk: number; top: number; bottom: number }[] = []
    rows().forEach((row, i) => {
      if (row.type !== 'line' || row.hunk === undefined) return
      const last = out[out.length - 1]
      if (last?.hunk === row.hunk) last.bottom = topOf(i + 1)
      else out.push({ hunk: row.hunk, top: topOf(i), bottom: topOf(i + 1) })
    })
    return out
  }
  const hunkBounds = () => spans().map((s) => ({
    index: s.hunk,
    bounds: { origin: { x: inset().left, y: s.top + inset().top }, size: { width: Math.max(0, view().width - inset().left - inset().right), height: s.bottom - s.top } },
  }))
  report('onHunkBoundsChange', hunkBounds, (v) => ({ hunkBounds: v }))
  const visibleRange = () => {
    const s = source()
    const out = { old: [], new: [] } as Record<Side, { path: string | null; start: number; end: number }[]>
    const [from, to] = geometry().within(scrollY() - inset().top, view().height)
    for (let i = from; i < to; i++) {
      for (const side of SIDES) {
        const at = lineAt(rows()[i], side)
        if (at === undefined) continue
        const file = s.sections.length ? s.sections[fileOf(s, side, at)] : null
        const line = file ? numberOf(s, side, at) - 1 : at
        const last = out[side][out[side].length - 1]
        if (last && last.path === (file?.path ?? null) && last.end + 1 === line) last.end = line
        else out[side].push({ path: file?.path ?? null, start: line, end: line })
      }
    }
    return out
  }
  report('onVisibleRangeChange', visibleRange, (v) => ({ visibleRange: v }))

  // 方法 ----------------------------------------------------------------------
  const within = (method: string, what: string, index: number, count: number) => {
    if (index >= 0 && index < count) return true
    warnOnce(`diff.${method}:${index}`, `DiffView.${method}：没有第 ${index} 处${what}（一共 ${count} 处）`)
    return false
  }
  const fileIndex = (method: string, path: string) => {
    const at = untracked(source).sections.findIndex((f) => f.path === path)
    if (at < 0) warnOnce(`diff.${method}:${path}`, `DiffView.${method}：差异里没有文件 ${path}`)
    return at
  }
  const change = (method: string, index: number, make: (m: DiffModel) => { old: string; new: string }) => {
    const s = untracked(source)
    if (!within(method, '改动', index, s.model.hunks.length) || s.patch) return
    const next = make(s.model)
    edited.set(next)
    props.onChange?.({ change: { oldValue: next.old, newValue: next.new } })
  }
  const widen = (gap: number, by: (now: [number, number]) => [number, number]) => {
    const next = new Map(untracked(expansions))
    next.set(gap, by(next.get(gap) || [0, 0]))
    expansions.set(next)
  }
  function expand(gap: number, direction: 'all' | 'up' | 'down' = 'all', lines = 20) {
    if (!within('expand', '收起', gap, untracked(source).model.hunks.length + 1)) return
    widen(gap, ([down, up]) => (direction === 'all' ? [Infinity, up] : direction === 'up' ? [down, up + lines] : [down + lines, up]))
  }
  function fold(path: string, to: boolean | null, method = 'toggleFile') {
    const at = fileIndex(method, path)
    const now = untracked(collapsed)
    if (at < 0 || now.has(path) === to) return
    const next = new Set(now)
    if (now.has(path)) next.delete(path)
    else next.add(path)
    collapsed.set(next)
    props.onFileToggle?.({ file: describe(untracked(source), at, next) })
  }
  const goToHunk = (index: number) => {
    const s = untracked(source)
    if (!within('goToHunk', '改动', index, s.model.hunks.length)) return
    const file = fileOfHunk(s, index)
    if (file >= 0) fold(s.sections[file].path, false)
    afterAnswer(() => goTo({ hunk: index }, true))
  }
  /** 从正停着的那处改动往前、往后；没有就按滚动的位置找。 */
  const step = (by: number) => untracked(() => {
    const list = spans()
    if (!list.length) return null
    const here = nav && 'hunk' in nav.target ? list.findIndex((s) => s.hunk === (nav.target as { hunk: number }).hunk) : -1
    if (here >= 0) return list[(here + by + list.length) % list.length].hunk
    const y = scrollY() - inset().top
    if (by > 0) return (list.find((s) => s.top > y + 1) || list[0]).hunk
    if (by < 0) return ([...list].reverse().find((s) => s.top < y - 1) || list[list.length - 1]).hunk
    return (list.find((s) => s.top <= y && y < s.bottom) || list.find((s) => s.top >= y && s.top < y + view().height))?.hunk ?? null
  })
  const stepTo = (by: number) => {
    const hunk = step(by)
    if (hunk !== null) goToHunk(hunk)
    return hunk
  }
  /** 收起的地方展开到这一行看得见，前后再多几行。 */
  const open = (side: Side, line: number) => untracked(() => {
    const { hunks } = source().model
    const context = props.contextLines ?? 3
    const gap = hunks.findIndex((h) => h[side][1] > line)
    const at = gap < 0 ? hunks.length : gap
    if (hunks[at] && hunks[at][side][0] <= line) return
    const above = line - (hunks[at - 1]?.[side][1] ?? 0)
    const below = (hunks[at]?.[side][0] ?? linesOf(source(), side)) - line - 1
    const [head, tail] = [at === 0, at === hunks.length]
    if (!tail && (head || below < above)) widen(at, ([down, up]) => [down, Math.max(up, below + 1 + context - context)])
    else widen(at, ([down, up]) => [Math.max(down, above + 1 + context - (head ? 0 : context)), up])
  })
  const revealLine = (side: Side, line: number, options?: { path?: string | null; vertical?: string; animated?: boolean } | null) => {
    const s = untracked(source)
    const at = textLine(s, side, options?.path, line)
    if (at < 0) return warnOnce(`diff.revealLine:${side}${line}`, s.sections.length && !options?.path ? 'DiffView.revealLine：补丁里的行要给出 path' : `DiffView.revealLine：${side} 那边没有第 ${line} 行`)
    if (!untracked(rows).some((r) => lineAt(r, side) === at)) {
      if (s.sections.length) fold(options.path, false)
      else open(side, at)
    }
    afterAnswer(() => untracked(() => {
      const row = rows().findIndex((r) => lineAt(r, side) === at)
      if (row < 0) return
      // 留白跟着行一起滚，盖在上面的按钮不动：要露在留白之间。
      const [top, height, y, room] = [topOf(row), geometry().heights[row], scrollY(), Math.max(0, view().height - inset().top - inset().bottom)]
      if (view().height && !room) return
      const vertical = options?.vertical ?? 'nearest'
      const bottom = top + height
      let to = top
      if (vertical === 'center') to = top + height / 2 - room / 2
      else if (vertical === 'end') to = bottom - room
      else if (vertical === 'nearest') {
        if (room && ((top >= y && bottom <= y + room) || (top <= y && bottom >= y + room))) return
        to = !room || top < y === height <= room ? top : bottom - room
      }
      goTo({ side, line: at, above: top - to + inset().top }, options?.animated ?? true)
    }))
  }
  const read = <T>(fn: () => T) => async () => untracked(fn)
  api(props, root, {
    hunks: read(() => source().model.hunks.map((_, i) => hunkOf(source(), i))),
    stats: read(stats),
    goToHunk, revealLine, expand,
    revertHunk: (index: number) => change('revertHunk', index, (m) => ({ old: m.old, new: revertHunk(m, m.hunks[index]) })),
    acceptHunk: (index: number) => change('acceptHunk', index, (m) => ({ old: acceptHunk(m, m.hunks[index]), new: m.new })),
    expandAll: () => expansions.set(new Map(Array.from({ length: untracked(source).model.hunks.length + 1 }, (_, i) => [i, [Infinity, 0]]))),
    collapseAll: () => expansions.set(new Map()),
    lineInfo: async (side: Side, line: number) => lineInfo(side, line),
    selectedLines: read(selection),
    setSelectedLines(range?: LineRange | null) {
      const count = range ? linesOf(untracked(source), range.side) : 0
      const [start, end] = range ? [Math.min(range.start, range.end), Math.max(range.start, range.end)] : [0, 0]
      const next = range && start < count ? { side: range.side, start, end: Math.min(end, count - 1) } : null
      selection.set(next)
    },
    selectedText: read(() => {
      const s = selection()
      return s ? Array.from({ length: s.end - s.start + 1 }, (_, i) => lineOf(source(), s.side, s.start + i)).join('\n') : ''
    }),
    nextHunk: async () => stepTo(1), previousHunk: async () => stepTo(-1), currentHunk: async () => step(0),
    files: read(() => source().sections.map((_, i) => describe(source(), i, collapsed()))),
    scrollToFile(path: string) {
      const file = fileIndex('scrollToFile', path)
      if (file >= 0) goTo({ file }, true)
    },
    collapseFile: (path: string) => fold(path, true, 'collapseFile'), expandFile: (path: string) => fold(path, false, 'expandFile'), toggleFile: (path: string) => fold(path, null),
    hunkBounds: read(hunkBounds), visibleRange: read(visibleRange),
    scrollOffset: read(() => ({ x: 0, y: scrollY() })),
    setScrollOffset(offset: { y: number }) {
      pending = null
      const end = untracked(scrollMax)
      const y = Math.min(end, Math.max(0, offset?.y || 0))
      nav = end > 0 && offset.y >= end ? { target: { end: true }, y, aiming: true, arrived: true } : null
      if (nav) settle()
      scrollY.set(y)
      scrollTo(root, 0, y, false)
    },
  })
  return root
}
DiffView.stats = (oldText: string, newText: string, options?: { ignoreWhitespace?: boolean } | null) => DiffModel.of(String(oldText ?? ''), String(newText ?? ''), !!options?.ignoreWhitespace).stats()

/** 在记号、改动、标记的边界上切开；制表符换成空格。 */
function cut(text: string, marks: Mark[], changed: [number, number][], pieces: Piece[]): Span[] {
  if (marks.length > MOST_TOKENS) marks = []
  const cuts = new Set([0, text.length])
  for (const [a, b] of [...marks, ...changed]) cuts.add(a).add(b)
  for (const p of pieces) cuts.add(p.start).add(p.end)
  const at = [...cuts].filter((c) => c <= text.length).sort((a, b) => a - b)
  const out: Span[] = []
  let [column, mark, change] = [0, 0, 0]
  for (let i = 0; i + 1 < at.length; i++) {
    const [from, to] = [at[i], at[i + 1]]
    while (mark < marks.length && marks[mark][1] <= from) mark++
    while (change < changed.length && changed[change][1] <= from) change++
    const over = pieces.filter((p) => p.start <= from && p.end >= to)
    const raw = text.slice(from, to)
    out.push({
      text: expandTabs(raw, column),
      token: [...over].reverse().find((p) => p.item.token)?.item.token ?? (marks[mark]?.[0] <= from ? marks[mark][2] : null),
      changed: changed[change]?.[0] <= from,
      looks: over.map((p) => p.item).filter((d) => d.class || d.style),
    })
    column += widthOf(raw, column)
  }
  return out
}
function wrapSpans(spans: Span[], starts: number[]): Span[][] {
  const lines: Span[][] = starts.map(() => [])
  let at = 0
  let line = 0
  for (const span of spans) {
    const end = at + span.text.length
    for (let from = at; from < end; ) {
      while (line + 1 < starts.length && starts[line + 1] <= from) line++
      const to = Math.min(end, starts[line + 1] ?? Infinity)
      lines[line].push({ ...span, text: span.text.slice(from - at, to - at) })
      from = to
    }
    at = end
  }
  return lines
}
