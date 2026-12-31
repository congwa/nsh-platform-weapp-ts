// 编辑器的补全：向应用要建议，在单词下面列出来；停一下时要一段接着写的文字。
// 接受了代码片段以后，在它的占位符之间跳转；有几个选项的占位符列出选项。

import { fontScale, token } from '../../core/env.ts'
import { cleanup, computed, effect, part, show, signal, untracked, type Accessor, type Node, type Props } from '../parts.ts'
import { each } from '../../core/rt.ts'
import type { Change } from './edit-log.ts'
import { fuzzy, low, mapped, type Edit, type Fuzzy, type Model, type Position } from './model.ts'
import { snippet, Walk } from './snippet.ts'

const KINDS: Record<string, string> = {
  text: 'abc', method: 'fn', function: 'fn', constructor: 'new', field: 'fld', variable: 'var', class: 'cls', interface: 'ifc', module: 'mod', property: 'prop', unit: 'unit', value: 'val', enum: 'enum', keyword: 'kw', snippet: 'snip',
  color: 'clr', file: 'file', reference: 'ref', folder: 'dir', enumMember: 'mem', constant: 'const', struct: 'st', event: 'ev', operator: 'op', typeParameter: 'T',
}
const ROWS = 10
const GAP = 6
const PAD = 8
type Range = { start: Position; end: Position }
interface Item { label: string; kind?: string; detail?: string | null; documentation?: string | null; insertText?: string | null; filterText?: string | null; sortText?: string | null; range?: Range | null; additionalTextEdits?: { range: Range; text: string }[] | null }
interface Entry { item: Item; from: number; to: number; extra: Edit[] | null }
interface Hit extends Fuzzy { entry: Entry }

interface Around {
  model: Model
  act(run: () => unknown, o?: { quiet?: boolean; follow?: boolean }): unknown
  looks(...names: (string | false | null | undefined)[]): Props
  focused: Accessor<boolean>
  readOnly(): boolean
  anchor(pos: number): Promise<any>
  cell(): number
  lineHeight(): number
  font(): Props
  changed(): void
}

export function completions(props: Props, o: Around) {
  const { model: m } = o
  /** 这次请求从哪里开始、收到了什么；`old` 是请求时的文本，`since` 是那以后的改动。 */
  let session: { id: number; start: number; entries: Entry[] | null; incomplete: boolean; typing: boolean; old: string; since: Edit[][] } | null = null
  let requests = 0
  const hits = signal<Hit[]>([])
  const chosen = signal(0)
  const anchor = signal<any>(null)
  const isOpen = () => hits().length > 0 && anchor() !== null
  /** 正在跳转的代码片段，和这一处的选项（`on` 是和文本相同的那个）。 */
  let walk: Walk | null = null
  const choosing = signal<{ options: string[]; on: number } | null>(null)
  const caret = () => m.main.h
  const close = () => {
    session = null
    if (untracked(hits).length) hits.set([])
    if (!untracked(choosing)) anchor.set(null)
  }
  const hideChoices = () => {
    if (!untracked(choosing)) return
    choosing.set(null)
    anchor.set(null)
  }
  const endSnippet = () => {
    walk = null
    hideChoices()
  }
  /** 不能接着补全了：失去焦点、变成只读、整段文本换掉了。 */
  const quit = () => {
    close()
    clearGhost()
    endSnippet()
  }
  const wordStart = () => {
    let at = caret()
    while (at > 0 && m.isWord(m.text[at - 1])) at--
    return at
  }
  function ask(trigger: 'typing' | 'character' | 'invoked', character: string | null = null) {
    if (!props.onCompletionRequest || o.readOnly()) return
    const offset = caret()
    const start = trigger === 'character' ? offset : wordStart()
    const again = session?.start === start && trigger !== 'invoked' ? session : null
    session = { id: ++requests, start, entries: again?.entries || null, incomplete: !!again?.incomplete, typing: again ? again.typing : trigger === 'typing', old: m.text, since: [] }
    clearGhost()
    if (trigger === 'invoked') hideChoices()
    props.onCompletionRequest({ id: session.id, offset, position: m.position(offset), query: m.text.slice(start, offset), queryStart: start, trigger, character })
  }
  const filter = () => {
    if (!session?.entries) return
    const query = m.text.slice(session.start, caret())
    const next = session.entries.flatMap((entry): Hit[] => {
      const hit = fuzzy(query, entry.item.filterText || entry.item.label)
      return hit ? [{ entry, ...hit }] : []
    }).sort((a, b) => +(a.first + a.gaps > 0) - +(b.first + b.gaps > 0) || a.gaps - b.gaps || a.first - b.first || a.misses - b.misses || compare(sortKey(a).toLowerCase(), sortKey(b).toLowerCase()) || compare(sortKey(a), sortKey(b)))
    if (next.length) hideChoices()
    hits.set(next)
    chosen.set(0)
    if (!next.length) anchor.set(null)
    else if (!untracked(anchor)) {
      const mine = session
      void o.anchor(session.start).then((at) => session === mine && untracked(hits).length && anchor.set(at))
    }
  }
  const present = (id: number, items: Item[], incomplete?: boolean | null) => {
    if (!session || session.id !== id) return
    if (!items?.length) return close()
    // 应用给的位置是请求时的，那以后打的字要算进去。
    const { old, since } = session
    const lines = old.split('\n')
    const at = (p: Position) => {
      const line = Math.min(lines.length - 1, p.line)
      const before = lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0)
      return before + Math.min(lines[line].length, p.column)
    }
    const now = (pos: number, after: boolean) => since.reduce((n, edits) => mapped(n, edits, after), pos)
    const spot = (r: Range) => {
      const [a, b] = [at(r.start), at(r.end)]
      return [now(Math.min(a, b), false), now(Math.max(a, b), true)]
    }
    session.incomplete = !!incomplete
    session.entries = items.map((item) => {
      const [from, to] = item.range ? spot(item.range) : [session.start, caret()]
      return { item, from, to, extra: item.additionalTextEdits?.length ? item.additionalTextEdits.map((e) => ({ from: spot(e.range)[0], to: spot(e.range)[1], text: e.text })) : null }
    })
    filter()
  }
  const accept = (hit: Hit | undefined) => {
    if (!hit || o.readOnly()) return
    const { item, from, extra } = hit.entry
    // 应用给了范围时只换那一段。
    const to = item.range ? hit.entry.to : caret()
    const parsed = item.kind === 'snippet' ? snippet(item.insertText ?? item.label) : null
    const text = parsed ? parsed.text : item.insertText ?? item.label
    close()
    endSnippet()
    if (extra?.some((e) => e.from > e.to || (e.from < to && e.to > from))) return
    const old = m.text.slice(from, caret())
    const main: Edit = { from, to, text }
    // 别的光标前面是同样的字时一起换。
    const others = parsed ? [] : m.sels.slice(0, -1).filter((s) => s.a === s.h && m.text.slice(s.h - old.length, s.h) === old).map((s) => ({ from: s.h - old.length, to: s.h, text }))
    const edits = [main, ...others, ...(extra || [])].sort((a, b) => a.from - b.from)
    const shift = edits.filter((e) => e !== main && e.to <= from).reduce((n, e) => n + e.text.length - (e.to - e.from), 0)
    const base = from + shift
    const next = parsed?.stops.length ? new Walk(parsed, base) : null
    let done = ''
    o.act(() => {
      m.apply(edits, next ? selected(next) : others.length ? undefined : [{ a: base + text.length, h: base + text.length }])
      done = m.text
    })
    // 应用在 `onChange` 里又改了文本：占位符的位置不作数了。
    if (next && m.text === done && !o.readOnly()) {
      walk = next
      openChoices()
    }
    props.onCompletionAccept?.({ item })
  }

  // 代码片段 ----
  /** 编号相同的占位符一起选中，第一个是主选区。 */
  const selected = (w: Walk) => {
    const [first, ...rest] = w.stops[w.at].map(([a, h]) => ({ a, h }))
    return [...rest, first]
  }
  function openChoices() {
    hideChoices()
    const options = walk?.choices[walk.at] || []
    if (options.length < 2 || o.readOnly() || !untracked(o.focused) || untracked(isOpen)) return
    const [stops, mine] = [walk.stops[walk.at], walk]
    // 文本不是哪个选项（自己打的字、编号相同的几处不一样）时，一个也不标出来。
    const on = options.indexOf(m.text.slice(...stops[0]))
    choosing.set({ options, on: stops.every(([a, b]) => a === b || m.text.slice(a, b) === options[on]) ? on : -1 })
    const shown = untracked(choosing)
    void o.anchor(stops[0][0]).then((at) => walk === mine && untracked(choosing) === shown && anchor.set(at))
  }
  /** 到下一处；最后一处之后结束。 */
  const nextStop = () => {
    if (!walk || o.readOnly() || walk.at + 1 >= walk.stops.length) return endSnippet()
    walk.at++
    o.act(() => m.select(selected(walk)))
    openChoices()
  }
  /** 选中一个选项：编号相同的一起换，撤销一次就回去，然后到下一处。 */
  const pick = (text: string) => {
    if (!walk || o.readOnly()) return endSnippet()
    text = text.replace(/\r\n?/g, '\n')
    const edits = walk.stops[walk.at].filter(([a, b], i, all) => all.findIndex((r) => r[0] === a && r[1] === b) === i).map(([from, to]) => ({ from, to, text }))
    hideChoices()
    o.act(() => m.apply(edits))
    if (walk) nextStop()
  }

  function complete(text: string, cut: number) {
    const mark = (props.completionTriggerCharacters || []).find((c: string) => text && c.endsWith(text) && m.text.slice(caret() - c.length, caret()) === c)
    if (mark) return ask('character', mark)
    const word = !!text && [...text].every((c) => m.isWord(c))
    // 还没答复的不再问，答复来了按那时的字筛选。
    if (session) {
      // 把这个词删光了就是不要了。
      if (session.typing && !text && caret() === session.start) close()
      else if (session.incomplete && (word || cut)) ask('typing')
      else filter()
    } else if (word && !m.isWord(m.text[caret()] || '')) ask('typing')
  }

  // 接着写的文字 ----
  const ghost = signal<string | null>(null)
  let asked = 0
  let inlines = 0
  let timer: any
  cleanup(() => clearTimeout(timer))
  function clearGhost() {
    clearTimeout(timer)
    asked = 0
    ghost.set(null)
  }
  const idle = () => {
    if (!props.onInlineCompletionRequest || o.readOnly()) return
    timer = setTimeout(() => {
      if (untracked(isOpen) || !untracked(o.focused) || m.main.a !== m.main.h) return
      asked = ++inlines
      props.onInlineCompletionRequest({ id: asked, offset: caret(), position: m.position(caret()) })
    }, props.inlineCompletionDelay ?? 300)
  }
  const takeGhost = () => {
    const text = untracked(ghost)
    clearGhost()
    endSnippet()
    if (text) o.act(() => m.insert(text))
  }

  /** 列表：建议，或者占位符的选项。 */
  const menu = () => show(() => o.focused() && anchor() !== null && (hits().length > 0 || !!choosing()), () => {
    const size = computed(() => {
      if (choosing()) return { kinds: false, width: Math.min(480, Math.max(160, o.cell() * Math.max(...choosing().options.slice(0, 1000).map((c) => [...c].length)) + PAD * 2 + 2)) }
      const list = hits().slice(0, 1000).map((h) => h.entry.item)
      const kinds = list.some((i) => i.kind)
      const [label, detail] = [Math.max(...list.map((i) => i.label.length)), Math.max(...list.map((i) => Math.min(32, (i.detail || '').length)))]
      const width = o.cell() * (label + detail) + (kinds ? o.cell() * 5 + GAP : 0) + (detail ? GAP : 0) + PAD * 2 + 2
      return { kinds, width: Math.min(480, Math.max(160, width)) }
    }, { equals: (a, b) => a.kinds === b.kinds && a.width === b.width })
    const muted = () => ({ color: token('muted-foreground') })
    const line = (on: () => boolean, press: () => void, ...children: any[]) => part(
      {
        class: () => o.looks('completionItem', on() && 'selectedCompletionItem').class(), style: () => o.looks('completionItem', on() && 'selectedCompletionItem').style(),
        __base: () => ({ height: o.lineHeight(), flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: GAP, paddingHorizontal: PAD, ...(on() ? { backgroundColor: token('accent'), color: token('accent-foreground') } : {}) }),
        focusable: false, onPress: press,
      },
      ...children,
    )
    const row = (hit: Accessor<Hit>, index: Accessor<number>): Node => {
      const item = () => hit().entry.item
      return line(
        () => index() === chosen(), () => accept(untracked(hit)),
        show(() => size().kinds, () => part({ tag: 'text', ...o.looks('completionKind'), __base: () => ({ width: o.cell() * 5, flexShrink: 0, numberOfLines: 1, ...muted() }) }, () => KINDS[item().kind] || '')),
        part({ tag: 'text', __base: { flexShrink: 0, numberOfLines: 1 } }, () => runs(item(), hit().at).map(([text, hot]) => (hot ? part({ tag: 'text', ...o.looks('completionMatch'), __base: () => ({ fontWeight: 600, color: token('primary') }) }, text) : text))),
        show(() => item().detail, () => part({ tag: 'text', ...o.looks('completionDetail'), __base: () => ({ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, textAlign: 'right', numberOfLines: 1, ...muted() }) }, () => item().detail)),
      )
    }
    const card = () => ({ backgroundColor: token('popover'), color: token('popover-foreground'), borderWidth: 1, borderColor: token('border'), borderRadius: 6, boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)' })
    return part(
      { tag: 'overlay', anchor: anchor, placement: 'bottom', align: 'start', offset: 2, margin: 4, onPressOutside: () => (untracked(choosing) ? hideChoices() : close()), __base: () => ({ ...o.font(), lineHeight: o.lineHeight() / fontScale(), flexDirection: 'column', alignItems: 'flex-start', gap: 4 }) },
      part({ ...o.looks('completionMenu'), __base: () => ({ width: size().width, maxWidth: '100%', overflow: 'hidden', ...card() }) },
        part({ tag: 'scroll', __base: () => ({ height: o.lineHeight() * Math.min(ROWS, choosing()?.options.length ?? hits().length) }) },
          each(computed(() => (choosing() ? [] : hits().slice(0, 100))), (hit: any, index: any) => row(hit, index), (h: any) => h.entry),
          each(computed(() => choosing()?.options.slice(0, 100) || []), (text: any, index: any) => line(() => index() === choosing()?.on, () => pick(untracked(text)), part({ tag: 'text', __base: { flexShrink: 0, numberOfLines: 1 } }, () => text())), 'index'))),
      show(() => hits()[chosen()]?.entry.item.documentation, () => part({ ...o.looks('completionDocumentation'), __base: () => ({ maxWidth: 320, paddingHorizontal: 8, paddingVertical: 6, ...card() }) }, part({ tag: 'text' }, () => hits()[chosen()]?.entry.item.documentation))),
    )
  })

  effect(() => {
    if (props.readOnly) untracked(quit)
  })

  return {
    ask, present, close, quit, menu, ghost, takeGhost, clearGhost,
    presentGhost(id: number, text: string) {
      if (!id || id !== asked) return
      if (text) ghost.set(text.replace(/\r\n?/g, '\n'))
      else clearGhost()
    },
    /** 文本改了：收到的那些范围跟着走。 */
    edited(edits: Edit[]) {
      clearGhost()
      if (!session) return
      session.since.push(edits)
      session.start = mapped(session.start, edits, false)
      session.entries = session.entries?.map((e) => ({ item: e.item, from: mapped(e.from, edits, false), to: mapped(e.to, edits, true), extra: e.extra?.map((x) => ({ ...x, from: mapped(x.from, edits, false), to: mapped(x.to, edits, false) })) || null })) || null
    },
    /** 代码片段的占位符跟着这些改动走；改到了外面就不再跳转。`history`：撤销或重做。 */
    follow(changes: Change[], history: boolean) {
      if (!walk || !changes.length) return
      if (!walk.apply(changes, history)) return endSnippet()
      hideChoices()
      // 撤销回到了选中某一处的时候：从那一处接着跳。
      const picked = (list: { a: number; h: number }[]) => JSON.stringify(list.map((s) => [low(s), Math.max(s.a, s.h)]).sort((x, y) => x[0] - y[0] || x[1] - y[1]))
      if (!history || m.sels.every((s) => s.a === s.h)) return
      const at = walk.stops.slice(0, walk.count).findIndex((stop) => picked(stop.map(([a, h]) => ({ a, h }))) === picked(m.sels))
      if (at >= 0) walk.at = at
    },
    /** 光标动了：离开了单词就收起来。 */
    moved(changed: boolean) {
      if (!changed) {
        clearGhost()
        hideChoices()
      }
      if (!session) return
      const at = caret()
      if (m.main.a !== m.main.h || at < session.start || (at > session.start && [...m.text.slice(session.start, at)].some((c) => !m.isWord(c)))) close()
    },
    /** 按了 Tab（外接键盘）：接受列表里的，或到代码片段的下一处；返回真表示这个字不进文本。 */
    typing(text: string, cut: number) {
      if (text !== '\t' || cut) return false
      if (untracked(isOpen)) accept(untracked(hits)[untracked(chosen)])
      else if (untracked(ghost)) takeGhost()
      else if (walk) nextStop()
      else o.act(() => m.run('indent'))
      return true
    },
    typed(text: string, cut: number) {
      if (!props.completion) return
      complete(text, cut)
      // 列表的请求会取消等着的这一次，所以排在它后面。
      idle()
    },
  }
}
const sortKey = (h: Hit) => h.entry.item.sortText || h.entry.item.label
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
/** 名字分成匹配上的和没有匹配上的几段；`at` 是第几个字。 */
function runs(item: Item, at: number[]): [string, boolean][] {
  const hot = item.filterText && item.filterText !== item.label ? at.filter((i) => [...item.label][i] === [...item.filterText][i]) : at
  const out: [string, boolean][] = []
  ;[...item.label].forEach((c, i) => {
    const on = hot.includes(i)
    const last = out[out.length - 1]
    if (last && last[1] === on) last[0] += c
    else out.push([c, on])
  })
  return out
}
