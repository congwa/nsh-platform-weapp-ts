// 自带的扩展：每个带着自己的结构、按键、命令和规则，合在一起成为编辑器。

import { toggleMark as toggleStored } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import { Fragment, type Schema } from 'prosemirror-model'
import { liftListItem, sinkListItem } from 'prosemirror-schema-list'
import { Plugin, type Command } from 'prosemirror-state'
import { builtin, insertHere, liftNode, never, nodeType, removeEmptyTextStyle, setBlockAttr, setHardBreak, setHorizontalRule, setMark, setNode, splitListItemKeepMarks, toggleList, toggleMark, toggleNode, toggleWrap, unsetMark, wrapIn, type Registry, Args } from './commands.ts'
import { clearDocument, codeBlockKeys, coreKeys, detailsKeys, historyPlugin, keymap, listKeys, mergeKeys, trailingNode, type Keys } from './keys.ts'
import { inputRules, markRule, nodeRule, pasteRule, pasteRules, textblockRule, typography, wrappingRule, type Match, type PasteRule, type Rule } from './rules.ts'
import { makeSchema, pairs, type Attr, type Spec } from './schema.ts'
import { DETAILS, MARKS, NODES, TABLE, imageSpec, styled, tableSpec } from './starter.ts'
import { tableKeys, tablePlugins } from './tables.ts'

type Options = Record<string, any>
export interface Extension {
  name: string
  priority?: number
  options?: Options
  node?: (o: Options) => Spec
  mark?: (o: Options) => Spec
  top?: boolean
  keys?: (o: Options, schema: Schema, commands: Registry) => Keys
  commands?: (o: Options) => Record<string, (a: Args) => Command>
  input?: (o: Options, schema: Schema) => Rule[]
  paste?: (o: Options, schema: Schema) => PasteRule[]
  plugins?: (o: Options, schema: Schema) => Plugin[]
  globals?: (o: Options) => { types: string[]; attributes: [string, Attr][] }[]
  children?: (o: Options) => Extension[]
}

const isObject = (v: any) => !!v && typeof v === 'object' && !Array.isArray(v)
export function mergeOptions(base: any, patch: any): any {
  if (patch == null) return base
  if (!isObject(base) || !isObject(patch)) return patch
  const out = { ...base }
  for (const key in patch) out[key] = isObject(out[key]) && isObject(patch[key]) ? mergeOptions(out[key], patch[key]) : patch[key]
  return out
}

/** 结构里没有这种类型时，和它有关的按键、规则都不加。 */
const having = <T>(type: any, make: () => T, none: NoInfer<T> | Record<string, never>): T => ((type ? make() : none) as T)

// 标记 ----------------------------------------------------------------------

const MARK_KEYS: Record<string, string[]> = { bold: ['Mod-b', 'Mod-B'], italic: ['Mod-i', 'Mod-I'], underline: ['Mod-u', 'Mod-U'], strike: ['Mod-Shift-s'], code: ['Mod-e'], highlight: ['Mod-Shift-h'], subscript: ['Mod-,'], superscript: ['Mod-.'] }
const MARK_PATTERNS: Record<string, [string, string][]> = {
  bold: [['(?:^|\\s)(\\*\\*([^*]+)\\*\\*)', '**'], ['(?:^|\\s)(__([^_]+)__)', '__']],
  italic: [['(?:^|\\s)(\\*([^*]+)\\*)', '*'], ['(?:^|\\s)(_([^_]+)_)', '_']],
  strike: [['(?:^|\\s)(~~([^~]+)~~)', '~~']],
  highlight: [['(?:^|\\s)(==([^=]+)==)', '==']],
}
const notBlank = (match: Match) => !!match.groups[match.groups.length - 1]?.trim()
const markRules = (schema: Schema, name: string): Rule[] => having(schema.marks[name], () => {
  if (name !== 'code') return (MARK_PATTERNS[name] || []).map(([source]) => markRule(`${source}$`, schema.marks[name], null, notBlank))
  const rule = markRule('`([^`]+)`$', schema.marks.code)
  return [{ ...rule, find: (text: string) => {
    const match = rule.find(text)
    return match && text[text.length - match.text.length - 1] !== '`' ? match : null
  } }]
}, [])
const markPastes = (schema: Schema, name: string): PasteRule[] => having(schema.marks[name], () => (name === 'code'
  ? [pasteRule('`([^`]+)`', { type: schema.marks.code }, (text, start, m) => text[start - 1] !== '`' && text[start + m.text.length] !== '`')]
  : (MARK_PATTERNS[name] || []).map(([source, end]) => pasteRule(source, { type: schema.marks[name] }, (text, start, m) => {
      const rest = text.slice(start + m.text.length)
      return notBlank(m) && !(/^\s/.test(rest) && rest.trimStart().startsWith(end))
    }))), [])
const mark = (name: string): Extension => {
  const title = name[0].toUpperCase() + name.slice(1)
  return {
    name, mark: () => MARKS[name],
    keys: (_, s) => having(s.marks[name], () => Object.fromEntries((MARK_KEYS[name] || []).map((key) => [key, toggleStored(s.marks[name])])), {}),
    input: (_, s) => markRules(s, name),
    paste: (_, s) => markPastes(s, name),
    commands: () => ({
      [`set${title}`]: (a) => setMark(typeOf(a, name), a.value || {}),
      [`toggle${title}`]: (a) => toggleMark(typeOf(a, name), a.value || {}),
      [`unset${title}`]: (a) => unsetMark(typeOf(a, name)),
    }),
  }
}
const typeOf = (a: Args, name: string) => {
  if (!a.schema.marks[name]) throw new TypeError(`the schema has no mark type \`${name}\``)
  return a.schema.marks[name]
}

// 节点 ----------------------------------------------------------------------

const block = (name: string, more: Partial<Extension> = {}): Extension => ({ name, node: () => NODES[name], ...more })
const lastGroup = (m: Match) => m.groups[m.groups.length - 1]
const RULES: Record<string, (s: Schema, levels: number[]) => Rule[]> = {
  blockquote: ({ nodes: n }) => [wrappingRule('^\\s*>\\s$', n.blockquote)],
  bulletList: ({ nodes: n }) => [wrappingRule('^\\s*([-+*])\\s$', n.bulletList)],
  orderedList: ({ nodes: n }) => [wrappingRule('^(\\d+)\\.\\s$', n.orderedList, (m) => ({ start: +m.groups[0]! }), (m, before) => +m.groups[0]! === before.childCount + (before.attrs.start ?? 1))],
  taskItem: ({ nodes: n }) => [wrappingRule('^\\s*(\\[([( |x])?\\])\\s$', n.taskItem, (m) => ({ checked: lastGroup(m) === 'x' }))],
  codeBlock: ({ nodes: n }) => ['```', '~~~'].map((fence) => textblockRule(`^${fence}([a-z]+)?[\\s\\n]$`, n.codeBlock, (m) => ({ language: m.groups[0] || null }))),
  heading: ({ nodes: n }, levels) => levels.map((level) => textblockRule(`^(#{${Math.min(...levels)},${level}})\\s$`, n.heading, () => ({ level }))),
  horizontalRule: ({ nodes: n }) => [nodeRule('^(?:---|—-|___\\s|\\*\\*\\*\\s)$', n.horizontalRule)],
  image: ({ nodes: n }) => [nodeRule('(?:^|\\s)(!\\[(.+|:?)\\]\\((\\S+)(?:(?:\\s+)["\'](\\S+)["\'])?\\))$', n.image, (m) => ({ src: m.groups[2], alt: m.groups[1] ?? null, title: m.groups[3] ?? null }))],
}
const LEVELS = [1, 2, 3, 4, 5, 6]
const rulesOf = (schema: Schema, name: string, levels = LEVELS) => having(schema.nodes[name] && levels.length, () => RULES[name](schema, levels), [])
const levelsOf = (o: Options): number[] => (Array.isArray(o.levels) ? o.levels.filter((l) => LEVELS.includes(l)) : LEVELS)

const list = (name: string, item: string, key: string, rules: boolean): Extension => block(name, {
  options: { itemTypeName: item, keepMarks: false },
  keys: (o, { nodes: n }) => having(n[name] && n[o.itemTypeName], () => ({ [key]: toggleList(n[name], n[o.itemTypeName]) }), {}),
  input: rules ? (_, s) => rulesOf(s, name) : undefined,
  commands: (o) => ({ [`toggle${name[0].toUpperCase()}${name.slice(1)}`]: (a) => toggleList(nodeType(a.schema, name), nodeType(a.schema, o.itemTypeName), o.keepMarks === true) }),
})
const itemKeys = (name: string, nested: (o: Options) => boolean) => (o: Options, { nodes: n }: Schema): Keys => having(n[name], () => ({
  Enter: splitListItemKeepMarks(n[name]), ...(nested(o) ? { Tab: sinkListItem(n[name]) } : {}), 'Shift-Tab': liftListItem(n[name]),
}), {})
const plain = (name: string, options: Options, rest: Partial<Extension>): Extension => ({ name, options, ...rest })
const ALIGN = ['left', 'center', 'right', 'justify']

/** `StarterKit` 里的，按官方的顺序。 */
const STARTER: Record<string, () => Extension> = {
  document: () => ({ ...block('doc'), top: true }),
  paragraph: () => block('paragraph', {
    keys: (_, { nodes: n }) => having(n.paragraph, () => ({ 'Mod-Alt-0': setNode(n.paragraph) }), {}),
    commands: () => ({ setParagraph: (a) => setNode(nodeType(a.schema, 'paragraph')) }),
  }),
  blockquote: () => block('blockquote', {
    keys: (_, { nodes: n }) => having(n.blockquote, () => ({ 'Mod-Shift-b': toggleWrap(n.blockquote) }), {}),
    input: (_, s) => rulesOf(s, 'blockquote'),
    commands: () => ({
      setBlockquote: (a) => wrapIn(nodeType(a.schema, 'blockquote')),
      toggleBlockquote: (a) => toggleWrap(nodeType(a.schema, 'blockquote')),
      unsetBlockquote: (a) => liftNode(nodeType(a.schema, 'blockquote')),
    }),
  }),
  horizontalRule: () => block('horizontalRule', { input: (_, s) => rulesOf(s, 'horizontalRule'), commands: () => ({ setHorizontalRule: (a) => setHorizontalRule(nodeType(a.schema, 'horizontalRule')) }) }),
  heading: () => block('heading', {
    options: { levels: LEVELS },
    keys: (o, { nodes: n }) => having(n.heading && n.paragraph, () => Object.fromEntries(levelsOf(o).map((level) => [`Mod-Alt-${level}`, toggleNode(n.heading, n.paragraph, { level })])), {}),
    input: (o, s) => rulesOf(s, 'heading', levelsOf(o)),
    commands: (o) => ({
      setHeading: (a) => (levelsOf(o).includes(a.get('level')) ? setNode(nodeType(a.schema, 'heading'), a.value) : never),
      toggleHeading: (a) => (levelsOf(o).includes(a.get('level')) ? toggleNode(nodeType(a.schema, 'heading'), nodeType(a.schema, 'paragraph'), a.value) : never),
    }),
  }),
  codeBlock: () => block('codeBlock', {
    options: { exitOnTripleEnter: true, exitOnArrowDown: true, exitOnArrowUp: true, enableTabIndentation: false, tabSize: 4 },
    keys: (o, { nodes: n }) => having(n.codeBlock, () => codeBlockKeys(n.codeBlock, n.paragraph, o), {}),
    input: (_, s) => rulesOf(s, 'codeBlock'),
    commands: () => ({
      setCodeBlock: (a) => setNode(nodeType(a.schema, 'codeBlock'), a.value || {}),
      toggleCodeBlock: (a) => toggleNode(nodeType(a.schema, 'codeBlock'), nodeType(a.schema, 'paragraph'), a.value || {}),
    }),
  }),
  codeBlockHighlight: () => plain('codeBlockHighlight', { defaultLanguage: null }, { plugins: (o) => [new Plugin({ highlight: { defaultLanguage: o.defaultLanguage || null } } as any)] }),
  text: () => block('text'),
  image: () => block('image', {
    options: { inline: false },
    node: (o) => imageSpec(o.inline === true),
    input: (_, s) => rulesOf(s, 'image'),
    commands: () => ({ setImage: (a) => insertHere(Fragment.from(nodeType(a.schema, 'image').createChecked(a.value))) }),
  }),
  hardBreak: () => block('hardBreak', {
    options: { keepMarks: true },
    keys: (o, { nodes: n }) => having(n.hardBreak, () => ({ 'Mod-Enter': setHardBreak(n.hardBreak, o.keepMarks !== false), 'Shift-Enter': setHardBreak(n.hardBreak, o.keepMarks !== false) }), {}),
    commands: (o) => ({ setHardBreak: (a) => setHardBreak(nodeType(a.schema, 'hardBreak'), o.keepMarks !== false) }),
  }),
  orderedList: () => list('orderedList', 'listItem', 'Mod-Shift-7', true),
  bulletList: () => list('bulletList', 'listItem', 'Mod-Shift-8', true),
  listItem: () => block('listItem', { keys: itemKeys('listItem', () => true) }),
  taskList: () => list('taskList', 'taskItem', 'Mod-Shift-9', false),
  taskItem: () => block('taskItem', { options: { nested: false }, keys: itemKeys('taskItem', (o) => o.nested === true), input: (_, s) => rulesOf(s, 'taskItem') }),
  link: () => ({ name: 'link', mark: () => MARKS.link }),
  italic: () => mark('italic'), bold: () => mark('bold'), code: () => mark('code'), strike: () => mark('strike'),
  underline: () => mark('underline'), highlight: () => mark('highlight'), subscript: () => mark('subscript'), superscript: () => mark('superscript'),
  textStyle: () => ({ name: 'textStyle', mark: () => MARKS.textStyle, commands: () => ({
    setTextStyle: (a) => setMark(typeOf(a, 'textStyle'), a.value || {}),
    unsetTextStyle: (a) => unsetMark(typeOf(a, 'textStyle')),
    removeEmptyTextStyle: (a) => removeEmptyTextStyle(typeOf(a, 'textStyle')),
  }) }),
  textAlign: () => plain('textAlign', { types: ['heading', 'paragraph'], alignments: ALIGN, defaultAlignment: null }, {
    globals: (o) => [{ types: o.types, attributes: [['textAlign', { ...styled('text-align'), default: o.defaultAlignment ?? null, allowed: o.alignments }]] }],
    keys: (o, { nodes: n }) => Object.fromEntries(['l', 'e', 'r', 'j'].map((key, i) => [`Mod-Shift-${key}`, setBlockAttr(o.types.map((t: string) => n[t]).filter(Boolean), 'textAlign', ALIGN[i])])),
    commands: (o) => {
      const types = (a: Args) => o.types.map((t: string) => a.schema.nodes[t]).filter(Boolean)
      return {
        setTextAlign(a) {
          const alignment = typeof a.value === 'string' ? a.value : a.get('alignment')
          if (typeof alignment !== 'string') throw new TypeError('setTextAlign needs an alignment')
          return o.alignments.includes(alignment) ? setBlockAttr(types(a), 'textAlign', alignment) : never
        },
        unsetTextAlign: (a) => setBlockAttr(types(a), 'textAlign', null),
      }
    },
  }),
  history: () => plain('history', { depth: 100, newGroupDelay: 500 }, { keys: () => ({ 'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo, 'Mod-я': undo, 'Shift-Mod-я': redo }), plugins: (o) => [historyPlugin(o)] }),
  trailingNode: () => plain('trailingNode', {}, { plugins: (o) => [trailingNode(o)] }),
  typography: () => plain('typography', {}, { input: (o) => typography(o) }),
  listKeymap: () => plain('listKeymap', {}, { keys: () => listKeys }),
}
const TABLES: Record<string, () => Extension> = {
  table: () => ({
    name: 'table', node: tableSpec, keys: () => tableKeys, plugins: (o) => tablePlugins(o.allowTableNodeSelection === true),
    options: { HTMLAttributes: {}, resizable: true, cellMinWidth: 25, lastColumnResizable: true, allowTableNodeSelection: false, fullWidth: false },
  }),
  tableRow: () => ({ name: 'tableRow', node: () => TABLE.tableRow }),
  tableHeader: () => ({ name: 'tableHeader', node: () => TABLE.tableHeader }),
  tableCell: () => ({ name: 'tableCell', node: () => TABLE.tableCell }),
}
export const configure = (e: Extension, options: any): Extension => ({ ...e, options: mergeOptions(e.options || {}, options) })
const kit = (name: string, all: Record<string, () => Extension>): Extension => ({
  name,
  children: (o) => Object.keys(all).flatMap((key) => {
    const option = o[key] ?? (key === 'history' ? o.undoRedo : undefined)
    return option === false ? [] : [isObject(option) ? configure(all[key](), option) : all[key]()]
  }),
})
const core = (): Extension => ({ name: 'keymap', keys: () => coreKeys, plugins: () => [clearDocument()] })
const details = (): Extension => ({
  name: 'details', node: () => DETAILS.details,
  children: () => [
    { name: 'detailsSummary', node: () => DETAILS.detailsSummary }, { name: 'detailsContent', node: () => DETAILS.detailsContent },
    { name: 'detailsKeymap', priority: 200, keys: () => detailsKeys },
  ],
})
export function extensionNamed(name: string): Extension | null {
  const more: Record<string, () => Extension> = { starterKit: () => kit('starterKit', STARTER), keymap: core, doc: STARTER.document, undoRedo: STARTER.history, tableKit: () => kit('tableKit', TABLES), details }
  const make = more[name] || STARTER[name] || TABLES[name]
  return make ? make() : null
}

// 合起来 --------------------------------------------------------------------

const rank = (e: Extension) => e.priority ?? 100
const sorted = (list: Extension[]) => list.map((e, i) => [e, i] as const).sort(([a, i], [b, j]) => rank(b) - rank(a) || i - j).map(([e]) => e)
/** 装好的一组扩展：结构、命令和插件。 */
export function assemble(given: Extension[]): { schema: Schema; commands: Registry; plugins: Plugin[]; options: Map<string, Options> } {
  const flat: Extension[] = []
  const flatten = (list: Extension[]) => list.forEach((e) => {
    flat.push(e)
    flatten(e.children?.(e.options || {}) || [])
  })
  flatten([core(), ...given])
  const all = sorted(flat)
  const names = new Set<string>()
  for (const { name } of all) {
    if (names.has(name)) throw new Error(`two extensions are named \`${name}\``)
    names.add(name)
  }
  const nodes: [string, Spec][] = []
  const marks: [string, Spec][] = []
  let topNode: string | undefined
  for (const e of all) {
    const o = e.options || {}
    if (e.node) {
      nodes.push([e.name, { ...e.node(o) }])
      if (e.top) topNode ||= e.name
    } else if (e.mark) marks.push([e.name, { ...e.mark(o) }])
  }
  for (const e of all) for (const { types, attributes } of e.globals?.(e.options || {}) || []) for (const type of types) {
    const spec = (nodes.find(([n]) => n === type) || marks.find(([n]) => n === type))?.[1]
    if (spec) spec.attrs = Object.fromEntries([...pairs(spec.attrs), ...attributes])
  }
  const schema = makeSchema({ nodes, marks, topNode })
  const commands: Registry = new Map(builtin)
  for (const e of all) {
    const own = e.commands?.(e.options || {}) || {}
    for (const name in own) commands.set(name, (args, s) => own[name](new Args(name, args, s)))
  }
  const order = sorted([...all].reverse())
  const from = <T>(pick: (e: Extension, o: Options) => T[] | undefined, list = order) => list.flatMap((e) => pick(e, e.options || {}) || [])
  const input = from((e, o) => e.input?.(o, schema))
  const paste = from((e, o) => e.paste?.(o, schema))
  const plugins = (early: boolean) => from((e, o) => e.plugins?.(o, schema), order.filter((e) => rank(e) > 100 === early))
  return {
    schema, commands, options: new Map(all.map((e) => [e.name, e.options || {}])),
    plugins: [
      ...(input.length ? [inputRules(input)] : []), ...(paste.length ? [pasteRules(paste)] : []), ...plugins(true),
      keymap(mergeKeys(from((e, o) => (e.keys ? [e.keys(o, schema, commands)] : [])))), ...plugins(false),
    ],
  }
}

/** 没有写扩展时，按结构里有的类型配上那一套。 */
const matching = (schema: Schema) => sorted([core(), ...Object.values(STARTER).map((make) => make()), details(), { name: 'detailsKeymap', priority: 200, keys: () => (schema.nodes.details ? detailsKeys : {}) }, ...Object.values(TABLES).map((make) => make())].filter((e) => (e.node ? !!schema.nodes[e.name] : e.mark ? !!schema.marks[e.name] : true)).reverse())
export const starterKeys = (schema: Schema): Keys => mergeKeys(matching(schema).map((e) => e.keys?.(e.options || {}, schema, builtin) || {}))
export const starterRules = (schema: Schema): Rule[] => [...typography(), ...['blockquote', 'bulletList', 'orderedList', 'taskItem', 'codeBlock', 'heading', 'horizontalRule', 'image'].flatMap((name) => rulesOf(schema, name)), ...['bold', 'italic', 'strike', 'highlight', 'code'].flatMap((name) => markRules(schema, name))]
export function starterPlugins(schema: Schema): Plugin[] {
  const list = matching(schema)
  const from = <T>(pick: (e: Extension, o: Options) => T[] | undefined) => list.flatMap((e) => pick(e, e.options || {}) || [])
  return [inputRules(from((e, o) => e.input?.(o, schema))), pasteRules(from((e, o) => e.paste?.(o, schema))), keymap(starterKeys(schema)), ...from((e, o) => e.plugins?.(o, schema))]
}
