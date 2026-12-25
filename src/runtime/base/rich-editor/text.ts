// 纯文本和文档互转。

import { Fragment, Slice, type Mark, type Node, type ResolvedPos, type Schema } from 'prosemirror-model'
import { renderText } from './schema.ts'
import { roleOf } from './starter.ts'

const block = (schema: Schema, name: string, text: string, marks: readonly Mark[] = []) => {
  if (!schema.nodes[name]) throw new Error(`Unknown node or mark type ${name}`)
  return schema.nodes[name].createChecked(null, text ? schema.text(text, marks) : null)
}
export const docFromText = (schema: Schema, text: string): Node => schema.topNodeType.createChecked(null, text.replace(/\r\n/g, '\n').split('\n').map((line) => block(schema, 'paragraph', line)))

/** 一块一行；表格一行的格子用制表符隔开。 */
export function fragmentToText(fragment: Fragment): string {
  const lines: string[] = []
  collect(fragment, lines, { text: null })
  return lines.join('\n')
}
function collect(fragment: Fragment, lines: string[], line: { text: string | null }) {
  const flush = () => {
    if (line.text !== null) lines.push(line.text)
    line.text = null
  }
  fragment.forEach((node) => {
    const own = renderText(node)
    if (own !== null) {
      if (node.isInline) line.text = (line.text || '') + own
      else {
        flush()
        lines.push(own)
      }
    } else if (node.isText) line.text = (line.text || '') + node.text
    else if (node.isInline) line.text = (line.text || '') + (node.type.name.includes('break') ? '\n' : '')
    else if (roleOf(node) === 'row') {
      flush()
      const cells: string[] = []
      node.forEach((c) => {
        const inner: string[] = []
        collect(c.content, inner, { text: null })
        cells.push(inner.join(' '))
      })
      lines.push(cells.join('\t'))
    } else if (node.isTextblock) {
      flush()
      const inner = { text: '' }
      collect(node.content, lines, inner)
      lines.push(inner.text || '')
    } else {
      flush()
      collect(node.content, lines, line)
    }
  })
}

/** 粘贴、插入的文字：一行一段。 */
export function sliceFromText(schema: Schema, text: string, context: ResolvedPos, marks: readonly Mark[] = context.marks()): Slice {
  text = text.replace(/\r\n/g, '\n')
  const { parent } = context
  if (parent.type.spec.code || !text.includes('\n')) return text ? new Slice(Fragment.from(schema.text(text, parent.type.spec.code ? [] : marks)), 0, 0) : Slice.empty
  try {
    return new Slice(Fragment.from(text.split('\n').map((line) => block(schema, parent.isTextblock ? parent.type.name : 'paragraph', line, marks))), 1, 1)
  } catch {
    return Slice.empty
  }
}
