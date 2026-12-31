// 树：展开的行排成一列，只创建屏幕附近的。

import { List } from '../elements/list.ts'
import { api, bits, computed, drawn, effect, h, host, look, NO_REF, part, signal, untracked, valueOf, type Node, type Props } from './parts.ts'
import { blur, focus } from '../core/focus.ts'
import { onKeys, stepIn, typeahead } from './keys.ts'
import { fold } from './listbox.ts'

interface Item { id: string; label: string; depth: number; folder: boolean; disabled: boolean; parent: Item | null; children: Item[] }

function flatten(items: any[]): Map<string, Item> {
  const all = new Map<string, Item>()
  const visit = (list: any[], parent: Item | null, depth: number): Item[] =>
    list.filter((raw) => !all.has(String(raw.id))).map((raw) => {
      const item: Item = { id: String(raw.id), label: String(raw.label ?? ''), depth, folder: !!raw.expandable || !!raw.children?.length, disabled: !!raw.disabled, parent, children: [] }
      all.set(item.id, item)
      item.children = visit(raw.children || [], item, depth + 1)
      return item
    })
  visit(items, null, 0)
  return all
}

export function Tree(props: Props) {
  const items = computed(() => flatten(props.items || []))
  const expanded = valueOf<string[]>(() => props.expanded ?? undefined, () => props.defaultExpanded || [])
  const selected = valueOf<string | null>(() => props.selected, () => props.defaultSelected ?? null)
  const open = computed(() => new Set(expanded().filter((id) => items().get(id)?.folder)))
  const rows = computed(() => {
    const out: Item[] = []
    const visit = (item: Item) => {
      out.push(item)
      if (open().has(item.id)) item.children.forEach(visit)
    }
    for (const item of items().values()) if (!item.parent) visit(item)
    return out
  })
  let list: Node = null
  let pending: string | null = null
  const visible = { first: -1, last: -1 }
  const bring = (id: string) => {
    const row = untracked(rows).findIndex((r) => r.id === id)
    if (row < 0 || (row >= visible.first && row <= visible.last)) return
    list?.own?.list?.scrollToIndex({ index: row, viewPosition: row < visible.first ? 0 : 1, animated: false })
  }
  effect(() => {
    rows()
    if (pending === null) return
    const id = pending
    pending = null
    setTimeout(() => bring(id), 60)
  })
  const setOpen = (item: Item, next: boolean) => {
    if (!item.folder || untracked(open).has(item.id) === next) return
    const now = untracked(expanded)
    const ids = next ? [...now, item.id] : now.filter((id) => id !== item.id)
    expanded.keep(ids)
    props.onExpandedChange?.({ expanded: ids })
    ;(next ? props.onExpand : props.onCollapse)?.({ id: item.id })
  }
  const select = (item: Item) => {
    if (untracked(selected) === item.id) return
    selected.keep(item.id)
    props.onSelectedChange?.({ selected: item.id })
  }
  const press = (item: Item, clicks: number) => {
    if (untracked(() => props.disabled) || item.disabled) return
    select(item)
    setOpen(item, !untracked(open).has(item.id))
    focus(root)
    props.onItemPress?.({ id: item.id, clicks })
    if (clicks === 2) props.onAction?.({ id: item.id })
  }
  // 键盘 ----
  const focused = signal(false)
  /** 选中的那一行；它收在里面时是露着的上级，没有选中时是第一个能选的。 */
  const cursor = computed(() => {
    const all = rows()
    for (let n = items().get(selected()); n; n = n.parent) if (all.includes(n)) return n
    return all.find((r) => !r.disabled) || null
  })
  const goTo = (item: Item) => {
    select(item)
    bring(item.id)
  }
  const enabled = () => untracked(rows).filter((r) => !r.disabled)
  /** 从选中的那一行（没有时从头）走；它自己禁用时按它前面那一行算。 */
  const move = (by: string) => {
    const list = enabled()
    const now = untracked(selected) == null ? null : untracked(cursor)
    if (!list.length) return
    const order = untracked(rows)
    const at = now ? list.filter((r) => order.indexOf(r) <= order.indexOf(now)).length - 1 : -1
    goTo(list[stepIn(list.length, now?.disabled && by === 'up' ? at + 1 : at, by)])
  }
  const orSelect = (item: Item) => void (untracked(selected) == null && goTo(item))
  const isOpen = (item: Item) => untracked(open).has(item.id)
  const at = (run: (item: Item) => void) => () => {
    const item = untracked(cursor)
    if (item) run(item)
  }
  const keys = {
    down: () => move('down'), up: () => move('up'), home: () => move('home'), end: () => move('end'),
    right: at((item) => {
      if (!item.folder || item.disabled) return orSelect(item)
      if (!isOpen(item)) return setOpen(item, true)
      const child = item.children.find((c) => !c.disabled)
      if (child) goTo(child)
    }),
    left: at((item) => {
      if (item.folder && !item.disabled && isOpen(item)) setOpen(item, false)
      else if (item.parent && !item.parent.disabled) goTo(item.parent)
      else orSelect(item)
    }),
    enter: at((item) => {
      if (item.disabled) return
      if (item.folder) setOpen(item, !isOpen(item))
      else props.onAction?.({ id: item.id })
    }),
    space: () => (ahead.typing() ? typed(' ') : at((item) => void (item.disabled || setOpen(item, !isOpen(item))))()),
  }
  const ahead = typeahead(fold)
  const typed = (text: string) => {
    const list = enabled()
    const next = list[ahead.find(text, list.map((r) => r.label), untracked(selected) == null ? -1 : list.indexOf(untracked(cursor)))]
    if (next) goTo(next)
  }
  const row = (item: () => Item) =>
    part(
      {
        ...look(props, 'item'), role: 'treeitem', focusable: false, __states: () => bits({ focused: focused() && cursor() === item(), selected: selected() === item().id, disabled: !!props.disabled || item().disabled, expanded: open().has(item().id) }), accessibilityLabel: () => item().label, accessibilityLevel: () => item().depth + 1,
        disabled: () => !!props.disabled || item().disabled,
        accessibilityState: () => ({ selected: selected() === item().id, disabled: !!props.disabled || item().disabled, ...(item().folder ? { expanded: open().has(item().id) } : {}) }),
        onPress: (e: any) => press(untracked(item), e?.clickCount || 1),
      },
      drawn(() => props.renderItem, () => {
        const { id, label, depth, folder, disabled } = item()
        return { id, label, depth, folder, disabled }
      }, () => h('text', null, () => item().label)),
    )
  const root = host(
    props,
    { role: 'tree', skip: { ...NO_REF, disabled: 1 }, focusable: () => !props.disabled, onFocus: () => { focused.set(true); at((item) => bring(item.id))() }, onBlur: () => focused.set(false) },
    part(
      { tag: 'scroll', ...look(props, 'list'), __base: { flexGrow: 1, flexShrink: 1, minHeight: 0 } },
      List({
        get each() { return rows() }, keyExtractor: (r: Item) => r.id, viewport: 'parent', children: (r: any) => row(typeof r === 'function' ? r : () => r),
        viewabilityConfig: { itemVisibleThreshold: 99.5 },
        onViewableItemsChange: ({ viewableItems }: any) => {
          visible.first = viewableItems[0]?.index ?? -1
          visible.last = viewableItems[viewableItems.length - 1]?.index ?? -1
        },
        get header() { return props.header }, get empty() { return props.empty },
        ref: (node: Node) => (list = node),
      }),
    ),
  )
  onKeys(root, () => (untracked(() => props.disabled) ? null : keys), { typed: (text) => !untracked(() => props.disabled) && (typed(text), true) })
  effect(() => {
    if (props.disabled) untracked(() => blur(root))
  })
  api(props, root, {
    focus: () => root.focus?.(),
    revealItem(id: string) {
      const item = untracked(items).get(id)
      if (!item) return
      const added: string[] = []
      for (let p = item.parent; p; p = p.parent) if (!untracked(open).has(p.id)) added.unshift(p.id)
      if (!added.length) return bring(id)
      pending = id
      const ids = [...new Set([...untracked(expanded), ...added])]
      expanded.keep(ids)
      props.onExpandedChange?.({ expanded: ids })
      for (const id of added) props.onExpand?.({ id })
    },
  })
  return root
}
