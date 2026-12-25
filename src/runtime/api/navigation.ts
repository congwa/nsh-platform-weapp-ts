// `NavStack`、`NavPage`、`Dialog`：语义与官方 `browser/navigation.js` 一致。

import { batch, cleanup, computed, effect, renderEffect, signal, untracked, type Accessor, type Signal } from '../core/reactive.ts'
import { Node } from '../core/node.ts'
import { bindProp, cond, each, element, insert, insertInto, prop, spread } from '../core/rt.ts'
import { reduceMotion, windowSize } from '../core/env.ts'
import { Animated, createAnimatedValue } from '../motion/animated.ts'
import { showTitle } from '../services/host.ts'

const pages = new WeakSet<Node>()
const popped = new WeakMap<Node, () => void>()

interface Entry { route: any }
export interface NavState {
  routes: Accessor<any[]>
  push(route: any): void
  pop(count?: number): void
  popToRoot(): void
  replace(route: any): void
  setRoutes(routes: any[]): void
  remove(route: any): void
  __nshEntries: Signal<Entry[]>
}

/** 去掉最上面的一个；没有时不发新数组。 */
function removeEntry(entries: Signal<Entry[]>, match: (entry: Entry) => boolean) {
  const next = untracked(entries).slice()
  for (let i = next.length - 1; i >= 0; i--) {
    if (!match(next[i])) continue
    next.splice(i, 1)
    entries.set(next)
    return
  }
}

export function createNavStack(routes: any[]): NavState {
  if (!Array.isArray(routes)) throw new TypeError('createNavStack: 要给路由数组')
  const entries = signal<Entry[]>(routes.map((route) => ({ route })))
  const edit = (fn: (next: Entry[]) => void) => {
    const next = untracked(entries).slice()
    fn(next)
    entries.set(next)
  }
  const pop = (count: number) => {
    const current = untracked(entries)
    const keep = Math.max(1, current.length - count)
    if (keep < current.length) entries.set(current.slice(0, keep))
  }
  return Object.defineProperty<any>(
    {
      routes: computed(() => entries().map((e) => e.route)),
      push: (route: any) => edit((next) => next.push({ route })),
      pop: (count = 1) => pop(Math.trunc(Math.max(0, Number(count)) || 0)),
      popToRoot: () => pop(Infinity),
      replace: (route: any) => edit((next) => {
        next.pop()
        next.push({ route })
      }),
      setRoutes(list: any[]) {
        const old: (Entry | null)[] = untracked(entries).slice()
        entries.set((Array.isArray(list) ? list : []).map((route) => {
          const i = old.findIndex((e) => e && e.route === route)
          if (i < 0) return { route }
          const entry = old[i]
          old[i] = null
          return entry
        }))
      },
      remove: (route: any) => removeEntry(entries, (e) => e.route === route),
    },
    '__nshEntries',
    { value: entries },
  ) as unknown as NavState
}

const PAGE = { header: 1, headerLeft: 1, headerRight: 1, headerTitle: 1, onDismiss: 1 }

export function NavPage(props: any): Node {
  const node = element('screen')
  pages.add(node)
  spread(node, props, PAGE)
  prop(node, 'onDismiss', () => {
    popped.get(node)?.()
    props.onDismiss?.()
  })
  // 微信的导航栏只能放一行标题。
  if ('title' in props) {
    renderEffect(() => {
      const title = props.title
      node.props.title = title
      untracked(showTitle)
    })
  }
  const slots = [['left', 'headerLeft'], ['right', 'headerRight'], ['title', 'headerTitle'], ['header', 'header']].map(([slot, key]) =>
    computed(() => {
      const content = props[key]
      if (content === null || content === undefined || content === false) return null
      return untracked(() => {
        const item = element('headeritem')
        prop(item, 'headerSlot', slot)
        insertInto(item, typeof content === 'function' && !(content instanceof Node) ? () => content() : content)
        return item
      })
    }),
  )
  insert(node, [...slots, () => props.children])
  return node
}

export function NavStack(props: any): Node {
  const node = element('stack')
  spread(node, props, { state: 1, onChange: 1 })
  let started = false
  effect(() => {
    const routes = props.state.routes()
    if (!started) {
      started = true
      return
    }
    untracked(() => props.onChange?.({ routes }))
  })
  const entries: Signal<Entry[]> = props.state.__nshEntries
  insert(node, each(entries, (read, index) => {
    const entry: Entry = untracked(read)
    const rendered = untracked(() => props.children(entry.route, index))
    const screenFor = (value: any) => {
      // 外面包着上下文或片段时是只有一项的数组。
      if (Array.isArray(value) && value.length === 1 && pages.has(value[0])) value = value[0]
      const page = pages.has(value) ? value : NavPage({ children: value })
      popped.set(page, () => removeEntry(entries, (e) => e === entry))
      return page
    }
    if (typeof rendered !== 'function') return screenFor(rendered)
    return computed(() => {
      let value = rendered()
      while (typeof value === 'function') value = value()
      return untracked(() => screenFor(value))
    })
  }))
  return node
}

const DIALOG = { style: 1, class: 1, backdropStyle: 1, backdropClass: 1, backdropTestID: 1, open: 1, animation: 1, onOpen: 1, onClose: 1, onCancel: 1, onOpenChange: 1 }
const FLAGS: Record<string, string> = { backdropPress: 'closeOnBackdropPress', swipe: 'closeOnSwipe', cancel: 'closeOnEscape' }

export function Dialog(props: any) {
  let closed = false
  const tick = signal(0)
  const close = (reason: string) => {
    props.onCancel?.()
    if (props[FLAGS[reason]] === false || closed) return
    batch(() => {
      props.onOpenChange?.({ open: false, reason })
      closed = true
      tick.update((n) => n + 1)
    })
  }
  return computed(() => {
    tick()
    if (props.open === false) {
      closed = false
      return null
    }
    if (closed) return null
    return untracked(() => {
      const node = element('modal')
      spread(node, props, DIALOG)
      bindProp(node, 'role', () => props.role ?? 'dialog')
      const hasBackdrop = () => props.backdropClass != null || props.backdropStyle != null
      const slide = hasBackdrop() && (props.animation == null || props.animation === 'slide') && props.style?.translate == null && !reduceMotion()
      if (slide) prop(node, 'animation', 'fade')
      else bindProp(node, 'animation', () => props.animation)
      prop(node, 'onShow', () => props.onOpen?.())
      prop(node, 'onDismiss', () => props.onClose?.())
      prop(node, 'onRequestClose', (e: any) => close(e.reason in FLAGS ? e.reason : 'cancel'))
      const backdrop = cond(hasBackdrop, () => {
        const view = element('view')
        bindProp(view, 'class', () => `absolute inset-0 ${typeof props.backdropClass === 'string' ? props.backdropClass : ''}`)
        bindProp(view, 'style', () => props.backdropStyle)
        bindProp(view, 'testID', () => props.backdropTestID)
        prop(view, 'onPress', () => close('backdropPress'))
        prop(view, 'accessibilityElementsHidden', true)
        return view
      })
      const popup = element('view')
      bindProp(popup, 'class', () => props.class)
      if (slide) {
        const offset = createAnimatedValue(Math.max(1, windowSize().height))
        bindProp(popup, 'style', () => [props.style, { translate: [0, offset] }])
        const run = Animated.timing(offset, { toValue: 0, duration: 320, easing: [0.2, 0.8, 0.2, 1] })
        run.start()
        cleanup(() => run.stop())
      } else bindProp(popup, 'style', () => props.style)
      insert(popup, () => props.children)
      insert(node, [backdrop, popup])
      return node
    })
  })
}
