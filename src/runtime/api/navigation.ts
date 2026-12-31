// `NavStack`、`NavPage`、`Dialog`：语义与官方 `browser/navigation.js` 一致。

import { batch, cleanup, computed, context, effect, renderEffect, signal, untracked, type Accessor, type Signal } from '../core/reactive.ts'
import { Node } from '../core/node.ts'
import { bindProp, cond, each, element, insert, insertInto, prop, spread } from '../core/rt.ts'
import { reduceMotion, safeArea, windowSize } from '../core/env.ts'
import { config } from '../services/config.ts'
import { colorScheme } from '../core/env.ts'
import { env } from '../core/tree.ts'
import { hexColor, parseColor } from '../style/color.ts'
import { applyStyle, resolveColors, type Sheet } from '../style/css.ts'
import { applyRules, parseClasses } from '../style/tailwind.ts'
import { themeVersion } from '../style/theme.ts'
import { Animated, createAnimatedValue } from '../motion/animated.ts'
import { showTitle } from '../services/host.ts'
import { addLayer, dropLayer } from '../services/status-bar.ts'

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

/** `statusBar`：在树里时叠一层，离开时拿掉。 */
function layStatusBar(props: any) {
  if (!('statusBar' in props)) return
  const layer = addLayer()
  renderEffect(() => {
    layer.value = props.statusBar
    untracked(showTitle)
  })
  cleanup(() => {
    dropLayer(layer)
    showTitle()
  })
}

const PAGE = { statusBar: 1, header: 1, headerLeft: 1, headerRight: 1, headerTitle: 1, onDismiss: 1 }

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
  renderEffect(() => {
    const look = props.headerStyle || props.headerClass ? barLook(props) : null
    node.props.barColors = look
    untracked(showTitle)
  })
  layStatusBar(props)
  const fill = (into: Node, content: any) => insertInto(into, typeof content === 'function' && !(content instanceof Node) ? () => content() : content)
  const header = computed(() => {
    const content = props.header
    if (!given(content)) return null
    return untracked(() => {
      const item = element('headeritem')
      fill(item, content)
      return item
    })
  })
  const outer = barred()
  const inner = () => outer() || hasBar(props)
  insert(node, [headerBar(props, fill, outer), header, barred.Provider({ value: inner, get children() { return props.children } })])
  return node
}
/** 外面的页面已经有一行标题：它让开了状态栏，里面导航栈的标题不用再让。 */
const barred = context<() => boolean>(() => false)
const hasBar = (props: any) => props.headerVisible !== false && ['headerLeft', 'headerTitle', 'headerRight'].some((key) => given(props[key]))

/** 微信的导航栏只有两样能改：底色，和黑或白的文字。 */
function barLook({ headerStyle, headerClass }: any): [string, string] | null {
  themeVersion()
  colorScheme()
  windowSize()
  const sheet: Sheet = {}
  const rules = parseClasses(typeof headerClass === 'string' ? headerClass : '')
  const scope = { env, states: 0, place: 0, data: null, group: () => null, container: () => null }
  applyRules(sheet, rules, scope, false)
  if (headerStyle) applyStyle(sheet, headerStyle, env)
  applyRules(sheet, rules, scope, true)
  const read = (value: any) => (typeof value === 'string' ? parseColor(resolveColors(value, env)) : null)
  const back = read(sheet.backgroundColor)
  const front = read(sheet.color)
  if (!back && !front) return null
  const paper = back || (env.dark ? [17, 17, 17, 1] : [255, 255, 255, 1])
  const light = ([r, g, b]: number[]) => r * 0.299 + g * 0.587 + b * 0.114 > 150
  // 给了底色时按底色选，保证看得清。
  return [(back || !front ? !light(paper) : light(front)) ? '#ffffff' : '#000000', hexColor(paper as any).slice(0, 7)]
}

const given = (content: any) => content !== null && content !== undefined && content !== false
/** 微信的导航栏放不进别的内容：`headerLeft`、`headerTitle`、`headerRight` 在它下面单独一行。 */
function headerBar(props: any, fill: (into: Node, content: any) => void, outer: () => boolean) {
  return cond(() => hasBar(props), () => {
    const item = element('headeritem')
    const top = () => (config.navigation === 'custom' && !outer() ? safeArea().top : 0)
    bindProp(item, 'style', () => ({ flexDirection: 'row', alignItems: 'center', columnGap: 8, minHeight: 44 + top(), paddingTop: top(), paddingHorizontal: 12, flexShrink: 0, backgroundColor: props.headerStyle?.backgroundColor }))
    const side = (key: string, style: any, tint: () => any) => {
      const view = element('view')
      bindProp(view, 'style', () => ({ flexDirection: 'row', alignItems: 'center', minWidth: 0, color: tint(), ...style }))
      insert(view, computed(() => {
        const content = props[key]
        if (!given(content)) return null
        return untracked(() => {
          const box = element('view')
          fill(box, content)
          return box
        })
      }))
      return view
    }
    const tint = () => props.headerStyle?.tintColor ?? props.headerStyle?.color
    insert(item, [
      side('headerLeft', { flex: 1 }, tint),
      side('headerTitle', { flexShrink: 1 }, () => props.headerStyle?.color),
      side('headerRight', { flex: 1, justifyContent: 'flex-end' }, tint),
    ])
    return item
  })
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

const DIALOG = { statusBar: 1, style: 1, class: 1, backdropStyle: 1, backdropClass: 1, backdropTestID: 1, open: 1, animation: 1, onOpen: 1, onClose: 1, onCancel: 1, onOpenChange: 1 }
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
      layStatusBar(props)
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
