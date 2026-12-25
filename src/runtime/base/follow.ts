// 跟着某个元素走的滑块：标签页和轮播的指示。
//
// 沿着上级的主轴，它盖住被跟随的元素（再让开自己的外边距）；另一个方向由应用的样式决定。

import { reduceMotion } from '../core/env.ts'
import { measureAll } from '../services/measure.ts'
import { effect, hear, look, part, show, signal, untracked, type Accessor, type Node, type Props, type Sheet } from './parts.ts'

interface Span { start: number; end: number; vertical: boolean }
const px = (v: any) => Number(v) || 0

export function follower(props: Props, target: Accessor<Node | null>) {
  const span = signal<Span | null>(null)
  let root: Node = null
  let shown: Node | null = null
  let moved = signal(false)
  const place = async () => {
    const node = untracked(target)
    if (!node || !root) return
    await measureAll([root, node])
    if (untracked(target) !== node || !node.rect || !root.rect) return
    const vertical = root.sheet.flexDirection !== 'row' && root.sheet.flexDirection !== 'row-reverse'
    const [a, b, from, whole] = vertical
      ? [node.rect.top - root.rect.top, node.rect.height, px(root.sheet.borderTopWidth), root.rect.height - px(root.sheet.borderBottomWidth)]
      : [node.rect.left - root.rect.left, node.rect.width, px(root.sheet.borderLeftWidth), root.rect.width - px(root.sheet.borderRightWidth)]
    const next = { start: a - from, end: whole - a - b, vertical }
    const old = untracked(span)
    if (old && Math.abs(old.start - next.start) < 0.1 && Math.abs(old.end - next.end) < 0.1 && old.vertical === vertical) return
    // 第一次、或者只是布局变了，直接放好；换了目标才滑过去。
    moved.set(!!old && shown !== node && !untracked(reduceMotion))
    shown = node
    span.set(next)
  }
  effect(() => {
    const node = target()
    if (node) void Promise.resolve().then(place)
    else untracked(() => {
      shown = null
      span.set(null)
    })
  })
  const live = (): Sheet => {
    const at = target() && span()
    if (!at) return { display: 'none' }
    const where: Sheet = at.vertical ? { top: at.start, bottom: at.end, height: 'auto' } : { left: at.start, right: at.end, width: 'auto' }
    return moved() ? { ...where, transitionProperty: 'top, right, bottom, left', transitionDuration: 280, transitionTimingFunction: 'cubic-bezier(.3,1.15,.5,1)' } : where
  }
  const styled = () => props.indicatorClass != null || props.indicatorStyle != null
  const slider = show(styled, () => part({ ...look(props, 'indicator'), pointerEvents: 'none', accessibilityElementsHidden: true, __base: { position: 'absolute' }, __live: live }))
  return {
    slider,
    /** 根视图的布局变了，重新放。 */
    watch(node: Node) {
      root = node
      hear(node, 'onLayout', () => void place())
      return node
    },
  }
}
