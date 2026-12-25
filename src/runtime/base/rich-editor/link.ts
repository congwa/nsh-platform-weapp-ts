// 链接：认出文字里的网址，输入和粘贴时自动加上，点了打开。

import { Fragment, Slice, type MarkType, type Node } from 'prosemirror-model'
import { Plugin, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { openUrl } from '../../services/device.ts'
import { markType, register, setMark, toggleMark, unsetMark, type Args } from './commands.ts'

export interface LinkOptions { mark: string; autolink: boolean; linkOnPaste: boolean; openOnClick: boolean; enableClickSelection: boolean; hint: boolean; protocols: string[]; defaultProtocol: string }
const DEFAULTS: LinkOptions = { mark: 'link', autolink: true, linkOnPaste: true, openOnClick: true, enableClickSelection: false, hint: true, protocols: [], defaultProtocol: 'http' }
const PROTOCOLS = ['http', 'https', 'ftp', 'ftps', 'mailto', 'tel', 'callto', 'sms', 'cid', 'xmpp']
const BLANK = '\u0000-\u0020\u00a0\u1680\u180e\u2000-\u2029\u205f\u3000'
const BLANKS = new RegExp(`[${BLANK}]`, 'g')
const ENDS_BLANK = new RegExp(`[${BLANK}]$`)

export function allowedUri(uri: string, protocols: string[] = []): boolean {
  const s = uri.replace(BLANKS, '')
  if (!s || !/^[a-z]/i.test(s)) return true
  const scheme = /^([^:/?#]*):/.exec(s)?.[1].toLowerCase()
  if (scheme !== undefined && [...PROTOCOLS, ...protocols].some((p) => p.toLowerCase() === scheme)) return true
  // 冒号前面像协议的，只认上面那些；带数字的是主机名和端口。
  const head = /^[a-z][a-z0-9+.-]*/i.exec(s)![0]
  return s[head.length] !== ':' || /\d/.test(head)
}
export function shouldLink(url: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url) || (/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.includes('@'))) return true
  const host = url.slice(url.lastIndexOf('@') + 1).split(/[/?#:]/)[0]
  return !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.includes('.')
}

const TLDS = new Set('com net org edu gov mil int info biz name pro aero coop museum mobi asia tel travel jobs cat app dev page blog cloud online site store shop tech xyz top club art design news live life world today space website email link network digital media studio agency company systems solutions software codes tools wiki social chat team zone work run fun games game video music photo photos pics events community foundation group global center academy school education health finance money bank capital fund market markets trade exchange ventures partners consulting services support help guide review reviews blue red green black pink gold new one plus win lol wtf ninja rocks cool cafe bar pub restaurant pizza city london nyc paris berlin tokyo google apple amazon microsoft youtube xn--fiqs8s xn--fiqz9s'.split(' '))
const isTld = (tld: string) => /^[a-z]{2}$/i.test(tld) || TLDS.has(tld.toLowerCase())
const CHARS = '[^\\s<>"\'`\\u00a0\\u3000]'
const HOST = '(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+([a-z][a-z0-9-]{1,62})'
const SCHEME_URL = new RegExp(`\\b([a-z][a-z0-9+.-]*):(//)?${CHARS}+`, 'gi')
const EMAIL = new RegExp(`[a-z0-9.!#$%&*+/=?^_{|}~-]+@(${HOST})`, 'gi')
const GOES_ON = /^[\p{L}\p{N}@]/u
const DOMAIN = new RegExp(`${HOST}(?::\\d{1,5})?(?:[/?#]${CHARS}*)?`, 'gi')
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{', '>': '<' }
function trimEnd(text: string): string {
  for (; text; text = text.slice(0, -1)) {
    const last = text[text.length - 1]
    const count = (c: string) => text.split(c).length
    if (!'.,;:!?\'"*_~'.includes(last) && !(PAIRS[last] && count(last) > count(PAIRS[last]))) break
  }
  return text
}
export interface FoundLink { value: string; href: string; start: number; end: number }
export function findLinks(text: string, { defaultProtocol = 'http', protocols = [] as string[] } = {}): FoundLink[] {
  const found: FoundLink[] = []
  const add = (raw: string, start: number, href: (value: string) => string) => {
    if (start && /[\p{L}\p{N}.@\-_/:]$/u.test(text.slice(Math.max(0, start - 2), start))) return
    const value = trimEnd(raw)
    if (value && !found.some((f) => f.start < start + value.length && start < f.end)) found.push({ value, href: href(value), start, end: start + value.length })
  }
  for (const m of text.matchAll(SCHEME_URL)) {
    const scheme = m[1].toLowerCase()
    const known = ['mailto', 'tel', 'sms', 'callto', 'xmpp', ...protocols.map((p) => p.toLowerCase())].includes(scheme)
    if ((known || (m[2] && /^[a-z]+$/.test(scheme))) && trimEnd(m[0]).length > scheme.length + (m[2] ? 3 : 1)) add(m[0], m.index, (v) => v)
  }
  for (const m of text.matchAll(EMAIL)) if (isTld(m[2])) add(m[0], m.index, (v) => `mailto:${v}`)
  for (const m of text.matchAll(DOMAIN)) if (isTld(m[1]) && !GOES_ON.test(text.slice(m.index + m[0].length))) add(m[0], m.index, (v) => `${defaultProtocol}://${v}`)
  return found.sort((a, b) => a.start - b.start)
}
/** 整个词就是一个网址，外面可以有一对括号。 */
function wordLink(word: string, options: LinkOptions): FoundLink | null {
  const links = findLinks(word, options)
  if (links.length !== 1) return null
  const around = word.slice(0, links[0].start) + word.slice(links[0].end)
  return around === '' || around === '()' || around === '[]' ? links[0] : null
}

/** 位置上的链接，和它从哪里到哪里。 */
export function linkAt(doc: Node, pos: number, type: MarkType) {
  const $pos = doc.resolve(pos)
  const mark = [$pos.nodeAfter, $pos.nodeBefore].map((n) => n && type.isInSet(n.marks)).find(Boolean)
  if (!mark) return null
  const spans: [number, number, boolean][] = []
  $pos.parent.forEach((child, offset) => spans.push([$pos.start() + offset, $pos.start() + offset + child.nodeSize, mark.isInSet(child.marks)]))
  let i = spans.findIndex(([from, to, has]) => has && from <= pos && pos <= to)
  let j = i
  while (spans[i - 1]?.[2]) i--
  while (spans[j + 1]?.[2]) j++
  const [from, to] = [spans[i][0], spans[j][1]]
  return { mark, from, to }
}

export const linkOptions = (state: EditorState): LinkOptions | undefined => state.plugins.find((p) => p.spec.link)?.spec.link
const prevents = (trs: readonly Transaction[]) => trs.some((tr) => (tr.getMeta('preventAutolink') ?? false) !== false || tr.getMeta('history$'))

export function link(given: Partial<Record<keyof LinkOptions, any>> = {}): Plugin[] {
  const options = { ...DEFAULTS }
  for (const key in given) if ((given as any)[key] != null) (options as any)[key] = (given as any)[key]
  const good = (l: FoundLink) => allowedUri(l.href, options.protocols) && shouldLink(l.value)
  const plugins: Plugin[] = [new Plugin({ link: options } as any)]
  if (options.autolink) plugins.push(new Plugin({
    appendTransaction(trs, old, state) {
      const type = state.schema.marks[options.mark]
      if (!type || !trs.some((tr) => tr.docChanged) || old.doc.eq(state.doc) || prevents(trs)) return null
      const tr = state.tr
      trs.forEach((one, i) => {
        const range = changedRange(one)
        if (!range) return
        let [from, to] = range
        for (const later of trs.slice(i + 1)) {
          from = later.mapping.map(from)
          to = Math.max(from, later.mapping.map(to, -1))
        }
        const blocks: [Node, number][] = []
        state.doc.nodesBetween(from, to, (node, pos) => (node.isTextblock ? (blocks.push([node, pos]), false) : true))
        if (!blocks.length) return
        const [node, pos] = blocks[0]
        if (blocks.length === 1 && !ENDS_BLANK.test(state.doc.textBetween(from, to, ' ', ' '))) return
        const text = state.doc.textBetween(pos + 1, blocks.length > 1 ? pos + node.nodeSize - 1 : to, undefined, ' ')
        const word = text.split(BLANKS).filter(Boolean).pop()
        const l = word && wordLink(word, options)
        if (!l) return
        const at = pos + 1 + text.lastIndexOf(word) + l.start
        const code = state.schema.marks.code
        if (!good(l) || (code && state.doc.rangeHasMark(at, at + l.value.length, code)) || state.doc.rangeHasMark(at, at + l.value.length, type)) return
        tr.addMark(at, at + l.value.length, type.create({ href: l.href }))
      })
      return tr.docChanged ? tr.setMeta('origin', 'plugin:autolink') : null
    },
  }))
  if (options.openOnClick || options.enableClickSelection) plugins.push(new Plugin({
    props: {
      handleClick(view, pos) {
        const { state } = view
        const type = state.schema.marks[options.mark]
        const at = type && linkAt(state.doc, pos, type)
        if (!at) return false
        if (options.enableClickSelection) view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at.from, at.to)))
        const href = at.mark.attrs.href
        if (options.openOnClick && !view.editable && href && allowedUri(href, options.protocols)) {
          openUrl(href)
          return true
        }
        return options.enableClickSelection
      },
    },
  }))
  if (options.linkOnPaste || options.autolink) plugins.push(new Plugin({
    props: {
      handlePaste(view, _, slice) {
        const type = view.state.schema.marks[options.mark]
        if (!options.linkOnPaste || view.state.selection.empty || !type) return false
        const text = slice.content.textBetween(0, slice.content.size)
        const l = findLinks(text, options).find((l) => l.value === text)
        return !!l && good(l) && setMark(type, { href: l.href })(view.state, (tr) => view.dispatch(tr.setMeta('preventAutolink', true).setMeta('origin', 'paste')))
      },
      transformPasted(slice, view) {
        const type = view.state.schema.marks[options.mark]
        if (!options.autolink || !type || view.state.selection.$from.parent.type.spec.code) return slice
        const through = (fragment: Fragment, code: boolean): Fragment => {
          const out: Node[] = []
          fragment.forEach((node) => {
            if (!node.isText) return void out.push(node.childCount ? node.copy(through(node.content, code || !!node.type.spec.code)) : node)
            let last = 0
            if (!code && !node.marks.some((m) => m.type === type || m.type.spec.code)) for (const l of findLinks(node.text!, options)) {
              if (!good(l)) continue
              if (l.start > last) out.push(node.cut(last, l.start))
              out.push(node.cut(l.start, l.end).mark(type.create({ href: l.href }).addToSet(node.marks)))
              last = l.end
            }
            if (last < node.text!.length) out.push(last ? node.cut(last) : node)
          })
          return Fragment.from(out)
        }
        return new Slice(through(slice.content, false), slice.openStart, slice.openEnd)
      },
    },
  }))
  return plugins
}
/** 改动过的地方，在改完的文档里从哪里到哪里。 */
export function changedRange(tr: Transaction): [number, number] | null {
  let [from, to] = [Infinity, -Infinity]
  tr.mapping.maps.forEach((map, i) => map.forEach((_f, _t, start, end) => {
    const rest = tr.mapping.slice(i + 1)
    from = Math.min(from, rest.map(start, -1))
    to = Math.max(to, rest.map(end))
  }))
  return from <= to ? [from, to] : null
}

const quietly = (command: Command): Command => (state, dispatch) => command(state, dispatch && ((tr) => dispatch(tr.setMeta('preventAutolink', true))))
const linkOf = (a: Args) => {
  const type = markType(a.schema, a.get('name') ?? 'link')
  const { name: _, protocols, ...rest } = a.value || {}
  const attrs = Object.fromEntries(Object.entries(rest).filter(([key]) => key in (type.spec.attrs || {})))
  return { type, attrs, allows: (state: EditorState) => attrs.href == null || allowedUri(String(attrs.href), [...(linkOptions(state)?.protocols || []), ...(protocols || [])]) }
}
register({
  setLink(a) {
    a.string('href')
    const { type, attrs, allows } = linkOf(a)
    return (state, dispatch) => allows(state) && quietly(setMark(type, attrs))(state, dispatch)
  },
  toggleLink(a) {
    const { type, attrs, allows } = linkOf(a)
    return (state, dispatch) => allows(state) && quietly(toggleMark(type, attrs, true))(state, dispatch)
  },
  unsetLink: (a) => quietly(unsetMark(linkOf(a).type, true)),
})
