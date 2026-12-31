// 自己画的滚动条：跟着某个滚动区，能拖。

import { device, reduceMotion } from '../core/env.ts'
import { leftOf, scrollTo } from '../input/scroll.ts'
import { AnimatedValue } from '../motion/animated.ts'
import { measureAll } from '../services/measure.ts'
import { cleanup, clamp, computed, effect, hear, host, isNode, look, part, signal, untracked, type Node, type Props } from './parts.ts'

const IDLE_MS = 2000

function Bar(props: Props) {
  const horizontal = untracked(() => props.axis) === 'horizontal'
  const target = () => (isNode(props.scroll) ? (props.scroll as Node) : null)
  const metrics = signal({ view: 0, content: 0, at: 0 }, { equals: (a, b) => a.view === b.view && a.content === b.content && a.at === b.at })
  const rail = signal(0)
  const active = signal(false)
  const drag = signal<{ from: number; at: number } | null>(null)
  const opacity = new AnimatedValue(0)
  const mode = () => props.mode ?? 'scrolling'
  let timer: any
  const awake = () => {
    active.set(true)
    clearTimeout(timer)
    const idle = props.motion?.idle ?? IDLE_MS
    if (idle !== Infinity) timer = setTimeout(() => active.set(false), Math.max(0, idle))
  }
  cleanup(() => clearTimeout(timer))
  const read = (moved: boolean) => {
    const node = untracked(target)
    if (!node?.rect || !node.own?.content) return
    const { offset, content } = node.own
    const old = untracked(metrics)
    const at = untracked(drag) ? old.at : horizontal ? leftOf(node) : offset.y
    metrics.set({ view: horizontal ? node.rect.width : node.rect.height, content: horizontal ? content.width : content.height, at })
    if (moved && at !== old.at) awake()
  }
  effect(() => {
    const node = target()
    if (!node) return
    const fn = () => read(true)
    let on = true
    const start = async () => {
      // 滚动区可能还没有上屏。
      for (let i = 0; i < 20 && on && !node.own?.heard; i++) await new Promise((done) => setTimeout(done, 50))
      if (!on || !node.own?.heard) return
      node.own.heard.add(fn)
      await measureAll([node])
      read(false)
    }
    void start()
    if (!watched.has(node)) {
      const list = new Set<() => void>()
      watched.set(node, list)
      for (const name of ['onLayout', 'onContentSizeChange']) hear(node, name, () => list.forEach((run) => run()))
    }
    const again = () => read(false)
    watched.get(node).add(again)
    cleanup(() => {
      on = false
      node.own?.heard?.delete(fn)
      watched.get(node)?.delete(again)
    })
  })
  const range = () => Math.max(0, metrics().content - metrics().view)
  const thumb = () => clamp(metrics().content > 0 ? (rail() * metrics().view) / metrics().content : rail(), Math.min(props.minThumbLength ?? 48, rail()), rail())
  const travel = () => Math.max(0, rail() - thumb())
  const at = () => (range() > 0 ? travel() * clamp(metrics().at / range(), 0, 1) : 0)
  const shown = computed(() => range() > 1 && (mode() === 'always' || !!drag() || active()))
  let first = true
  effect(() => {
    const on = shown()
    untracked(() => {
      const ms = first || mode() === 'always' || reduceMotion() ? 0 : (on ? props.motion?.enter : props.motion?.exit) ?? 0
      first = false
      if (ms > 0) void opacity.timing(on ? 1 : 0, { duration: ms, easing: on ? 'linear' : 'easeIn' })
      else opacity.set(on ? 1 : 0)
    })
  })
  const go = (position: number) => {
    const node = untracked(target)
    const far = untracked(travel)
    if (!node || far <= 0) return
    const to = clamp(position / far, 0, 1) * untracked(range)
    metrics.set({ ...untracked(metrics), at: to })
    scrollTo(node, horizontal ? leftOf(node, to) : 0, horizontal ? 0 : to, false)
  }
  let from = 0
  const along = (e: any) => (horizontal ? e.pageX : e.pageY)
  const hold = (e: any, position: number) => {
    from = along(e)
    drag.set({ from: position, at: position })
    return true
  }
  const release = () => {
    if (!untracked(drag)) return
    drag.set(null)
    awake()
  }
  const dragging = {
    onStartShouldSetResponder: () => true,
    onResponderMove(e: any) {
      const now = untracked(drag)
      if (!now) return
      const next = clamp(now.from + along(e) - from, 0, untracked(travel))
      drag.set({ ...now, at: next })
      go(next)
    },
    onResponderTerminationRequest: () => false,
    onResponderRelease: release,
    onResponderTerminate: release,
  }
  // 藏着的时候整条都不接触摸：里面的写了 `box-none` 会重新接上，要一起关掉。
  const inner = () => (shown() ? 'box-none' : 'none')
  return host(
    props,
    {
      ...dragging, __base: { overflow: 'hidden', flexDirection: horizontal ? 'row' : 'column' }, __live: { opacity },
      // 手机上轨道让触摸穿过去，在边上点一下内容不会跳，只有滑块能拖；电脑上按轨道就跳过去。
      pointerEvents: () => (shown() && device.idiom === 'desktop' ? 'auto' : inner()),
      // 按在轨道上：滑块的中间跳到手指下面，接着就能拖。
      onResponderGrant(e: any) {
        const position = clamp((horizontal ? e.locationX : e.locationY) - untracked(thumb) / 2, 0, untracked(travel))
        hold(e, position)
        go(position)
        return true
      },
    },
    part(
      {
        pointerEvents: inner, __base: { flexGrow: 1, flexShrink: 1, flexDirection: horizontal ? 'row' : 'column' },
        onLayout: ({ bounds }: any) => rail.set(horizontal ? bounds.size.width : bounds.size.height),
      },
      part(
        { pointerEvents: inner, __base: () => ({ flexShrink: 0, flexDirection: horizontal ? 'row' : 'column', [horizontal ? 'width' : 'height']: thumb(), translate: horizontal ? [at(), 0] : [0, at()] }) },
        part({
          ...look(props, 'thumb'), __base: { flexGrow: 1, flexShrink: 1 },
          ...dragging, onResponderGrant: (e: any) => hold(e, untracked(at)),
        }),
      ),
    ),
  )
}
const watched = new WeakMap<Node, Set<() => void>>()

/** 滚动区自己的滚动条由微信画，`setTheme` 改不了它的样子。 */
export const Scrollbar = Object.assign(Bar, { setTheme(_theme?: any) {} })
