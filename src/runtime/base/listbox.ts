// 选择框、组合框、命令面板：同一套过滤、分组和行。

import { shortcutLabel } from '../api/keymap.ts'
import { List } from '../elements/list.ts'
import { measureAll } from '../services/measure.ts'
import { mainOffset, scrollTo } from '../input/scroll.ts'
import { dropdown, openState, triggerRef, type Reason } from './popup.ts'
import { afterAnswer, api, bits, computed, drawn, effect, fitted, h, host, look, NO_REF, kept, part, show, signal, untracked, valueOf, wire, type Accessor, type Node, type Props, named, UNNAMED } from './parts.ts'
import { each } from '../core/rt.ts'
import { blur } from '../core/focus.ts'
import { focused, listKeys, mod, onKeys, stepIn, tabOut, typeahead } from './keys.ts'

/** 不分大小写比较用。 */
export const fold = (text: string) => String(text).toLowerCase().replace(/i\u0307/g, 'i').replace(/ı/g, 'i')

interface Item { key: string; label: string; keywords?: string[]; group?: string | null; disabled?: boolean; raw: any }
type Row = { key: string; header: string; first: number } | { key: string; item: Item; index: number } | { key: string; line: true }

function rowsOf(items: Item[], query: string, lines: boolean): Row[] {
  const rows: Row[] = []
  const wanted = fold(query)
  let section = -1
  let start = 0
  items.forEach((item, index) => {
    if (index && items[index - 1].group !== item.group) start = index
    if (wanted && ![item.label, ...(item.keywords || [])].some((t) => fold(t).includes(wanted))) return
    if (section !== start) {
      if (lines && section >= 0) rows.push({ key: `-${start}`, line: true })
      section = start
      if (item.group) rows.push({ key: `#${start}`, header: item.group, first: start })
    }
    rows.push({ key: `=${item.key}`, item, index })
  })
  return rows
}

/** 超过这么多行只创建看得见的。 */
const MANY = 80

interface Box {
  props: Props
  items: Accessor<Item[]>
  query: () => string
  lines?: () => boolean
  loading: () => boolean
  selected: (item: Item) => boolean
  choose: (item: Item) => void
  entry: (item: Item, index: number) => any
  group: (title: string) => any
  states?: (item: Item) => Props
}
function listbox(box: Box) {
  const { props } = box
  const rows = computed(() => rowsOf(box.items(), box.query(), !!box.lines?.()))
  const lit = signal<string | null>(null)
  const enabled = () => rows().filter((r): r is Extract<Row, { item: Item }> => 'item' in r && !r.item.disabled)
  let scroll: Node = null
  /** 行很多时里面的 `List`。 */
  let virtual: Node = null
  const nodes = new Map<string, Node>()

  /** 让这一行露出来。 */
  const reveal = (key: string) => setTimeout(async () => {
    const node = nodes.get(key)
    if (!node?.mounted) virtual?.own?.list?.scrollToIndex({ index: untracked(rows).findIndex((r) => 'item' in r && r.item.key === key), viewPosition: 0.5, animated: false })
    // 这期间关了又开，点亮的已经是别的行。
    if (untracked(lit) !== key || !node?.mounted || !scroll?.mounted) return
    await measureAll([node, scroll])
    if (!node.rect || !scroll.rect) return
    const top = node.rect.top - scroll.rect.top
    const over = top < 0 ? top : Math.max(0, top + node.rect.height - scroll.rect.height)
    if (!over) return
    // 列表两头的留白跟着第一行、最后一行露出来。
    const list = untracked(rows)
    const at = list.findIndex((r) => 'item' in r && r.item.key === key)
    if (at === list.length - 1) scroll.scrollToEnd({ animated: false })
    else scrollTo(scroll, 0, top < 0 && (!at || (at === 1 && 'header' in list[0])) ? 0 : Math.max(0, mainOffset(scroll) + over), false)
  }, 60)
  const highlight = (key: string | null) => {
    if (untracked(lit) === key) return
    lit.set(key)
    if (key) reveal(key)
  }
  /** 打开了：列表是新画的，点亮的还是上次那一行也要露出来。 */
  const opened = (key: string | null) => {
    lit.set(null)
    highlight(key)
  }
  const first = () => highlight(untracked(enabled)[0]?.item.key ?? null)
  const accept = () => {
    const row = untracked(enabled).find((r) => r.item.key === untracked(lit))
    if (row) box.choose(row.item)
  }
  const place = () => untracked(enabled).findIndex((r) => r.item.key === untracked(lit))
  const move = (by: string) => {
    const list = untracked(enabled)
    const [view, line] = [scroll?.rect?.height, nodes.get(untracked(lit))?.rect?.height]
    if (list.length) highlight(list[stepIn(list.length, place(), by, view && line ? Math.max(1, Math.floor(view / line)) : undefined)].item.key)
  }
  const ahead = typeahead(fold)
  /** 按打的字找，从 `from`（没有时是点亮的）往后。 */
  const find = (text: string, from = place()) => {
    const list = untracked(enabled)
    return list[ahead.find(text, list.map((r) => r.item.label), from)]?.item
  }
  const typed = (text: string) => {
    const item = find(text)
    if (item) highlight(item.key)
  }
  /** 方向键点亮，回车选；没有搜索框时空格也选，打字按首字母找。 */
  const keys = (node: Node, active: () => boolean, searchable: () => boolean, more: Record<string, () => any> = {}) =>
    onKeys(
      node,
      () => (!active() ? null : { ...listKeys(move), enter: accept, ...(searchable() ? {} : { space: () => (ahead.typing() ? typed(' ') : accept()) }), ...more }),
      { typed: (text) => active() && !searchable() && (typed(text), true) },
    )
  const row = (r: () => Row) => {
    const now = untracked(r)
    if ('line' in now) return part({ ...look(props, 'separator'), accessibilityElementsHidden: true })
    if ('header' in now) {
      const title = () => (r() as any).header ?? ''
      return part({ ...look(props, 'group'), role: 'header' }, grown(drawn(() => props.renderGroup, () => box.group(title()), () => h('text', null, title))))
    }
    const item = () => (r() as any).item as Item
    const { key } = now.item
    const on = computed(() => box.selected(item()))
    const node = part(
      {
        ...look(props, 'item'), role: 'option', focusable: false, disabled: () => !!item().disabled, accessibilityLabel: () => item().label,
        __states: () => bits({ focused: lit() === key, selected: on(), checked: box.states?.(item()).checked, disabled: item().disabled }),
        accessibilityState: () => ({ selected: on(), disabled: !!item().disabled, ...box.states?.(item()) }),
        onPress: () => box.choose(untracked(item)),
      },
      grown(drawn(() => props.renderItem, () => box.entry(item(), (r() as any).index), () => h('text', null, () => item().label))),
    )
    nodes.set(key, node)
    return node
  }
  const list = (own: Props = {}) =>
    (scroll = part(
      { tag: 'scroll', role: 'listbox', ...look(props, 'list'), __base: { flexShrink: 1, minHeight: 0 }, accessibilityState: () => ({ busy: box.loading() }), ...own },
      show(() => rows().length > MANY, () => List({ get each() { return rows() }, keyExtractor: (r: Row) => r.key, viewport: 'parent', ref: (n: Node) => void (virtual = n), children: (r: () => Row) => row(typeof r === 'function' ? r : () => r) }), () => each(rows, (r: () => Row) => row(r), (r: Row) => r.key)),
    ))
  const nothing = kept(() => props.empty)
  const empty = (sheet = true) => show(() => !rows().length && !box.loading(), () => fitted(nothing, sheet))
  return { rows, lit, list, empty, highlight, opened, first, accept, enabled, move, find, keys, typing: ahead.typing }
}
/** 应用画的内容占满这一行。 */
const grown = (slot: () => any) => wire(slot, (n) => ({ __base: { ...n.props.__base, flexGrow: 1, flexShrink: 1 } }))

const itemOf = (raw: any): Item => ({ key: String(raw.value), label: String(raw.title ?? ''), keywords: raw.keywords, group: raw.group ?? null, disabled: !!raw.disabled, raw })
const entryOf = (item: Item, index: number) => ({ value: item.key, title: item.label, disabled: !!item.disabled, index, group: item.group })
const nothing = (v: any) => (v === undefined ? undefined : v)

export function Select(props: Props) {
  const [clearing, header] = [kept(() => props.clearButton), kept(() => props.header)]
  const enabled = () => !props.disabled
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }), enabled)
  const shown = () => open() && enabled()
  const value = valueOf<string | null>(() => nothing(props.value), () => props.defaultValue ?? null)
  const items = computed(() => (props.items || []).map(itemOf))
  const own = signal(untracked(() => props.defaultQuery ?? ''))
  const query = () => (props.searchable ? props.query ?? own() : '')
  const choose = (next: string | null) => {
    if (untracked(value) === next) return
    value.keep(next)
    props.onChange?.({ value: next })
  }
  const box = listbox({
    props, items, query, loading: () => false, selected: (item) => value() === item.key,
    choose: (item) => {
      if (!untracked(shown) || item.disabled) return
      choose(item.key)
      open.request(false, 'select')
    },
    entry: entryOf, group: (title) => ({ title }),
  })
  effect(() => {
    if (!enabled()) untracked(open.reset)
  })
  /** 用方向键打开的：点亮头一个还是末一个。 */
  let how: 'home' | 'end' | null = null
  let was = false
  effect(() => {
    const now = shown()
    if (now === was) return
    was = now
    untracked(() => {
      if (!now) return
      own.set(props.defaultQuery ?? '')
      const chosen = value()
      box.opened(box.enabled().some((r) => r.item.key === chosen) ? chosen : null)
      // 用方向键打开的，没有选中的就点亮头一个（末一个）。
      if (how && box.lit() === null) box.move(how)
      how = null
    })
  })
  const ref = triggerRef()
  const title = () => items().find((i) => i.key === value())?.label
  /** 触发器上：上下、回车、空格打开；打字直接选下一个。 */
  const keyed = (n: Node) => {
    const open_ = (at: typeof how) => () => {
      how = at
      open.request(true, 'triggerPress')
    }
    onKeys(n, () => (shown() ? null : { down: open_('home'), up: open_('end'), enter: open_('home'), space: () => (box.typing() ? jump(' ') : open_('home')()) }), { typed: (text) => !shown() && enabled() && (jump(text), true) })
    return {}
  }
  const jump = (text: string) => {
    const item = box.find(text, box.enabled().findIndex((r) => r.item.key === value()))
    if (item) choose(item.key)
  }
  return host(
    props, { skip: UNNAMED },
    wire(() => props.trigger, (n) => {
      ref.node.set(n)
      return {
        ...ref.own, ...keyed(n), disabled: () => !enabled(), focusable: true, role: 'combobox', ...named(props), __expanded: () => shown(),
        accessibilityState: () => ({ ...props.accessibilityState, expanded: shown(), hasPopup: true, disabled: !enabled() }), accessibilityValue: () => ({ text: title() ?? props.placeholder }),
        onPress: () => open.request(!untracked(shown), 'triggerPress'),
      }
    }),
    show(() => props.cleanable && value() !== null, () => part({ ...look(props, 'clearButton'), role: 'button', focusable: false, disabled: () => !enabled(), accessibilityLabel: () => props.clearButtonAccessibilityLabel, onPress: () => choose(null) }, clearing)),
    dropdown({
      props, open: shown, anchor: ref.node, width: ref.width,
      dismiss: (reason) => {
        props.onCancel?.()
        open.request(false, reason)
      },
      shown: (there) => (there ? props.onOpen?.() : props.onClose?.()),
      position: (e) => props.onPosition?.(e),
      keys: (popup) => box.keys(popup, shown, () => !!props.searchable, tabOut(popup, ref.node, () => open.request(false, 'focus'))),
      content: (sheet) => [
        fitted(header, sheet),
        show(() => props.searchable, () =>
          part({
            tag: 'input', ...look(props, 'search'), value: query, placeholder: () => props.searchPlaceholder ?? '', accessibilityLabel: () => props.searchAccessibilityLabel, testID: () => props.searchTestID, autoFocus: !sheet,
            onChange: ({ value: text }: any) => {
              if (untracked(() => props.query) == null) own.set(text)
              props.onQueryChange?.({ query: text })
              box.first()
            },
          })),
        box.list(), box.empty(sheet),
      ],
    }),
  )
}

export function Combobox(props: Props) {
  const [clearing, header, footer] = [kept(() => props.clearButton), kept(() => props.header), kept(() => props.footer)]
  const enabled = () => !props.disabled
  const open = openState(props, (next, reason) => props.onOpenChange?.({ open: next, reason }), enabled)
  const shown = () => open() && enabled()
  const value = valueOf<string[]>(() => (props.value === undefined ? undefined : props.value || []), () => props.defaultValue || [])
  const items = computed(() => (props.items || []).map(itemOf))
  const own = signal(untracked(() => props.defaultQuery ?? ''))
  const typed = signal(false)
  const query = () => props.query ?? own()
  let latest = untracked(value)
  effect(() => void (latest = value()))
  const report = (next: string[]) => {
    latest = next
    value.keep(next)
    props.onChange?.({ value: next })
    afterAnswer(() => void (latest = untracked(value)))
  }
  const box = listbox({
    props, items, query: () => ((props.filterable ?? true) ? query() : ''), loading: () => !!props.loading, selected: (item) => value().includes(item.key),
    choose: (item) => {
      if (!untracked(shown) || item.disabled) return
      if (untracked(() => props.multiple)) report(latest.includes(item.key) ? latest.filter((v) => v !== item.key) : [...latest, item.key])
      else {
        if (latest.length !== 1 || latest[0] !== item.key) report([item.key])
        open.request(false, 'select')
      }
    },
    entry: entryOf, group: (title) => ({ title }),
  })
  effect(() => {
    if (!enabled()) untracked(open.reset)
  })
  const edit = (text: string) => {
    if (untracked(() => props.query) == null) own.set(text)
    box.first()
  }
  let pending: string | null = null
  let was = false
  effect(() => {
    const now = shown()
    if (now === was) return
    was = now
    untracked(() => {
      typed.set(false)
      if (!now) {
        own.set(props.defaultQuery ?? '')
        props.onConfirm?.({ value: latest })
        return
      }
      own.set(props.defaultQuery ?? '')
      const chosen = value()
      box.opened(box.enabled().find((r) => chosen.includes(r.item.key))?.item.key ?? null)
      if (pending !== null) {
        typed.set(true)
        edit(pending)
        pending = null
      }
    })
  })
  const ref = triggerRef()
  const chosenTitle = () => items().find((i) => i.key === value()[0])?.label ?? ''
  const text = () => (typed() || props.multiple ? query() : chosenTitle())
  let field: Node = null
  let quiet = false
  let focusOpened = false
  let replaced = ''
  // 选中着哪个标题：接下来打的字是盖掉它，不是接在它后面。
  let covering: string | null = null
  effect(() => void (covering !== chosenTitle() && (covering = null)))
  const toggle = () => open.request(!untracked(shown), 'triggerPress')
  const node = host(
    props, { skip: { ...NO_REF, ...UNNAMED }, __base: { flexDirection: 'row' }, disabled: () => !enabled(), ...ref.own },
    () => props.prefix,
    (field = part({
      tag: 'input', ...look(props, 'input'), value: text, placeholder: () => props.placeholder ?? '', autoFocus: () => !!props.autoFocus, disabled: () => !enabled(), role: 'combobox', testID: () => props.inputTestID,
      ...named(props), accessibilityState: () => ({ ...props.accessibilityState, expanded: shown(), hasPopup: true }), accessibilityValue: () => ({ text: items().filter((i) => value().includes(i.key)).map((i) => i.label).join(', ') }), selectTextOnFocus: () => !props.multiple,
      onFocus: () => {
        const app = quiet
        quiet = false
        // 得到焦点时全选。
        covering = untracked(() => props.multiple || typed()) ? null : untracked(chosenTitle)
        if (app || untracked(shown)) return
        focusOpened = true
        setTimeout(() => (focusOpened = false), 500)
        open.request(true, 'triggerPress')
      },
      onPress: () => {
        if (focusOpened) return void (focusOpened = false)
        // 再点一下，全选变成一个光标。
        covering = null
        if (untracked(shown) && untracked(typed)) return
        toggle()
      },
      onSelectionChange: ({ start, end }: any) => {
        if (untracked(() => props.multiple || typed())) return
        const title = untracked(chosenTitle)
        if (end <= title.length) covering = start < title.length ? title : null
      },
      onChange: ({ value: next }: any) => {
        // 没有开始打字时框里是选中的标题：接在后面打的只算新的部分，盖着它打的全是新的。
        const title = untracked(() => (props.multiple ? '' : typed() ? replaced : covering === chosenTitle() ? '' : chosenTitle()))
        covering = null
        const rest = title && next.startsWith(title) && next.length > title.length ? next.slice(title.length) : null
        replaced = rest === null ? '' : title
        const now = rest ?? next
        typed.set(true)
        if (untracked(shown)) edit(now)
        else {
          pending = now
          open.request(true, 'inputChange')
        }
        props.onQueryChange?.({ query: now })
      },
    })),
    show(() => props.cleanable && value().length > 0, () => part({ ...look(props, 'clearButton'), role: 'button', focusable: false, disabled: () => !enabled(), accessibilityLabel: () => props.clearButtonAccessibilityLabel, onPress: () => latest.length && report([]) }, clearing)),
    wire(() => props.triggerButton, () => ({ role: 'button', accessibilityElementsHidden: true, focusable: false, disabled: () => !enabled(), onPress: toggle })),
    () => props.suffix,
    dropdown({
      props, open: shown, anchor: ref.node, width: ref.width,
      dismiss: (reason: Reason) => {
        props.onCancel?.()
        open.request(false, reason)
      },
      shown: (there) => {
        if (!there) field.blur()
        ;(there ? props.onOpen : props.onClose)?.()
      },
      position: (e) => props.onPosition?.(e),
      keys: (popup) => box.keys(popup, shown, () => true, { ...tabOut(popup, ref.node, () => open.request(false, 'focus')), [`${mod()}enter`]: () => open.request(false, 'select') }),
      content: (sheet) => [fitted(header, sheet), box.list(), box.empty(sheet), show(() => footer() != null, () => part({ ...look(props, 'footer'), __base: sheet ? {} : { width: 0, minWidth: '100%' } }, fitted(footer, true)))],
    }),
  )
  ref.node.set(node)
  api(props, node, { focus: () => { quiet = true; field.focus() } })
  return node
}

// 命令面板 ------------------------------------------------------------------

export function Command(props: Props) {
  const own = signal(untracked(() => props.defaultQuery ?? ''))
  const query = () => props.query ?? own()
  const searchable = () => props.searchable ?? true
  const items = computed<Item[]>(() => (props.items || []).map((raw: any) => ({ key: String(raw.id), label: String(raw.label ?? ''), keywords: raw.keywords, group: raw.group ?? null, disabled: !!raw.disabled, raw })))
  const box = listbox({
    props, items, lines: () => props.separator !== false, loading: () => !!props.loading, selected: () => false,
    query: () => (searchable() && (props.filterable ?? true) ? query().trim() : ''),
    choose: (item) => {
      if (item.disabled) return
      props.onSelect?.({ id: item.key })
    },
    entry: ({ raw }) => ({ id: raw.id, label: raw.label, keywords: raw.keywords || [], group: raw.group ?? null, shortcut: raw.shortcut ?? null, shortcutLabel: raw.shortcut ? shortcutLabel(raw.shortcut) : null, disabled: !!raw.disabled, checked: !!raw.checked }),
    group: (heading) => ({ heading }),
    states: ({ raw }) => (raw.checked ? { checked: true } : {}),
  })
  let before: string | null = null
  effect(() => {
    const now = query()
    const rows = box.enabled()
    untracked(() => {
      const kept = rows.some((r) => r.item.key === box.lit())
      if (before !== now || !kept) box.highlight(rows[0]?.item.key ?? null)
      before = now
    })
  })
  // 一开始点亮第一项时也要通知。
  let told: string | null = null
  effect(() => {
    const now = box.lit()
    if (told !== now) untracked(() => props.onHighlightChange?.({ highlighted: now }))
    told = now
  })
  const edited = (text: string) => {
    if (untracked(() => props.query) == null) own.set(text)
    props.onQueryChange?.({ query: text })
  }
  let field: Node = null
  const node = host(
    props, { skip: NO_REF, focusable: () => !searchable() },
    () => props.header,
    show(searchable, () =>
      part(look(props, 'searchBar'), () => props.searchPrefix, (field = part({
        tag: 'input', ...look(props, 'search'), value: query, placeholder: () => props.placeholder ?? '', autoFocus: () => !!props.autoFocus, submitBehavior: 'submit',
        accessibilityLabel: () => props.searchAccessibilityLabel ?? props.accessibilityLabel, onChange: ({ value }: any) => edited(value), onSubmit: () => box.accept(),
      })), () => props.searchSuffix)),
    box.list({ accessibilityLabel: () => props.accessibilityLabel }), box.empty(),
    () => props.footer,
  )
  // 有了搜索框，自己就不再停：带着的焦点也放掉。
  effect(() => void (searchable() && untracked(() => focused() === node && blur(node))))
  box.keys(node, () => !searchable(), searchable, { escape: () => props.onCancel?.() })
  api(props, node, {
    focus: () => (untracked(searchable) && field ? field : node).focus(),
    highlight: (id: string) => void (untracked(box.enabled).some((r) => r.item.key === id) && box.highlight(id)),
    matchedCount: () => Promise.resolve(untracked(box.rows).filter((r) => 'item' in r).length),
  })
  return node
}
