// 表情选择：表情、名字和关键词来自官方的 `emoji.tsv`。

import { warnOnce } from '../core/tree.ts'
import { List } from '../elements/list.ts'
import { fold } from './listbox.ts'
import { focus, listKeys, onKeys } from './keys.ts'
import data from './emoji.tsv'
import { api, bits, computed, drawn, effect, h, host, look, NO_REF, kept, part, show, signal, untracked, valueOf, type Node, type Props } from './parts.ts'

const GROUPS = ['recent', 'smileysEmotion', 'peopleBody', 'animalsNature', 'foodDrink', 'travelPlaces', 'activities', 'objects', 'symbols', 'flags'] as const
type Group = (typeof GROUPS)[number]
/** emojibase 的分组号；2 是组成部分，不显示。 */
const BY_NUMBER: Record<string, Group> = { 0: 'smileysEmotion', 1: 'peopleBody', 3: 'animalsNature', 4: 'foodDrink', 5: 'travelPlaces', 6: 'activities', 7: 'objects', 8: 'symbols', 9: 'flags' }
const TONES: Record<string, string> = { light: '\u{1F3FB}', mediumLight: '\u{1F3FC}', medium: '\u{1F3FD}', mediumDark: '\u{1F3FE}', dark: '\u{1F3FF}' }
const LETTER = /[\p{L}\p{N}]/u
const TONE = /[\u{1F3FB}-\u{1F3FF}]/gu

interface Emoji { emoji: string; group: Group; version: string; light: string; label: string; keywords: string[] }
const bare = (text: string) => text.replace(/[\uFE0E\uFE0F]/g, '')
let catalog: { list: Emoji[]; find(text: string): Emoji | undefined } | null = null
function load() {
  if (catalog) return catalog
  const list: Emoji[] = []
  for (const line of data.split('\n')) {
    if (!line || line[0] === '#') continue
    const [emoji, group, version, light, label, ...keywords] = line.split('\t')
    if (BY_NUMBER[group]) list.push({ emoji, group: BY_NUMBER[group], version, light, label, keywords })
  }
  const by = new Map(list.map((e) => [bare(e.emoji), e]))
  return (catalog = { list, find: (text) => by.get(bare(text)) ?? by.get(bare(text).replace(TONE, '')) })
}
const versionOf = (text: string) => {
  const m = /^\s*(\d+)(?:\.(\d+))?\s*$/.exec(text)
  return m ? Number(m[1]) * 1000 + Number(m[2] || 0) : null
}
const toned = (e: Emoji, tone: string) => (TONES[tone] && e.light ? e.light.replace(/\u{1F3FB}/gu, TONES[tone]) : e.emoji)

type Row = { key: string; group: Group; header: true } | { key: string; group: Group; cells: Emoji[]; from: number }

export function EmojiPicker(props: Props) {
  const all = load()
  const nothing = kept(() => props.empty)
  const typed = valueOf<string>(() => props.query ?? undefined, () => props.defaultQuery ?? '')
  const searchable = () => props.searchable ?? true
  const query = computed(() => (searchable() ? fold(typed().trim()) : ''))
  const tone = () => props.skinTone ?? 'none'
  const columns = () => Math.max(1, Math.trunc(props.columns ?? 8))
  const annotations = computed(() => {
    const out = new Map<Emoji, { label: string; keywords: string[] }>()
    for (const a of props.annotations || []) {
      const e = all.find(a.emoji)
      if (e) out.set(e, { label: a.label, keywords: a.keywords || [] })
    }
    return out
  })
  const limit = computed(() => {
    if (props.emojiVersion == null) return Infinity
    const v = versionOf(props.emojiVersion)
    if (v === null) warnOnce(`emoji:${props.emojiVersion}`, `EmojiPicker：emojiVersion「${props.emojiVersion}」不是版本号`)
    return v ?? Infinity
  })
  const entry = (e: Emoji) => {
    const own = annotations().get(e)
    return { emoji: toned(e, tone()), base: e.emoji, label: own?.label ?? e.label, keywords: [...e.keywords, ...(own?.keywords || [])], group: e.group, version: e.version, hasSkinTones: !!e.light }
  }
  /** 名字里词的开头 0，关键词里词的开头 1，别处 2。 */
  const rank = (e: Emoji, q: string) => {
    const own = annotations().get(e)
    const starts = (text: string) => {
      for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) if (!i || !LETTER.test(text[i - 1])) return true
      return false
    }
    const names = [e.label, own?.label || ''].map(fold)
    const words = [...e.keywords, ...(own?.keywords || [])].map(fold)
    if (names.some(starts)) return 0
    if (words.some(starts)) return 1
    return [...names, ...words].some((t) => t.includes(q)) ? 2 : -1
  }
  const rows = computed<Row[]>(() => {
    const groups: Group[] = props.groups || [...GROUPS]
    const fits = (e: Emoji) => versionOf(e.version) <= limit()
    const out: Row[] = []
    let count = 0
    const add = (group: Group, list: Emoji[], header: boolean) => {
      if (!list.length) return
      if (header) out.push({ key: `#${group}`, group, header: true })
      for (let i = 0; i < list.length; i += columns()) {
        const cells = list.slice(i, i + columns())
        out.push({ key: `${group}/${cells.map((e) => e.emoji).join('')}`, group, cells, from: count })
        count += cells.length
      }
    }
    const q = query()
    if (q) {
      const found = all.list.map((e, i) => [rank(e, q), i, e] as const).filter(([r, , e]) => r >= 0 && groups.includes(e.group) && fits(e))
      found.sort((a, b) => a[0] - b[0] || a[1] - b[1])
      add(found[0]?.[2].group, found.map(([, , e]) => e), false)
      return out
    }
    for (const group of groups) {
      const list = group === 'recent' ? [...new Set((props.recent || []).map((t: string) => all.find(t)).filter(Boolean))] as Emoji[] : all.list.filter((e) => e.group === group)
      add(group, list.filter(fits), !!props.renderGroup || props.groupLabels?.[group] != null)
    }
    return out
  })
  const cells = computed(() => rows().flatMap((r) => ('cells' in r ? r.cells : [])))

  // 点亮的：搜索时是第一个 ---------------------------------------------------
  const lit = signal<Emoji | null>(null)
  /** 第几个：同一个表情在「最近用过」和自己的组里各有一份。 */
  const litAt = signal(-1)
  const highlight = (e: Emoji | null, at = e ? untracked(cells).indexOf(e) : -1) => {
    litAt.set(at)
    if (untracked(lit) === e) return
    lit.set(e)
    props.onHighlightChange?.({ highlighted: e && untracked(() => entry(e)) })
  }
  let last: string | null = null
  effect(() => {
    const q = query()
    const list = cells()
    untracked(() => {
      const kept = q === last && lit() && list.includes(lit()) ? lit() : null
      last = q
      highlight(kept ?? (q ? list[0] ?? null : null), kept && list[litAt()] === kept ? litAt() : undefined)
    })
  })
  const choose = (e: Emoji) => {
    const { emoji, base, label } = untracked(() => entry(e))
    props.onSelect?.({ emoji, base, skinTone: untracked(tone), label })
  }

  // 分组 ----------------------------------------------------------------------
  let shownGroup: Group | null = null
  const reportGroup = (group: Group) => {
    if (group === shownGroup) return
    shownGroup = group
    props.onGroupChange?.({ group })
  }
  effect(() => void (query() && (shownGroup = null)))
  let list: Node = null
  let field: Node = null

  // 键盘 ----------------------------------------------------------------------
  // 焦点在搜索框里时微信不报告按键；没有搜索框时整个组件接方向键。
  /** 看得见的第一行、最后一行。 */
  let visible: [number, number] | null = null
  const rowsOf = () => rows().map((r, i) => ({ i, from: 'cells' in r ? r.from : -1, length: 'cells' in r ? r.cells.length : 0 })).filter((r) => r.length)
  const goTo = (at: number) => {
    const row = rowsOf().find((r) => at >= r.from && at < r.from + r.length)
    if (!row) return
    highlight(cells()[at], at)
    if (visible && (row.i < visible[0] || row.i > visible[1])) list?.scrollToIndex({ index: row.i, viewPosition: row.i < visible[0] ? 0 : 1, animated: false })
  }
  const move = (by: string) => {
    const last = cells().length - 1
    const at = litAt()
    if (at < 0 || at > last) return goTo(by === 'end' ? last : 0)
    if (by === 'home' || by === 'end') return goTo(by === 'home' ? 0 : last)
    if (by === 'left' || by === 'right') return goTo(Math.min(last, Math.max(0, at + (by === 'left' ? -1 : 1))))
    const all = rowsOf()
    const row = all.findIndex((r) => at < r.from + r.length)
    const count = by.startsWith('page') ? (visible ? visible[1] - visible[0] + 1 : 10) : 1
    const to = all[Math.min(all.length - 1, Math.max(0, row + (by === 'up' || by === 'pageup' ? -count : count)))]
    if (to !== all[row]) goTo(to.from + Math.min(at - all[row].from, to.length - 1))
  }
  const accept = () => void (lit() && choose(lit()))
  const keys = { ...listKeys(move), left: () => move('left'), right: () => move('right'), enter: accept, space: accept, escape: () => props.onCancel?.() }
  const size = signal(40)

  const cell = (row: () => Row, column: number) => {
    const e = computed(() => (row() as any).cells?.[column] as Emoji | undefined)
    const value = computed(() => (e() ? entry(e()) : undefined))
    return part(
      {
        ...look(props, 'item'), role: 'option', focusable: false, accessibilityLabel: () => value()?.label ?? '', accessibilityElementsHidden: () => !e(),
        __live: () => (e() ? {} : { visibility: 'hidden' }), __states: () => bits({ focused: e() && litAt() === (row() as any).from + column }),
        onPress: () => void (untracked(e) && choose(untracked(e))),
      },
      drawn(() => props.renderItem, value, () => h('text', null, () => value()?.emoji ?? '')),
    )
  }
  const draw = (row: () => Row) => {
    if ('header' in untracked(row)) {
      const group = () => {
        const { group: id } = row()
        const first = rows()[rows().findIndex((r) => r.key === row().key) + 1]
        return { id, label: props.groupLabels?.[id] ?? '', first: first && 'cells' in first ? toned(first.cells[0], tone()) : '' }
      }
      return part({ ...look(props, 'group'), role: 'header' }, drawn(() => props.renderGroup, group, () => h('text', null, () => group().label)))
    }
    return part(
      { ...look(props, 'row'), __base: { flexDirection: 'row' }, onLayout: ({ bounds }: any) => void (bounds.size.height > 0 && size.set(bounds.size.height)) },
      () => Array.from({ length: columns() }, (_, i) => untracked(() => cell(row, i))),
    )
  }
  const edit = (text: string) => {
    typed.keep(text)
    props.onQueryChange?.({ query: text })
  }
  const root = host(
    props,
    { skip: NO_REF, focusable: () => !searchable() },
    () => props.header,
    show(searchable, () =>
      part(
        look(props, 'searchBar'),
        () => props.searchPrefix,
        (field = part({
          tag: 'input', ...look(props, 'search'), value: typed, placeholder: () => props.placeholder ?? '', autoFocus: () => !!props.autoFocus, autoCorrect: false,
          accessibilityLabel: () => props.searchAccessibilityLabel ?? props.accessibilityLabel,
          onChange: ({ value }: any) => edit(value),
          onSubmit: () => void (untracked(lit) && choose(untracked(lit))),
        })),
        () => props.searchSuffix,
      )),
    List({
      get each() { return rows() }, keyExtractor: (r: Row) => r.key, get estimatedItemSize() { return size() }, role: 'listbox', get accessibilityLabel() { return props.accessibilityLabel },
      children: (r: any) => draw(typeof r === 'function' ? r : () => r),
      get class() { return props.listClass }, get style() { return [{ flexGrow: 1, flexShrink: 1, minHeight: 0 }, props.listStyle] },
      onViewableItemsChange: ({ viewableItems }: any) => {
        visible = viewableItems.length ? [viewableItems[0].index, viewableItems[viewableItems.length - 1].index] : null
        const row = untracked(rows)[viewableItems[0]?.index]
        if (row && !untracked(query)) reportGroup(row.group)
      },
      ref: (node: Node) => (list = node),
    }),
    show(() => !cells().length, () => nothing),
    () => props.footer,
  )
  onKeys(root, () => (searchable() ? null : keys))
  api(props, root, {
    focus: () => (untracked(searchable) ? field?.focus() : focus(root)),
    highlight(text: string) {
      const e = all.find(text)
      if (!e || !untracked(cells).includes(e)) return warnOnce(`emoji.highlight:${text}`, `EmojiPicker.highlight：没有显示 ${text}`)
      highlight(e)
      list?.scrollToIndex({ index: untracked(rows).findIndex((r) => 'cells' in r && r.cells.includes(e)), viewPosition: 0.5, animated: false })
    },
    scrollToGroup(group: Group, animated?: boolean | null) {
      const index = untracked(rows).findIndex((r) => r.group === group)
      if (index < 0) return warnOnce(`emoji.group:${group}`, `EmojiPicker.scrollToGroup：没有显示 ${group}`)
      list?.scrollToIndex({ index, animated: animated ?? true })
      if (!untracked(query)) reportGroup(group)
    },
    entry: async (text: string) => {
      const e = all.find(text)
      return e ? untracked(() => entry(e)) : null
    },
    matchedCount: async () => untracked(cells).length,
  })
  return root
}
