// 加在文档上的装饰。打包时 `prosemirror-view` 指到这里：ProseMirror 的表格包只用到这两个类。

import type { Node } from 'prosemirror-model'
import type { Mapping } from 'prosemirror-transform'

let views = 0
export type DecorAttrs = Record<string, any>
export class Decoration {
  from: number
  to: number
  /** `widget` 是 0.11.0 的写法：只有类名的一小块；`view` 画应用的组件。 */
  kind: 'inline' | 'widget' | 'view' | 'node'
  attrs: DecorAttrs
  spec: Record<string, any>
  side: number
  /** 组件和它的编号：文档改了、换了位置，编号一样就还是那一个。 */
  view?: (props: any) => any
  id = ''
  constructor(kind: Decoration['kind'], from: number, to: number, attrs: DecorAttrs, spec: Record<string, any> = {}, side = 0) {
    this.kind = kind
    this.from = from
    this.to = to
    this.attrs = attrs
    this.spec = spec
    this.side = side
  }
  static inline = (from: number, to: number, attrs: DecorAttrs, spec: any = {}) => new Decoration('inline', from, to, attrs, spec)
  static node = (from: number, to: number, attrs: DecorAttrs, spec: any = {}) => new Decoration('node', from, to, attrs, spec)
  /** 占一个位置的小块；`make` 是它的类名。 */
  static widget = (pos: number, make: any, spec: any = {}) => new Decoration('widget', pos, pos, { class: typeof make === 'string' ? make : '' }, spec, spec.side ?? 0)
  static view(pos: number, view: (props: any) => any, spec: any = {}, plugin = '') {
    const made = new Decoration('view', pos, pos, {}, spec, spec.side ?? 0)
    made.view = view
    made.id = spec.key ? `k${plugin}:${spec.key}` : `v${++views}`
    return made
  }
  /** 文档改了以后在哪里；没有了是 null。 */
  map(mapping: Mapping, doc: Node): Decoration | null {
    if (this.kind === 'widget' || this.kind === 'view') {
      const at = mapping.mapResult(this.from, this.side < 0 ? -1 : 1)
      return at.deleted ? null : this.at(at.pos, at.pos)
    }
    if (this.kind === 'node') {
      const from = mapping.mapResult(this.from, 1)
      const to = mapping.mapResult(this.to, -1)
      return from.deleted || to.deleted || doc.nodeAt(from.pos)?.nodeSize !== to.pos - from.pos ? null : this.at(from.pos, to.pos)
    }
    const from = mapping.map(this.from, this.spec.inclusiveStart ? -1 : 1)
    const to = mapping.map(this.to, this.spec.inclusiveEnd ? 1 : -1)
    return from < to ? this.at(from, to) : null
  }
  private at(from: number, to: number) {
    return from === this.from && to === this.to ? this : Object.assign(new Decoration(this.kind, from, to, this.attrs, this.spec, this.side), { view: this.view, id: this.id })
  }
}

export class DecorationSet {
  static empty = new DecorationSet([])
  readonly list: readonly Decoration[]
  constructor(list: readonly Decoration[]) {
    this.list = list
  }
  static create = (_: Node | null, list: readonly Decoration[]) => (list.length ? new DecorationSet([...list].sort((a, b) => a.from - b.from || a.to - b.to)) : DecorationSet.empty)
  map(mapping: Mapping, doc: Node) {
    return DecorationSet.create(doc, this.list.map((d) => d.map(mapping, doc)).filter((d): d is Decoration => !!d))
  }
  find = (from = 0, to = Infinity) => this.list.filter((d) => d.from <= to && d.to >= from)
}
