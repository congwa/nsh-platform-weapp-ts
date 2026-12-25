// 树：展开的行排成一列，只创建屏幕附近的。

import { List } from '../elements/list.ts'
import { api, computed, drawn, effect, h, host, look, NO_REF, part, untracked, valueOf, type Node, type Props } from './parts.ts'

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
  const press = (item: Item, clicks: number) => {
    if (untracked(() => props.disabled) || item.disabled) return
    if (untracked(selected) !== item.id) {
      selected.keep(item.id)
      props.onSelectedChange?.({ selected: item.id })
    }
    setOpen(item, !untracked(open).has(item.id))
    props.onItemPress?.({ id: item.id, clicks })
    if (clicks === 2) props.onAction?.({ id: item.id })
  }
  const row = (item: () => Item) =>
    part(
      {
        ...look(props, 'item'), role: 'treeitem', accessibilityLabel: () => item().label, accessibilityLevel: () => item().depth + 1,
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
    { role: 'tree', skip: { ...NO_REF, disabled: 1 } },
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
