// 编辑器的会话：状态、命令、事件都在这里，画面只是照着它画。

import { redoDepth, undoDepth } from 'prosemirror-history'
import { Fragment, Mark, Node, Slice, type ResolvedPos, type Schema } from 'prosemirror-model'
import { EditorState, NodeSelection, Selection, type Command, type Transaction } from 'prosemirror-state'
import { Step } from 'prosemirror-transform'
import { signal } from '../../core/reactive.ts'
import { splitFragment, splitInside } from './block-image.ts'
import { attributesOf, builtin, chain, edit, first, insertHere, isActive, make, markRange, markType, parentOf, type Registry } from './commands.ts'
import { characterLimit, characters, words } from './count.ts'
import { toggleMark } from 'prosemirror-commands'
import { docFromHtml, fragmentToHtml, insertFragment, pastedSlice } from './html.ts'
import { docFromMarkdown, markdownOf } from './markdown.ts'
import { searchState } from './search.ts'
import { suggestionJson } from './suggestion.ts'
import { docFromText, fragmentToText, sliceFromText } from './text.ts'

export type Format = 'json' | 'markdown' | 'text' | 'html'
export interface Point { x: number; y: number }
export interface Box extends Point { width: number; height: number }

// 内容 ----------------------------------------------------------------------

export const nodeOf = (schema: Schema, json: any): Node => splitInside(Node.fromJSON(schema, json))
/** 应用给的内容变成一篇文档。 */
export function docOf(schema: Schema, content: any, format?: Format | null): Node {
  if (typeof content === 'string') {
    if (format === 'markdown') return docFromMarkdown(schema, content)
    if (format === 'html') return docFromHtml(schema, content)
    if (format !== 'json') return docFromText(schema, content)
    content = JSON.parse(content)
  }
  const top = schema.topNodeType
  const attrs = content?.type === top.name ? content.attrs : null
  const doc = top.createAndFill(attrs, jsonFragment(schema, content))
  if (!doc) throw new Error("the content does not fit the schema's top node")
  doc.check()
  return doc
}
function jsonFragment(schema: Schema, content: any): Fragment {
  if (Array.isArray(content)) return splitFragment(Fragment.fromJSON(schema, content))
  const node = Node.fromJSON(schema, content)
  return splitFragment(node.type === schema.topNodeType ? node.content : Fragment.from(node))
}
const fragmentOf = (schema: Schema, content: any, format?: Format | null) => {
  if (typeof content !== 'string') return jsonFragment(schema, content)
  return format === 'json' ? jsonFragment(schema, JSON.parse(content)) : format === 'html' ? insertFragment(schema, content) : docOf(schema, content, format).content
}
export function serialize(doc: Node, format: Format): string {
  if (format === 'json') return JSON.stringify(doc.toJSON())
  if (format === 'html') return fragmentToHtml(doc.content)
  return format === 'text' ? fragmentToText(doc.content) : markdownOf(doc)
}

// 写成数据的命令 ------------------------------------------------------------

export interface CommandJson { command: string; [key: string]: any }
export function resolve(c: CommandJson, schema: Schema, registry: Registry): Command {
  const kind = c.command
  const args = c.args && typeof c.args === 'object' ? c.args : null
  const need = (key: string) => {
    if (c[key] == null) throw new TypeError(`${kind} needs a \`${key}\``)
    return c[key]
  }
  switch (kind) {
    case 'toggleMark': case 'setMark': case 'unsetMark': {
      if (args) return make(registry, kind, { ...args, name: c.name, ...(c.attrs ? { attrs: c.attrs } : {}) }, schema)
      if (kind === 'setMark') return make(builtin, kind, c, schema)
      const type = markType(schema, need('name'))
      if (kind === 'toggleMark') return toggleMark(type, c.attrs || {})
      return edit((tr, { selection }) => {
        if (selection.empty) tr.removeStoredMark(type)
        else for (const { $from, $to } of selection.ranges) tr.removeMark($from.pos, $to.pos, type)
      })
    }
    case 'lift': return make(builtin, 'lift', {}, schema)
    case 'insertText': {
      const text = need('text')
      return edit((tr) => void tr.insertText(text))
    }
    case 'insertContent': return insertContentOf(schema, need('content'), c.format)
    case 'setNodeAttribute': {
      const [pos, attr] = [need('pos'), need('attr')]
      return edit((tr) => {
        const node = tr.doc.nodeAt(pos)
        if (!node || !(attr in node.type.spec.attrs!)) return false
        tr.setNodeAttribute(pos, attr, c.value ?? null)
      })
    }
    case 'setTextSelection': {
      const pos = need('pos')
      return make(builtin, kind, { position: { from: pos, to: c.head ?? pos } }, schema)
    }
    case 'setNodeSelection': {
      const pos = need('pos')
      return edit((tr) => {
        const node = pos <= tr.doc.content.size ? tr.doc.resolve(pos).nodeAfter : null
        if (!node || !NodeSelection.isSelectable(node)) return false
        tr.setSelection(NodeSelection.create(tr.doc, pos))
      })
    }
    case 'chain': return chain((c.commands || []).map((x: CommandJson) => resolve(x, schema, registry)))
    case 'first': return first(...(c.commands || []).map((x: CommandJson) => resolve(x, schema, registry)))
    case 'command': return make(registry, need('name'), c.args ?? null, schema)
  }
  const { command: _, ...rest } = c
  return make(builtin, kind, rest, schema)
}
function insertContentOf(schema: Schema, content: any, format?: Format | null): Command {
  if (typeof content === 'string' && (format ?? 'text') === 'text') return (state, dispatch) => edit((tr) => void tr.replaceSelection(sliceFromText(schema, content, state.selection.$from)))(state, dispatch)
  if (typeof content === 'string' && format === 'html') return (state, dispatch) => insertHere(insertFragment(schema, content), content)(state, dispatch)
  return (state, dispatch) => {
    let fragment: Fragment
    try {
      fragment = fragmentOf(schema, content, format)
    } catch (error) {
      console.warn(`insertContent: ${(error as Error).message}`)
      return false
    }
    return edit((tr) => void tr.replaceSelection(Slice.maxOpen(fragment, true)))(state, dispatch)
  }
}

// 事务的 JSON ---------------------------------------------------------------

const plainValue = (v: any): boolean => v === null || ['string', 'number', 'boolean'].includes(typeof v) || (typeof v === 'object' && (Array.isArray(v) ? v.every(plainValue) : Object.getPrototypeOf(v) === Object.prototype && Object.values(v).every(plainValue)))
export const originOf = (tr: Transaction): string => tr.getMeta('origin') || (tr.getMeta('history$') ? 'history' : tr.getMeta('paste') ? 'paste' : 'api')
const metaOf = (tr: Transaction) => Object.entries((tr as any).meta as Record<string, any>).filter(([key, v]) => key !== 'origin' && plainValue(v))
export function transactionJson(tr: Transaction, id?: number) {
  const meta = Object.fromEntries(metaOf(tr))
  return {
    steps: tr.steps.map((s) => s.toJSON()),
    ...(tr.selectionSet ? { selection: tr.selection.toJSON() } : {}),
    ...(tr.storedMarksSet ? { storedMarks: tr.storedMarks?.map((m) => m.toJSON()) ?? null } : {}),
    ...(Object.keys(meta).length ? { meta } : {}),
    origin: originOf(tr), docChanged: tr.docChanged, time: tr.time, ...(id === undefined ? {} : { id }),
  }
}
/** 倒过来的范围 ProseMirror 照样做，会把中间的内容写两遍。 */
function stepOf(schema: Schema, json: any): Step {
  const step: any = Step.fromJSON(schema, json)
  if (step.from > step.to) throw new RangeError('invalid step JSON: `from` is after `to`')
  if (step.gapFrom < step.from || step.gapFrom > step.gapTo || step.gapTo > step.to || step.insert > step.slice?.size) throw new RangeError('invalid step JSON: gap out of range')
  return step
}
export function transactionFrom(state: EditorState, json: any): Transaction {
  const tr = state.tr
  for (const step of json.steps || []) tr.step(stepOf(state.schema, step))
  if (json.selection) tr.setSelection(Selection.fromJSON(tr.doc, json.selection))
  if (json.storedMarks !== undefined) tr.setStoredMarks(json.storedMarks?.map((m: any) => Mark.fromJSON(state.schema, m)) ?? null)
  for (const key in json.meta || {}) tr.setMeta(key, json.meta[key])
  if (typeof json.time === 'number') tr.setTime(json.time)
  return tr.setMeta('origin', typeof json.origin === 'string' ? json.origin : 'api')
}
function stateJson(state: EditorState) {
  const out: Record<string, any> = { doc: state.doc.toJSON(), selection: state.selection.toJSON() }
  if (state.storedMarks) out.storedMarks = state.storedMarks.map((m) => m.toJSON())
  for (const plugin of state.plugins) {
    const { search, count, suggestion, state: own } = plugin.spec
    const key = search ? 'search' : count ? 'characterCount' : suggestion
    if (key && own?.toJSON) out[key] = own.toJSON.call(plugin, plugin.getState(state))
  }
  return out
}

// 核心 ----------------------------------------------------------------------

const EVENTS = ['update', 'selectionUpdate', 'transaction', 'focus', 'blur', 'delete']
/** 画面能告诉会话的：文字和节点在哪里。 */
export interface Geometry {
  coordsAtPos(pos: number, side: number): Box | null
  posAtCoords(point: Point): number | null
  selectionRect(): Box | null
  nodeRect(pos: number): Box | null
  /** 内容左上角在页面的哪里。 */
  shift(): Point | null
  focus(): void
  blur(): void
  dragBlock(pos: number, page: Point): void
  dragTo(page: Point): void
  endDrag(): void
}
export interface NodeView { render: (props: any) => any; extension: { name: string; options: any } }

export class Core {
  readonly schema: Schema
  readonly commands: Registry
  readonly nodeViews: Map<string, NodeView>
  readonly highlight: { defaultLanguage: string | null } | null
  /** 画面跟着它重画。 */
  readonly shown = signal(0)
  state: EditorState
  revision = 0
  composing = false
  focused = false
  editable = true
  geometry: Geometry[] = []
  handler: ((tr: any) => void) | null = null
  private applying = false
  private pending = new Map<number, Transaction>()
  private listeners = new Set<{ event: string; run: (payload: any) => void }>()
  /** 给 ProseMirror 的插件看的样子。 */
  readonly view: any

  constructor(state: EditorState, commands: Registry, nodeViews: Map<string, NodeView>) {
    this.state = state
    this.schema = state.schema
    this.commands = commands
    this.nodeViews = nodeViews
    this.highlight = state.plugins.find((p) => p.spec.highlight)?.spec.highlight || null
    const core = this
    this.view = {
      get state() { return core.state },
      get editable() { return core.editable },
      get composing() { return core.composing },
      get direct() { return !core.handler },
      dispatch: (tr: Transaction) => core.dispatch(tr),
      focus: () => core.geometry[core.geometry.length - 1]?.focus(),
      hasFocus: () => core.focused,
      endOfTextblock(way: string, state: EditorState = core.state) {
        const { $head } = state.selection
        return way === 'backward' || way === 'left' || way === 'up' ? !$head.parentOffset : $head.parentOffset === $head.parent.content.size
      },
    }
  }

  /** @returns 有没有放进去；交给应用自己提交的算放进去了。 */
  dispatch(tr: Transaction): boolean {
    if (!this.handler) return this.commit(tr)
    const id = ++transactions
    this.pending.set(id, tr)
    if (this.pending.size > 32) this.pending.delete(this.pending.keys().next().value!)
    this.handler(transactionJson(tr, id))
    return true
  }
  /** 应用交回来的事务；还留着原来那个时用原来那个。 */
  take(json: any): Transaction {
    const kept = this.pending.get(json?.id)
    this.pending.delete(json?.id)
    return kept || transactionFrom(this.state, json)
  }
  /** 插件的钩子正在看这次改动，这时不能再改。 */
  settled() {
    if (this.applying) throw new Error("a plugin's transaction hook cannot change its editor (appendTransaction returns the change to make)")
  }
  commit(tr: Transaction): boolean {
    this.settled()
    const old = this.state
    this.applying = true
    let made: ReturnType<EditorState['applyTransaction']>
    try {
      made = old.applyTransaction(tr)
    } finally {
      this.applying = false
    }
    const { state, transactions } = made
    if (!transactions.length) return false
    this.state = state
    this.revision += transactions.length
    this.changed()
    for (const [event, payload] of changes(old, state, transactions as Transaction[], this.revision)) this.emit(event, payload)
    if (transactions.some((t) => t.getMeta('focus') === true)) this.view.focus()
    return true
  }
  changed() {
    this.shown.update((n) => n + 1)
    this.emit('revision', { revision: this.revision })
  }
  run(command: Command): boolean {
    const made: Transaction[] = []
    const done = attempt(() => command(this.state, (tr) => void made.push(tr)))
    if (made.length && this.applying) {
      console.warn("a plugin's transaction hook cannot change its editor")
      return false
    }
    return made.map((tr) => this.dispatch(tr)).every(Boolean) && done
  }
  prop<T>(name: string, run: (f: any) => T): T | undefined {
    for (const plugin of this.state.plugins) {
      const f = (plugin.props as any)[name]
      const value = f && run(f.bind(plugin))
      if (value) return value
    }
    return undefined
  }
  on(event: string, run: (payload: any) => void) {
    if (event !== 'revision' && !EVENTS.includes(event)) throw new Error(`no editor event \`${event}\``)
    const one = { event, run }
    this.listeners.add(one)
    return () => void this.listeners.delete(one)
  }
  emit(event: string, payload: any) {
    for (const one of this.listeners) if (one.event === event) Promise.resolve().then(() => this.listeners.has(one) && one.run(payload))
  }
  setFocused(focused: boolean) {
    if (this.focused === focused) return
    this.focused = focused
    this.emit(focused ? 'focus' : 'blur', {})
  }
  setEditable(editable: boolean) {
    if (this.editable === editable) return
    this.editable = editable
    this.changed()
  }

  // 粘贴 --------------------------------------------------------------------
  /** `copied` 是在编辑器里复制的那一段，粘贴回来时原样放进去。 */
  paste(text: string, html: string, plain: boolean, copied?: Slice): boolean {
    if (this.applying) return false
    const parsed = copied || this.parse(text, html, plain)
    let slice = parsed || Slice.empty
    if (parsed) for (const plugin of this.state.plugins) slice = plugin.props.transformPasted?.call(plugin, slice, this.view, plain) ?? slice
    // 没有能放进来的内容（只有图片的剪贴板）时，也问一遍插件。
    if (this.prop('handlePaste', (f) => f(this.view, { clipboardData: { getData: (type: string) => (type === 'text/html' ? html : text) } }, slice))) return true
    if (!parsed) return false
    this.dispatch(this.state.tr.replaceSelection(slice).setMeta('paste', true).setMeta('origin', 'paste').scrollIntoView())
    return true
  }
  private parse(text: string, html: string, plain: boolean): Slice | null {
    const { $from } = this.state.selection
    if (html && !$from.parent.type.spec.code) {
      const slice = pastedSlice(this.schema, html, $from)
      if (slice.content.size) return slice
    }
    if (!text) return null
    return this.prop('clipboardTextParser', (f) => f(text, $from, plain, this.view) as Slice) || sliceFromText(this.schema, text, $from, this.state.storedMarks || $from.marks())
  }
}
let transactions = 0
/** 文档放不下的改动算没做成。 */
function attempt(run: () => boolean): boolean {
  try {
    return run()
  } catch (error) {
    if (error instanceof RangeError || (error as Error)?.name === 'TransformError' || (error as Error)?.name === 'ReplaceError') return false
    throw error
  }
}

function changes(old: EditorState, state: EditorState, applied: Transaction[], revision: number): [string, any][] {
  const out: [string, any][] = []
  for (const tr of applied) {
    out.push(['transaction', { origin: originOf(tr), docChanged: tr.docChanged, meta: Object.keys((tr as any).meta).filter((k) => k !== 'origin'), steps: tr.steps.length }])
    const { maps } = tr.mapping
    maps.forEach((map, i) => map.forEach((from, to, newFrom, newTo) => {
      if (to <= from) return
      const back = (pos: number, assoc: number) => maps.slice(0, i).reverse().reduce((p, m) => m.invert().map(p, assoc), pos)
      const rest = tr.mapping.slice(i + 1)
      out.push(['delete', { from: back(from, 1), to: back(to, -1), newFrom: rest.map(newFrom, -1), newTo: rest.map(newTo, 1) }])
    }))
  }
  if (!old.doc.eq(state.doc)) out.push(['update', { revision }])
  if (!old.selection.eq(state.selection)) {
    const { anchor, head, from, to, empty } = state.selection
    out.push(['selectionUpdate', { anchor, head, from, to, empty }])
  }
  return out
}

// 应用拿到的会话 ------------------------------------------------------------

const cores = new WeakMap<object, Core>()
export const coreOf = (session: any): Core => {
  const core = cores.get(session)
  if (!core) throw new TypeError('expected a RichEditorSession')
  return core
}
const pointOf = (v: any): Point | null => (Number.isFinite(v?.x) && Number.isFinite(v?.y) ? { x: v.x, y: v.y } : null)

export class RichEditorSession {
  constructor(core?: Core) {
    if (!(core instanceof Core)) throw new TypeError('a session is made with `createRichEditor`')
    cores.set(this, core)
  }
  get state() { return stateJson(coreOf(this).state) }
  get doc() { return coreOf(this).state.doc.toJSON() }
  get selection() { return coreOf(this).state.selection.toJSON() }
  get revision() { return coreOf(this).revision }
  get isEmpty() {
    const { doc } = coreOf(this).state
    return !doc.content.size || (doc.childCount === 1 && doc.firstChild!.isTextblock && !doc.firstChild!.content.size)
  }
  get undoDepth(): number { return undoDepth(coreOf(this).state) || 0 }
  get redoDepth(): number { return redoDepth(coreOf(this).state) || 0 }
  get composing() { return coreOf(this).composing }
  get isFocused() { return coreOf(this).focused }
  get isEditable() { return coreOf(this).editable }
  get characterLimit() { return characterLimit(coreOf(this).state) }
  setEditable(editable: boolean) { coreOf(this).setEditable(!!editable) }

  run(command: CommandJson): boolean {
    const core = coreOf(this)
    return core.run(resolve(command, core.schema, core.commands))
  }
  can(command: CommandJson): boolean {
    const core = coreOf(this)
    const wanted = resolve(command, core.schema, core.commands)
    return attempt(() => wanted(core.state))
  }
  isActive(name?: string | null, attrs?: any) { return isActive(coreOf(this).state, name, attrs) }
  getAttributes(name: string) { return attributesOf(coreOf(this).state, name) }

  getMarkRange(pos: number, name: string, attrs?: any) {
    const at = this.at('getMarkRange', pos)
    return markRange(at, markType(coreOf(this).schema, name), attrs)
  }
  findParentNode(name: string, pos?: number | null) {
    const at = pos == null ? coreOf(this).state.selection.$from : this.at('findParentNode', pos)
    const found = parentOf(at, (n) => n.type.name === name)
    return found && { pos: found.pos, start: found.start, depth: found.depth, node: found.node.toJSON() }
  }
  nodeAt(pos: number) {
    this.at('nodeAt', pos)
    return coreOf(this).state.doc.nodeAt(pos)?.toJSON() ?? null
  }
  resolve(pos: number) {
    const at = this.at('resolve', pos)
    return { pos: at.pos, depth: at.depth, parentOffset: at.parentOffset, parent: at.parent.type.name, index: at.index(), start: at.start(), end: at.end(), marks: at.marks().map((m) => m.toJSON()) }
  }
  private at(method: string, pos: number): ResolvedPos {
    const { doc } = coreOf(this).state
    if (!Number.isInteger(pos) || pos < 0 || pos > doc.content.size) throw new RangeError(`${method}: position ${pos} out of range (the document's are 0 to ${doc.content.size})`)
    return doc.resolve(pos)
  }
  private get geometry() {
    const { geometry } = coreOf(this)
    return geometry[geometry.length - 1]
  }
  private onPage(box: Box | null | undefined): Box | null {
    const shift = this.geometry?.shift()
    return box && shift ? { ...box, x: box.x + shift.x, y: box.y + shift.y } : null
  }
  coordsAtPos(pos: number, side?: number | null) {
    this.at('coordsAtPos', pos)
    return this.geometry?.coordsAtPos(pos, (side ?? 1) < 0 ? -1 : 1) ?? null
  }
  posAtCoords(coords: any) {
    const p = pointOf(coords)
    return p ? this.geometry?.posAtCoords(p) ?? null : null
  }
  pageCoordsAtPos(pos: number) {
    this.at('pageCoordsAtPos', pos)
    return this.onPage(this.geometry?.coordsAtPos(pos, 1))
  }
  nodeRect(pos: number) {
    this.at('nodeRect', pos)
    return this.geometry?.nodeRect(pos) ?? null
  }
  pageNodeRect(pos: number) {
    this.at('pageNodeRect', pos)
    return this.onPage(this.geometry?.nodeRect(pos))
  }
  posAtPageCoords(page: any) {
    const p = pointOf(page)
    const shift = this.geometry?.shift()
    return p && shift ? this.geometry.posAtCoords({ x: p.x - shift.x, y: p.y - shift.y }) : null
  }
  selectionRect() { return this.geometry?.selectionRect() ?? null }
  dragBlock(pos: number, page: any) {
    this.at('dragBlock', pos)
    const p = pointOf(page)
    if (p) this.geometry?.dragBlock(pos, p)
  }
  dragTo(page: any) {
    const p = pointOf(page)
    if (p) this.geometry?.dragTo(p)
  }
  endDrag() { this.geometry?.endDrag() }
  focus() { this.geometry?.focus() }
  blur() { this.geometry?.blur() }

  on(event: string, listener: (value: any) => void) { return coreOf(this).on(event, listener) }
  dispatch(tr: any) {
    const core = coreOf(this)
    core.dispatch(core.take(tr))
  }
  applyTransaction(tr: any) {
    const core = coreOf(this)
    core.commit(core.take(tr))
  }
  set dispatchTransaction(handler: ((tr: any) => void) | null) { coreOf(this).handler = handler || null }

  setContent(content: any, format?: Format | null) {
    const core = coreOf(this)
    const doc = docOf(core.schema, content, format)
    const tr = core.state.tr.replaceWith(0, core.state.doc.content.size, doc.content)
    // 应用给的内容原样放着，空的标题、代码块也是。
    core.dispatch(tr.setSelection(Selection.atStart(tr.doc)).setMeta('origin', 'api').setMeta('preventClearDocument', true))
  }
  insertContent(content: any, format?: Format | null): boolean {
    fragmentOf(coreOf(this).schema, content, format)
    return this.run({ command: 'insertContent', content, format })
  }
  pasteHTML(html: string) { return coreOf(this).paste('', String(html), false) }
  pasteText(text: string) { return coreOf(this).paste(String(text), '', true) }
  getJSON() { return this.doc }
  getHTML() { return serialize(coreOf(this).state.doc, 'html') }
  getMarkdown() { return serialize(coreOf(this).state.doc, 'markdown') }
  getText() { return serialize(coreOf(this).state.doc, 'text') }
  textBetween(from?: number | null, to?: number | null, separator?: string | null) {
    const { doc } = coreOf(this).state
    const end = Math.min(to ?? doc.content.size, doc.content.size)
    return doc.textBetween(Math.min(from ?? 0, end), end, separator ?? '\n')
  }
  setDecorations(key: string, decorations: any[]) {
    const core = coreOf(this)
    if (!core.state.plugins.some((p) => p.spec.hooks === key)) throw new TypeError(`setDecorations: the editor has no plugin with the key \`${key}\``)
    for (const d of decorations || []) if (d.kind === 'view' && typeof d.view !== 'function') throw new TypeError('a `view` decoration needs a `view`')
    core.dispatch(core.state.tr.setMeta(key, { decorations }).setMeta('addToHistory', false).setMeta('origin', `plugin:${key}`))
  }

  suggestion(key?: string | null) { return suggestionJson(coreOf(this).state, key) }
  characters(mode?: string | null) { return characters(coreOf(this).state, mode) }
  words() { return words(coreOf(this).state) }
  getSearchState() {
    const s = searchState(coreOf(this).state)
    return s ? { query: s.query, range: s.range } : null
  }
  getMatchHighlights() {
    return (searchState(coreOf(this).state)?.matches || []).filter((m) => m.from < m.to).map(({ from, to }) => ({ from, to }))
  }
  dispose() {}
}

