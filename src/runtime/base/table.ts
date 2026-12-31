// 数据表：几百万行、几十列，只画看得见的格子。
//
// 滚动是一个横竖都能滚的 `scroll-view`；标题行和固定的列用 `position: sticky` 停在边上，不跟着 JS 走。
// 行和列按槽位复用：滚过去的那一格换成新的内容，不重建节点。

import { blur, keyboard } from '../core/focus.ts'
import { warnOnce } from '../core/tree.ts'
import { each } from '../core/rt.ts'
import { scrollTo } from '../input/scroll.ts'
import { Clipboard } from '../services/device.ts'
import { measureAll } from '../services/measure.ts'
import { textWidth } from '../services/text.ts'
import { edgeSpeed, ROLL_MS } from './autoscroll.ts'
import { api, batch, bits, clamp, cleanup, computed, drawn, effect, host, NO_REF, kept, part, show, signal, untracked, type Accessor, type Node, type Props, type Sheet } from './parts.ts'
import { focus, focused, mod, onKeys, type Table } from './keys.ts'
import { overscan, sameRange, slots } from './slots.ts'
import { Columns, SORT_WIDTH } from './table-columns.ts'
import { extendSelection, stepSelection, tabSelection, type Nav, type Position, type Selection } from './table-keys.ts'

/** 浏览器画不了更高的内容；行再多也只滚这么长，位置另外换算。 */
const MAX_EXTENT = 3_000_000
const FIT_ROWS = 500
const COPY_ROWS = 100_000
const MOVE_SLOP = 4

type Zone = 'fixed' | 'scroll' | 'end'

const textOf = (v: any) => (v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? '' : String(v))
const signOf = (v: any) => (typeof v === 'number' ? Math.sign(v) : typeof v === 'string' ? (v[0] === '+' ? 1 : v[0] === '-' || v[0] === '−' ? -1 : 0) : 0)
const tsv = (v: any) => (typeof v === 'string' && /[\t\r\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : textOf(v))
const sameSelection = (a: Selection, b: Selection) => JSON.stringify(a && [a.row ?? null, a.column ?? null, a.range ?? null]) === JSON.stringify(b && [b.row ?? null, b.column ?? null, b.range ?? null])

export function DataTable(props: Props) {
  const [nothing, loadingView] = [kept(() => props.empty), kept(() => props.loadingView)]
  const on = (name: string, fallback: boolean) => () => (props[name] ?? fallback) as boolean
  const [rowsSelect, columnsSelect, cellsSelect] = [on('rowSelectable', true), on('columnSelectable', true), on('cellSelectable', false)]
  const defs = () => (props.columns || []) as any[]
  const data = () => (props.data || []) as any[]
  const dataStart = () => Number(props.dataStart) || 0
  const count = computed(() => props.rowCount ?? dataStart() + data().length)
  const rowHeight = computed(() => Math.max(1, props.rowHeight ?? 32))
  const headerRow = computed(() => Math.max(1, props.headerHeight ?? rowHeight()))
  const groups = () => (props.groups || []) as any[][]
  const levels = computed(() => groups().length + 1)
  const headerHeight = computed(() => headerRow() * levels())
  const fontSize = () => props.fontSize ?? 14
  const hasLead = computed(() => props.rowHeader ?? cellsSelect())
  const lead = computed(() => (hasLead() ? Math.max(40, String(Math.max(1, count())).length * fontSize() * 0.6) : 0))

  // 列 ------------------------------------------------------------------------
  let model = new Columns(untracked(defs))
  const layout = signal(0)
  const relaid = () => layout.set(untracked(layout) + 1)
  const columns = () => (layout(), model)
  const view = signal({ width: 0, height: 0 }, { equals: (a, b) => a.width === b.width && a.height === b.height })
  let first = true
  effect(() => {
    const next = defs()
    if (first) return void (first = false)
    untracked(() => {
      const old = model
      model = new Columns(next, old)
      relaid()
      // 正在移动的列记的是第几列，不能接着拖。
      drag.set(null)
      // 选中的列按 `key` 跟着走，没有了是 -1。
      const kept = (column: number) => model.keys.indexOf(old.keys[column])
      const at = (p: Position) => ({ ...p, column: kept(p.column) })
      // 应用给的还没有显示出来时，留着它写的位置；一列都没有时也留着。
      if (!given || (shown && next.length)) own.update((s) => {
        if (!s?.range) return s?.column == null ? s : { ...s, column: kept(s.column) }
        const { start, end, active } = s.range
        return { range: { start: at(start), end: at(end), active: active && kept(active.column) >= 0 ? at(active) : null } }
      })
      active.update((a) => (a?.column == null ? a : model.atOf(kept(a.column)) < 0 ? null : { ...a, column: kept(a.column) }))
    })
  })
  effect(() => {
    const room = view().width - lead()
    layout()
    untracked(() => void (room > 0 && model.setRoom(room) && relaid()))
  })

  // 内容 ----------------------------------------------------------------------
  const raw = (row: number, def: number) => {
    const line = data()[row - dataStart()]
    if (line == null) return undefined
    return Array.isArray(line) ? line[def] : line[defs()[def]?.key]
  }
  const cellText = (row: number, def: number) => textOf(raw(row, def))
  const titleOf = (def: number) => defs()[def]?.title ?? defs()[def]?.key ?? ''
  const cellClasses = computed(() => new Map(((props.cellClasses || []) as any[]).map((c) => [`${c.row},${c.column}`, c.class as string])))

  // 滚动 ----------------------------------------------------------------------
  let scroller: Node = null
  const scrollX = signal(0)
  const scrollY = signal(0)
  /** 行很多时：内容的位置 = 滚动的位置 + 这么多。 */
  const shift = signal(0)
  const bodyView = computed(() => Math.max(0, view().height - headerHeight()))
  const total = computed(() => count() * rowHeight())
  const extent = computed(() => Math.min(total(), MAX_EXTENT))
  const contentMax = () => Math.max(0, total() - bodyView())
  const scrollMax = () => Math.max(0, extent() - bodyView())
  const contentY = () => Math.min(contentMax(), Math.max(0, scrollY() + shift()))
  const goTo = (x: number, y: number, animated: boolean) => {
    if (!scroller) return
    let to = y
    if (untracked(total) > MAX_EXTENT) {
      to = untracked(anchor(y))
      shift.set(y - to)
      animated = false
    }
    if (!animated) {
      scrollX.set(x)
      scrollY.set(to)
    }
    scrollTo(scroller, x, to, animated)
  }
  /** 内容的位置 → 滚动的位置：按比例，靠近两头时留出一样多的余地。 */
  const anchor = (content: number) => () => {
    const room = scrollMax()
    const max = contentMax()
    const pad = Math.min(room / 64, room / 2)
    return Math.round(Math.min(Math.max((content / Math.max(1, max)) * room, Math.min(content, pad)), Math.max(0, room - Math.min(max - content, pad))))
  }
  effect(() => {
    if (total() <= MAX_EXTENT) untracked(() => shift() && shift.set(0))
  })
  const rested = () => {
    if (untracked(total) <= MAX_EXTENT) return
    const y = untracked(contentY)
    const at = untracked(scrollY)
    const [before, after] = [y, untracked(contentMax) - y]
    // 离滚动区的头比离内容的头近得多：换个位置接着滚。
    if ((at < before && at < 4000) || (untracked(scrollMax) - at < after && untracked(scrollMax) - at < 4000)) goTo(untracked(scrollX), y, false)
  }

  const visibleRows = computed<[number, number]>(() => {
    const h = rowHeight()
    const y = contentY()
    const start = Math.min(count(), Math.floor(y / h))
    return [start, Math.max(start, Math.min(count(), Math.ceil((y + bodyView()) / h)))]
  }, { equals: sameRange })
  const visibleColumns = computed<[number, number]>(() => {
    const c = columns()
    const from = c.fixedWidth + scrollX()
    return c.visible(from, from + Math.max(0, view().width - lead() - c.fixedWidth - c.endWidth))
  }, { equals: sameRange })
  // 前后多画一些；按块变，不是每滚一行都换。
  const rowRange = computed<[number, number]>(() => {
    const [start, end] = visibleRows()
    if (!view().height) return [0, 0]
    return overscan([start, end], count())
  }, { equals: sameRange })
  const columnRange = computed<[number, number]>(() => {
    const [start, end] = visibleColumns()
    const c = columns()
    return [Math.max(c.fixed, start - 2), Math.min(c.end, end + 2)]
  }, { equals: sameRange })

  // 选中 ----------------------------------------------------------------------
  const own = signal<Selection>(null)
  /** `own` 是应用给的：它的行、列还没有时先等着，有了再选中；用户选了别的就不等了。 */
  let given = false
  let shown: Selection = null
  const active = signal<{ row: number | null; column: number | null } | null>(null)
  const allowed = (s: Selection): Selection => {
    if (!s) return null
    const hidden = (c: number) => c < 0 || c >= defs().length || columns().atOf(c) < 0
    if (s.range) {
      const { start, end } = s.range
      return cellsSelect() && ![start, end].some((p) => p.row < 0 || p.row >= count() || hidden(p.column)) ? { range: s.range } : null
    }
    const [r, c] = [s.row ?? null, s.column ?? null]
    if ((r !== null && r >= count()) || (c !== null && hidden(c))) return null
    if (r !== null && c !== null) return cellsSelect() ? { row: r, column: c } : rowsSelect() ? { row: r } : null
    return r !== null ? (rowsSelect() ? { row: r } : null) : c !== null && columnsSelect() ? { column: c } : null
  }
  // 应用给的盖过用户选的；之后用户还能再选。
  let had = false
  effect(() => {
    const next = props.selection
    // 没给和 `null` 都不管用户选的；从有到 `null` 才清空。
    if (next != null || had) {
      given = next != null
      own.set(next ?? null)
    }
    had = next != null
  })
  const selection = computed<Selection>(() => allowed(own()), { equals: sameSelection })
  effect(() => {
    shown = selection()
    // 用户选的，行或列没有了就不再选中。
    if (!shown && !given) own.set(null)
  })
  const select = (next: Selection, report = true) => {
    const s = untracked(() => allowed(next))
    const same = sameSelection(untracked(selection), s)
    if (!sameSelection(untracked(own), s)) {
      given = false
      own.set(s)
    }
    if (same) return
    if (report) props.onSelectionChange?.({ selection: s && { row: s.row ?? null, column: s.column ?? null, range: s.range ?? null } })
  }
  const canSelect = (def: number) => untracked(defs)[def]?.selectable ?? true
  /** 电脑上按着的修饰键。Shift 和 Ctrl（Command）加点击可以留给应用自己选。 */
  const pressed = () => {
    const { shift, control, alt, platform } = keyboard.modifiers
    const second = keyboard.clicks ? control : platform
    return { keys: { shift, control, alt, platform }, second, selects: (props.selectOnModifierPress ?? true) || !(second || shift) }
  }
  const press = (row: number, column: number | null, header: boolean, clicks: number) => {
    focus(root)
    active.set(null)
    const { keys, second, selects } = untracked(pressed)
    const now = untracked(selection)
    const cells = untracked(cellsSelect)
    if (column !== null && cells) {
      if (canSelect(column) && selects) {
        if (keys.shift && !second && untracked(() => props.cellRangeSelectable)) {
          const at = now?.range || { start: now?.row != null && now.column != null ? { row: now.row, column: now.column } : { row, column } }
          select({ range: { ...at, end: { row, column } } })
        } else {
          const again = now?.row === row && now?.column === column
          select(again && clicks !== 2 && !untracked(hasLead) && untracked(rowsSelect) ? { row } : { row, column })
        }
      }
    } else if (selects && untracked(rowsSelect)) select({ row })
    const at = header ? null : column
    props.onRowPress?.({ row, column: at, clicks, ...keys })
    if (clicks === 2) props.onDoublePress?.({ target: { row, column: at } })
  }
  const pressTitle = (def: number, clicks: number) => {
    focus(root)
    const { keys, selects } = untracked(pressed)
    if (selects && untracked(columnsSelect) && canSelect(def)) select({ column: def })
    props.onColumnPress?.({ column: def, clicks, ...keys })
    if (clicks === 2) props.onDoublePress?.({ target: { row: null, column: def } })
  }
  const menu = (row: number | null, column: number | null, at: { x: number; y: number }) => {
    if (!props.onContextMenu) return
    focus(root)
    active.set({ row, column: row !== null && !untracked(cellsSelect) ? null : column })
    props.onContextMenu({ row, column, x: at.x, y: at.y })
  }
  const holds = (target: () => [number | null, number | null]) => (props.onContextMenu ? { __hold: (at: any) => menu(...target(), at) } : {})

  // 外观 ----------------------------------------------------------------------
  const looks = (names: () => (string | false | null | undefined)[], extra: () => any = () => '') => ({
    class: () => [...names().filter(Boolean).map((n) => props.classes?.[n as string]), extra()].filter(Boolean).join(' '),
    style: () => names().filter(Boolean).map((n) => props.styles?.[n as string]).filter(Boolean),
  })
  const styled = (name: string) => !!props.classes?.[name] || !!props.styles?.[name]
  /** 停在边上的列要盖住下面滚过去的：用表的底色垫着。 */
  const solid = {
    class: () => `${props.classes?.root || ''} ${props.class || ''}`.split(/\s+/).filter((t) => /(^|:)bg-/.test(t)).join(' '),
    style: () => {
      const backgroundColor = props.styles?.root?.backgroundColor ?? (Array.isArray(props.style) ? Object.assign({}, ...props.style.flat()) : props.style)?.backgroundColor
      return backgroundColor ? { backgroundColor } : null
    },
  }

  const width = (zone: Zone) => (zone === 'fixed' ? lead() + columns().fixedWidth : zone === 'end' ? columns().endWidth : columns().starts[columns().end] - columns().fixedWidth)
  /** 列在自己那一段里从哪里开始。 */
  const leftOf = (zone: Zone, at: number) => {
    const c = columns()
    return c.starts[at] - (zone === 'fixed' ? -lead() : zone === 'end' ? c.starts[c.end] : c.fixedWidth)
  }
  const zoneList = (zone: Zone) => computed(() => {
    const c = columns()
    if (zone !== 'scroll') return zone === 'fixed' ? c.order.slice(0, c.fixed) : c.order.slice(c.end)
    // 正在移动的列滚出去以后，标题留着：手指还按在它上面。
    const [start, end] = columnRange()
    return c.order.filter((_, at) => (at >= start && at < end) || (at === held() && at >= c.fixed && at < c.end))
  }, { equals: (a, b) => !!a && a.join() === b.join() })
  // 移动列 --------------------------------------------------------------------
  /** `from` 是显示的第几列，`x` 是手指在表里的位置。 */
  const drag = signal<{ from: number; x: number } | null>(null)
  const held = computed(() => drag()?.from ?? -1)
  const loose = (at: number) => at >= columns().fixed && at < columns().end
  /** 现在松手会放到第几列：不出自己那一段，也不出看得见的。 */
  const target = computed(() => {
    const d = drag()
    if (!d) return -1
    const c = columns()
    const x = d.x - lead()
    const [low, high] = loose(d.from) ? visibleColumns() : c.zone(d.from)
    const at = loose(d.from) ? x + scrollX() : d.from < c.fixed ? x : d.x - view().width + c.total
    let to = low
    while (to < high - 1 && at >= c.starts[to + 1]) to++
    return to
  })
  /** 拖到两边时横着滚到哪里。 */
  const rollTo = computed(() => {
    const d = drag()
    if (!d || !loose(d.from)) return null
    const c = columns()
    const now = scrollX()
    const room = view().width - lead() - c.fixedWidth - c.endWidth
    const to = clamp(now + (edgeSpeed(d.x - lead() - c.fixedWidth, room) * ROLL_MS) / 16, 0, Math.max(0, lead() + c.total - view().width))
    return Math.abs(to - now) < 0.5 ? null : to
  })
  const rolling = computed(() => rollTo() !== null)
  // 手指停在边上不动时也一直滚。
  effect(() => {
    if (!rolling()) return
    const timer = setInterval(() => batch(() => {
      const to = untracked(rollTo)
      if (to !== null) goTo(to, untracked(contentY), false)
    }), ROLL_MS)
    cleanup(() => clearInterval(timer))
  })
  const lists = { fixed: zoneList('fixed'), scroll: zoneList('scroll'), end: zoneList('end') }
  const has = { fixed: computed(() => lead() > 0 || columns().fixed > 0), end: computed(() => columns().end < columns().count) }
  const sticky = (zone: Zone): Sheet => ({ position: 'sticky', zIndex: 1, flexShrink: 0, height: '100%', width: width(zone), ...(zone === 'fixed' ? { left: 0 } : { right: 0 }) })
  const edge = (zone: Zone) => show(() => styled('fixedEdge') && (zone === 'end' ? has.end() : columns().fixed > 0), () =>
    part({ ...looks(() => ['fixedEdge']), pointerEvents: 'none', __base: { position: 'absolute', top: 0, bottom: 0, width: 1, ...(zone === 'end' ? { left: 0 } : { right: 0 }) } }))
  /** 一行（或标题的一行）分成三段：左边停着、中间滚动、右边停着。 */
  const zones = (draw: (zone: Zone) => any) => [
    show(has.fixed, () => part({ __base: () => sticky('fixed'), ...solid }, draw('fixed'), edge('fixed'))),
    part({ __base: () => ({ position: 'relative', flexShrink: 0, height: '100%', width: width('scroll') }) }, draw('scroll')),
    part({ __base: { flexGrow: 1 } }),
    show(has.end, () => part({ __base: () => sticky('end'), ...solid }, draw('end'), edge('end'))),
  ]
  const clicksOf = (e: any) => e?.clickCount || 1

  // 格子 ----------------------------------------------------------------------
  const toneClass = (row: number, def: number) => {
    const column = defs()[def]
    if (!column) return ''
    const sign = column.positiveClass || column.negativeClass ? signOf(raw(row, def)) : 0
    return [column.cellClass, sign > 0 ? column.positiveClass : sign < 0 ? column.negativeClass : '', cellClasses().get(`${row},${def}`)].filter(Boolean).join(' ')
  }
  const JUSTIFY: Record<string, string> = { start: 'flex-start', center: 'center', end: 'flex-end' }
  const cell = (row: Accessor<number>, def: Accessor<number>, zone: Zone) => {
    const chosen = computed(() => {
      const s = selection()
      return !!s && !s.range && s.row === row() && s.column === def()
    })
    const inColumn = computed(() => {
      const s = selection()
      return !!s && !s.range && s.row == null && s.column === def()
    })
    const marked = computed(() => active()?.row === row() && active()?.column === def())
    const render = () => defs()[def()]?.renderCell ?? props.renderCell
    const custom = computed(() => !!render())
    const align = () => defs()[def()]?.align ?? 'start'
    const there = () => row() >= 0 && def() >= 0
    return part(
      {
        ...looks(() => ['cell', inColumn() && 'cellColumnSelected', chosen() && 'cellSelected', marked() && 'cellActive'], () => (there() ? toneClass(row(), def()) : '')),
        role: 'cell', focusable: false,
        __states: () => bits({ selected: chosen() || inColumn() }),
        __base: () => ({
          position: 'absolute', top: 0, height: '100%', left: there() ? leftOf(zone, columns().atOf(def())) : 0, width: there() ? columns().widths[def()] : 0, overflow: 'hidden',
          ...(custom() ? { flexDirection: 'column', justifyContent: 'center' } : { flexDirection: 'row', alignItems: 'center', justifyContent: JUSTIFY[align()] }),
        }),
        __live: () => (there() ? {} : { display: 'none' }),
        onPress: (e: any) => press(untracked(row), untracked(def), false, clicksOf(e)),
        ...holds(() => untracked(() => [row(), def()])),
      },
      drawn(render, () => (there() ? { row: row(), column: def(), key: String(defs()[def()].key), text: cellText(row(), def()), selected: chosen() || selection()?.row === row() } : undefined), () =>
        part({ tag: 'text', __base: () => ({ numberOfLines: 1, minWidth: 0, width: '100%', textAlign: align() === 'start' ? 'left' : align() === 'end' ? 'right' : 'center' }) }, () => (there() ? cellText(row(), def()).replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ') : ''))),
    )
  }
  const inRange = (row: number) => {
    const range = selection()?.range
    return !!range && row >= Math.min(range.start.row, range.end.row) && row <= Math.max(range.start.row, range.end.row)
  }
  const number = (row: Accessor<number>) => show(hasLead, () =>
    part(
      {
        ...looks(() => ['rowHeader', inRange(row()) && 'rowHeaderHighlighted']),
        focusable: false,
        __base: () => ({ position: 'absolute', left: 0, top: 0, bottom: 0, width: lead(), flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }),
        onPress: (e: any) => press(untracked(row), null, true, clicksOf(e)),
      },
      part({ tag: 'text', __base: { numberOfLines: 1 } }, () => String(row() + 1)),
    ))
  const columnSlots = slots(columnRange)
  const body = (row: Accessor<number>) => {
    const chosen = computed(() => {
      const s = selection()
      return !!s && !s.range && s.row === row() && s.column == null
    })
    const line = (zone: Zone) =>
      part(
        {
          ...looks(() => ['row', props.stripe && row() % 2 === 1 && 'rowOdd', chosen() && 'rowSelected', active()?.row === row() && active()?.column == null && 'rowActive'], () => props.rowClasses?.[row() - dataStart()] ?? ''),
          __base: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, __states: () => bits({ selected: chosen() }),
        },
        zone === 'fixed' ? number(row) : null,
        zone === 'scroll'
          ? each(columnSlots.list, (slot: any) => {
              const at = columnSlots.item(untracked(slot))
              return cell(row, computed(() => (at() < 0 ? -1 : columns().order[at()] ?? -1)), zone)
            })
          : each(lists[zone], (def: any) => cell(row, def, zone), (d: number) => d),
      )
    return part(
      {
        role: 'row', focusable: false, accessibilityState: () => ({ selected: chosen() }),
        __base: () => ({ position: 'absolute', left: 0, right: 0, top: headerHeight(), height: rowHeight(), flexDirection: 'row' }),
        __live: () => (row() < 0 ? { display: 'none' } : { translate: [0, row() * rowHeight() - shift()] }),
        onPress: (e: any) => press(untracked(row), null, false, clicksOf(e)),
        ...holds(() => [untracked(row), null]),
      },
      ...zones(line),
    )
  }
  const rowSlots = slots(rowRange)

  // 标题 ----------------------------------------------------------------------
  const sortNext = (def: number) => {
    const { key } = untracked(defs)[def]
    const now = untracked(() => props.sort)
    const sort = now?.key !== key ? { key, direction: 'ascending' } : (now.direction ?? 'ascending') === 'ascending' ? { key, direction: 'descending' } : null
    props.onSortChange?.({ sort })
  }
  const arrow = (direction: 'ascending' | 'descending', sorted: () => any) => {
    const up = direction === 'ascending'
    return part(
      { ...looks(() => [up ? 'sortAscending' : 'sortDescending']), pointerEvents: 'none', __states: () => bits({ selected: sorted() === direction }), __base: { position: 'absolute', top: 4, right: 4, bottom: 4, left: 4 } },
      part({ __base: { position: 'absolute', left: 4.2, width: 3.6, height: 3.6, borderColor: 'currentColor', borderStyle: 'solid', borderLeftWidth: 1, transform: [{ rotate: '45deg' }], ...(up ? { top: 2.6, borderTopWidth: 1 } : { top: 5.8, borderBottomWidth: 1, transform: [{ rotate: '-45deg' }] }) } }),
    )
  }
  const title = (def: Accessor<number>, zone: Zone) => {
    const column = () => defs()[def()] || {}
    const sorted = () => (props.sort && props.sort.key === column().key ? props.sort.direction ?? 'ascending' : null)
    const chosen = computed(() => {
      const s = selection()
      if (!s) return false
      if (!s.range) return s.row == null && s.column === def()
      const [a, b] = [columns().atOf(s.range.start.column), columns().atOf(s.range.end.column)]
      const at = columns().atOf(def())
      return at >= Math.min(a, b) && at <= Math.max(a, b)
    })
    const align = () => column().align ?? 'start'
    const movable = () => untracked(() => column().movable ?? props.movableColumns ?? true)
    let grabbed = false
    let origin = 0
    // 分组的层数变了，标题会重建：拖到一半就算了。
    cleanup(() => grabbed && drag.set(null))
    const label = () =>
      drawn(() => props.renderHeaderCell, () => ({ column: def(), key: String(column().key), title: titleOf(def()), sort: sorted(), selected: chosen() }), () =>
        part({ tag: 'text', __base: () => ({ numberOfLines: 1, flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, textAlign: align() === 'start' ? 'left' : align() === 'end' ? 'right' : 'center' }) }, () => titleOf(def())))
    const resizing = () => column().resizable ?? props.resizableColumns ?? true
    let startWidth = 0
    let startX = 0
    let moved = false
    let sized = ''
    return part(
      {
        ...looks(() => ['headerCell', sorted() && 'headerCellSorted', chosen() && 'headerCellSelected', held() >= 0 && held() === columns().atOf(def()) && 'headerCellDragging'], () => column().headerClass),
        role: 'columnheader', focusable: false, accessibilityState: () => ({ selected: chosen() }),
        __base: () => ({ position: 'absolute', top: 0, height: '100%', left: leftOf(zone, columns().atOf(def())), width: columns().widths[def()], flexDirection: 'row', alignItems: 'center', overflow: 'hidden', justifyContent: JUSTIFY[align()] }),
        onPress: (e: any) => {
          if (grabbed) return void (grabbed = false)
          pressTitle(untracked(def), clicksOf(e))
        },
        ...holds(() => [null, untracked(def)]),
        onTouchStart: (e: any) => {
          grabbed = false
          origin = e.pageX
        },
        onMoveShouldSetResponder: () => false,
        // 横着拖标题移动这一列。按住时外面的滚动停下。
        ...(movable()
          ? {
              onStartShouldSetResponder: () => movable(),
              onResponderGrant: () => false,
              onResponderMove(e: any) {
                const now = untracked(drag)
                // 拖着时列变了：这一次不再拖。
                if (!now && (grabbed || Math.abs(e.pageX - origin) <= MOVE_SLOP)) return
                // 表可能跟着外面滚过，量一下它现在在哪。
                if (!grabbed) void measureAll([scroller])
                grabbed = true
                drag.set({ from: now?.from ?? model.atOf(untracked(def)), x: e.pageX - (scroller.rect?.left || 0) })
              },
              onResponderRelease() {
                const d = untracked(drag)
                const to = untracked(target)
                drag.set(null)
                if (!d || d.from === to) return
                const key = String(untracked(defs)[model.order[d.from]].key)
                if (!model.moveTo(d.from, to)) return
                relaid()
                props.onColumnMove?.({ key, from: d.from, to, order: model.all.map((i) => model.keys[i]) })
              },
              onResponderTerminate: () => drag.set(null),
            }
          : {}),
      },
      () => {
        const sortable = !!column().sortable
        if (!sortable && !styled('headerContent')) return untracked(label)
        return untracked(() =>
          part(
            { ...looks(() => ['headerContent']), __base: { flexGrow: 1, flexShrink: 1, flexBasis: 0, flexDirection: 'row', alignItems: 'center', minWidth: 0 } },
            label(),
            sortable
              ? part({ ...looks(() => ['sortIndicator']), role: 'button', focusable: false, testID: () => `sort:${column().key}`, __base: { position: 'relative', flexShrink: 0, width: SORT_WIDTH, height: SORT_WIDTH }, onPress: () => sortNext(untracked(def)) }, arrow('ascending', sorted), arrow('descending', sorted))
              : null,
          ))
      },
      show(resizing, () =>
        part(
          {
            class: 'group', role: 'splitter', focusable: false, __base: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 9, flexDirection: 'row', justifyContent: 'flex-end' }, hitSlop: { left: 10 },
            onStartShouldSetResponder: () => true,
            onResponderGrant(e: any) {
              startWidth = model.widths[untracked(def)]
              startX = e.pageX
              moved = false
              sized = model.keys[untracked(def)]
              return true
            },
            onResponderMove(e: any) {
              // 列换过了，这里已经是另一列。
              if (model.keys[untracked(def)] !== sized) return
              const by = e.pageX - startX
              if (Math.abs(by) > MOVE_SLOP) moved = true
              if (moved) setWidth(untracked(def), startWidth + by)
            },
            // 系统收走了手指：回到开始时的宽度。
            onResponderTerminate: () => void (moved && setWidth(untracked(def), startWidth)),
            onResponderTerminationRequest: () => false,
            onPress: (e: any) => void (!moved && clicksOf(e) === 2 && fit(untracked(def))),
          },
          part({ ...looks(() => ['resizeHandle']), testID: () => `resize:${column().key}`, __base: { width: 1 } }),
        )),
    )
  }
  const groupCells = (level: number, zone: Zone) => computed(() => {
    const c = columns()
    const [low, high] = zone === 'fixed' ? [0, c.fixed] : zone === 'end' ? [c.end, c.count] : [c.fixed, c.end]
    let at = 0
    return groups()[level].flatMap((g: any) => {
      const from = at
      at = Math.min(at + Math.max(1, g.span ?? 1), c.count)
      return at > low && from < high && from < c.count ? [{ from: Math.max(from, zone === 'scroll' ? low : from), to: zone === 'scroll' ? Math.min(at, high) : at, label: g.label }] : []
    })
  })
  const headerLine = (index: number) => {
    const level = () => levels() - 2 - index
    const draw = (zone: Zone) => {
      if (untracked(level) < 0) return each(lists[zone], (def: any) => title(def, zone), (d: number) => d)
      return each(groupCells(untracked(level), zone), (g: any) =>
        part(
          { ...looks(() => ['groupCell']), __base: () => ({ position: 'absolute', top: 0, height: '100%', left: leftOf(zone, g().from), width: columns().starts[g().to] - columns().starts[g().from], flexDirection: 'row', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }) },
          part({ tag: 'text', __base: { numberOfLines: 1 } }, () => g().label),
        ), (g: any) => g.from)
    }
    // 停着的列有自己的底色，标题行的外观在上面再画一次。
    const face = (zone: Zone) => (zone === 'scroll' ? null : part({ ...looks(() => ['header']), pointerEvents: 'none', __base: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }, __live: () => (level() >= 0 ? { borderBottomWidth: 0 } : {}) }))
    return part({ role: 'row', __base: () => ({ position: 'relative', flexDirection: 'row', height: headerRow() }) }, ...zones((zone) => [face(zone), draw(zone)]))
  }

  // 尺寸 ----------------------------------------------------------------------
  function setWidth(def: number, width: number, report = true) {
    if (!model.setWidth(def, width)) return
    relaid()
    if (report) props.onColumnResize?.({ key: model.keys[def], width: model.widths[def] })
  }
  const measure = (def: number): [number, boolean] => {
    const column = untracked(defs)[def]
    const [start, end] = untracked(visibleRows)
    const from = Math.max(start - FIT_ROWS, untracked(dataStart))
    const to = Math.min(end + FIT_ROWS, untracked(dataStart) + untracked(data).length)
    const font = { fontSize: untracked(fontSize), fontFamily: untracked(() => props.fontFamily) }
    let widest = textWidth(String(untracked(() => titleOf(def))), font) + (column.sortable ? SORT_WIDTH : 0)
    let any = false
    const seen = new Set<string>()
    for (let row = from; row < to; row++) {
      const text = untracked(() => cellText(row, def))
      if (!text || seen.has(text)) continue
      any = true
      seen.add(text)
      widest = Math.max(widest, textWidth(text, font))
    }
    return [Math.ceil(widest + Math.max(0, column.fitPadding ?? 0)), any]
  }
  const fit = (def: number) => {
    setWidth(def, measure(def)[0])
    return model.widths[def]
  }
  effect(() => {
    if (!data().length) return
    const list = defs()
    // 手里的行在这一列都没有字：滚到新的行时再看。
    if (list.some((c, def) => c.autoFit && !model.fitted[def])) visibleRows()
    untracked(() => {
      const fits: [number, number][] = []
      list.forEach((c, def) => {
        if (!c.autoFit || model.fitted[def]) return
        const [width, any] = measure(def)
        if (any) fits.push([def, width])
      })
      if (model.applyFits(fits)) relaid()
    })
  })

  // 通知 ----------------------------------------------------------------------
  let [toldRows, toldColumns, loadedAt] = ['', '', -1]
  effect(() => {
    if (!view().width) return
    const [rows, cols] = [visibleRows(), visibleColumns()]
    const all = count()
    const near = !!props.hasMore && !props.loading && all > 0 && rows[1] + (props.loadMoreThreshold ?? 20) >= all
    // 行数变过就能再要：换成同样多的另一批行时也是。
    if (loadedAt !== all) loadedAt = -1
    untracked(() => {
      if (toldRows !== rows.join()) {
        toldRows = rows.join()
        props.onVisibleRowsChange?.({ range: { start: rows[0], end: rows[1] } })
      }
      if (toldColumns !== cols.join()) {
        toldColumns = cols.join()
        props.onVisibleColumnsChange?.({ range: { start: cols[0], end: cols[1] } })
      }
      if (near && loadedAt !== all) {
        loadedAt = all
        props.onLoadMore?.()
      }
    })
  })
  effect(() => {
    if (!props.onScroll || !view().width) return
    const event = {
      offset: { x: scrollX(), y: contentY() },
      contentSize: { width: columns().starts[columns().end] - columns().fixedWidth, height: total() },
      size: { width: Math.max(0, view().width - lead() - columns().fixedWidth - columns().endWidth), height: bodyView() },
    }
    untracked(() => props.onScroll(event))
  })

  // 选中一片格子 ----------------------------------------------------------------
  const box = computed(() => {
    const range = selection()?.range
    if (!range) return null
    const c = columns()
    const [a, b] = [c.atOf(range.start.column), c.atOf(range.end.column)]
    const h = rowHeight()
    const rows = [Math.min(range.start.row, range.end.row), Math.max(range.start.row, range.end.row) + 1]
    return { from: Math.min(a, b), to: Math.max(a, b) + 1, top: rows[0] * h - shift(), height: (rows[1] - rows[0]) * h }
  })
  const overlay = (zone: Zone) => {
    const rect = () => {
      const b = box()
      if (!b) return null
      const c = columns()
      const [low, high] = zone === 'fixed' ? [0, c.fixed] : zone === 'end' ? [c.end, c.count] : [c.fixed, c.end]
      const [from, to] = [Math.max(low, b.from), Math.min(high, b.to)]
      return from < to ? { position: 'absolute', left: leftOf(zone, from), width: c.starts[to] - c.starts[from], top: b.top, height: b.height } : null
    }
    return ['selectionFill', 'selectionOutline'].map((name) => show(() => styled(name) && rect(), () => part({ ...looks(() => [name]), pointerEvents: 'none', __base: () => rect() || { display: 'none' } })))
  }

  const contentWidth = () => lead() + columns().total
  const root = host(
    props,
    {
      skip: { ...NO_REF, class: 1, style: 1 }, role: 'grid', focusable: true, ...(() => {
        const base = looks(() => ['root'])
        return { class: () => [base.class(), props.class].filter(Boolean).join(' '), style: () => [base.style(), props.style] }
      })(),
      __base: () => ({ position: 'relative', overflow: 'hidden', fontSize: fontSize(), ...(props.fontFamily ? { fontFamily: props.fontFamily } : {}) }),
    },
    (scroller = part(
      {
        tag: 'scroll', __both: true, scrollbar: () => (props.verticalScrollbar ?? props.scrollbar ?? true) || (props.horizontalScrollbar ?? false), bounces: () => props.bounces ?? true,
        __base: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
        onLayout: ({ bounds }: any) => view.set(bounds.size),
        onScrollEnd: rested,
      },
      part(
        { __base: () => ({ position: 'relative', minWidth: '100%', width: contentWidth(), height: headerHeight() + extent(), minHeight: '100%' }) },
        part(
          { __base: () => ({ position: 'sticky', top: 0, zIndex: 2, height: headerHeight() }), ...solid },
          part({ ...looks(() => ['header']), __base: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } }, each(() => Array.from({ length: levels() }, (_, i) => `${i}/${levels()}`), (i: any) => headerLine(parseInt(untracked(i))))),
          show(hasLead, () => part({ ...looks(() => ['rowHeaderCorner']), pointerEvents: 'none', __base: () => ({ position: 'sticky', left: 0, zIndex: 2, width: lead(), height: headerHeight() }) })),
          show(() => held() >= 0 && styled('moveIndicator'), () =>
            part({ ...looks(() => ['moveIndicator']), pointerEvents: 'none', __base: () => {
              const d = drag()
              const c = columns()
              const at = d && target() > d.from ? target() + 1 : Math.max(0, target())
              const left = !d || loose(d.from) ? lead() + c.starts[at] : scrollX() + (d.from < c.fixed ? lead() : view().width - c.total) + c.starts[at]
              return { position: 'absolute', top: 0, bottom: 0, width: 2, zIndex: 3, left: left - 1 }
            } })),
        ),
        each(rowSlots.list, (slot: any) => body(rowSlots.item(untracked(slot)))),
        show(() => !!box(), () =>
          part({ pointerEvents: 'none', __base: () => ({ position: 'absolute', top: headerHeight(), left: 0, right: 0, height: extent(), flexDirection: 'row' }) }, ...zones((zone) => overlay(zone)).map((n) => n))),
      ),
    )),
    show(() => !count() && !props.loading, () => part({ ...looks(() => ['empty']), pointerEvents: 'box-none', __base: () => ({ position: 'absolute', top: headerHeight(), right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }) }, nothing)),
    show(() => props.loading, () => part({ pointerEvents: 'box-none', __base: () => ({ position: 'absolute', top: headerHeight(), right: 0, bottom: 0, left: 0 }) }, loadingView)),
  )
  effect(() => {
    if (!view().width) return
    untracked(() => scroller.own?.heard.add(heard))
  })
  function heard() {
    const { offset } = scroller.own
    scrollX.set(Math.max(0, offset.x))
    scrollY.set(Math.max(0, offset.y))
  }

  // 方法 ----------------------------------------------------------------------
  const reveal = (from: number, view: number, start: number, end: number) => (start < from || end - start > view ? start : end > from + view ? end - view : from)
  const textAt = (row: number, def: number) => untracked(() => tsv(raw(row, def)))
  const defOf = (key: string, method: string) => {
    const def = model.keys.indexOf(key)
    if (def < 0) warnOnce(`table.${method}:${key}`, `DataTable.${method}：没有列 ${key}`)
    return def
  }
  const revealRow = (row: number) => {
    const h = untracked(rowHeight)
    const from = untracked(contentY)
    const to = reveal(from, untracked(bodyView), row * h, (row + 1) * h)
    if (to !== from) goTo(untracked(scrollX), to, false)
  }
  const revealColumn = (def: number, animated: boolean) => {
    const at = model.atOf(def)
    if (at < model.fixed || at >= model.end) return
    const room = untracked(() => view().width - lead()) - model.fixedWidth - model.endWidth
    const from = untracked(scrollX)
    const to = reveal(from, room, model.starts[at] - model.fixedWidth, model.starts[at + 1] - model.fixedWidth)
    if (animated || to !== from) goTo(to, untracked(contentY), animated)
  }
  const copy = () => {
    const s = untracked(selection)
    if (!s) return
    let text = ''
    if (s.range) {
      const { start, end } = s.range
      if (start.row === end.row && start.column === end.column) return void Clipboard.writeText(untracked(() => cellText(start.row, start.column)))
      const [a, b] = [model.atOf(start.column), model.atOf(end.column)].sort((x, y) => x - y)
      const [from, to] = [start.row, end.row].sort((x, y) => x - y)
      const lines: string[] = []
      for (let row = from; row <= Math.min(to, from + COPY_ROWS - 1); row++) lines.push(model.order.slice(a, b + 1).map((def) => textAt(row, def)).join('\t'))
      text = lines.join('\n')
    } else if (s.row != null && s.column != null) text = untracked(() => cellText(s.row, s.column))
    else if (s.row != null) text = model.order.map((def) => untracked(() => cellText(s.row, def))).join('\t')
    else {
      const lines: string[] = []
      for (let row = 0; row < Math.min(untracked(count), COPY_ROWS); row++) lines.push(untracked(() => cellText(row, s.column)))
      text = lines.join('\n')
    }
    void Clipboard.writeText(text)
  }

  // 键盘 ----------------------------------------------------------------------
  const nav = (): Nav => ({
    rows: count(), columns: model.order.filter(canSelect), row: rowsSelect(), column: columnsSelect(), cell: cellsSelect(),
    page: Math.max(1, Math.floor(bodyView() / rowHeight())), wrap: props.loopSelection ?? true,
  })
  /** 选中走到的，滚到看得见；范围跟着动的那一头。 */
  const goSelect = (next: Selection) => {
    if (!next) return
    select(next)
    const { row, column } = next.range?.end || next
    if (row != null) revealRow(row)
    if (column != null) revealColumn(column, false)
  }
  const sortColumn = () => {
    const s = selection()
    if (s && !s.range && s.row == null && defs()[s.column]?.sortable) sortNext(s.column)
  }
  const keys = () => {
    if (focused() !== root) return null
    const now = selection()
    const table: Table = {
      escape: () => (now ? select(null) : blur(root)),
      enter() {
        const row = now?.range ? (now.range.active || now.range.start).row : now?.row
        if (row != null) props.onRowActivate?.({ row })
        else sortColumn()
      },
      space: sortColumn,
      [`${mod()}c`]: copy,
    }
    for (const by of ['up', 'down', 'left', 'right', 'pageup', 'pagedown', 'home', 'end']) {
      table[by] = () => goSelect(stepSelection(nav(), now, by))
      if (props.cellRangeSelectable) table[`shift+${by}`] = () => goSelect(extendSelection(nav(), now, by) || stepSelection(nav(), now, by))
    }
    // 走出头一格、末一格时不接，焦点离开这张表。
    for (const [key, back] of [['tab', false], ['shift+tab', true]] as const) {
      const next = tabSelection(nav(), now, back)
      if (next) table[key] = () => goSelect(next)
    }
    return table
  }
  onKeys(root, keys, { fixed: true })
  api(props, root, {
    scrollOffset: async () => ({ x: untracked(scrollX), y: untracked(contentY) }),
    scrollToOffset: (offset: any, animated?: boolean | null) => goTo(Math.max(0, offset.x || 0), Math.min(untracked(contentMax), Math.max(0, offset.y || 0)), animated ?? true),
    scrollToRow(row: number, animated?: boolean | null) {
      const h = untracked(rowHeight)
      goTo(untracked(scrollX), Math.min(untracked(contentMax), Math.max(0, row * h)), animated ?? true)
    },
    scrollToColumn(key: string, animated?: boolean | null) {
      const def = defOf(key, 'scrollToColumn')
      revealColumn(def, animated ?? true)
    },
    selection: async () => {
      const s = untracked(selection)
      return s && { row: s.row ?? s.range?.start.row ?? null, column: s.column ?? s.range?.start.column ?? null, range: s.range ?? null }
    },
    // 应用自己选的不再报给它。
    select(next?: Selection) {
      select(next ?? null, false)
      const row = next?.row ?? next?.range?.start.row
      if (typeof row === 'number') revealRow(row)
    },
    visibleRows: async () => ({ start: untracked(visibleRows)[0], end: untracked(visibleRows)[1] }),
    visibleColumns: async () => ({ start: untracked(visibleColumns)[0], end: untracked(visibleColumns)[1] }),
    columnWidths: async () => [...model.widths],
    setColumnWidth(key: string, width: number) {
      const def = defOf(key, 'setColumnWidth')
      if (def >= 0) setWidth(def, width)
    },
    async fitColumn(key: string) {
      const def = defOf(key, 'fitColumn')
      if (def < 0) throw new TypeError(`DataTable.fitColumn: no column \`${key}\``)
      return fit(def)
    },
    async dump(start?: number | null, end?: number | null) {
      const last = Math.min(untracked(count), end ?? Infinity)
      const rows: string[][] = []
      for (let row = start ?? 0; row < last; row++) rows.push(model.order.map((def) => untracked(() => cellText(row, def))))
      return { headers: model.order.map((def) => untracked(() => titleOf(def))), rows }
    },
    copy,
    focus: () => focus(root),
    blur: () => blur(root),
    menuTarget: async () => untracked(active),
    clearMenuTarget: () => active.set(null),
  })
  return root
}
