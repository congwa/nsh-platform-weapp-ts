// 文档 → 一棵块的树。每块有自己的编号，改动以后没变的块保持原来的编号，画面才能只改动了的那几处。

import type { Node } from 'prosemirror-model'
import { roleOf } from './starter.ts'

export const DOC = 0
export interface Block { id: number; parent: number; node: Node }

export class Blocks {
  readonly children = new Map<number, Block[]>()
  private at = new Map<number, number>()
  private ids = new Map<number, number>()
  private made = new Map<number, Block>()
  private last = 0

  constructor(doc: Node) { this.sync(doc) }
  sync(doc: Node) {
    const old = new Map(this.children)
    this.children.clear()
    this.at.clear()
    this.ids.clear()
    const seen = new Map<number, Block>()
    const walk = (id: number, node: Node, start: number) => {
      const before = old.get(id) || []
      const used = new Set<number>()
      const byNode = new Map<Node, number[]>()
      before.forEach((b, i) => byNode.set(b.node, [...(byNode.get(b.node) || []), i]))
      const list = inside(node, start)
      // 先认没变的，再按位置认同一种的。
      const matched = list.map(([child], i) => {
        const same = before[i]?.node === child && !used.has(i) ? i : byNode.get(child)?.find((j) => !used.has(j)) ?? -1
        if (same >= 0) used.add(same)
        return same
      })
      const shift = before.length - list.length
      this.children.set(id, list.map(([child, pos], i) => {
        let j = matched[i]
        if (j < 0) {
          j = [i, i + shift].find((k) => before[k] && !used.has(k) && before[k].node.type === child.type) ?? -1
          if (j >= 0) used.add(j)
        }
        const was = before[j]
        const block = was?.node === child ? was : { id: was?.id ?? ++this.last, parent: id, node: child }
        this.at.set(block.id, pos)
        this.ids.set(pos, block.id)
        seen.set(block.id, block)
        if (!child.isTextblock && !child.isLeaf && !child.isAtom) walk(block.id, child, pos + 1)
        return block
      }))
    }
    walk(DOC, doc, 0)
    this.made = seen
  }
  of(parent: number): Block[] { return this.children.get(parent) || [] }
  get(id: number): Block | undefined { return this.made.get(id) }
  pos(id: number): number { return this.at.get(id) ?? -1 }
  idAt(pos: number): number | undefined { return this.ids.get(pos) }
  all(): Iterable<Block> { return this.made.values() }
  /** 光标所在的那段文字。 */
  textAt(pos: number): Block | undefined {
    for (const b of this.made.values()) {
      const at = this.pos(b.id)
      if (b.node.isTextblock && pos > at && pos < at + b.node.nodeSize) return b
    }
    return undefined
  }
  /** 从外到里，包着 `id` 的每一层。 */
  chain(id: number): Block[] {
    const out: Block[] = []
    for (let b = this.get(id); b; b = this.get(b.parent)) out.unshift(b)
    return out
  }
}
/** 表格的下一层直接是格子，行只管位置。 */
function inside(node: Node, start: number): [Node, number][] {
  const out: [Node, number][] = []
  node.forEach((child, offset) => {
    if (roleOf(node) !== 'table') return void out.push([child, start + offset])
    child.forEach((cell, inner) => void out.push([cell, start + offset + 1 + inner]))
  })
  return out
}
