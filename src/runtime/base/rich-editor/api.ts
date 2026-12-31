// `nsh/base` 里和富文本有关的导出：命令、插件、扩展和结构。

import { Node, Slice, type Schema } from 'prosemirror-model'
import { EditorState, Plugin, PluginKey, Selection, type Command, type Transaction } from 'prosemirror-state'
import { keydownHandler } from 'prosemirror-keymap'
import { builtin, type Registry } from './commands.ts'
import { characterCount as countPlugin } from './count.ts'
import { Decoration, DecorationSet } from './decor.ts'
import { baseKeys, historyPlugin, keymap as keymapPlugin, type Keys } from './keys.ts'
import { assemble, configure, extensionNamed, mergeOptions, starterKeys, starterPlugins, starterRules, type Extension } from './kit.ts'
import { link as linkPlugins } from './link.ts'
import { inputRules as rulesPlugin, markRule as markInput, markdown as markdownPlugin, pasteRule, smartQuotes, textRule as textInput, textblockRule as textblockInput, typography, wrappingRule as wrappingInput, type PasteRule, type Rule } from './rules.ts'
import { makeSchema, pairs, specOf, type SchemaSpec } from './schema.ts'
import { search as searchPlugin } from './search.ts'
import { splitInside } from './block-image.ts'
import { Core, RichEditorSession, docOf, nodeOf, resolve, serialize, transactionFrom, transactionJson, type CommandJson, type Format, type NodeView } from './session.ts'
import { mentionSpec, suggestion as suggestionPlugin } from './suggestion.ts'
import './tables.ts'

type Any = Record<string, any>
const nullish = (value: any) => value === undefined || value === null

// 结构 ----------------------------------------------------------------------

const schemas = new WeakMap<object, Schema>()
export class RichSchema {
  constructor(schema?: Schema) {
    if (!schema?.topNodeType) throw new TypeError('a schema is made with `defineSchema`')
    schemas.set(this, schema)
  }
  get nodes() { return Object.keys(schemas.get(this)!.nodes) }
  get marks() { return Object.keys(schemas.get(this)!.marks) }
  get topNode() { return schemas.get(this)!.topNodeType.name }
  parse(content: any, format?: Format | null) { return docOf(schemas.get(this)!, content, format).toJSON() }
  parseMarkdown(markdown: string) { return this.parse(markdown, 'markdown') }
  serialize(doc: any, format?: Format | null) { return serialize(nodeOf(schemas.get(this)!, doc), format || 'markdown') }
  check(doc: any) {
    const node = nodeOf(schemas.get(this)!, doc)
    node.check()
    return node.toJSON()
  }
  dispose() {}
}
const schemaOf = (schema: any): Schema => schemas.get(schema) || makeSchema(schema as SchemaSpec)
export const defineSchema = (spec: SchemaSpec) => new RichSchema(makeSchema(spec))
let starter: ReturnType<typeof assemble> | undefined
const starterOnce = () => (starter ||= assemble([extensionNamed('starterKit')!]))
export const starterSchema = () => new RichSchema(starterOnce().schema)
export function withMention(schema: any, options?: Any | null) {
  const { name, char } = { name: options?.name ?? 'mention', char: options?.char ?? '@' }
  const spec = specOf(schemaOf(schema))
  const nodes = pairs(spec.nodes)
  if (nodes.some(([n]) => n === name)) throw new Error(`the schema has a node type \`${name}\` already`)
  return new RichSchema(makeSchema({ ...spec, nodes: [...nodes, [name, mentionSpec(name, char)]] }))
}

// 命令 ----------------------------------------------------------------------

const about = (name: string) => (type: string, attrs?: Any | null): CommandJson => ({ command: name, name: type, ...(nullish(attrs) ? {} : { attrs }) })
const markWith = (name: string) => (type: string, attrs?: Any | null, options?: any): CommandJson => ({ ...about(name)(type, attrs), ...(options && typeof options === 'object' ? { args: options } : {}) })
const bare = (name: string) => (): CommandJson => ({ command: name })
export const command = (name: string, args?: any): CommandJson => ({ command: 'command', name, ...(nullish(args) ? {} : { args }) })
const named = (name: string) => () => command(name)
/** 只留给了的参数。 */
const having = (args: Any) => Object.fromEntries(Object.entries(args).filter(([, v]) => !nullish(v)))
const named1 = (name: string) => (type: string, attrs?: any) => command(name, having({ name: type, attrs }))

export const toggleMark = markWith('toggleMark')
export const setMark = about('setMark')
export const unsetMark = (type: string, options?: any) => markWith('unsetMark')(type, null, options)
export const setBlockType = about('setBlockType')
export const wrapIn = about('wrapIn')
export const wrapInList = about('wrapInList')
export const liftListItem = (name: string) => about('liftListItem')(name)
export const sinkListItem = (name: string) => about('sinkListItem')(name)
export const splitListItem = about('splitListItem')
export const lift = bare('lift')
export const undo = bare('undo')
export const redo = bare('redo')
export const selectAll = bare('selectAll')
export const insertText = (text: string): CommandJson => ({ command: 'insertText', text })
export const insertContent = (content: any, format?: Format | null): CommandJson => ({ command: 'insertContent', content, ...(format ? { format } : {}) })
export const setNodeAttribute = (pos: number, attr: string, value: any): CommandJson => ({ command: 'setNodeAttribute', pos, attr, value })
export const setTextSelection = (anchor: number, head?: number | null): CommandJson => ({ command: 'setTextSelection', pos: anchor, ...(nullish(head) ? {} : { head }) })
export const setNodeSelection = (pos: number): CommandJson => ({ command: 'setNodeSelection', pos })
export const chain = (commands: CommandJson[]): CommandJson => ({ command: 'chain', commands })
export const first = (commands: CommandJson[]): CommandJson => ({ command: 'first', commands })

export const setNode = named1('setNode')
export const toggleNode = (name: string, toggleName: string, attrs?: Any | null) => command('toggleNode', having({ name, toggleName, attrs }))
export const toggleWrap = named1('toggleWrap')
export const toggleList = (listName: string, itemName: string, keepMarks?: boolean | null, attrs?: Any | null) => command('toggleList', having({ listName, itemName, keepMarks, attrs }))
export const clearNodes = named('clearNodes')
export const unsetAllMarks = named('unsetAllMarks')
export const extendMarkRange = named1('extendMarkRange')
export const updateAttributes = named1('updateAttributes')
export const resetAttributes = named1('resetAttributes')
export const deleteNode = (name: string) => command('deleteNode', { name })
export const deleteCurrentNode = named('deleteCurrentNode')
export const deleteRange = (range: any) => command('deleteRange', range)
export const insertContentAt = (position: any, content: any, options?: any) => command('insertContentAt', having({ position, content, options }))
export const cut = (range: any, targetPos: number) => command('cut', { range, targetPos })
export const setMeta = (key: string, value: any) => command('setMeta', { key, value })
export const scrollIntoView = named('scrollIntoView')
export const joinItemBackward = named('joinItemBackward')
export const joinItemForward = named('joinItemForward')
export const focus = (position?: any) => command('focus', having({ position }))

export const setSearchState = (query: any, range?: any) => command('setSearchState', having({ query, range }))
export const findNext = named('findNext')
export const findNextNoWrap = named('findNextNoWrap')
export const findPrev = named('findPrev')
export const findPrevNoWrap = named('findPrevNoWrap')
export const replaceNext = named('replaceNext')
export const replaceNextNoWrap = named('replaceNextNoWrap')
export const replaceCurrent = named('replaceCurrent')
export const replaceAll = named('replaceAll')
export const setLink = (attrs: Any) => command('setLink', attrs)
export const toggleLink = (attrs?: Any | null) => command('toggleLink', attrs)
export const unsetLink = named('unsetLink')
export const setCharacterLimit = (limit?: number | null) => command('setCharacterLimit', { limit: limit ?? null })
export const replaceSuggestion = (content: any, key?: string | null) => command('replaceSuggestion', having({ content, key }))
export const exitSuggestion = (key?: string | null) => command('exitSuggestion', having({ key }))
export const setSuggestionOpen = (open: boolean, key?: string | null) => command('setSuggestionOpen', having({ open, key }))
export const insertMention = (range: any, id: string, label?: string | null, name?: string | null) => command('insertMention', having({ range, id, label, name }))

const withOptions = (name: string) => (options?: Any | null) => command(name, nullish(options) ? {} : options)
export const insertTable = withOptions('insertTable')
export const addColumnBefore = named('addColumnBefore')
export const addColumnAfter = named('addColumnAfter')
export const deleteColumn = named('deleteColumn')
export const addRowBefore = named('addRowBefore')
export const addRowAfter = named('addRowAfter')
export const deleteRow = named('deleteRow')
export const deleteTable = named('deleteTable')
export const mergeCells = named('mergeCells')
export const splitCell = named('splitCell')
export const mergeOrSplit = named('mergeOrSplit')
export const toggleHeaderColumn = named('toggleHeaderColumn')
export const toggleHeaderRow = named('toggleHeaderRow')
export const toggleHeaderCell = named('toggleHeaderCell')
export const setCellAttribute = (name: string, value: any) => command('setCellAttribute', { name, value })
export const goToNextCell = named('goToNextCell')
export const goToPreviousCell = named('goToPreviousCell')
export const fixTables = named('fixTables')
export const setCellSelection = withOptions('setCellSelection')
export const moveTableRow = withOptions('moveTableRow')
export const moveTableColumn = withOptions('moveTableColumn')
export const setColumnWidth = withOptions('setColumnWidth')
export const setRowHeight = withOptions('setRowHeight')

// 插件 ----------------------------------------------------------------------

export const history = (options?: Any | null) => ({ plugin: 'history', ...options })
export const keymap = (bindings: Record<string, CommandJson>) => ({ plugin: 'keymap', bindings })
export const baseKeymap = () => ({ plugin: 'baseKeymap' })
export const starterKeymap = () => ({ plugin: 'starterKeymap' })
export const inputRules = (rules: any[]) => ({ plugin: 'inputRules', rules })
export const markdown = (options?: Any | null) => ({ plugin: 'markdown', ...options })
export const starterKit = () => ({ plugin: 'starterKit' })
export const link = (options?: Any | null) => ({ plugin: 'link', link: options || {} })
export const characterCount = (options?: Any | null) => ({ plugin: 'characterCount', characterCount: options || {} })
export const suggestion = (options?: Any | null) => ({ plugin: 'suggestion', suggestion: options || {} })
export const search = (options?: Any | null) => ({ plugin: 'search', search: options || {} })

const rule = (kind: string) => (match: string, name: string, attrs?: Any | null) => ({ rule: kind, match, name, ...(nullish(attrs) ? {} : { attrs }) })
export const textRule = (match: string, replacement: string) => ({ rule: 'text', match, replacement })
export const markRule = rule('mark')
export const wrappingRule = rule('wrapping')
export const textblockRule = rule('textblock')
export const typographyRules = () => [{ rule: 'smartQuotes' }, { rule: 'ellipsis' }, { rule: 'emDash' }]
export const markdownRules = () => [{ rule: 'starter' }]

const typeIn = (schema: Schema, kind: 'node' | 'mark', name: any) => {
  if (nullish(name)) throw new TypeError(kind === 'mark' ? 'a mark rule needs a `name`' : 'the rule needs a type `name`')
  const type = kind === 'mark' ? schema.marks[name] : schema.nodes[name]
  if (!type) throw new TypeError(`the schema has no ${kind} type \`${name}\``)
  return type as any
}
const inputRulesOf = (rules: any[], schema: Schema): Rule[] => rules.flatMap((r): Rule[] => {
  const attrs = r.attrs ? () => r.attrs : null
  const source = () => {
    if (nullish(r.match)) throw new TypeError(`a ${r.rule} rule needs a \`match\``)
    return r.match as string
  }
  const made: Rule[] = (() => {
    switch (r.rule) {
      case 'text': return [textInput(source(), r.replacement ?? '')]
      case 'mark': return [markInput(source(), typeIn(schema, 'mark', r.name), attrs)]
      case 'wrapping': return [wrappingInput(source(), typeIn(schema, 'node', r.name), attrs)]
      case 'textblock': return [textblockInput(source(), typeIn(schema, 'node', r.name), attrs)]
      case 'smartQuotes': return smartQuotes()
      case 'ellipsis': case 'emDash': return typography({}, [r.rule])
      case 'starter': return starterRules(schema)
    }
    throw new TypeError(`no input rule \`${r.rule}\``)
  })()
  return nullish(r.undoable) ? made : made.map((one) => ({ ...one, undoable: r.undoable }))
})
const pasteRulesOf = (rules: any[], schema: Schema): PasteRule[] => rules.map((r) => {
  if (nullish(r.match)) throw new TypeError('a paste rule needs a `match`')
  const source = String(r.match).replace(/\$$/, '')
  if (r.rule === 'text') return pasteRule(source, { text: r.replacement ?? '' })
  if (r.rule !== 'mark') throw new TypeError(`a paste rule is a text or mark rule, not ${r.rule}`)
  return pasteRule(source, { type: typeIn(schema, 'mark', r.name), attrs: r.attrs || null })
})
const keysOf = (bindings: Any | null | undefined, schema: Schema, commands: Registry): Keys => Object.fromEntries(Object.entries(bindings || {}).map(([key, c]) => [key, resolve(c, schema, commands)]))

const pluginsOf = (list: any[], schema: Schema, commands: Registry = builtin): Plugin[] => list.flatMap((spec): Plugin[] => {
  if (spec instanceof RichEditorPlugin) return [pluginOf(spec)]
  switch (spec.plugin) {
    case 'history': return [historyPlugin(spec)]
    case 'keymap': return [keymapPlugin(keysOf(spec.bindings, schema, commands))]
    case 'baseKeymap': return [keymapPlugin(baseKeys)]
    case 'starterKeymap': return [keymapPlugin(starterKeys(schema))]
    case 'inputRules': return [rulesPlugin(inputRulesOf(spec.rules || [], schema))]
    case 'markdown': return [markdownPlugin(spec)]
    case 'starterKit': return starterPlugins(schema)
    case 'link': return linkPlugins(spec.link || {})
    case 'characterCount': return [countPlugin(spec.characterCount || {})]
    case 'suggestion': return [suggestionPlugin(spec.suggestion || {})]
    case 'search': return [searchPlugin(spec.search || {})]
  }
  throw new TypeError(`no editor plugin \`${spec?.plugin}\``)
})

/** 应用自己写的插件：能看、能拦、能补事务，能改粘贴的内容，能接住按键，能放装饰。 */
interface Hooks { filter?: (tr: any) => boolean; append?: (trs: any[], state: any) => any; transform?: (slice: any) => any; paste?: (slice: any, clipboard: any) => boolean; keys: string[]; onKey?: (key: string) => any }
const hooks = new WeakMap<object, Hooks>()
export class RichEditorPlugin {
  readonly key: string
  capturing = false
  constructor(key: string) {
    this.key = key
    hooks.set(this, { keys: [] })
  }
  private with(change: Partial<Hooks>) {
    Object.assign(hooks.get(this)!, change)
    return this
  }
  filterTransaction(filter: Hooks['filter']) { return this.with({ filter }) }
  appendTransaction(append: Hooks['append']) { return this.with({ append }) }
  transformPasted(transform: Hooks['transform']) { return this.with({ transform }) }
  handlePaste(paste: Hooks['paste']) { return this.with({ paste }) }
  captureKeys(keys: string[], onKey: Hooks['onKey']) { return this.with({ keys, onKey }) }
  dispose() {}
}
const decorationOf = (d: any, plugin: string) => {
  const to = d.to ?? d.from
  if (d.kind === 'widget') return Decoration.widget(d.from, d.widget || '', { ...d.spec, side: d.side ?? 0 })
  if (d.kind === 'node') return Decoration.node(d.from, to, d.attrs || {}, d.spec || {})
  if (d.kind === 'view') return Decoration.view(d.from, d.view, { ...d.spec, side: d.side ?? 0 }, plugin)
  return Decoration.inline(d.from, to, d.attrs || {}, { ...d.spec, inclusiveStart: d.inclusiveStart, inclusiveEnd: d.inclusiveEnd })
}
function pluginOf(own: RichEditorPlugin): Plugin {
  const h = hooks.get(own)!
  const { key } = own
  const attempt = <T>(what: string, run: () => T, otherwise: T): T => {
    try {
      return run()
    } catch (error) {
      console.warn(`${key}: ${what}: ${(error as Error)?.message ?? error}`)
      return otherwise
    }
  }
  const plugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
    key: new PluginKey(key), hooks: key,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set, _, state) {
        const list = tr.getMeta(key)?.decorations
        return Array.isArray(list) ? DecorationSet.create(state.doc, list.map((d) => decorationOf(d, key))) : tr.docChanged ? set.map(tr.mapping, state.doc) : set
      },
    },
    filterTransaction: (tr) => !h.filter || attempt('filterTransaction', () => !!h.filter!(transactionJson(tr)), true),
    appendTransaction: (trs, _, state) => (h.append ? attempt<Transaction | null>('appendTransaction', () => {
      const made = h.append!(trs.map((tr) => transactionJson(tr)), { doc: state.doc.toJSON(), selection: state.selection.toJSON() })
      return made ? transactionFrom(state, made).setMeta('origin', `plugin:${key}`) : null
    }, null) : null),
    props: {
      decorations: (state: EditorState) => plugin.getState(state) as any,
      transformPasted: (slice: Slice, view: any) => (h.transform ? attempt('transformPasted', () => Slice.fromJSON(view.state.schema, h.transform!(slice.toJSON() || {})), slice) : slice),
      handlePaste: (_: any, event: any, slice: Slice) => !!h.paste && attempt('handlePaste', () => !!h.paste!(slice.toJSON() || {}, { text: event.clipboardData.getData('text/plain'), html: event.clipboardData.getData('text/html') }), false),
      handleKeyDown: (view: any, event: any) => own.capturing && keydownHandler(Object.fromEntries(h.keys.map((k): [string, Command] => [k, () => h.onKey?.(k) !== false])))(view, event),
    },
  } as any)
  return plugin
}

// 扩展 ----------------------------------------------------------------------

const HOOKS = ['addOptions', 'addKeyboardShortcuts', 'addCommands', 'addInputRules', 'addPasteRules', 'addProseMirrorPlugins', 'addGlobalAttributes', 'addStorage', 'addNodeView'] as const
interface Definition { base: Extension | null; configured: any; config: Any }
const definitions = new WeakMap<object, Definition>()
const call = (name: string, hook: string, run: () => any) => {
  try {
    return run()
  } catch (error) {
    throw new Error(`${name}: ${hook} threw: ${(error as Error)?.message ?? error}`)
  }
}
export class RichExtension {
  constructor(definition?: Definition) {
    if (!definition?.config) throw new TypeError('an extension is made with `defineExtension`')
    definitions.set(this, definition)
  }
  get name(): string {
    const { base, config } = definitions.get(this)!
    return config.name ?? base?.name ?? ''
  }
  get priority(): number {
    const { base, config } = definitions.get(this)!
    return config.priority ?? base?.priority ?? 100
  }
  get type(): string {
    const { base, config } = definitions.get(this)!
    return config.node ? 'node' : config.mark ? 'mark' : base?.node ? 'node' : base?.mark ? 'mark' : 'extension'
  }
  get options(): any {
    const { base, configured, config } = definitions.get(this)!
    const added = config.addOptions ? call(this.name, 'addOptions', () => config.addOptions()) : null
    return mergeOptions(mergeOptions(base?.options || {}, added), configured)
  }
  configure(options?: any) {
    const d = definitions.get(this)!
    return new RichExtension({ ...d, configured: mergeOptions(d.configured, options ?? null) })
  }
  extend(config: Any) {
    const d = definitions.get(this)!
    return new RichExtension({ ...d, config: { ...d.config, ...having(config) } })
  }
  dispose() {}
}
export const defineExtension = (config: Any) => new RichExtension({ base: null, configured: {}, config: having(config) })
export function richExtension(name: string, options?: any) {
  const base = extensionNamed(name)
  if (!base) throw new Error(`no extension named \`${name}\``)
  return new RichExtension({ base, configured: options ?? {}, config: {} })
}

/** 按名字的内置扩展，直接写在 `extensions` 里就是默认的那份。 */
const builtinClass = (name: string) => class {
  static of = name
  constructor() { throw new TypeError('use the class itself, or its `configure`') }
  static configure(options?: any) { return richExtension(name, options) }
  static extend(config: Any) { return richExtension(name).extend(config) }
}
export const Blockquote = /* @__PURE__ */ builtinClass('blockquote')
export const Bold = /* @__PURE__ */ builtinClass('bold')
export const BulletList = /* @__PURE__ */ builtinClass('bulletList')
export const Code = /* @__PURE__ */ builtinClass('code')
export const CodeBlock = /* @__PURE__ */ builtinClass('codeBlock')
export const CodeBlockHighlight = /* @__PURE__ */ builtinClass('codeBlockHighlight')
export const Details = /* @__PURE__ */ builtinClass('details')
export const Document = /* @__PURE__ */ builtinClass('doc')
export const HardBreak = /* @__PURE__ */ builtinClass('hardBreak')
export const Heading = /* @__PURE__ */ builtinClass('heading')
export const Highlight = /* @__PURE__ */ builtinClass('highlight')
export const History = /* @__PURE__ */ builtinClass('history')
export const HorizontalRule = /* @__PURE__ */ builtinClass('horizontalRule')
export const Italic = /* @__PURE__ */ builtinClass('italic')
export const ListItem = /* @__PURE__ */ builtinClass('listItem')
export const ListKeymap = /* @__PURE__ */ builtinClass('listKeymap')
export const OrderedList = /* @__PURE__ */ builtinClass('orderedList')
export const Paragraph = /* @__PURE__ */ builtinClass('paragraph')
export const RichImage = /* @__PURE__ */ builtinClass('image')
export const RichLink = /* @__PURE__ */ builtinClass('link')
export const RichTable = /* @__PURE__ */ builtinClass('table')
export const RichTableCell = /* @__PURE__ */ builtinClass('tableCell')
export const RichTableHeader = /* @__PURE__ */ builtinClass('tableHeader')
export const RichTableRow = /* @__PURE__ */ builtinClass('tableRow')
export const RichTextStyle = /* @__PURE__ */ builtinClass('textStyle')
export const StarterKit = /* @__PURE__ */ builtinClass('starterKit')
export const Strike = /* @__PURE__ */ builtinClass('strike')
export const Subscript = /* @__PURE__ */ builtinClass('subscript')
export const Superscript = /* @__PURE__ */ builtinClass('superscript')
export const TableKit = /* @__PURE__ */ builtinClass('tableKit')
export const TaskItem = /* @__PURE__ */ builtinClass('taskItem')
export const TaskList = /* @__PURE__ */ builtinClass('taskList')
export const TextAlign = /* @__PURE__ */ builtinClass('textAlign')
export const TrailingNode = /* @__PURE__ */ builtinClass('trailingNode')
export const Typography = /* @__PURE__ */ builtinClass('typography')
export const Underline = /* @__PURE__ */ builtinClass('underline')

/** 应用写的扩展变成能装上的；钩子各调用一次，交回来的都是数据。 */
function toExtension(own: RichExtension): Extension {
  const { base, config } = definitions.get(own)!
  const { name, options } = own
  if (!name) throw new Error('an extension needs a `name`')
  const got: Partial<Record<(typeof HOOKS)[number], any>> = {}
  for (const hook of HOOKS) if (hook !== 'addOptions' && hook !== 'addNodeView' && config[hook]) got[hook] = call(name, hook, () => config[hook](options))
  const from = <T>(what: string, run: () => T): T => {
    try {
      return run()
    } catch (error) {
      throw new Error(`${name}: ${what}${(error as Error).message}`)
    }
  }
  const e: Extension = { ...(base ? configure(base, null) : {}), name, options }
  if (config.priority != null) e.priority = config.priority
  if (config.node) (e.node = () => config.node, delete e.mark)
  else if (config.mark) (e.mark = () => config.mark, delete e.node)
  if (config.topNode) e.top = true
  if (got.addKeyboardShortcuts) e.keys = (_, schema, commands) => Object.fromEntries(Object.entries(got.addKeyboardShortcuts).map(([key, c]) => [key, from(`key \`${key}\`: `, () => resolve(c as CommandJson, schema, commands))]))
  if (got.addCommands) e.commands = () => Object.fromEntries(Object.entries(got.addCommands).map(([key, c]) => [key, (a) => resolve(c as CommandJson, a.schema, builtin)]))
  if (got.addInputRules) e.input = (_, schema) => from('', () => inputRulesOf(got.addInputRules, schema))
  if (got.addPasteRules) e.paste = (_, schema) => from('', () => pasteRulesOf(got.addPasteRules, schema))
  if (got.addProseMirrorPlugins) e.plugins = (_, schema) => from('', () => pluginsOf(got.addProseMirrorPlugins, schema))
  if (got.addGlobalAttributes) e.globals = () => got.addGlobalAttributes.map((g: any) => ({ types: g.types, attributes: pairs(g.attributes) }))
  return e
}
const extensionOf = (entry: any): RichExtension => {
  if (entry instanceof RichExtension) return entry
  if (typeof entry === 'function' && typeof entry.of === 'string') return richExtension(entry.of)
  throw new TypeError(`\`${entry?.name ?? entry}\` is not an extension`)
}
function nodeViewsOf(list: RichExtension[], schema: Schema): Map<string, NodeView> {
  const out = new Map<string, NodeView>()
  for (const own of list) {
    const { addNodeView } = definitions.get(own)!.config
    if (!addNodeView) continue
    const { name, options } = own
    const type = schema.nodes[name]
    if (own.type !== 'node' || !type) throw new Error(`${name}: addNodeView needs the extension to add a node type`)
    if (!type.isAtom) throw new Error(`${name}: addNodeView renders atoms only (\`atom: true\` or a leaf); a node with content is not supported yet`)
    out.set(name, { render: call(name, 'addNodeView', () => addNodeView(options)), extension: { name, options } })
  }
  return out
}

const splits = (schema: Schema, json: any) => {
  const node = Node.fromJSON(schema, typeof json === 'string' ? JSON.parse(json) : json)
  return splitInside(node) !== node
}
export function createRichEditor(options?: Any | null): RichEditorSession {
  const o = options || {}
  if (o.extensions && o.schema) throw new Error("an editor's schema comes from its `extensions` or its `schema`, not both")
  const own: RichExtension[] = (o.extensions || []).map(extensionOf)
  const kit = o.extensions ? assemble(own.map(toExtension)) : null
  const schema = kit?.schema || (o.schema ? schemaOf(o.schema) : starterOnce().schema)
  const doc = o.doc ? docOf(schema, o.doc) : nullish(o.content) ? undefined : docOf(schema, o.content, o.format)
  const plugins = kit ? [...kit.plugins, ...pluginsOf(o.plugins || [], schema, kit.commands)] : o.plugins ? pluginsOf(o.plugins, schema) : starterPlugins(schema)
  const state = EditorState.create({ schema, doc, plugins, // 图片从文字里拆出来以后，存下的位置对不上了。
    selection: doc && o.selection && !(o.doc && splits(schema, o.doc)) ? Selection.fromJSON(doc, o.selection) : undefined })
  const core = new Core(state, kit?.commands || builtin, nodeViewsOf(own, schema))
  if (o.editable === false) core.editable = false
  return new RichEditorSession(core)
}
export { RichEditorSession }
