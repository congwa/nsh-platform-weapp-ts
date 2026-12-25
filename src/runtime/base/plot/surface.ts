// 图形画在哪：一个 `Plot` 里相邻的图形共用一块画布（微信里每个 `<canvas>` 都是一个原生组件，越少越好）。
// 图形之间夹着别的视图时另起一块，上下关系不变。

import { formatColor, parseColor } from '../../style/color.ts'
import { isLive, paint, type Sheet } from '../../style/css.ts'
import { fillBackground, type Box } from '../../style/gradient.ts'
import { tokenText } from '../../style/theme.ts'
import { defineElement, elementOf, Node } from '../../core/node.ts'
import { env, inheritedColor, sheetOf } from '../../core/tree.ts'
import { computed, effect, FILL, h, host, show, signal, untracked, type Props, type Signal } from '../parts.ts'

/** 描边外面留的地方。 */
export const STROKE_ROOM = 8

export interface Look { sheet: Sheet; fill: string | null; stroke: string | null; width: number; dash: number[]; ink: string; alpha: number }
const plain = (v: any) => (isLive(v) ? v.live() : v)

/** 图形的画法：`fill-*`、`stroke-*` 和同名样式，没写的从上级继承。 */
function lookOf(sheet: Sheet, layer: Node | null): Look {
  const find = (key: string) => {
    if (sheet[key] !== undefined) return plain(sheet[key])
    for (let n = layer; n; n = n.parent) if (n.sheet[key] !== undefined) return plain(n.sheet[key])
  }
  const ink = sheet.color !== undefined && sheet.color !== 'inherit' ? paint(plain(sheet.color), env) : paint(inheritedColor(layer), env)
  const color = (v: any): string | null => (v === undefined || v === 'inherit' ? null : /^currentcolor$/i.test(v) ? ink : v === 'none' ? 'none' : paint(v, env))
  const width = find('strokeWidth')
  const dash = find('strokeDasharray')
  return {
    sheet, ink,
    fill: color(find('fill')), stroke: color(find('stroke')),
    width: width === undefined ? 1 : parseFloat(width) || 0,
    dash: dash === undefined || dash === 'none' ? [] : (Array.isArray(dash) ? dash : String(dash).split(/[\s,]+/)).map(Number).filter(Number.isFinite),
    alpha: sheet.opacity === undefined ? 1 : Number(plain(sheet.opacity)),
  }
}

/** 一次重画。坐标以图表的左上角为原点。 */
export class Brush {
  cx: any
  layer: Node
  look: Look
  bleed = 0
  constructor(cx: any, layer: Node) {
    this.cx = cx
    this.layer = layer
    this.look = lookOf(layer.sheet, layer.parent)
  }
  /** 动画值现在的数；变了会重画。 */
  read(value: any): number {
    return this.cx.read(value)
  }
  /** 某一部分的类名和样式。 */
  part(cls: any, style: any): Look {
    if (!cls && !style) return this.look
    const node = new Node('view')
    node.parent = this.layer
    node.props = { class: cls || '', style }
    return lookOf(sheetOf(node), this.layer)
  }
  alpha(value = 1, look = this.look) {
    this.cx.globalAlpha = Math.min(1, Math.max(0, value * this.look.alpha * (look === this.look ? 1 : look.alpha)))
  }
  /** 填满路径。`initial` 是没有写 `fill` 时的颜色。 */
  fill(initial: string | null, look = this.look) {
    const color = look.fill ?? initial
    if (!color || color === 'none') return
    this.cx.fillStyle = color
    this.cx.fill()
  }
  stroke(initial: string | null, look = this.look) {
    const color = look.stroke ?? initial
    if (!color || color === 'none' || !(look.width > 0)) return
    this.cx.strokeStyle = color
    this.cx.lineWidth = look.width
    this.cx.setLineDash(look.dash)
    this.cx.stroke()
  }
  background(look: Look, box: Box) {
    fillBackground(this.cx, look.sheet, box, env)
  }
}

export interface Ink { layer: Node; bleed(): number; draw(brush: Brush): void }

const surfaces = new WeakSet<Node>()

export function surface() {
  const inks: Signal<Ink[]> = signal([])
  /** 每一段的第一个图形 → 这一段。 */
  const runs = signal<Map<Ink, Ink[]>>(new Map())
  const canvases = new Map<Ink, Node>()
  const bump = () => {
    for (const node of canvases.values()) if (node.own) node.own.bump()
  }
  /** 图形先建好、后放进图表时，下一个微任务再分一次段。 */
  const again = signal(0)
  let waited: Ink[] | null = null
  effect(() => {
    again()
    if (waited !== inks() && inks().some((ink) => !ink.layer.parent)) void Promise.resolve().then(() => again.update((n) => n + 1))
    waited = inks()
    const all = new Map(inks().map((ink) => [ink.layer, ink]))
    const next = new Map<Ink, Ink[]>()
    for (const parent of new Set([...all.keys()].map((n) => n.parent))) {
      if (!parent) continue
      let run: Ink[] | null = null
      for (const child of parent.children) {
        const ink = all.get(child)
        if (ink) {
          if (!run) next.set(ink, (run = []))
          run.push(ink)
        } else if (child.tag !== 'raw' && !surfaces.has(child)) run = null
      }
    }
    const old = untracked(runs)
    const same = old.size === next.size && [...next].every(([k, list]) => old.get(k)?.length === list.length && list.every((ink, i) => old.get(k)[i] === ink))
    if (!same) runs.set(next)
  })
  return {
    bump,
    /** 一个图形：自己的层放文字和悬停的点，画的部分交给画布。 */
    mark(props: Props, own: { bleed?: () => number; draw(brush: Brush): void; skip?: Props }, ...overlays: any[]) {
      const layer = host(props, { tag: 'mark', __base: FILL, pointerEvents: 'none', skip: own.skip }, ...overlays)
      layer.own = { bump, inherits: true }
      const ink: Ink = { layer, bleed: own.bleed || (() => STROKE_ROOM), draw: own.draw }
      effect(() => {
        untracked(() => inks.update((list) => [...list, ink]))
        return () => untracked(() => inks.update((list) => list.filter((i) => i !== ink)))
      })
      const run = computed(() => runs().get(ink) || null)
      return [
        show(run, () => {
          const room = computed(() => Math.max(...(run() || [ink]).map((i) => i.bleed())))
          const node = h('canvas', {
            style: () => ({ position: 'absolute', top: -room(), right: -room(), bottom: -room(), left: -room(), pointerEvents: 'none' }),
            draw: () => (cx: any) => {
              const bleed = room()
              cx.translate(bleed, bleed)
              for (const item of run() || []) {
                if (item.layer.sheet.display === 'none') continue
                cx.save()
                const brush = new Brush(cx, item.layer)
                brush.bleed = bleed
                brush.alpha()
                item.draw(brush)
                cx.restore()
              }
            },
          })
          surfaces.add(node)
          canvases.set(ink, node)
          return node
        }),
        layer,
      ]
    },
  }
}
export type Surface = ReturnType<typeof surface>

// 图形的层：样式重算之后（类名、主题、上级的描边变了）画布要重画。
for (const tag of ['mark', 'plot']) {
  const view = elementOf({ tag: 'view' } as Node)
  defineElement(tag, { ...view, describe(node, out, sheet) { view.describe(node, out, sheet); if (node.mounted) node.own?.bump?.() } })
}

export const tokenColor = (text: string) => {
  const color = parseColor(text, (name) => tokenText(name, env.dark))
  return color ? formatColor(color) : text
}
