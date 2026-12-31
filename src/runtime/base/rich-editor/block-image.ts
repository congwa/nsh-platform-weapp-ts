// 图片是单独的一块。以前存下来的文档里图片在文字中间，读的时候把那段文字从图片处拆开。

import { DOMParser, Fragment, type ContentMatch, type Node, type NodeType, type Schema } from 'prosemirror-model'
import { Dom } from './dom.ts'

const isImageType = (type: NodeType) => !type.isInline && type.spec.render === 'image'
const isImage = (node: Node) => isImageType(node.type)
const bare = (image: Node) => image.mark([])

/** 一段内容从图片处拆成几份；图片两边的空白和换行去掉。 */
export function runs(content: readonly Node[]): Node[][] {
  if (content.every((n) => n.isInline)) return [[...content]]
  const out: Node[][] = []
  for (const node of content) {
    const last = out[out.length - 1]
    if (node.isInline && last?.[0].isInline) last.push(node)
    else out.push([node])
  }
  return out.map((run) => (run[0].isInline ? trimmed(run) : run)).filter((run) => run.length)
}
function trimmed(run: Node[]): Node[] {
  const list = [...run]
  /** 两头的这一个：undefined 是不动，null 是去掉。 */
  const rest = (node: Node, trim: (text: string) => string) => {
    if (!node.isText) return node.type.name === 'hardBreak' ? null : undefined
    const text = trim(node.text)
    return text === node.text ? undefined : text ? node.type.schema.text(text, node.marks) : null
  }
  for (const [at, trim] of [[0, (t: string) => t.trimStart()], [-1, (t: string) => t.trimEnd()]] as const) {
    while (list.length) {
      const i = at ? list.length - 1 : 0
      const kept = rest(list[i], trim)
      if (kept === undefined) break
      list.splice(i, 1, ...(kept ? [kept] : []))
      if (kept) break
    }
  }
  return list
}

/** 没有要拆的返回原来那个。 */
export function splitFragment(content: Fragment): Fragment {
  const out: Node[] = []
  let changed = false
  content.forEach((child) => {
    if (child.isTextblock) {
      if (!child.content.content.some(isImage)) return void out.push(child)
      changed = true
      for (const run of runs(child.content.content)) out.push(...(run[0].isInline ? [child.copy(Fragment.from(run))] : run.map(bare)))
      return
    }
    const inner = splitInside(child)
    changed ||= inner !== child
    out.push(inner)
  })
  return changed ? Fragment.from(out) : content
}
export function splitInside(node: Node): Node {
  const content = splitFragment(node.content)
  if (content === node.content) return node
  const fill = (c: Fragment | null) => c && node.type.createAndFill(node.attrs, c, node.marks)
  return fill(content) || fill(movedOn(node, content)) || node.copy(content)
}
/** 拆出来的图片这里放不下（折叠块的标题只有一个）：挪到后面第一个放得下的地方。 */
function movedOn(node: Node, split: Fragment): Fragment | null {
  const other = (n: Node) => !n.isTextblock && !isImage(n)
  const others = split.content.filter(other)
  const out: Node[] = []
  let images: Node[] = []
  let at: ContentMatch | null = node.type.contentMatch
  for (const own of node.content.content) {
    let child = other(own) ? others.shift() : own
    if (!child) return null
    if (images.length) {
      if (at.matchType(images[0].type)) {
        for (const image of images) {
          at = at.matchType(image.type)
          if (!at) return null
          out.push(image)
        }
        images = []
      } else if (child.type.contentMatch.matchType(images[0].type)) {
        child = child.copy(Fragment.from([...images, ...child.content.content]))
        images = []
      }
    }
    const pieces = child.isTextblock ? splitFragment(Fragment.from(child)) : Fragment.from(child)
    const next: ContentMatch | null = at.matchFragment(pieces)
    if (next) {
      out.push(...pieces.content)
      at = next
      continue
    }
    images.push(...child.content.content.filter(isImage).map(bare))
    at = at.matchType(child.type)
    if (!at) return null
    out.push(child.copy(Fragment.from(child.content.content.filter((n) => !isImage(n)))))
  }
  for (const image of images) {
    at = at.matchType(image.type)
    if (!at) return null
    out.push(image)
  }
  return Fragment.from(out)
}

// HTML ----------------------------------------------------------------------

/** `ProseMirror` 遇到放不进段落的图片会留下空段落：先在 HTML 里把段落拆开。拆开后，图片后面的文字是普通段落。 */
export function splitHtml(schema: Schema, body: Dom): Dom {
  const rules = DOMParser.fromSchema(schema).rules as any[]
  const tags = (fits: (type: NodeType) => boolean) => rules.filter((r) => r.tag && r.node && fits(schema.nodes[r.node])).map((r) => r.tag as string)
  const images = tags(isImageType)
  if (!images.length) return body
  const texts = tags((type) => type.isTextblock && !type.spec.code)
  const is = (dom: Dom, list: string[]) => dom.nodeType === 1 && list.some((tag) => dom.matches(tag))
  const blank = (dom: Dom): boolean => (dom.nodeType === 3 ? !dom.nodeValue.trim() : dom.tag === 'br' || (!!dom.childNodes.length && dom.childNodes.every(blank)))
  const holds = (dom: Dom): boolean => is(dom, images) || dom.childNodes.some(holds)
  const set = (dom: Dom, list: Dom[]) => {
    dom.childNodes = list
    for (const child of list) child.parentNode = dom
    return dom
  }
  /** 图片两边的换行去掉。 */
  const beside = (list: Dom[]) => list.filter((dom, i) => {
    if (dom.nodeType !== 1 || dom.tag !== 'br') return true
    for (const by of [-1, 1]) {
      let j = i + by
      while (list[j] && blank(list[j])) j += by
      if (list[j] && is(list[j], images)) return false
    }
    return true
  })
  /** 里面的图片提到最外层，两边的内容各自留着原来的标签。 */
  const pieces = (list: Dom[]): Dom[] => list.flatMap((dom) => {
    if (is(dom, images) || !holds(dom)) return [dom]
    const out: Dom[] = []
    let run: Dom[] = []
    const shut = () => {
      if (run.length) out.push(set(new Dom(dom.tag, dom.attributes), run))
      run = []
    }
    for (const child of pieces(dom.childNodes)) {
      if (!is(child, images)) run.push(child)
      else {
        shut()
        out.push(child)
      }
    }
    shut()
    return out
  })
  const [picture] = Object.values(schema.nodes).filter(isImageType)
  /** 列表项要以段落开头：图片前面补一个空的。 */
  const needsText = (dom: Dom) => {
    const type = schema.nodes[rules.find((r) => r.tag && r.node && dom.matches(r.tag))?.node]
    const first = type?.contentMatch.defaultType
    return first?.name === 'paragraph' && !type.isTextblock && !type.contentMatch.matchType(picture)
  }
  const walk = (dom: Dom): Dom => {
    const list = split(dom.childNodes)
    const first = list.find((child) => !blank(child))
    return set(dom, first && is(first, images) && needsText(dom) ? [new Dom('p'), ...list] : list)
  }
  const split = (list: Dom[]) => beside(list).flatMap((child) => {
    if (child.nodeType !== 1 || !holds(child) || is(child, images)) return [child]
    if (!is(child, texts)) return [walk(child)]
    const out: Dom[] = []
    let run: Dom[] = []
    const shut = () => {
      while (run.length && blank(run[0])) run.shift()
      while (run.length && blank(run[run.length - 1])) run.pop()
      if (run.length) out.push(set(out.length ? new Dom('p') : new Dom(child.tag, child.attributes), run))
      run = []
    }
    for (const part of pieces(child.childNodes)) {
      if (!is(part, images)) run.push(part)
      else {
        shut()
        out.push(part)
      }
    }
    shut()
    return out
  })
  return walk(body)
}
