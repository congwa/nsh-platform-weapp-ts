// 日历和日期选择。日期在里面是从 1970-01-01 起的天数，页是 `年 × 12 + 月`。

import { timeParts, readTime, writeTime } from './fields.ts'
import { setStop } from '../core/focus.ts'
import { whenPainted } from '../core/tree.ts'
import { focus, focused, onKeys, type Table } from './keys.ts'
import { dropdown, openState, triggerRef, type Reason } from './popup.ts'
import { computed, drawn, effect, h, host, look, kept, part, show, signal, texts, untracked, wire, type Accessor, type Node, type Props, named, UNNAMED } from './parts.ts'

const DAY = 864e5
const YEARS = 20
const two = (n: number) => String(n).padStart(2, '0')
export const dayOf = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / DAY)
const split = (day: number) => {
  const d = new Date(day * DAY)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay() }
}
export const iso = (day: number) => {
  const { y, m, d } = split(day)
  return `${String(y).padStart(4, '0')}-${two(m)}-${two(d)}`
}
export function readDay(text: any): number | null {
  const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text ?? '')
  if (!m) return null
  const day = dayOf(Number(m[1]), Number(m[2]), Number(m[3]))
  return split(day).m === Number(m[2]) ? day : null
}
const today = () => {
  const now = new Date()
  return dayOf(now.getFullYear(), now.getMonth() + 1, now.getDate())
}
const pageOf = (day: number) => {
  const { y, m } = split(day)
  return y * 12 + m - 1
}
const monthOf = (page: number) => ({ year: Math.floor(page / 12), month: (((page % 12) + 12) % 12) + 1 })
const firstOf = (page: number) => {
  const { year, month } = monthOf(page)
  return dayOf(year, month, 1)
}
/** 这一页第一格的日期。 */
const firstShown = (page: number, firstDay: number) => {
  const first = firstOf(page)
  return first - ((split(first).w + 7 - (firstDay % 7)) % 7)
}
const weekCount = (page: number, firstDay: number) => Math.ceil((firstOf(page + 1) - firstShown(page, firstDay)) / 7)

/** 选中的日期：`range` 时是起止两天。 */
export interface Picked { range: boolean; start: number | null; end: number | null }
const picked = (range: boolean, start: number | null = null, end: number | null = null): Picked => ({ range, start, end })
const complete = (p: Picked) => p.start !== null && (!p.range || p.end !== null)
const samePick = (a: Picked, b: Picked) => a.range === b.range && a.start === b.start && a.end === b.end
/** 改成单个或范围。 */
const shaped = (p: Picked, range: boolean): Picked => (p.range === range ? p : picked(range, p.start))
const readPick = (value: any): Picked => (Array.isArray(value) ? picked(true, readDay(value[0]), readDay(value[1])) : picked(false, readDay(value)))
const pick = (p: Picked, day: number): Picked => (!p.range ? picked(false, day) : p.start !== null && p.end === null && day >= p.start ? picked(true, p.start, day) : picked(true, day))

function matches(matcher: any, day: number): boolean {
  if (!matcher) return false
  if (typeof matcher === 'function') return !!untracked(() => matcher(iso(day)))
  if (Array.isArray(matcher)) return matcher.includes(split(day).w)
  const at = (name: string) => readDay(matcher[name])
  const [from, to] = [at('from'), at('to')]
  if (from !== null || to !== null) return !(from !== null && day < from) && !(to !== null && day > to)
  const [before, after] = [at('before'), at('after')]
  return (before !== null && day < before) || (after !== null && day > after)
}

interface Entry { kind: string; value: number; date: string | null; year: number; month: number; today: boolean; outside: boolean }
const entry = (kind: string, value = 0, more: Partial<Entry> = {}): Entry => ({ kind, value, date: null, year: 0, month: 0, today: false, outside: false, ...more })
const sameEntry = (a: any, b: any) => !!a && !!b && Object.keys(a).every((k) => a[k] === b[k])

/** 加减几个月，日子超出时停在月底。 */
const addMonths = (day: number, by: number) => {
  const page = pageOf(day) + by
  return Math.min(firstOf(page) + split(day).d - 1, firstOf(page + 1) - 1)
}

/** 日历的内容：头、一页或几页的日子、选月份、选年份。`focusDays`：打开时焦点给日子（弹出层里）。 */
export function calendarParts(props: Props, value: () => Picked, changed: (next: Picked) => void, focusDays = false) {
  const now = today()
  const start = untracked(value).start ?? readDay(untracked(() => props.defaultMonth)) ?? now
  const page = signal(pageOf(start))
  const view = signal<'day' | 'month' | 'year'>('day')
  const draft = signal<Picked | null>(null)
  const yearPage = signal(0)
  const shown = () => draft() ?? value()
  const months = () => Math.max(1, props.numberOfMonths ?? 1)
  const firstDay = () => props.firstDayOfWeek ?? 0
  const years = (): [number, number] => {
    const given = props.yearRange
    const year = split(now).y
    return given && given[0] < given[1] ? given : [year - 50, year + 50]
  }
  /** 用户刚选的值和点的那一天：值传回来时，那一天看得见就不翻页。 */
  let chosen: { value: Picked; day: number } | null = null
  const turnTo = (p: Picked) => void (p.start !== null && page.set(pageOf(p.start)))
  const reveal = (day: number) => {
    const at = pageOf(day) - untracked(page)
    if (at < 0 || at >= untracked(months)) page.set(pageOf(day))
  }
  let first = true
  effect(() => {
    const p = value()
    if (first) return void (first = false)
    untracked(() => {
      draft.set(null)
      const mine = chosen
      chosen = null
      if (mine && samePick(mine.value, p)) reveal(mine.day)
      else turnTo(p)
    })
  })
  const alignedYears = (year: number) => {
    const [from] = untracked(years)
    return from + Math.floor((year - from) / YEARS) * YEARS
  }
  const yearStart = computed(() => {
    const [from, to] = years()
    const at = yearPage()
    return at >= from && at < to && (at - from) % YEARS === 0 ? at : alignedYears(Math.min(Math.max(monthOf(untracked(page)).year, from), to - 1))
  })
  const choose = (day: number) => {
    if (untracked(() => matches(props.disabledMatcher, day))) return
    const next = pick(untracked(shown), day)
    chosen = { value: next, day }
    if (!complete(next)) {
      draft.set(next)
      reveal(day)
      changed(next)
      return
    }
    if (samePick(untracked(value), next)) reveal(day)
    draft.set(null)
    changed(next)
  }

  // 键盘 ----
  // 日子、月份、年份各是一个停靠点，方向键在里面走。
  /** 键盘走到的那一天，或者那个月、那一年；离开就忘掉。 */
  const cursor = signal<number | null>(null)
  /** 只选了开头时，范围预览到哪一天。 */
  const reach = signal<number | null>(null)
  const off = (day: number) => matches(props.disabledMatcher, day)
  /** 每一格的节点：日子按 `第几页 × 42 + 第几格`，月份、年份按数。 */
  let cells = new Map<number, Node>()
  const cellOf = (day: number) => {
    const offset = pageOf(day) - page()
    return cells.get(offset * 42 + day - firstShown(pageOf(day), firstDay()))
  }
  const [firstDayShown, afterShown] = [() => firstOf(page()), () => firstOf(page() + months())]
  const onPage = (day: number | null) => day !== null && day >= firstDayShown() && day < afterShown()
  /** 停在哪天：键盘走到的、选中的、今天、头一天；禁用的往后找，再往前找。 */
  const stopDay = (): number => {
    const at = cursor()
    if (onPage(at) && !off(at)) return at
    const day = [shown().start, now].find(onPage) ?? firstDayShown()
    for (let d = day; d < afterShown(); d++) if (!off(d)) return d
    for (let d = day; d >= firstDayShown(); d--) if (!off(d)) return d
    return day
  }
  const yearsShown = (): [number, number] => [yearStart(), Math.min(yearStart() + YEARS, years()[1])]
  const stopPick = (): number => {
    const at = cursor()
    const { year, month } = monthOf(page())
    if (view() === 'month') return at ?? month
    const [from, to] = yearsShown()
    return [at, year].find((y) => y !== null && y >= from && y < to) ?? from
  }
  const stopNode = () => untracked(() => (view() === 'day' ? cellOf(stopDay()) : cells.get(stopPick())))
  const landing = () => whenPainted(() => focus(stopNode() || null))
  /** 能走到的格子，`key` 是登记的编号。 */
  const stopAt = (node: Node, key: number) => {
    cells.set(key, node)
    setStop(node, { here: () => stopNode() === node, heir: () => stopNode() || null })
    return node
  }
  const focusProps = (at: () => number, day: boolean) => ({
    onFocus: () => {
      cursor.set(untracked(at))
      if (day) reach.set(untracked(at))
    },
    onBlur: () => {
      const next = focused()
      if (![...cells.values()].includes(next)) cursor.set(null)
    },
  })
  /** 从 `from` 走到 `to`；禁用的每次再走 `skip` 天，最多一年。 */
  const goDay = (to: number, from: number, skip: number) => {
    for (let n = 0; n <= 366 / Math.abs(skip) && to !== from && off(to); n++) to += skip
    if (to !== from && off(to)) return
    if (!onPage(to)) page.set(to < firstDayShown() ? pageOf(to) : pageOf(to) - months() + 1)
    cursor.set(to)
    reach.set(to)
    landing()
  }
  const dayKeys = (): Table => {
    const go = (step: (day: number) => number, skip: number) => () => {
      const from = stopDay()
      goDay(step(from), from, skip)
    }
    const back = (day: number) => (split(day).w + 7 - (firstDay() % 7)) % 7
    return {
      left: go((d) => d - 1, -1), right: go((d) => d + 1, 1), up: go((d) => d - 7, -7), down: go((d) => d + 7, 7),
      home: go((d) => d - back(d), 1), end: go((d) => d + 6 - back(d), -1),
      pageup: go((d) => addMonths(d, -1), -1), pagedown: go((d) => addMonths(d, 1), 1),
      'shift+pageup': go((d) => addMonths(d, -12), -1), 'shift+pagedown': go((d) => addMonths(d, 12), 1),
    }
  }
  const pickKeys = (): Table => {
    const isMonth = view() === 'month'
    const per = isMonth ? 3 : 5
    const [low, high] = isMonth ? [1, 13] : years()
    const first = isMonth ? 1 : yearStart()
    const go = (step: (at: number) => number) => () => {
      const from = stopPick()
      const to = step(from)
      if (to < low || to >= high || to === from) return
      if (!isMonth) yearPage.set(alignedYears(to))
      cursor.set(to)
      landing()
    }
    const rowStart = (v: number) => first + Math.floor((v - first) / per) * per
    return {
      left: go((v) => v - 1), right: go((v) => v + 1), up: go((v) => v - per), down: go((v) => v + per),
      home: go(rowStart), end: go((v) => Math.min(rowStart(v) + per, high) - 1),
      ...(isMonth ? {} : { pageup: go((v) => Math.max(v - YEARS, low)), pagedown: go((v) => Math.min(v + YEARS, high - 1)) }),
    }
  }
  const keyed = (node: Node) => {
    onKeys(node, () => (view() === 'day' ? dayKeys() : pickKeys()))
    return node
  }
  if (focusDays) landing()

  const item = (e: Accessor<Entry>, own: Props, text: () => string) =>
    part({ ...look(props, 'item'), ...own }, drawn(() => props.renderItem, e, () => h('text', null, text)))
  const entryOf = (make: () => Entry) => computed(make, { equals: sameEntry })

  const nav = (back: boolean) => {
    const label = () => (back ? props.previousAccessibilityLabel ?? '‹' : props.nextAccessibilityLabel ?? '›')
    const disabled = () => {
      if (view() !== 'year') return view() === 'month'
      const [from, to] = years()
      return back ? yearStart() <= from : yearStart() + YEARS >= to
    }
    return item(entryOf(() => entry(back ? 'previous' : 'next')), {
      role: 'button', disabled, accessibilityLabel: label,
      onPress: () => {
        if (untracked(disabled)) return
        if (untracked(view) === 'day') page.update((p) => p + (back ? -1 : 1))
        else yearPage.set(untracked(yearStart) + (back ? -YEARS : YEARS))
      },
    }, label)
  }
  const toggle = (opens: 'month' | 'year') => {
    const e = entryOf(() => {
      const { year, month } = monthOf(page())
      return opens === 'month' ? entry('monthToggle', month, { year, month }) : entry('yearToggle', year, { year })
    })
    const text = () => String(e().value)
    return item(e, {
      role: 'button', accessibilityLabel: text, accessibilityState: () => ({ selected: view() === opens }),
      onPress: () => {
        const next = untracked(view) === opens ? 'day' : opens
        if (next === 'year') {
          const [from, to] = untracked(years)
          yearPage.set(alignedYears(Math.min(Math.max(monthOf(untracked(page)).year, from), to - 1)))
        }
        view.set(next)
      },
    }, text)
  }
  const title = (offset: number) => {
    const e = entryOf(() => {
      const { year, month } = monthOf(page() + offset)
      return entry('monthToggle', month, { year, month })
    })
    const text = () => `${e().month} ${e().year}`
    return item(e, { role: 'header', accessibilityLabel: text }, text)
  }
  const COLUMN = { flexGrow: 1, flexShrink: 1, flexBasis: '0%' }
  const row = (own: Props, ...cells: any[]) => part({ ...look(props, 'row'), ...own, __base: { flexDirection: 'row' } }, ...cells)
  const body = (...rows: any[]) => part(look(props, 'body'), ...rows)

  const cell = (offset: number, at: number, visible: () => boolean) => {
    const date = computed(() => firstShown(page() + offset, firstDay()) + at)
    const disabled = computed(() => matches(props.disabledMatcher, date()))
    const e = entryOf(() => {
      const { year, month } = monthOf(page() + offset)
      const own = split(date())
      return entry('day', own.d, { date: iso(date()), year, month, today: date() === now, outside: own.m !== month })
    })
    const mark = computed(() => {
      const [p, day] = [shown(), date()]
      if (p.start === null) return ''
      if (!p.range) return day === p.start ? 'one' : ''
      if (p.end === null) return day === p.start ? 'one' : ''
      return day < p.start || day > p.end ? '' : `${day === p.start ? 'start ' : ''}${day === p.end ? 'end ' : ''}${day > p.start && day < p.end ? 'middle' : ''}`
    })
    const has = (name: string) => () => mark().includes(name) || undefined
    const preview = (name: string) => () => {
      const [p, day, to] = [shown(), date(), reach()]
      if (!p.range || p.start === null || p.end !== null || to === null || to < p.start) return undefined
      return (name === 'start' ? day === p.start : name === 'end' ? day === to : day > p.start && day < to) || undefined
    }
    return stopAt(part(
      {
        ...look(props, 'item'), __base: COLUMN, role: 'button', disabled, accessibilityLabel: () => iso(date()), accessibilityState: () => ({ selected: !!mark(), disabled: disabled() }),
        'data-range-start': has('start'), 'data-range-end': has('end'), 'data-range-middle': has('middle'), 'data-range-preview-start': preview('start'), 'data-range-preview-end': preview('end'), 'data-range-preview-middle': preview('middle'), 'data-today': () => e().today || undefined, 'data-outside': () => e().outside || undefined,
        onPress: () => choose(untracked(date)), ...focusProps(date, true),
      },
      drawn(() => props.renderItem, () => (visible() ? e() : undefined), () => h('text', null, () => String(e().value))),
    ), offset * 42 + at)
  }
  const month = (offset: number) => {
    const weekday = (at: number) => {
      const e = entryOf(() => entry('weekday', (firstDay() + at) % 7))
      return item(e, { role: 'columnheader', __base: COLUMN, accessibilityLabel: () => String(e().value) }, () => String(e().value))
    }
    const count = computed(() => weekCount(page() + offset, firstDay()))
    const seven = [0, 1, 2, 3, 4, 5, 6]
    return part(
      { ...look(props, 'month'), __base: COLUMN },
      row({}, ...seven.map(weekday)),
      ...[0, 1, 2, 3, 4, 5].map((w) => row({ __live: () => (w < count() ? {} : { display: 'none' }) }, ...seven.map((d) => cell(offset, w * 7 + d, () => w < count())))),
    )
  }
  const chooser = (kind: 'month' | 'year', at: () => number) => {
    const e = entryOf(() => (kind === 'month' ? entry('month', at(), { year: monthOf(page()).year, month: at() }) : entry('year', at(), { year: at() })))
    const text = () => String(at())
    const node: Node = item(e, {
      role: 'button', __base: COLUMN, accessibilityLabel: text, accessibilityState: () => ({ selected: monthOf(page())[kind] === at() }), ...focusProps(at, false),
      onPress: () => {
        const held = focused() === node
        const to = untracked(at)
        const { year, month } = monthOf(untracked(page))
        page.set(kind === 'month' ? year * 12 + to - 1 : to * 12 + month - 1)
        view.set('day')
        // 键盘选的，焦点接着在日子上。
        if (held) landing()
      },
    }, text)
    return stopAt(node, untracked(at))
  }
  const filler = () => part({ __base: COLUMN })
  const grid = (cells: any[], columns: number) => {
    const rows = []
    for (let i = 0; i < cells.length; i += columns) rows.push(row({}, ...cells.slice(i, i + columns), ...Array.from({ length: Math.max(0, columns - (cells.length - i)) }, filler)))
    return keyed(body(...rows))
  }
  const yearCells = () => {
    const [from, to] = [yearStart(), Math.min(yearStart() + YEARS, years()[1])]
    return untracked(() => {
      cells = new Map()
      return grid(Array.from({ length: to - from }, (_, i) => chooser('year', () => from + i)), 5)
    })
  }
  const titles = computed(() => {
    const n = months()
    return untracked(() => (n === 1 ? [toggle('month'), toggle('year')] : Array.from({ length: n }, (_, i) => title(i))))
  })
  const days = () => {
    const n = months()
    return untracked(() => {
      cells = new Map()
      return keyed(part({ ...look(props, 'body'), __base: { flexDirection: 'row' } }, ...Array.from({ length: n }, (_, i) => month(i))))
    })
  }
  return [
    part({ ...look(props, 'header'), __base: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } }, nav(true), titles, nav(false)),
    () => {
      const v = view()
      return v === 'day' ? days : v === 'month' ? untracked(() => ((cells = new Map()), grid(Array.from({ length: 12 }, (_, i) => chooser('month', () => i + 1)), 3))) : yearCells
    },
  ]
}

export function Calendar(props: Props) {
  const range = () => !!props.range
  const own = signal(shaped(readPick(untracked(() => props.defaultValue)), untracked(range)))
  const value = computed(() => shaped(props.value === undefined ? own() : readPick(props.value), range()), { equals: samePick as any })
  const write = (p: Picked) => (p.range ? [p.start === null ? null : iso(p.start), p.end === null ? null : iso(p.end)] : p.start === null ? null : iso(p.start))
  return host(props, {}, calendarParts(props, value, (next) => {
    if (!complete(next)) return props.onChangeStart?.({ value: write(next) })
    if (untracked(() => props.value) === undefined) own.set(next)
    props.onChange?.({ value: write(next) })
  }))
}

// 日期选择 ------------------------------------------------------------------

/** 日期加时间（秒）。 */
interface Moment { range: boolean; start: [number, number] | null; end: [number, number] | null }
const readMoment = (text: any): [number, number] | null => {
  const day = readDay(text)
  return day === null ? null : [day, readTime(String(text).split(/[T ]/)[1]) ?? 0]
}
const readMoments = (v: any): Moment => (Array.isArray(v) ? { range: true, start: readMoment(v[0]), end: readMoment(v[1]) } : { range: false, start: readMoment(v), end: null })
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** `%Y/%m/%d %H:%M` 这样的写法（chrono 的常用部分）。 */
export function strftime(format: string, day: number, time: number): string {
  const { y, m, d, w } = split(day)
  const [hour, min, sec] = [Math.floor(time / 3600), Math.floor(time / 60) % 60, time % 60]
  const half = ((hour + 11) % 12) + 1
  const table: Record<string, () => string> = {
    Y: () => String(y), y: () => two(y % 100), m: () => two(m), d: () => two(d), e: () => String(d).padStart(2, ' '), B: () => MONTHS[m - 1], b: () => MONTHS[m - 1].slice(0, 3), h: () => MONTHS[m - 1].slice(0, 3),
    A: () => WEEKDAYS[w], a: () => WEEKDAYS[w].slice(0, 3), u: () => String(w || 7), w: () => String(w), j: () => String(day - dayOf(y, 1, 1) + 1).padStart(3, '0'),
    H: () => two(hour), I: () => two(half), M: () => two(min), S: () => two(sec), p: () => (hour < 12 ? 'AM' : 'PM'), P: () => (hour < 12 ? 'am' : 'pm'), F: () => iso(day), T: () => `${two(hour)}:${two(min)}:${two(sec)}`, R: () => `${two(hour)}:${two(min)}`, D: () => `${two(m)}/${two(d)}/${two(y % 100)}`, '%': () => '%',
  }
  return format.replace(/%(-?)([a-zA-Z%])/g, (all, bare, key) => (table[key] ? (bare ? table[key]().replace(/^[0 ]+(?=.)/, '') : table[key]()) : all))
}

export function DatePicker(props: Props) {
  const clearing = kept(() => props.clearButton)
  const enabled = () => !props.disabled
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }), enabled)
  const isOpen = () => open() && enabled()
  const own = signal(readMoments(untracked(() => props.defaultValue)))
  const sameMoment = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b)
  const current = computed(() => (props.value === undefined ? own() : readMoments(props.value)), { equals: sameMoment })
  const fallback = () => readTime(props.defaultTime) ?? 0
  // 改过的时间留到值变了为止：值变回以前的，以前没用上的改动不跟着回来。
  const held = computed(() => signal<(number | null)[]>([current().start?.[1] ?? null, current().end?.[1] ?? null]))
  const times = computed((): [number, number] => {
    const [start, end] = held()()
    const from = start ?? fallback()
    return [from, end ?? from]
  })
  const setTimes = (t: [number, number]) => untracked(held).set(t)
  const date = computed(() => shaped(picked(current().range, current().start?.[0] ?? null, current().end?.[0] ?? null), !!props.range), { equals: samePick as any })
  const editsTime = computed(() => !!props.timePrecision && !props.range)
  effect(() => {
    if (!enabled()) untracked(open.reset)
  })
  const write = (m: Moment) => {
    const precision = untracked(() => props.timePrecision)
    const text = (v: [number, number] | null) => (v === null ? null : precision ? `${iso(v[0])}T${writeTime(v[1], precision === 'second')}` : iso(v[0]))
    return m.range ? [text(m.start), text(m.end)] : text(m.start)
  }
  const report = (next: Moment) => {
    if (untracked(() => props.value) === undefined) own.set(next)
    props.onChange?.({ value: write(next) })
  }
  const at = (p: Picked, [a, b]: [number, number]): Moment => ({ range: p.range, start: p.start === null ? null : [p.start, a], end: p.end === null ? null : [p.end, b] })
  const withTimes = (p: Picked) => at(p, untracked(times))
  const close = (reason: Reason) => open.request(false, reason)
  const clear = () => {
    if (untracked(() => !enabled() || date().start === null)) return
    const t = untracked(fallback)
    setTimes([t, t])
    report(at(picked(!!untracked(() => props.range)), [t, t]))
    close('select')
  }
  const written = () => {
    const [d, t] = [date(), times()]
    if (!complete(d)) return undefined
    const clock = props.hourCycle === 'h12' ? (props.timePrecision === 'second' ? '%I:%M:%S %p' : '%I:%M %p') : props.timePrecision === 'second' ? '%H:%M:%S' : '%H:%M'
    const format = props.dateFormat ?? (props.timePrecision ? `%Y/%m/%d ${clock}` : '%Y/%m/%d')
    const text = strftime(format, d.start, t[0])
    return { text: d.range ? `${text} - ${strftime(format, d.end, t[1])}` : text }
  }

  const presets = () => {
    const list: any[] = props.presets || []
    if (!list.length) return null
    return untracked(() =>
      part(look(props, 'presets'), ...list.map((preset) =>
        part(
          {
            ...look(props, 'preset'), role: 'button', accessibilityLabel: preset.label, accessibilityDescription: preset.description, disabled: () => !enabled(),
            onPress: () => {
              if (!untracked(enabled)) return
              const next = readMoments(preset.value)
              setTimes([next.start?.[1] ?? untracked(fallback), next.end?.[1] ?? untracked(fallback)])
              report(next)
              close('select')
            },
          },
          h('text', null, preset.label), preset.description ? h('text', look(props, 'presetDescription'), preset.description) : null,
        ))))
  }
  const content = (sheet: boolean) => {
    const choose = (d: Picked) => {
      if (!untracked(enabled)) return
      if (!complete(d)) return props.onChangeStart?.({ value: write(withTimes(d)) })
      // 还要选时间时不关，再点一次同一天才关。
      if (untracked(editsTime) && !sheet) {
        if (samePick(d, untracked(date))) close('select')
        else report(withTimes(d))
        return
      }
      report(withTimes(d))
      close('select')
    }
    const time = () =>
      part(
        { ...look(props, 'time'), __base: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } },
        texts(() => props.timeLabel),
        part(
          { ...look(props, 'timeField'), __base: { flexDirection: 'row' }, disabled: () => !enabled() },
          timeParts({ props, precision: () => props.timePrecision ?? 'minute', label: () => props.timeAccessibilityLabel, min: () => null, max: () => null }, () => times()[0], (t) => {
            if (!untracked(enabled)) return
            setTimes([t, untracked(times)[1]])
            const d = untracked(date)
            if (complete(d)) report(withTimes(d))
          }),
        ),
      )
    return [
      () => props.header,
      part(look(props, 'content'), presets, part({}, part(look(props, 'calendar'), calendarParts(props, date, choose, !sheet)), show(editsTime, time))),
      () => props.footer,
    ]
  }
  const ref = triggerRef()
  return host(
    props, { skip: { disabled: 1, ...UNNAMED } },
    wire(() => props.trigger, (n) => {
      ref.node.set(n)
      const wipe = () => void (!isOpen() && props.cleanable && clear())
      onKeys(n, { delete: wipe, backspace: wipe })
      return {
        ...ref.own, role: 'combobox', focusable: true, ...named(props), disabled: () => !enabled(), __expanded: () => isOpen(),
        accessibilityState: () => ({ ...props.accessibilityState, expanded: isOpen(), hasPopup: true, disabled: !enabled() }), accessibilityValue: written,
        onPress: () => void (untracked(enabled) && open.request(!untracked(isOpen), 'triggerPress')),
      }
    }),
    show(() => props.cleanable && date().start !== null, () => part({ ...look(props, 'clearButton'), role: 'button', focusable: false, disabled: () => !enabled(), accessibilityLabel: () => props.clearButtonAccessibilityLabel, onPress: clear }, clearing)),
    dropdown({
      props, open: isOpen, anchor: ref.node, width: ref.width,
      dismiss: (reason) => {
        props.onCancel?.()
        close(reason)
      },
      shown: (there) => (there ? props.onOpen?.() : props.onClose?.()),
      content,
    }),
  )
}
