// 手风琴、折叠区、头像、轮播。

import { reduceMotion } from '../core/env.ts'
import { springCss } from '../style/spring.ts'
import { measureAll } from '../services/measure.ts'
import { cleanup, computed, context, effect, h, host, look, kept, part, show, signal, texts, untracked, type Accessor, type Node, type Props } from './parts.ts'

// 展开和收起 ----------------------------------------------------------------

/** 展开用的弹簧：应用给的，没给时是 nsh 默认的（180 毫秒一个周期，临界阻尼）。 */
function reveal(spring: any) {
  if (!spring) return springCss((2 * Math.PI / 0.18) ** 2, (4 * Math.PI) / 0.18)
  const { stiffness = 170, damping = 26, mass = 1 } = spring
  return springCss(stiffness, damping, mass)
}

/**
 * 高度从 0 展开到内容的高度。微信的布局在视图层：先量出内容的高度，用 CSS 过渡，完了放开高度。
 * `mounted` 是内容在不在。
 */
export function revealing(open: Accessor<boolean>, animated: () => boolean, spring: () => any, region: () => Node) {
  const first = untracked(open)
  const mounted = signal(first)
  const height = signal<number | null>(first ? null : 0)
  const moving = signal(false)
  let was = first
  let turn = 0
  let timer: any
  cleanup(() => clearTimeout(timer))
  const later = (mine: number, ms: number, fn: () => void) => void (timer = setTimeout(() => mine === turn && fn(), ms))
  effect(() => {
    const now = open()
    if (now === was) return
    was = now
    untracked(() => {
      const mine = ++turn
      clearTimeout(timer)
      if (!animated() || reduceMotion()) {
        mounted.set(now)
        height.set(now ? null : 0)
        moving.set(false)
        return
      }
      const { ms } = reveal(spring())
      const node = region()
      if (now) {
        mounted.set(true)
        // 内容画出来以后才量得到。
        later(mine, 30, async () => {
          await measureAll([node, ...node.children])
          if (mine !== turn) return
          const bottom = Math.max(0, ...node.children.filter((c) => c.rect && c.mounted).map((c) => c.rect.top + c.rect.height + (Number(c.sheet.marginBottom) || 0)))
          const full = Math.max(0, bottom - (node.rect?.top || 0)) + (Number(node.sheet.paddingBottom) || 0)
          moving.set(true)
          height.set(full)
          later(mine, ms, () => {
            moving.set(false)
            height.set(null)
          })
        })
      } else {
        void measureAll([node]).then(() => {
          if (mine !== turn) return
          moving.set(false)
          height.set(node.rect?.height || 0)
          later(mine, 30, () => {
            moving.set(true)
            height.set(0)
            later(mine, ms, () => {
              moving.set(false)
              mounted.set(false)
            })
          })
        })
      }
    })
  })
  const base = () => {
    const motion = moving() && untracked(() => reveal(spring()))
    return {
      overflow: 'hidden',
      ...(height() === null ? {} : { height: height() }),
      ...(open() ? {} : { pointerEvents: 'none' }),
      ...(motion ? { transitionProperty: 'height', transitionDuration: motion.ms, transitionTimingFunction: motion.css } : {}),
    }
  }
  return { mounted: mounted as Accessor<boolean>, base }
}

export function Collapsible(props: Props) {
  const open = computed(() => !!props.open)
  let node: Node
  const { mounted, base } = revealing(open, () => !!props.reveal, () => props.revealSpring, () => node)
  const content = kept(() => props.content)
  return host(props, {}, texts(() => props.children), show(() => props.reveal, () => (node = part({ __base: base, accessibilityElementsHidden: () => !open() }, show(mounted, () => content))), () => show(open, () => content)))
}

interface AccordionState { value: () => string[]; multiple: () => boolean; disabled: () => boolean; change(value: string[]): void }
interface ItemState { open: Accessor<boolean>; disabled: Accessor<boolean>; toggle(): void }
const AccordionContext = context<AccordionState | null>(null)
const ItemContext = context<ItemState | null>(null)

export function Accordion(props: Props) {
  const state: AccordionState = { value: () => props.value || [], multiple: () => !!props.multiple, disabled: () => !!props.disabled, change: (value) => props.onChange?.({ value }) }
  return host(props, { role: 'group', skip: { disabled: 1 } }, AccordionContext.Provider({ value: state, get children() { return props.children } }))
}

export function AccordionItem(props: Props) {
  const all = AccordionContext()
  const state: ItemState = {
    open: computed(() => !!all?.value().includes(props.value)),
    disabled: computed(() => !!props.disabled || !!all?.disabled()),
    toggle() {
      if (!all) return
      const value = untracked(all.value)
      all.change(value.includes(props.value) ? value.filter((v) => v !== props.value) : all.multiple() ? [...value, props.value] : [props.value])
    },
  }
  return host(props, { skip: { disabled: 1 } }, ItemContext.Provider({ value: state, get children() { return props.children } }))
}
export const AccordionHeader = (props: Props) => host(props, { role: 'header' }, () => props.children)

export function AccordionTrigger(props: Props) {
  const item = ItemContext()
  return host(props, { disabled: () => !!item?.disabled(), role: 'button', accessibilityState: () => ({ expanded: !!item?.open() }), expandedStyle: () => props.expandedStyle, onPress: () => item?.toggle() }, texts(() => props.children))
}

export function AccordionPanel(props: Props) {
  const item = ItemContext()
  const open = computed(() => !!item?.open())
  let node: Node = null
  const { mounted, base } = revealing(open, () => !!props.reveal, () => props.revealSpring, () => node)
  const content = kept(() => props.children)
  return (node = host(props, { role: 'region', accessibilityElementsHidden: () => !open(), __base: () => (props.reveal ? base() : open() ? {} : { display: 'none' }) }, show(() => mounted() || props.keepMounted, () => content)))
}

// 头像 ----------------------------------------------------------------------

/** 名字的前两个词各取第一个字；只有一个词时，字母取两个，汉字取一个。 */
export function initials(name: string): string {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return ''
  const chars = (word: string, n: number) => [...word].slice(0, n).join('')
  const cased = words[0][0].toLowerCase() !== words[0][0].toUpperCase()
  return (words[1] ? chars(words[0], 1) + chars(words[1], 1) : chars(words[0], cased ? 2 : 1)).toUpperCase()
}

export function Avatar(props: Props) {
  const src = computed(() => {
    const s = props.src
    return !s || (typeof s === 'object' && !s.url) ? null : s
  })
  const status = signal<string>(untracked(src) ? 'loading' : 'idle')
  let told = 'idle'
  const change = (next: string) => {
    status.set(next)
    if (told === next) return
    told = next
    props.onStatusChange?.({ status: next })
  }
  effect(() => {
    const next = src() ? 'loading' : 'idle'
    untracked(() => change(next))
  })
  // 图片很快装好时不闪一下名字。
  const waited = signal(false)
  effect(() => {
    const delay = props.fallbackDelay === undefined ? 0 : Number(props.fallbackDelay) || 0
    const waiting = status() === 'loading' && delay > 0
    untracked(() => waited.set(!waiting))
    if (!waiting || delay > 0x7fffffff) return
    const timer = setTimeout(() => waited.set(true), delay)
    return () => clearTimeout(timer)
  })
  const loaded = computed(() => status() === 'loaded')
  const label = () => props.accessibilityLabel ?? props.name
  const fallback = kept(() => props.fallback)
  return host(
    props,
    { role: 'image', accessibilityLabel: label, accessibilityElementsHidden: () => !label() },
    show(() => !loaded() && waited(), () => part({ ...look(props, 'fallback'), accessibilityElementsHidden: true, __base: { width: '100%', height: '100%' } }, () => fallback() ?? h('text', null, () => initials(props.name)))),
    () => {
      const source = src()
      return source && untracked(() =>
        part({ tag: 'image', src: source, ...look(props, 'image'), accessibilityElementsHidden: true, __base: () => ({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: loaded() ? 1 : 0 }), onLoad: () => change('loaded'), onError: () => change('error') }))
    },
    () => props.children,
  )
}

/** 子节点展平成一项一项（片段、列表、条件都展开）。 */
export function items(read: () => any): any[] {
  const out: any[] = []
  const visit = (v: any) => {
    if (typeof v === 'function') visit(v())
    else if (Array.isArray(v)) v.forEach(visit)
    else if (v !== null && v !== undefined && typeof v !== 'boolean') out.push(v)
  }
  visit(read())
  return out
}

export function AvatarGroup(props: Props) {
  const children = computed(() => props.children)
  const all = computed(() => items(children))
  const overflow = kept(() => props.overflow)
  const limit = () => (props.limit === undefined ? Infinity : props.limit)
  const shown = () => all().slice(0, limit())
  const more = () => (props.total ?? all().length) > Math.min(all().length, limit()) && overflow() != null
  return host(props, { role: 'group' }, shown, show(more, () => part({ ...look(props, 'overflow'), accessibilityLabel: () => props.overflowAccessibilityLabel }, texts(overflow))))
}
