// 应用自己画的节点：组件只在节点出现时调用一次，属性跟着文档变。

import type { Node } from 'prosemirror-model'
import { warnOnce } from '../../core/tree.ts'
import { untracked, type Accessor } from '../parts.ts'
import { coreOf, type NodeView, type RichEditorSession } from './session.ts'

interface Live { session: RichEditorSession; node: Accessor<Node>; selected: Accessor<boolean>; pos: () => number | null; extension: NodeView['extension'] }
const lives = new WeakMap<object, Live>()
export class RichNodeViewProps {
  constructor(live?: Live) {
    if (!live?.session) throw new TypeError('RichNodeViewProps is made by the editor')
    lives.set(this, live)
  }
  get node() {
    const node = lives.get(this)!.node()
    return { type: node.type.name, attrs: node.attrs, textContent: node.textContent }
  }
  get selected() { return lives.get(this)!.selected() }
  get editor() { return lives.get(this)!.session }
  get extension() { return lives.get(this)!.extension }
  getPos() { return untracked(lives.get(this)!.pos) }
  updateAttributes(attrs: Record<string, unknown>) {
    if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) throw new TypeError('updateAttributes takes an object of attributes')
    const core = coreOf(this.editor)
    const pos = this.getPos()
    if (pos === null) return
    const node = core.state.doc.nodeAt(pos)
    if (!node) throw new Error('updateAttributes: the node is gone')
    const { tr } = core.state
    for (const key of Object.keys(attrs)) {
      if (!(key in (node.type.spec.attrs || {}))) throw new TypeError(`updateAttributes: \`${node.type.name}\` has no attribute \`${key}\``)
      tr.setNodeAttribute(pos, key, attrs[key])
    }
    core.dispatch(tr)
  }
  deleteNode() {
    const core = coreOf(this.editor)
    const pos = this.getPos()
    const node = pos === null ? null : core.state.doc.nodeAt(pos)
    if (node) core.dispatch(core.state.tr.delete(pos!, pos! + node.nodeSize))
    else warnOnce('RichNodeView.deleteNode', '节点已经不在文档里了，deleteNode 没有作用')
  }
  dispose() {}
}

interface Placed { session: RichEditorSession; pos: () => number | null }
const places = new WeakMap<object, Placed>()
/** `kind: "view"` 的装饰交给组件的。 */
export class RichDecorationViewProps {
  constructor(placed?: Placed) {
    if (!placed?.session) throw new TypeError('RichDecorationViewProps is made by the editor')
    places.set(this, placed)
  }
  get editor() { return places.get(this)!.session }
  /** 现在在文档的哪里；去掉了是 null。 */
  getPos() { return untracked(places.get(this)!.pos) }
  dispose() {}
}
