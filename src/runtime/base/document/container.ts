// 容器：`:::name[label]{attrs}` … `:::`（remark-directive 的写法）。解析前先从源码里切出来。

import { fenceCloses, fenceOpens, linesOf, type Fence, type Line } from './lines.ts'
import { DEPTH, type Reading } from './model.ts'

export interface Container { name: string; attributes: Record<string, string>; children: Segment[] }
/** 一段 Markdown，或一个容器。 */
export type Segment = { from: number; to: number } | Container
export const isContainer = (s: Segment): s is Container => 'children' in s

/** @param depth 这段源码自己在第几层 */
export const splitContainers = (source: string, reading: Reading, depth = 0): Segment[] => {
  const lines = linesOf(source)
  return segments(source, lines, 0, lines.length, reading, depth)
}
/** 太深的容器当 Markdown：它们是递归读的。 */
function segments(source: string, lines: Line[], from: number, to: number, reading: Reading, depth: number): Segment[] {
  const out: Segment[] = []
  if (from >= to) return out
  let start = lines[from].start
  let fence: Fence | null = null
  const push = (end: number) => void (source.slice(start, end).trim() && out.push({ from: start, to: end }))
  for (let i = from; i < to; i++) {
    const text = source.slice(lines[i].start, lines[i].end)
    if (fence) {
      if (fenceCloses(text, fence)) fence = null
      continue
    }
    if ((fence = fenceOpens(text))) continue
    const open = depth < DEPTH ? directive(text) : null
    const ext = open && reading.by('container', open.name)
    if (!ext) continue
    push(lines[i].start)
    const close = closing(source, lines, i + 1, to, open.colons)
    const attributes = attributesOf(open.attributes)
    if (open.label !== undefined) attributes.label = open.label
    out.push({ name: ext.name, attributes, children: segments(source, lines, i + 1, close, reading, depth + 1) })
    i = close
    start = lines[close + 1]?.start ?? source.length
  }
  push(Math.max(lines[to - 1].next, start))
  return out
}
/** 用 `colons` 个冒号开的容器在哪一行关：里面的容器先用自己的关。 */
function closing(source: string, lines: Line[], from: number, to: number, colons: number): number {
  const nested: number[] = []
  let fence: Fence | null = null
  for (let i = from; i < to; i++) {
    const text = source.slice(lines[i].start, lines[i].end)
    if (fence) {
      if (fenceCloses(text, fence)) fence = null
      continue
    }
    if ((fence = fenceOpens(text))) continue
    const inner = directive(text)
    if (inner) {
      nested.push(inner.colons)
      continue
    }
    const n = /^ {0,3}(:{3,})\s*$/.exec(text)?.[1].length
    if (!n) continue
    if (nested.length && n >= nested[nested.length - 1]) nested.pop()
    else if (n >= colons) return i
  }
  return to
}
function directive(line: string): { colons: number; name: string; label?: string; attributes: string } | null {
  const m = /^ {0,3}(:{3,})\s*([a-zA-Z][\w-]*)(?:\[([^\]]*)\])?\s*(?:\{([^}]*)\})?\s*$/.exec(line)
  return m && { colons: m[1].length, name: m[2], label: m[3], attributes: m[4] || '' }
}
/** `{key=value key2="v 2" .class #id flag}`。 */
function attributesOf(source: string): Record<string, string> {
  const out: Record<string, string> = {}
  const classes: string[] = []
  for (const [, key, a, b, c] of source.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"?|'([^']*)'?|(\S*)))?/g)) {
    if (key[0] === '.') key.length > 1 && classes.push(key.slice(1))
    else if (key[0] === '#') key.length > 1 && (out.id = key.slice(1))
    else out[key] = a ?? b ?? c ?? ''
  }
  if (classes.length) out.class = classes.join(' ')
  return out
}
