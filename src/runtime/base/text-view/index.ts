// 文档：显示 Markdown、HTML 或读好的文档。
//
// 每块按序号和种类对应一个节点；内容没有变的块不动，流式到来的文字只重画最后一块。
// 小程序的 `<text>` 里只能是文字，所以段落里的图片、公式、自定义元素提到段落这一层，格式留在两边的文字上。

import { token } from '../../core/env.ts'
import { warnOnce } from '../../core/tree.ts'
import { each } from '../../core/rt.ts'
import { Animated, createAnimatedValue } from '../../motion/animated.ts'
import { svgData } from '../../services/assets.ts'
import { Clipboard, openUrl } from '../../services/device.ts'
import { parseColor } from '../../style/color.ts'
import { highlight, fenceLanguage, loadLanguage, tokenStyle, type Lines } from '../code/index.ts'
import { blockAt, columnsOf, inlineText, isWrap, markMatches, MAX_FILLED_CELLS, parseHtml, parseMarkdown, plainText, rowsOf, spanOf, tasksIn, widthOfRow, type Align, type Block, type Cell, type Code, type Custom, type Document, type Footnote, type Inline, type Item, type Picture, type Table } from '../document/index.ts'
import { typeset } from '../math/index.ts'
import { afterAnswer, api, cleanup, computed, effect, FILL, host, NO_REF, part, show, signal, untracked, type Accessor, type Node, type Props, type Sheet } from '../parts.ts'
import { ALERTS, BLOCK_GAP, BODY, BULLETS, CODE, faded, HEADINGS, inkOn, ITEM_GAP, listIndent, MARKER_BOX, mono, partsOf, TABLE, tone, tracksOf } from './looks.ts'

type Before = 'nothing' | 'heading' | 'block'
interface Row { block: Block; index: number; before: Before; tasks: number; last: boolean }
interface Link { url: string; title?: string }
type Text = Extract<Inline, { type: 'text' }>
type PictureBlock = Extract<Block, { type: 'paragraph' }>
/** 画一段文字时知道的：行高（图片按它定大小）、所在的链接、在不在做完的任务里。 */
interface Flow { line: number; link: Link | null; done: boolean }
/** 画一块时知道的：列表的层数、前面有几个任务项、是不是文档的最后（光标放在这里）。 */
interface Place { depth: number; task: { next: number }; last: () => boolean; before: () => Before; done: boolean }

/** 数学轴在基线上方多高，公式上下多留多少，单位是字号。 */
const [AXIS, OVERSHOOT] = [0.25, 0.05]
const same = (a: any, b: any) => a === b || JSON.stringify(a) === JSON.stringify(b)
const NO_MODIFIERS = { shift: false, control: false, alt: false, platform: false }
const beforeOf = (b: Block | undefined): Before => (!b ? 'nothing' : b.type === 'heading' ? 'heading' : 'block')
const muted = () => token('muted-foreground')
const edge = () => faded(token('foreground'), 0.15)
const alignStyle = (align: Align | undefined): Sheet => (align && align !== 'none' ? { textAlign: align } : {})
const ITEMS: Record<string, string> = { center: 'center', right: 'flex-end' }
/** 邮件里的附件地址，装不了。 */
const loadable = (src: string) => !/^\s*(cid|mid):/i.test(src)
/** 内容就是一张图片（可以带链接）：它单独占一块。几张图片排在文字行里，放不下就换行。 */
function onlyPicture(content: Inline[], link: Link | null = null): { image: Picture; link: Link | null } | null {
  const [i] = content
  if (content.length !== 1) return null
  return i.type === 'image' ? { image: i, link } : i.type === 'link' ? onlyPicture(i.content, i) : null
}
/** 内容里有第几处查找结果。 */
const matchesIn = (content: Inline[]): number[] => content.flatMap((i) => (i.type === 'searchMatch' ? [i.index] : isWrap(i) || i.type === 'link' ? matchesIn(i.content) : []))
/** 几行记号 → 文字和带颜色的片段。 */
function tinted(code: string, lines: Lines): any[] {
  const out: any[] = []
  code.split('\n').forEach((line, n) => {
    if (n) out.push('\n')
    let at = 0
    for (const [from, to, name] of lines[n] || []) {
      if (from > at) out.push(line.slice(at, from))
      out.push(part({ tag: 'text', __base: () => tokenStyle(name) }, line.slice(from, to)))
      at = to
    }
    if (at < line.length) out.push(line.slice(at))
  })
  return out
}

export function TextView(props: Props) {
  const parts = partsOf(props)
  const rows = new Map<number, Node>()
  /** 第几处查找结果 → 它所在的段落。 */
  const found = new Map<number, Node>()
  const source = computed((): Document => {
    if (props.markdown != null) return parseMarkdown(String(props.markdown), props.options, props.extensions)
    if (props.html != null) return parseHtml(String(props.html), props.extensions)
    return props.document || { blocks: [] }
  })
  const shown = computed(() => (props.searchMatches?.length ? markMatches(source(), props.searchMatches, props.currentSearchMatch) : source()))
  let kept: Block[] = []
  const list = computed(() => {
    const blocks = shown().blocks || []
    let tasks = 0
    kept = blocks.map((b, i) => (same(kept[i], b) ? kept[i] : b))
    return kept.map((block, index): Row => {
      const row = { block, index, before: beforeOf(kept[index - 1]), tasks, last: index + 1 === kept.length }
      tasks += tasksIn(block)
      return row
    })
  })
  const notes = computed((): Footnote[] => source().footnotes || [], { equals: same })
  /** 跟着最后一个字的光标：一直是同一个元素，挪来挪去。 */
  const caret = computed(() => props.streamingCaret)
  const selectable = () => !!props.selectable

  const press = (link: Link) => () => {
    props.onLinkPress?.({ url: link.url, modifiers: NO_MODIFIERS })
    if (props.links === 'open' && !link.url.startsWith('#')) void openUrl(link.url)
  }

  // 行内 ----------------------------------------------------------------------

  /** 不能放进 `<text>` 的。 */
  const standsOut = (i: Inline) => i.type === 'image' || i.type === 'math' || (i.type === 'custom' && !!props.renderCustom)
  const holds = (i: Inline): boolean => standsOut(i) || ((isWrap(i) || i.type === 'link' || i.type === 'custom') && !!i.content?.some(holds))
  const span = (names: string[], base: (() => Sheet) | Sheet, children: any, more?: Props) => part({ tag: 'text', ...parts(...names), __base: base, ...more }, children)
  const codeSpan = (): Sheet => ({ fontFamily: mono(), fontSize: CODE.fontSize, backgroundColor: faded(token('foreground'), 0.06), borderRadius: 4 })
  /** 给内容套上一层格式；里面有图片、公式时，分开套在两边的文字上。 */
  const around = (content: Inline[], flow: Flow, wrap: (children: any) => Node): any[] => {
    const out: any[] = []
    let run: Inline[] = []
    const flush = () => {
      if (run.length) out.push(wrap(inlines(run, flow)))
      run = []
    }
    for (const i of content) {
      if (!holds(i)) {
        run.push(i)
        continue
      }
      flush()
      if (standsOut(i)) out.push(...inline(i, flow))
      else out.push(...around((i as any).content, i.type === 'link' ? { ...flow, link: i } : flow, (children) => wrap([shell(i, flow)(children)])))
    }
    flush()
    return out
  }
  /** 一种格式的外壳。 */
  const shell = (i: Inline, flow: Flow): ((children: any) => Node) => {
    const raised = (align: string): Sheet => ({ fontSize: 12, verticalAlign: align })
    switch (i.type) {
      case 'strong': return (c) => span(['strong'], { fontWeight: 600 }, c)
      case 'emphasis': return (c) => span(['emphasis'], { fontStyle: 'italic' }, c)
      case 'strikethrough': return (c) => span(['strikethrough'], { textDecorationLine: 'line-through' }, c)
      case 'underline': return (c) => span(['underline'], { textDecorationLine: 'underline' }, c)
      case 'superscript': return (c) => span(['superscript'], raised('super'), c)
      case 'subscript': return (c) => span(['subscript'], raised('sub'), c)
      case 'small': return (c) => span(['small'], { fontSize: 13 }, c)
      case 'highlight': {
        const color = i.color && parseColor(i.color) ? i.color : null
        return (c) => span(['highlight'], () => ({ backgroundColor: color || faded(tone('#fde047', '#ca8a04'), 0.4), borderRadius: 3, ...(color ? { color: inkOn(color) } : {}) }), c)
      }
      case 'searchMatch': return (c) => span([i.current ? 'currentSearchMatch' : 'searchMatch'], () => ({ backgroundColor: faded(tone('#fbbf24', '#d97706'), i.current ? 0.55 : 0.25), borderRadius: 2 }), c)
      case 'textStyle': return (c) => span(['textStyle'], i.color && parseColor(i.color) ? { color: i.color } : {}, c)
      case 'link': return (c) => span(['link'], () => ({ color: token('primary'), textDecorationLine: 'underline', textDecorationColor: faded(token('primary'), 0.4), textDecorationThickness: 1 }), c, { role: 'link', onPress: press(i) })
      default: return (c) => span(['custom'], {}, c)
    }
  }
  const inlines = (content: Inline[], flow: Flow): any[] => content.flatMap((i) => inline(i, flow))
  const inline = (i: Inline, flow: Flow): any[] => {
    switch (i.type) {
      case 'text': return [i.text]
      case 'break': return ['\n']
      case 'code': return [span(['code'], codeSpan, i.code)]
      case 'keyboard': return [span(['keyboard'], codeSpan, i.text)]
      case 'footnoteReference': return [span(['footnoteReference'], () => ({ fontSize: 12, verticalAlign: 'super', color: token('primary') }), String(i.index), { role: 'link', onPress: () => props.onLinkPress?.({ url: `#footnote-${i.label}`, modifiers: NO_MODIFIERS }) })]
      case 'image': return [picture(i, flow.link, flow.line)]
      case 'math':
        if (props.renderMath) return [untracked(() => props.renderMath({ tex: i.tex, display: false }))]
        return [() => {
          const drawn = typeset(i.tex, false)
          return drawn ? formula(i.tex, drawn, false, parts('math')) : span(['math'], codeSpan, i.tex)
        }]
      case 'custom':
        if (props.renderCustom) return [untracked(() => props.renderCustom(i))]
        if (!i.content?.length) return [span(['custom'], {}, i.text || '')]
    }
    const content = (i as any).content as Inline[]
    if (!holds(i)) return [shell(i, flow)(inlines(content, flow))]
    return around(content, i.type === 'link' ? { ...flow, link: i } : flow, shell(i, flow))
  }
  /** 行内的公式上下一样高，中线是数学轴，和一行字的中线对齐。大小用 `em`，跟着周围的字号。 */
  const formula = (tex: string, f: NonNullable<ReturnType<typeof typeset>>, display: boolean, own: Props) => {
    const em = (n: number) => `${+n.toFixed(4)}em`
    const half = Math.max(f.ascent - AXIS, f.descent + AXIS) + OVERSHOOT
    const above = display ? f.ascent + OVERSHOOT : half + AXIS
    const height = display ? above + f.descent + OVERSHOOT : half * 2
    return part({ ...own, accessible: true, role: 'image', accessibilityLabel: tex, __base: { flexShrink: 0, width: em(f.width), height: em(height), verticalAlign: 'middle' } }, part({
      tag: 'image', src: f.uri,
      __base: { position: 'absolute', left: em(f.picture.left), top: em(above + f.picture.top), width: em(f.picture.width), height: em(f.picture.height), objectFit: 'fill' },
    }))
  }

  /** 一段文字。 */
  const paragraph = (names: string[], content: () => Inline[], base: () => Sheet, flow: Flow, last: () => boolean, more?: Props) =>
    part({
      tag: 'text', ...parts(...names), selectable, ...more,
      ref: (node: Node) => effect(() => {
        const held = matchesIn(content())
        held.forEach((i) => found.set(i, node))
        cleanup(() => held.forEach((i) => found.get(i) === node && found.delete(i)))
      }),
      __base: () => ({ ...(flow.done ? { color: muted(), textDecorationLine: 'line-through', textDecorationColor: faded(muted(), 0.6) } : {}), ...base() }),
    }, [() => inlines(content(), flow), () => (last() ? caret() : null)])

  const altText = (alt: string | undefined) => (alt?.trim() ? part({ tag: 'text', __base: () => ({ color: muted() }) }, alt) : null)
  /** @param line 行内图片所在那一行的高度；没有时单独占一块 */
  const picture = (image: Picture, link: Link | null, line?: number): any => {
    const onPress = link ? press(link) : () => props.onImagePress?.({ image })
    const role = link ? 'link' : 'imagebutton'
    if (props.renderImage) {
      const made = untracked(() => props.renderImage(image, { link: link ? { url: link.url, title: link.title } : null }))
      // 单独一块时和正文一样宽；在文字里时，大小、对齐都听应用写的那个视图。
      return part({ role, accessibilityLabel: image.alt, onPress, ...(line === undefined ? { __base: { width: '100%' } } : { __shell: true }) }, made)
    }
    if (!loadable(image.src)) return altText(image.alt)
    const { width, height } = image
    const failed = signal(false)
    const natural = signal<{ width: number; height: number } | null>(null)
    const [wide, high] = [typeof width === 'number', typeof height === 'number']
    // 还不知道图片多大时，在文字里先占大半行，或者和一行一样高。
    const [blank, blankRatio] = line === undefined ? [1, 1] : wide && +width > 0 ? [0, +width / line] : [line * 0.75, 1]
    const ratio = () => {
      const s = natural()
      return s && s.width > 0 && s.height > 0 ? s.width / s.height : blankRatio
    }
    /** 要多宽：写了的，按高度算的，或者图片自己的。最宽和文字一样宽，高度跟着变。 */
    const asked = () => width ?? (high ? +height * ratio() : natural()?.width ?? blank)
    const shape = (): Sheet => (wide && high && +width > 0 && +height > 0 ? { aspectRatio: +width / +height } : line !== undefined && width !== undefined && high ? { height } : { aspectRatio: ratio() })
    const own = { tag: 'image', ...parts('image'), src: image.src, role, accessibilityLabel: image.alt, onPress, onLoad: (e: any) => natural.set(e.size), onError: () => failed.set(true) }
    const alt = () => (failed() ? altText(image.alt) : null)
    if (line === undefined) {
      return part(
        { __base: () => ({ maxWidth: '100%', ...(failed() ? {} : { width: asked() }) }) },
        part({ ...own, __base: () => ({ borderRadius: 8, objectFit: 'contain', ...(failed() ? { width: 0, height: 0 } : { width: '100%', ...shape() }) }) }),
        alt,
      )
    }
    // 宽度是文字的几分之几：外面那层定宽度，高度排出来才知道。
    const share = typeof width === 'string'
    const tall = signal(line)
    const tallness = () => (high ? +height : share ? tall() : wide ? +width / ratio() : natural()?.height ?? blank)
    return part(
      { __base: () => ({ flexDirection: 'row', maxWidth: '100%', ...(share && !failed() ? { width } : {}) }) },
      part({
        ...own,
        ...(share && !high ? { onLayout: (e: any) => tall.set(Math.min(e.bounds.size.height, line)) } : {}),
        __base: () => (failed() ? { width: 0, height: 0 } : {
          ...(share ? { width: '100%' } : { width: asked(), maxWidth: '100%' }), ...shape(),
          objectFit: 'contain', transform: [{ translateY: Math.min(tallness(), line) / 2 - (0.35 * line) / 1.7 }],
        }),
      }),
      alt,
    )
  }
  const alone = ({ image, link }: { image: Picture; link: Link | null }, align: Align | undefined, own: Props = {}) =>
    part({ ...own, __base: { alignItems: ITEMS[align] || 'flex-start' } }, picture(image, link))

  // 块 ------------------------------------------------------------------------

  const column = (gap: number): Sheet => ({ flexDirection: 'column', gap })
  /** 几块从上到下。 */
  const blocks = (list: Block[], place: Place) =>
    list.map((b, i) => block(() => b, { ...place, before: () => beforeOf(list[i - 1]), last: () => i + 1 === list.length && place.last() }))
  const NEVER = () => false

  function block(read: Accessor<Block>, place: Place): any {
    const first = untracked(read)
    const as = <K extends Block['type']>(_: K) => read as Accessor<Extract<Block, { type: K }>>
    switch (first.type) {
      case 'paragraph': return text(as('paragraph'), place)
      case 'heading': return heading(as('heading'), place)
      case 'codeBlock': return code(as('codeBlock'), place)
      case 'table': return table(as('table'), place)
      case 'details': return details(as('details'), place)
      case 'rule': return part({ ...parts('rule'), __base: () => ({ borderTopWidth: 1, borderColor: edge(), marginVertical: BODY.size * 1.6 - BLOCK_GAP }) })
      default: return () => {
        const b = read()
        const { next } = place.task
        const again = { ...place, task: { next } }
        const made = untracked(() => (b.type === 'blockquote' ? quote(b, again) : b.type === 'list' ? listOf(b, again) : b.type === 'math' ? math(b.tex) : custom(b as Custom, again)))
        place.task.next = next + tasksIn(b)
        return made
      }
    }
  }
  const text = (read: Accessor<PictureBlock>, place: Place) => {
    const found = computed(() => onlyPicture(read().content), { equals: same })
    return () => {
      const only = found()
      if (only) return untracked(() => alone(only, read().align, parts('paragraph')))
      return untracked(() => paragraph(['paragraph'], () => read().content, () => alignStyle(read().align), { line: BODY.line, link: null, done: place.done }, place.last))
    }
  }
  const heading = (read: Accessor<Extract<Block, { type: 'heading' }>>, place: Place) => () => {
    const { level } = read()
    const { size, line, tracking, above } = HEADINGS[Math.min(level, 4) - 1]
    return untracked(() => paragraph(['heading', `heading${level}`], () => read().content, () => ({
      ...alignStyle(read().align), fontWeight: 600, fontSize: size, lineHeight: size * line, letterSpacing: size * tracking,
      marginTop: place.before() === 'nothing' ? 0 : Math.max(0, size * (place.before() === 'heading' ? 0.6 : above) - BLOCK_GAP),
    }), { line: size * line, link: null, done: place.done }, place.last, { role: 'header', accessibilityLevel: level }))
  }
  const quote = (b: Extract<Block, { type: 'blockquote' }>, place: Place) => {
    if (!b.alert) return part({ ...parts('blockquote'), __base: () => ({ ...column(BLOCK_GAP), color: faded(token('foreground'), 0.8), borderLeftWidth: 2, borderColor: edge(), paddingLeft: BODY.size * 0.9 }) }, blocks(b.children, place))
    const { glyph, color } = ALERTS[b.alert]
    return part(
      { ...parts('blockquote', 'alert', `alert${b.alert[0].toUpperCase()}${b.alert.slice(1)}`), __base: () => ({ flexDirection: 'row', gap: 10, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 8, borderWidth: 1, borderColor: faded(color(), 0.3), backgroundColor: faded(color(), 0.08) }) },
      part({ ...parts('alertIcon'), __base: () => ({ flexShrink: 0, width: 16, height: 16, marginTop: (BODY.line - 16) / 2, borderRadius: 8, borderWidth: 1.5, borderColor: color(), alignItems: 'center', justifyContent: 'center' }) },
        part({ tag: 'text', __base: () => ({ fontSize: 10, lineHeight: 12, fontWeight: 'bold', color: color() }) }, glyph)),
      part({ __base: { ...column(BLOCK_GAP), flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } }, blocks(b.children, place)),
    )
  }

  const listOf = (b: Extract<Block, { type: 'list' }>, place: Place) =>
    part({ ...parts('list', b.ordered ? 'orderedList' : 'unorderedList'), __base: column(b.loose ? BLOCK_GAP : ITEM_GAP) }, b.items.map((item, i) => listItem(b, item, i, { ...place, last: () => i + 1 === b.items.length && place.last() })))
  const listItem = (b: Extract<Block, { type: 'list' }>, item: Item, i: number, place: Place) => {
    const task = item.checked != null
    const start = b.start ?? 1
    const content: Sheet = { ...column(b.loose ? BLOCK_GAP : ITEM_GAP), flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }
    const row = (sheet: Sheet, ...children: any[]) => part({ ...parts('listItem'), __base: () => ({ flexDirection: 'row', ...sheet, ...(place.done ? { color: token('foreground') } : {}) }) }, ...children)
    if (!task) {
      const marker = part({
        tag: 'text', ...parts('listMarker'),
        __base: () => ({ position: 'absolute', top: 0, right: '100%', width: Math.max(MARKER_BOX, listIndent(b.ordered, start + i)), paddingRight: 6, textAlign: 'right', pointerEvents: 'none', color: muted() }),
      }, b.ordered ? `${start + i}.` : BULLETS[Math.min(place.depth, 2)])
      return row({ paddingLeft: listIndent(b.ordered, start + b.items.length - 1) }, part({ ...parts('listItemContent'), __base: content }, marker, blocks(item.children, { ...place, depth: place.depth + 1, done: false })))
    }
    const index = place.task.next++
    const checked = !!item.checked
    const [head] = item.children
    const box = part({
      ...parts('listMarker', 'taskMarker', ...(checked ? ['taskMarkerChecked'] : [])), role: 'checkbox', accessibilityState: { checked }, accessibilityLabel: head?.type === 'paragraph' ? inlineText(head.content) : '',
      onPress: () => props.onTaskPress?.({ index, checked: !checked }),
      __base: () => ({ flexShrink: 0, width: 15, height: 15, marginTop: (BODY.line - 15) / 2, borderRadius: 4, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', borderColor: checked ? token('primary') : muted(), ...(checked ? { backgroundColor: token('primary') } : {}) }),
    }, checked ? part({ tag: 'text', __base: () => ({ fontSize: 11, lineHeight: 13, fontWeight: 'bold', color: token('primary-foreground') }) }, '✓') : null)
    return row({ gap: 8, paddingLeft: 1.5 }, box, part({ ...parts('listItemContent'), __base: content }, blocks(item.children, { ...place, depth: place.depth + 1, done: checked })))
  }

  const math = (tex: string) => {
    if (props.renderMath) return untracked(() => props.renderMath({ tex, display: true }))
    return () => {
      const drawn = typeset(tex, true)
      if (drawn) return part({ tag: 'scroll', horizontal: true, scrollbar: false, ...parts('mathBlock'), __base: { fontSize: '1.1em' } }, part({ __base: { flexDirection: 'row', justifyContent: 'center', minWidth: '100%', paddingVertical: BODY.size * 0.25 } }, part({ tag: 'text' }, formula(tex, drawn, true, {}))))
      return part(
        { ...parts('mathBlock'), __base: () => ({ paddingVertical: 14, paddingHorizontal: 16, borderRadius: 8, borderWidth: 1, borderColor: token('border'), backgroundColor: token('muted') }) },
        part({ tag: 'text', selectable, __base: () => ({ fontFamily: mono(), ...CODE }) }, tex),
      )
    }
  }

  // 代码块 ----------------------------------------------------------------------
  function code(read: Accessor<{ type: 'codeBlock' } & Code>, place: Place) {
    const given = (b: Code) => {
      const { type, ...rest } = b as any
      return rest as Code
    }
    const custom = computed(() => !!props.renderCodeBlock)
    const wrap = computed(() => !!read().wrap)
    const language = computed(() => fenceLanguage(read().language))
    const loaded = signal(0)
    effect(() => void loadLanguage(language())?.then(() => loaded.set(untracked(loaded) + 1)))
    /** 有标注的内容和代码一字不差时才用。 */
    const content = () => {
      const b = read()
      if (b.content?.length && inlineText(b.content) === b.code) return inlines(b.content, { line: CODE.lineHeight, link: null, done: false })
      loaded()
      const lines = language() ? highlight(language(), b.code) : null
      return lines ? tinted(b.code, lines) : b.code
    }
    const body = () => part({ tag: 'text', ...parts('codeBlockCode'), selectable, __base: () => ({ fontFamily: mono(), paddingHorizontal: 16, paddingVertical: 14, ...(wrap() ? { width: '100%', minWidth: 0 } : { whiteSpace: 'pre' }) }) }, [content, () => (place.last() ? caret() : null)])
    const actions = () => (props.codeBlockActions || []) as { id: string; label?: string | null }[]
    return () => {
      if (custom()) return () => {
        const b = given(read())
        return untracked(() => props.renderCodeBlock(b))
      }
      return untracked(() => part(
        { ...parts('codeBlock'), __base: () => ({ borderRadius: 8, borderWidth: 1, borderColor: token('border'), backgroundColor: token('muted'), ...CODE }) },
        show(wrap, body, () => part({ tag: 'scroll', horizontal: true, scrollbar: () => !!props.codeBlockScrollbar, ...parts('codeBlockScroll') }, body())),
        show(() => actions().length || (props.codeBlockLanguageLabel && read().language), () =>
          part({ ...parts('codeBlockHeader'), __base: { position: 'absolute', top: 6, right: 6, flexDirection: 'row', alignItems: 'center', gap: 2 } },
            () => (props.codeBlockLanguageLabel && read().language ? part({ tag: 'text', __base: () => ({ fontSize: 11, color: muted(), paddingHorizontal: 4 }) }, read().language) : null),
            each(actions, (action: any) => codeAction(action, () => given(untracked(read))), (a: any) => a.id))),
      ))
    }
  }
  const codeAction = (action: Accessor<{ id: string; label?: string | null }>, block: () => Code) => {
    const { id } = untracked(action)
    const label = () => action().label ?? action().id
    const done = createAnimatedValue(0)
    const icon = () => {
      if (id === 'copy') return copyIcon(done)
      if (props.renderCodeBlockAction) return untracked(() => props.renderCodeBlockAction(action()))
      return part({ tag: 'text', __base: () => ({ fontSize: 11, color: muted() }) }, label)
    }
    return part({
      role: 'button', accessibilityLabel: label, hitSlop: 10, activeStyle: () => ({ backgroundColor: faded(token('foreground'), 0.14) }),
      __base: { minWidth: 24, height: 24, paddingHorizontal: 5, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
      onPress: () => {
        const b = block()
        if (id === 'copy') {
          void Clipboard.writeText(b.code)
          Animated.spring(done, { toValue: 1, stiffness: 320, damping: 18 }).start()
          setTimeout(() => Animated.timing(done, { toValue: 0, duration: 180, easing: 'ease-out' }).start(), 1600)
        }
        props.onCodeBlockAction?.({ id, code: b })
      },
    }, icon)
  }

  // 表格 ----------------------------------------------------------------------
  function table(read: Accessor<{ type: 'table' } & Table>, place: Place) {
    interface Slot { row: number; column: number; span: number; content: Inline[]; head: boolean; end: boolean }
    const count = computed(() => columnsOf(read()))
    const cells = computed(() => {
      const t = read()
      const columns = count()
      const skip = t.head.length ? 0 : 1
      const all = rowsOf(t)
      const out: Slot[] = []
      all.forEach((row, r) => {
        let column = 0
        const add = (cell: Cell) => {
          const span = Math.min(spanOf(cell), columns - column)
          if (span > 0) out.push({ row: r, column, span, content: cell.content, head: !skip && !r, end: r + 1 === all.length && column + span === columns })
          column += span
        }
        row.forEach(add)
        // 短的一行缺的格子；缺得太多时画成一个。
        if (columns - column > MAX_FILLED_CELLS) add({ content: [], colspan: columns - column })
        while (column < columns) add({ content: [] })
      })
      return out
    })
    const layout = computed(() => tracksOf(Array.from({ length: count() }, (_, c) => cells().filter((s) => s.column === c && s.span === 1).map((s) => inlineText(s.content)))), { equals: same })
    const bands = computed(() => rowsOf(read()).map((_, i) => (read().head.length && !i ? 'head' : 'row')), { equals: same })
    const cellNode = (slot: Accessor<Slot>) => {
      const at = computed(slot, { equals: same })
      const { head } = untracked(at)
      const align = () => read().align?.[at().column]
      const content = computed(() => at().content, { equals: same })
      const found = computed(() => onlyPicture(content()), { equals: same })
      return part(
        { ...parts('tableCell', ...(head ? ['tableHeaderCell'] : [])), __base: () => ({ gridRow: `${at().row + 1}`, gridColumn: `${at().column + 1} / span ${at().span}`, minWidth: 0, paddingVertical: 8, paddingHorizontal: 12, borderRightWidth: 1, borderBottomWidth: 1, borderColor: token('border'), ...(head ? { fontSize: CODE.fontSize, color: muted() } : {}) }) },
        () => {
          const only = found()
          return untracked(() => (only ? alone(only, align()) : paragraph([], content, () => alignStyle(align()), { line: TABLE.lineHeight, link: null, done: false }, () => at().end && place.last())))
        },
      )
    }
    const grid = part(
      { ...parts('tableGrid'), __base: () => ({ display: 'grid', gridTemplateColumns: layout().tracks, width: '100%', minWidth: layout().least, borderTopWidth: 1, borderLeftWidth: 1, borderColor: token('border') }) },
      each(bands, (kind: any, index: any) => part({ ...parts('tableRow', ...(untracked(kind) === 'head' ? ['tableHead'] : [])), __base: () => ({ gridRow: `${index() + 1}`, gridColumn: '1 / -1', ...(kind() === 'head' ? { backgroundColor: token('muted') } : {}) }) }), (kind: any, i: number) => `${kind}${i}`),
      each(cells, cellNode, (s: Slot) => `${s.row}.${s.column}.${s.span}.${s.head}`),
    )
    const actions = computed(() => !!props.renderTableActions)
    return part(
      { ...parts('table'), __base: { ...column(0), ...TABLE } },
      () => {
        if (!actions()) return null
        const { type, ...rest } = read() as any
        return untracked(() => part({}, props.renderTableActions(rest)))
      },
      part({ tag: 'scroll', horizontal: true, scrollbar: () => !!props.tableScrollbar, ...parts('tableScroll') }, grid),
    )
  }

  function details(read: Accessor<Extract<Block, { type: 'details' }>>, place: Place) {
    const open = signal(!!untracked(read).open)
    const { next } = place.task
    const children = computed(() => read().children, { equals: same })
    place.task.next = next + tasksIn(untracked(read))
    return part(
      { ...parts('details'), __base: column(ITEM_GAP * 2) },
      part({ ...parts('summary'), role: 'button', accessibilityState: () => ({ expanded: open() }), onPress: () => open.set(!untracked(open)), __base: { flexDirection: 'row' } },
        part({ tag: 'text', ...parts('summaryMarker'), __base: () => ({ color: muted() }) }, () => (open() ? '▾ ' : '▸ ')),
        paragraph([], () => read().summary, () => ({ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }), { line: BODY.line, link: null, done: false }, NEVER)),
      show(open, () => part({ __base: column(BLOCK_GAP) }, () => {
        const list = children()
        return untracked(() => blocks(list, { ...place, task: { next } }))
      })),
    )
  }
  const custom = (b: Custom, place: Place) => {
    if (props.renderCustom) {
      const { type, ...rest } = b as any
      return untracked(() => props.renderCustom(rest))
    }
    const content: Inline[] = b.content?.length ? b.content : [{ type: 'text', text: b.text || '' } as Text]
    return part({ ...parts('custom') }, b.children?.length ? part({ __base: column(BLOCK_GAP) }, blocks(b.children, place)) : paragraph([], () => content, () => ({}), { line: BODY.line, link: null, done: false }, place.last))
  }

  // 全文 ----------------------------------------------------------------------

  /** 自己带着光标的块；别的块后面单独放一个。 */
  const carries = (b: Block | undefined): boolean => {
    if (!b) return false
    if (b.type === 'blockquote' || (b.type === 'custom' && b.children?.length)) return !props.renderCustom && carries(b.children[b.children.length - 1])
    if (b.type === 'list') return carries(b.items[b.items.length - 1]?.children.slice(-1)[0])
    if (b.type === 'paragraph') return !onlyPicture(b.content)
    if (b.type === 'table') {
      const cells = rowsOf(b).slice(-1)[0] || []
      return widthOfRow(cells) < columnsOf(b) || !onlyPicture(cells[cells.length - 1]?.content || [])
    }
    return b.type === 'heading' || (b.type === 'codeBlock' && !props.renderCodeBlock) || (b.type === 'custom' && !props.renderCustom)
  }
  const footnote = (read: Accessor<Footnote>) =>
    part({ ...parts('footnote'), __base: { flexDirection: 'row', gap: 6 } },
      part({ tag: 'text', ...parts('footnoteLabel') }, () => `${read().index}.`),
      part({ __base: { ...column(ITEM_GAP), flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } }, () => {
        const { children } = read()
        return untracked(() => blocks(children, { depth: 0, task: { next: total() }, last: NEVER, before: () => 'nothing', done: false }))
      }))
  const total = () => list().reduce((n, r) => n + tasksIn(r.block), 0)
  if (untracked(() => props.contextMenu?.length)) warnOnce('TextView.contextMenu', '手机上没有右键菜单，TextView 的 contextMenu 不显示')
  if (untracked(() => props.onSelectionChange)) warnOnce('TextView.selection', '微信不告诉小程序选中了哪些文字：TextView 能长按选择和复制，但 onSelectionChange 不触发，selectedText() 是空的')

  const node = host(
    props,
    { skip: NO_REF, ...parts('root'), __base: () => ({ ...column(BLOCK_GAP), fontSize: BODY.size, lineHeight: BODY.line, color: token('foreground') }) },
    each(list, (row: Accessor<Row>) => {
      const { index, tasks } = untracked(row)
      const read = computed(() => row().block)
      const box = part({ __base: { flexShrink: 0 }, ref: (n: Node) => void rows.set(index, n) }, block(read, { depth: 0, task: { next: tasks }, last: () => row().last, before: () => row().before, done: false }))
      return box
    }, (row: Row) => `${row.index}.${row.block.type}.${(row.block as Custom).name || ''}`),
    show(() => caret() && !carries(list()[list().length - 1]?.block), () => part({ tag: 'text' }, caret)),
    show(() => notes().length, () => part(
      { ...parts('footnotes'), __base: () => ({ ...column(4), ...CODE, color: muted() }) },
      each(notes, footnote, (n: Footnote) => n.label),
    )),
  )
  api(props, node, {
    selectedText: async () => '',
    revealRange(range: { start: number; end: number }) {
      const { start } = range
      const end = Math.max(range.end, start + 1)
      const match = ((untracked(() => props.searchMatches) || []) as { start: number; end: number }[]).findIndex((m, i) => m.start < end && m.end > start && found.has(i))
      afterAnswer(() => (found.get(match) || rows.get(blockAt(untracked(shown), start)))?.reveal({ vertical: 'center' }))
    },
  })
  return node
}
TextView.parse = parseMarkdown
TextView.parseHtml = parseHtml
TextView.plainText = plainText

/** 复制图标，按下后换成勾。 */
const icon = (paths: string, width: string) => svgData(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`)
function copyIcon(done: any) {
  const layer = (range: [number, number], scale: [number, number], src: string, color: string) =>
    part({ tag: 'image', src, __base: () => ({ ...FILL, color: token(color), objectFit: 'fill', opacity: done.interpolate({ inputRange: [0, 1], outputRange: range }), transform: [{ scale: done.interpolate({ inputRange: [0, 1], outputRange: scale }) }] }) })
  return part({ __base: { width: 14, height: 14 } },
    layer([1, 0], [1, 0.4], icon('<rect x="7" y="7" width="10" height="10" rx="2.5"/><path d="M13 4.5V4L12 3H4L3 4v8l1 1h.5"/>', '1.6'), 'muted-foreground'),
    layer([0, 1], [0.4, 1], icon('<path d="M4.5 10.5L8.5 14l7-8"/>', '1.6'), 'foreground'))
}
