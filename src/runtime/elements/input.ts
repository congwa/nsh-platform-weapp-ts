// `input`：外层视图放边框和内边距，里面是微信的 `<input>` 或 `<textarea>`。

import { batch } from '../core/reactive.ts'
import { chainOf, defineCommands, defineElement, emit, listens, type Node } from '../core/node.ts'
import { env, reapplied, setStates, touch, warnOnce, whenPainted } from '../core/tree.ts'
import { isLive, paint, toCss, type Sheet } from '../style/css.ts'
import { config } from '../services/config.ts'
import { measureAll } from '../services/measure.ts'
import { STATE } from '../style/tailwind.ts'
import { common, labelOf } from './view.ts'

const KEYBOARDS: Record<string, string> = { 'number-pad': 'number', numeric: 'digit', 'decimal-pad': 'digit', 'phone-pad': 'number' }
const RETURN_KEYS: Record<string, string> = { done: 'done', go: 'go', next: 'next', search: 'search', send: 'send' }
const FONT = ['color', 'fontSize', 'fontWeight', 'fontFamily', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform', 'fontFeatureSettings', 'fontVariant', 'direction']

interface Field { typed: string; shown: string; focus: boolean; selection: [number, number] | null; caret: [number, number] | null; turning?: boolean; /** 报过 `onFocus`，还没报 `onBlur`。 */ on?: boolean }
/** 自己或外面的视图被禁用。弹窗里的输入框不受下面的页面影响。 */
function disabled(node: Node) {
  for (let n: Node | null = node; n; n = n.parent) {
    if (n.states & STATE.disabled || n.props.disabled) return true
    if (n.tag === 'overlay' || n.tag === 'modal') return false
  }
  return false
}
const valueOf = (node: Node) => (node.props.value === undefined ? undefined : String(node.props.value))
const paintOf = (v: any) => paint(isLive(v) ? v.live() : v, env)

function fieldData(node: Node, sheet: Sheet): any {
  const p = node.props
  const s: Field = node.own
  const font: Sheet = {}
  for (const key of FONT) if (sheet[key] !== undefined) font[key] = sheet[key]
  const size = typeof sheet.fontSize === 'number' ? sheet.fontSize : 14
  const line = typeof sheet.lineHeight === 'number' ? sheet.lineHeight : Math.round(size * 1.4)
  const { multiline } = p
  // 外层的高度由应用定时，输入区填满；否则按一行（多行按内容）的高度。
  const fixed = sheet.height !== undefined || Number(sheet.flexGrow) > 0 || (sheet.position === 'absolute' && sheet.top !== undefined && sheet.bottom !== undefined)
  let css = toCss(font, env)
  css += multiline ? (fixed ? ';flex:1 1 0;height:0' : `;min-height:${line * env.fontScale}px`) : `;flex:1 0 auto;height:${line * env.fontScale}px;min-height:${line * env.fontScale}px`
  const submits = p.submitBehavior ? p.submitBehavior !== 'newline' : !multiline
  const range = s.selection || (p.selectedRange && s.focus ? [p.selectedRange.start, p.selectedRange.end ?? p.selectedRange.start] : null)
  return {
    b: !!multiline,
    y: KEYBOARDS[p.keyboardType] || 'text',
    pw: !!p.masked,
    ph: p.placeholder || '',
    al: labelOf(node) || p.placeholder || '',
    ...(p.accessibilityState?.invalid && { iv: true }),
    pc: sheet.placeholderColor ? `color:${paintOf(sheet.placeholderColor)}` : 'color:#8e8e93',
    mx: p.maxLength ?? -1,
    ro: !!p.readonly || disabled(node),
    z: css,
    cf: submits ? RETURN_KEYS[p.returnKeyType] || 'done' : 'return',
    kh: p.submitBehavior === 'submit',
    hk: !!p.__keep,
    cc: p.caret === false ? 'transparent' : sheet.caretColor ? paintOf(sheet.caretColor) : '',
    ap: config.keyboard === 'adjust',
    ah: !!multiline && !fixed,
    v: s.shown,
    fo: s.focus && !chainOf(node).some((n) => n.tag === 'overlay' && n.props.anchor && (!n.own?.at || n.own.fresh)),
    ss: range ? range[0] : -1,
    se: range ? range[1] : -1,
  }
}

const create = (node: Node): Field => {
  const text = valueOf(node) ?? String(node.props.defaultValue ?? '')
  return { typed: text, shown: text, focus: !!node.props.autoFocus, selection: null, caret: null }
}

defineElement('input', {
  kind: 'f',
  base: { flexDirection: 'column', justifyContent: 'center' },
  describe(node, out, sheet) {
    const s: Field = (node.own ||= create(node))
    // 禁用的输入框不能有焦点：正在输入时被禁用，收起键盘并报一次 `onBlur`。
    if (s.focus && disabled(node)) {
      s.focus = false
      if (s.on) whenPainted(() => {
        if (s.focus) return
        if (wx.hideKeyboard) wx.hideKeyboard({ fail() {} })
        fields.blurred(node)
      })
    }
    common(node, out)
    out.f = fieldData(node, sheet)
    // 别的内容变了，`value` 会跟着重新设一遍：带上现在的字，不把正在输入的盖掉。
    const old: any = (node.data as any)?.f
    if (old && lags(node) && Object.keys(out.f).some((key) => key !== 'v' && out.f[key] !== old[key])) out.f.v = catchUp(node)
    if (listens(node, 'onCaretMove', 'onPaste', 'onCompositionChange')) warnOnce('inputEvents', 'WebView 渲染的小程序输入框不提供光标位置、粘贴和输入法组字事件：onCaretMove、onPaste、onCompositionChange 不会触发')
  },
  prop(node, name) {
    if (name !== 'value' || !node.own) return
    const text = valueOf(node)
    if (text !== undefined) show(node, text)
  },
  tapped(node) {
    // 原生输入框只占内容区，点在边距上也要聚焦。
    const s: Field = node.own
    if (!s || s.focus || node.props.readonly || disabled(node)) return
    s.focus = true
    touch(node)
  },
})

/** 编辑时不回写输入的字，记在数据里的还是旧的。 */
const lags = ({ own }: Node) => !!own && own.shown !== own.typed && !own.turning
/** 发出去的字赶不上手速时，画完以后再补一次。 */
function catchUp(node: Node): string {
  whenPainted(() => {
    if (!node.mounted || !lags(node)) return
    catchUp(node)
    touch(node)
  })
  return (node.own.shown = node.own.typed)
}
/** 最近输入过的输入框。 */
let edited: Node | null = null
reapplied.push((parents) => {
  const node = edited
  if (!node?.mounted || !lags(node) || !chainOf(node).some((n) => parents.has(n))) return []
  catchUp(node)
  return [node]
})

/** 让输入框显示 `text`。发过同一个值时 `setData` 不起作用，先发一次现在的内容。 */
function show(node: Node, text: string) {
  const s: Field = node.own
  if (text === s.typed) return
  const typed = s.typed
  s.typed = text
  if (s.shown === text) {
    s.shown = typed
    s.turning = true
    touch(node)
    whenPainted(() => {
      s.turning = false
      s.shown = s.typed
      if (node.mounted) touch(node)
    })
    return
  }
  s.shown = text
  touch(node)
}

function select(node: Node, start: number, end: number) {
  const s: Field = node.own
  if (s.caret && s.caret[0] === start && s.caret[1] === end) return
  s.caret = [start, end]
  emit(node, 'onSelectionChange', { start, end })
}

function setFocus(node: Node, on: boolean) {
  const [own, around] = on ? ['onFocus', 'onFocusIn'] : ['onBlur', 'onFocusOut']
  // 能输入的地方，焦点总是显示出来（和 CSS 的 `:focus-visible` 一样）。
  setStates(node, STATE.focused | STATE.focusVisible, on)
  for (const n of chainOf(node)) setStates(n, STATE.focusWithin, on)
  emit(node, own)
  for (const n of chainOf(node)) emit(n, around)
}

export const fields = {
  input(node: Node, { value, cursor, keyCode }: any) {
    const s: Field = node.own
    if (!s) return
    batch(() => {
      if (listens(node, 'onKeyPress')) {
        const key = keyCode === 8 || value.length < s.typed.length ? 'Backspace' : value.length === s.typed.length + 1 ? value.charAt(Math.max(0, (cursor || value.length) - 1)) : null
        if (key) emit(node, 'onKeyPress', { key: key === '\n' ? 'Enter' : key })
      }
      if (value === s.typed) return
      s.typed = value
      edited = node
      emit(node, 'onChange', { value })
      if (typeof cursor === 'number') select(node, cursor, cursor)
    })
    // 应用没有接受刚输入的内容，或改写了它。
    const wanted = valueOf(node)
    if (wanted !== undefined && wanted !== s.typed) show(node, wanted)
  },
  focused(node: Node) {
    const s: Field = node.own
    if (!s) return
    s.focus = s.on = true
    focusedNode = node
    if (node.props.selectTextOnFocus && s.typed) s.selection = [0, s.typed.length]
    batch(() => {
      setFocus(node, true)
      if (s.selection) select(node, ...s.selection)
    })
    touch(node)
  },
  blurred(node: Node) {
    const s: Field = node.own
    // 禁用时已经报过一次，微信自己的失焦不再报。
    if (!s || s.on === false) return
    s.on = false
    s.focus = false
    s.selection = null
    if (focusedNode === node) focusedNode = null
    const { typed } = s
    batch(() => setFocus(node, false))
    // 编辑时不回写输入的字，免得打断输入；编辑完把它记进页面数据。
    if (s.typed === typed) s.shown = typed
    touch(node)
  },
  submitted(node: Node, { value }: any) {
    const s: Field = node.own
    if (!s) return
    if (value !== undefined && value !== s.typed) this.input(node, { value })
    const p = node.props
    if (p.multiline && (!p.submitBehavior || p.submitBehavior === 'newline')) return
    batch(() => emit(node, 'onSubmit', { text: s.typed }))
  },
  selected(node: Node, detail: any) {
    if (node.own && typeof detail.selectionStart === 'number') batch(() => select(node, detail.selectionStart, detail.selectionEnd))
  },
  lines(node: Node, detail: any) {
    if (listens(node, 'onContentSizeChange')) void measureAll([node]).then(() => batch(() => emit(node, 'onContentSizeChange', { size: { width: node.rect?.width || 0, height: detail.height || 0 } })))
  },
}
export let focusedNode: Node | null = null

const change = (run: (s: Field, node: Node, argument: any) => void) => (node: Node, argument: any) => {
  if (!node.own) node.own = create(node)
  run(node.own, node, argument)
  touch(node)
}
export const dismissKeyboard = () => {
  if (focusedNode?.own) {
    focusedNode.own.focus = false
    touch(focusedNode)
  }
  if (wx.hideKeyboard) wx.hideKeyboard({ fail() {} })
}

defineCommands('input', {
  focus: change((s) => void (s.focus = true)),
  blur: change((s) => {
    s.focus = false
    if (wx.hideKeyboard) wx.hideKeyboard({ fail() {} })
  }),
  clearSelection: change((s) => void (s.selection = null)),
  selectAll: change((s) => {
    s.selection = [0, s.typed.length]
    s.focus = true
  }),
  setSelection: change((s, _, { start, end }) => {
    s.selection = [start, end]
    s.caret = [start, end]
  }),
  insertText: change((s, node, text) => {
    const [from, to] = s.caret || [s.typed.length, s.typed.length]
    let value = s.typed.slice(0, from) + text + s.typed.slice(to)
    const max = node.props.maxLength
    if (max >= 0) value = [...value].slice(0, max).join('')
    s.typed = s.shown = value
    s.caret = [from + text.length, from + text.length]
    batch(() => emit(node, 'onChange', { value }))
    const wanted = valueOf(node)
    if (wanted !== undefined && wanted !== s.typed) show(node, wanted)
  }),
})
