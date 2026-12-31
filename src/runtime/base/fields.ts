// 滑块、数字框、验证码、时间。

import { reduceMotion } from '../core/env.ts'
import { rtlAbove, whenPainted } from '../core/tree.ts'
import { grab } from './grab.ts'
import { focus, onKeys } from './keys.ts'
import { clampTo, isNumber, likewise, normalize, numberText, parse, Range, stepped } from './numeric.ts'
import { afterAnswer, api, bits, cleanup, computed, drawn, effect, FILL, h, host, look, NO_REF, part, show, signal, untracked, type Node, type Props, named, UNNAMED } from './parts.ts'

type Thumb = 'start' | 'end'
type Pair = [number, number]

export function Slider(props: Props) {
  const range = () => new Range(props.min ?? 0, props.max ?? 100, props.step ?? 1, props.scale)
  const own = signal<number | Pair>(untracked(() => props.defaultValue ?? 0))
  const pending = signal<number | Pair | null>(null)
  const dragging = signal<Thumb | null>(null)
  const held = (raw: number | Pair): number | Pair => {
    const r = range()
    if (!Array.isArray(raw)) return r.clamp(raw)
    const [a, b] = [r.clamp(raw[0]), r.clamp(raw[1])]
    return [Math.min(a, b), Math.max(a, b)]
  }
  const value = computed(() => held(pending() ?? props.value ?? own()))
  const isRange = computed(() => Array.isArray(value()))
  const of = (v: number | Pair, thumb: Thumb) => (Array.isArray(v) ? v[thumb === 'start' ? 0 : 1] : v)
  const put = (v: number | Pair, thumb: Thumb, to: number): number | Pair => (!Array.isArray(v) ? to : thumb === 'start' ? [Math.min(to, v[1]), v[1]] : [v[0], Math.max(to, v[0])])
  const fraction = (thumb: Thumb) => range().fraction(of(value(), thumb))
  const disabled = () => !!props.disabled
  const vertical = () => props.axis === 'vertical'
  const same = (a: number | Pair, b: number | Pair) => String(a) === String(b)

  let rail: Node = null
  let length = 0
  /** 从右到左：最小值在右边。 */
  let mirrored = false
  let drag: { thumb: Thumb; from: number; value: number | Pair; moved: boolean; undecided: boolean } | null = null
  const cancel = () => {
    drag = null
    dragging.set(null)
    pending.set(null)
  }
  const dragTo = (offset: number) => {
    if (untracked(disabled)) return cancel()
    if (!drag || length <= 0) return
    const v = untracked(() => range().snap(range().at((drag.from + offset) / length)))
    if (drag.undecided && v !== of(drag.value, 'start')) {
      drag.thumb = v < of(drag.value, 'start') ? 'start' : 'end'
      drag.undecided = false
      dragging.set(drag.thumb)
    }
    drag.moved = true
    const next = put(drag.value, drag.thumb, v)
    if (same(next, drag.value)) return
    drag.value = next
    pending.set(next)
    if (untracked(() => props.value) == null) own.set(next)
    props.onChange?.({ value: next })
  }
  const gesture = (pick: (at: number) => { thumb: Thumb; from: number; undecided: boolean; jump: boolean }) =>
    grab({
      enabled: () => !disabled(),
      rail: () => rail,
      start(at, box) {
        const upright = untracked(vertical)
        length = upright ? box.height : box.width
        mirrored = !upright && rtlAbove(rail)
        const picked = pick(upright ? box.height - at.y : mirrored ? length - at.x : at.x)
        drag = { ...picked, value: untracked(value), moved: false }
        dragging.set(picked.thumb)
        if (picked.jump) dragTo(0)
      },
      move: (d) => dragTo(untracked(vertical) ? -d.y : mirrored ? -d.x : d.x),
      end() {
        if (untracked(disabled)) return cancel()
        const done = drag
        drag = null
        dragging.set(null)
        if (done?.moved) props.onChangeEnd?.({ value: done.value })
        afterAnswer(() => void (drag || pending.set(null)))
      },
    })
  effect(() => {
    if (disabled()) untracked(cancel)
  })
  // 从一段变成一个值：起点的滑块没有了，正在拖它就取消。
  effect(() => {
    if (!isRange()) untracked(() => drag && Array.isArray(drag.value) && cancel())
  })

  // 键盘 ----
  const thumbs: Partial<Record<Thumb, Node>> = {}
  /** 按着方向键走到的值：抬起或离开时报 `onChangeEnd`。 */
  let stepped: number | Pair | null = null
  const settle = () => {
    const done = stepped
    stepped = null
    if (done !== null) props.onChangeEnd?.({ value: done })
  }
  const nudge = (which: Thumb, to: (r: Range, v: number) => number) => () => {
    const now = value()
    const next = put(now, which, to(range(), of(now, which)))
    if (same(next, now)) return
    stepped = next
    if (props.value == null) own.set(next)
    props.onChange?.({ value: next })
  }
  const keys = (node: Node, which: Thumb) => {
    const [up, down] = [nudge(which, (r, v) => r.stepBy(v, true)), nudge(which, (r, v) => r.stepBy(v, false))]
    onKeys(node, {
      right: up, up, left: down, down, pageup: nudge(which, (r, v) => r.page(v, true)), pagedown: nudge(which, (r, v) => r.page(v, false)),
      home: nudge(which, (r) => r.min), end: nudge(which, (r) => r.max),
    }, { fixed: untracked(vertical) })
    return node
  }

  const pct = (f: number) => `${+(f * 100).toFixed(3)}%`
  const thumb = (which: Thumb) =>
    keys(thumbs[which] = part(
      {
        class: () => `group ${props.thumbClass || ''}`, style: () => props.thumbStyle,
        __base: () => ({ position: 'absolute', translate: ['-50%', '-50%'], ...(vertical() ? { left: '50%', top: pct(1 - fraction(which)) } : { top: '50%', left: pct(fraction(which)), __rtl: { left: pct(1 - fraction(which)) } }) }),
        disabled, focusable: true, onKeyUp: settle, onBlur: settle, role: 'adjustable', 'data-dragging': () => dragging() === which || undefined,
        ...named(props), accessibilityLabel: () => (which === 'start' ? props.startAccessibilityLabel ?? props.accessibilityLabel : props.accessibilityLabel),
        accessibilityValue: () => {
          const [r, v] = [range(), value()]
          const now = of(v, which)
          return { min: which === 'end' && Array.isArray(v) ? v[0] : r.min, max: which === 'start' && Array.isArray(v) ? v[1] : r.max, now, text: r.format(now) }
        },
        ...gesture(() => {
          const v = untracked(value)
          return { thumb: which, from: untracked(() => fraction(which)) * length, undecided: Array.isArray(v) && v[0] === v[1], jump: false }
        }),
      },
      show(() => props.renderThumb, () => part({ __base: { ...FILL, pointerEvents: 'none' }, accessibilityElementsHidden: true }, () => props.renderThumb?.({ start: which === 'start' }))),
    ), which)
  const state = () => bits({ disabled: disabled() })
  const bar = part({
    ...look(props, 'range'), __states: state,
    __base: () => {
      const [from, to] = [isRange() ? fraction('start') : 0, 1 - fraction('end')]
      return { position: 'absolute', pointerEvents: 'none', ...(vertical() ? { left: 0, right: 0, bottom: pct(from), top: pct(to) } : { top: 0, bottom: 0, left: pct(from), right: pct(to), __rtl: { left: pct(to), right: pct(from) } }) }
    },
  })
  rail = part({ ...look(props, 'indicator'), __states: state, __base: { width: '100%', height: '100%', pointerEvents: 'box-none' } }, bar, show(isRange, () => thumb('start')), thumb('end'))
  const track = part(
    {
      class: () => `group ${props.trackClass || ''}`, style: () => props.trackStyle, __states: state,
      ...gesture((at) => {
        const near = untracked(() => (isRange() && at < ((fraction('start') + fraction('end')) / 2) * length ? 'start' : 'end'))
        return { thumb: near, from: at, undecided: false, jump: true }
      }),
    },
    rail,
  )
  const node = host(props, { skip: { ...NO_REF, ...UNNAMED }, disabled }, track, () => props.children)
  api(props, node, { focus: (which?: Thumb) => focus((which !== 'end' && untracked(isRange) && thumbs.start) || thumbs.end || null) })
  return node
}

// 数字框 --------------------------------------------------------------------

export function NumberInput(props: Props) {
  const finite = (v: any): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const given = () => finite(props.value)
  let controlled = untracked(given) !== null
  let kept = controlled ? untracked(given) : finite(untracked(() => props.defaultValue))
  let expected: { value: number; text: string } | null = null
  const text = signal(kept === null ? '' : numberText(kept))
  const frozen = () => !!props.disabled || !!props.readonly
  const bounds = (): [number | null, number | null] => {
    const [min, max] = [finite(props.min), finite(props.max)]
    return [min, min !== null && max !== null && max < min ? min : max]
  }
  const step = () => (props.step > 0 && Number.isFinite(props.step) ? props.step : 1)
  const next = (up: boolean) => {
    const out = stepped(normalize(text()), up, step(), ...bounds())
    return out === null ? null : likewise(out, text())
  }
  const report = (n: number | null) => {
    if (kept === n) return
    kept = n
    props.onChange?.({ value: n })
  }
  effect(() => {
    const value = given()
    if (value !== null) controlled = true
    if (!controlled || kept === value) return
    kept = value
    const wanted = expected
    expected = null
    untracked(() => text.set(value === null ? '' : wanted?.value === value ? wanted.text : likewise(numberText(value), text())))
  })
  const nudge = (up: boolean) => {
    if (untracked(frozen)) return
    const to = untracked(() => next(up))
    if (to === null) return
    const n = parse(normalize(to))
    if (!controlled) {
      text.set(to)
      report(n)
      return
    }
    if (n !== null) expected = { value: n, text: to }
    props.onChange?.({ value: n })
  }
  /** 输入结束：收进范围里，受控时写回应用给的值。 */
  const commit = () => {
    const now = untracked(text)
    const typed = parse(normalize(now))
    if (untracked(frozen)) return typed
    const inside = typed === null ? null : clampTo(typed, ...untracked(bounds))
    if (inside !== null) report(inside)
    expected = null
    if (controlled) {
      const value = untracked(given)
      kept = value
      if (typed !== value) text.set(value === null ? '' : likewise(numberText(value), now))
    } else if (typed !== null && typed !== inside) text.set(likewise(numberText(inside), now))
    return inside
  }
  let focused = false
  const field = part({
    tag: 'input', ...look(props, 'input'), value: text, placeholder: () => props.placeholder ?? '', keyboardType: () => ((bounds()[0] ?? -1) >= 0 ? 'decimal-pad' : 'default'),
    readonly: frozen, role: 'spinbutton', disabled: () => !!props.disabled, ...named(props), accessibilityValue: () => ({ min: bounds()[0], max: bounds()[1], now: parse(normalize(text())), text: text() }),
    onChange: ({ value }: any) => {
      if (untracked(frozen)) return
      const normal = normalize(value)
      if (!isNumber(normal)) return
      expected = null
      text.set(value)
      report(parse(normal))
    },
    onFocus: () => {
      focused = true
      props.onFocus?.()
    },
    onBlur: () => {
      if (!focused) return
      focused = false
      commit()
      props.onBlur?.()
    },
    onSubmit: () => void props.onSubmit?.({ value: commit() }),
  })
  const button = (up: boolean) => {
    const name = up ? 'incrementButton' : 'decrementButton'
    return part({ ...look(props, name), accessibilityElementsHidden: true, focusable: false, disabled: () => frozen() || next(up) === null, onPress: () => nudge(up) }, () => props[name])
  }
  const [prefix, suffix] = [() => props.prefix, () => props.suffix]
  const node = host(
    props, { skip: { ...NO_REF, ...UNNAMED }, disabled: () => !!props.disabled },
    show(() => props.controlsRight, () => [prefix, field, suffix, part({ ...look(props, 'controls'), __states: () => bits({ disabled: props.disabled }) }, button(true), button(false))], () => [button(false), prefix, field, suffix, button(true)]),
  )
  api(props, node, { focus: () => void (untracked(() => props.disabled) || field.focus()) })
  return node
}

// 看不见的输入框 ------------------------------------------------------------

/** 从 `before` 到 `after`：末尾删了几个字符，加了什么。 */
export function diff(before: string, after: string): [number, string] {
  const [a, b] = [[...before], [...after]]
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return [a.length - i, b.slice(i).join('')]
}
const HISTORY = 16
/**
 * 盖在部件上的透明输入框，只取用户敲了什么。
 * 微信晚一步才显示改写后的内容，连着敲时要和发过的几份内容都比一比，取改动最小的；显示出来之后只和它比。
 */
function keys(own: Props, shown: () => string, typed: (deleted: number, inserted: string) => void): Node {
  const sent = [untracked(shown)]
  let turn = 0
  const push = (now: string) => {
    if (sent[sent.length - 1] === now) return
    sent.push(now)
    if (sent.length > HISTORY) sent.shift()
    const mine = ++turn
    // 改写成和发过的一样的内容，输入框要分两次发。
    whenPainted(() => whenPainted(() => void (mine === turn && sent.splice(0, sent.length - 1))))
  }
  effect(() => push(shown()))
  const node = part({
    tag: 'input', value: shown, caret: false,
    __live: { ...FILL, paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, borderTopWidth: 0, borderRightWidth: 0, borderBottomWidth: 0, borderLeftWidth: 0, backgroundColor: 'transparent', color: 'transparent' },
    ...own,
    onChange: ({ value }: any) => {
      if (sent.includes(value) && value !== '') return
      const [deleted, inserted] = sent.map((before) => diff(before, value)).reverse().reduce((a, b) => (b[0] + b[1].length < a[0] + a[1].length ? b : a))
      sent.splice(0, sent.length, value)
      typed(deleted, inserted)
      push(untracked(shown))
    },
  })
  return node
}

const toDigit = (c: string) => (/\d/.test(c) ? c : /[\uFF10-\uFF19]/.test(c) ? String.fromCharCode(c.charCodeAt(0) - 0xff10 + 48) : null)
const toCode = (c: string) => {
  const half = /[\uFF01-\uFF5E]/.test(c) ? String.fromCharCode(c.charCodeAt(0) - 0xfee0) : c
  return /[a-z0-9]/i.test(half) ? half.toUpperCase() : null
}

export function OtpInput(props: Props) {
  const own = signal(untracked(() => props.defaultValue ?? ''))
  const code = computed(() => String(props.value ?? own()))
  const latest = { text: untracked(code) }
  effect(() => void (latest.text = code()))
  const focused = signal(false)
  const disabled = () => !!props.disabled
  const length = () => Math.max(0, props.length | 0)
  const active = computed(() => Math.min([...code()].length, Math.max(0, length() - 1)))
  const lit = signal(true)
  let timer: any
  const blink = (hold: number) => {
    clearTimeout(timer)
    lit.set(true)
    if (untracked(reduceMotion)) return
    const turn = () => {
      lit.update((on) => !on)
      timer = setTimeout(turn, 500)
    }
    timer = setTimeout(turn, hold)
  }
  cleanup(() => clearTimeout(timer))
  const field = keys(
    {
      disabled, masked: () => !!props.masked, keyboardType: () => (props.validationType === 'alphanumeric' ? 'default' : 'number-pad'), ...named(props),
      onFocus: () => {
        focused.set(true)
        blink(500)
        props.onFocus?.()
      },
      onBlur: () => {
        focused.set(false)
        clearTimeout(timer)
        props.onBlur?.()
      },
    },
    code,
    (deleted, inserted) => {
      if (untracked(disabled)) return
      const size = untracked(length)
      const accept = untracked(() => props.validationType) === 'alphanumeric' ? toCode : toDigit
      const digits = [...inserted].map(accept).filter((c) => c !== null)
      // 粘贴整段验证码时直接换掉。
      const next = size > 0 && digits.length >= size ? digits.slice(0, size).join('') : [...[...latest.text].slice(0, Math.max(0, [...latest.text].length - deleted)), ...digits].slice(0, size).join('')
      if (next === latest.text) return
      latest.text = next
      if (untracked(() => props.value) == null) own.set(next)
      if (untracked(focused)) blink(300)
      props.onChange?.({ value: next })
      if ([...next].length === size) props.onComplete?.({ value: next })
      afterAnswer(() => void (latest.text = untracked(code)))
    },
  )
  const cell = (ix: number) => {
    const char = computed(() => [...code()][ix])
    const here = computed(() => focused() && !disabled() && active() === ix)
    return part(
      { ...look(props, 'cell'), __states: () => bits({ focused: here(), disabled: disabled() }), 'data-filled': () => char() !== undefined || undefined },
      show(() => char() !== undefined, () => h('text', null, () => (props.masked ? '•' : char())), () => show(here, () => part({ ...look(props, 'caret'), __live: () => ({ opacity: lit() ? 1 : 0 }) }))),
    )
  }
  const layout = computed(() => {
    const size = length()
    const count = Math.min(Math.max(1, props.groups ?? 1), Math.max(1, size))
    const out: number[][] = []
    let at = 0
    for (let g = 0; g < count; g++) {
      const n = Math.floor(size / count) + (g < size % count ? 1 : 0)
      out.push(Array.from({ length: n }, () => at++))
    }
    return out
  })
  const node = host(
    props, { skip: { ...NO_REF, ...UNNAMED }, disabled },
    () => layout().map((cells) => part({ ...look(props, 'group'), accessibilityElementsHidden: true, __states: () => bits({ disabled: disabled() }) }, cells.map(cell))),
    field,
  )
  api(props, node, { focus: () => void (untracked(disabled) || field.focus()) })
  return node
}

// 时间 ----------------------------------------------------------------------

type Segment = 'hour' | 'minute' | 'second' | 'period'
const two = (n: number) => String(n).padStart(2, '0')
/** `09:30`、`09:30:15` → 秒。 */
export function readTime(text: any): number | null {
  const m = /^\s*(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?\s*$/.exec(text ?? '')
  if (!m) return null
  const [h, min, s] = [Number(m[1]), Number(m[2]), Number(m[3] || 0)]
  return h < 24 && min < 60 && s < 60 ? h * 3600 + min * 60 + s : null
}
export const writeTime = (t: number, seconds: boolean) => `${two(Math.floor(t / 3600))}:${two(Math.floor(t / 60) % 60)}${seconds ? `:${two(t % 60)}` : ''}`

/** 分段编辑：敲数字、上午下午、选中哪一段。 */
export class Editor {
  segment: Segment = 'hour'
  private first: number | null = null
  min: number | null = null
  max: number | null = null
  time: number
  seconds: boolean
  twelve: boolean
  constructor(time: number, seconds: boolean, twelve: boolean) {
    this.seconds = seconds
    this.twelve = twelve
    this.time = this.cut(time)
  }
  private cut(t: number) {
    return this.seconds ? t : t - (t % 60)
  }
  get segments(): Segment[] {
    return ['hour', 'minute', ...(this.seconds ? ['second' as const] : []), ...(this.twelve ? ['period' as const] : [])]
  }
  format(seconds: boolean, twelve: boolean) {
    this.seconds = seconds
    this.twelve = twelve
    this.time = this.cut(this.time)
    if (!this.segments.includes(this.segment)) this.segment = 'hour'
    this.first = null
  }
  set(time: number) {
    if (this.cut(time) === this.time) return
    this.time = this.cut(time)
    this.first = null
  }
  value(s: Segment) {
    const hour = Math.floor(this.time / 3600)
    if (s === 'hour') return this.twelve ? ((hour + 11) % 12) + 1 : hour
    return s === 'minute' ? Math.floor(this.time / 60) % 60 : s === 'second' ? this.time % 60 : Math.floor(hour / 12)
  }
  label(s: Segment) {
    return s === 'period' ? (this.value(s) ? 'PM' : 'AM') : two(this.value(s))
  }
  private replace(value: number) {
    const hour = Math.floor(this.time / 3600)
    const rest = this.time % 3600
    if (this.segment === 'hour') this.time = (this.twelve ? (value % 12) + Math.floor(hour / 12) * 12 : value) * 3600 + rest
    else if (this.segment === 'period') this.time = ((hour % 12) + value * 12) * 3600 + rest
    else if (this.segment === 'minute') this.time = hour * 3600 + value * 60 + (this.time % 60)
    else this.time = this.time - (this.time % 60) + value
  }
  /** 收进范围里。 */
  hold() {
    this.first = null
    let t = this.time
    if (this.min !== null) t = Math.max(t, this.min)
    if (this.max !== null) t = Math.min(t, this.max)
    this.time = this.cut(t)
  }
  select(s: Segment) {
    if (!this.segments.includes(s)) return
    this.segment = s
    this.first = null
  }
  digit(d: number) {
    if (this.segment === 'period') return
    const [min, max] = this.segment === 'hour' ? (this.twelve ? [1, 12] : [0, 23]) : [0, 59]
    const both = this.first === null ? -1 : this.first * 10 + d
    const paired = both >= min && both <= max
    const complete = paired || d * 10 > max
    this.first = complete ? null : d
    this.replace(paired ? both : d)
    if (!complete) return
    this.hold()
    const next = this.segments[this.segments.indexOf(this.segment) + 1]
    if (next) this.select(next)
  }
  period(pm: boolean) {
    if (this.segment !== 'period') return
    this.replace(pm ? 1 : 0)
    this.hold()
  }
  clear() {
    this.first = null
    this.replace(0)
    this.hold()
  }
}

export interface TimeParts { props: Props; precision: () => string; label: () => any; min: () => number | null; max: () => number | null }
/** 时间框里的内容：透明输入框、各段、分隔符。`DatePicker` 也用。 */
export function timeParts({ props, precision, label, min, max }: TimeParts, time: () => number, changed: (t: number) => void) {
  const disabled = () => !!props.disabled
  const editor = new Editor(untracked(time), untracked(precision) === 'second', untracked(() => props.hourCycle) === 'h12')
  const version = signal(0)
  const focused = signal(false)
  const redraw = () => version.update((n) => n + 1)
  effect(() => {
    const [seconds, twelve] = [precision() === 'second', props.hourCycle === 'h12']
    if (editor.seconds === seconds && editor.twelve === twelve) return
    editor.format(seconds, twelve)
    untracked(redraw)
  })
  effect(() => {
    editor.set(time())
    untracked(redraw)
  })
  const edit = (run: (e: Editor) => void) => {
    const [low, high] = untracked(() => [min(), max()])
    const crossed = low !== null && high !== null && high < low
    editor.min = crossed ? null : low
    editor.max = crossed ? null : high
    const before = editor.time
    run(editor)
    redraw()
    if (editor.time !== before) changed(editor.time)
  }
  const shown = () => {
    version()
    return editor.segments.map((s) => editor.label(s)).join('')
  }
  const field = keys(
    { disabled, keyboardType: 'number-pad', ...named(props), accessibilityLabel: label, onFocus: () => focused.set(true), onBlur: () => { focused.set(false); if (!untracked(disabled)) edit((e) => e.hold()) } },
    shown,
    (deleted, inserted) => {
      if (untracked(disabled)) return
      if (!inserted && deleted) edit((e) => e.clear())
      for (const c of inserted) {
        const d = toDigit(c)
        if (d !== null) edit((e) => e.digit(Number(d)))
        else if (/[ap]/i.test(c)) edit((e) => e.period(/p/i.test(c)))
      }
    },
  )
  const list = computed(() => (version(), editor.segments), { equals: (a: any, b: any) => a.join() === b.join() })
  const state = () => bits({ disabled: disabled() })
  const segment = (s: Segment) => {
    const chosen = computed(() => (version(), focused() && editor.segment === s))
    const entry = computed(() => (version(), { segment: s, value: editor.value(s), label: editor.label(s) }), { equals: (a: any, b: any) => a.label === b.label })
    return part(
      {
        ...look(props, 'segment'), accessibilityElementsHidden: true, focusable: false, __states: () => bits({ focused: chosen(), disabled: disabled() }),
        onPress: () => {
          if (untracked(disabled)) return
          if (untracked(chosen) && s === 'period') edit((e) => e.period(!e.value('period')))
          else edit((e) => { e.hold(); e.select(s) })
          field.focus()
        },
      },
      drawn(() => props.renderSegment, entry, () => h('text', null, () => entry().label)),
    )
  }
  return [field, () => list().flatMap((s, i) => [...(i && s !== 'period' ? [h('text', { ...look(props, 'separator'), accessibilityElementsHidden: true, __states: state } as any, ':')] : []), segment(s)])]
}

export function TimeField(props: Props) {
  const own = signal(readTime(untracked(() => props.defaultValue)) ?? 0)
  const time = () => readTime(props.value) ?? own()
  return host(
    props, { __base: { flexDirection: 'row' }, disabled: () => !!props.disabled, skip: UNNAMED },
    timeParts({ props, precision: () => props.precision ?? 'minute', label: () => props.accessibilityLabel, min: () => readTime(props.min), max: () => readTime(props.max) }, time, (t) => {
      if (untracked(() => props.value) == null) own.set(t)
      props.onChange?.({ value: writeTime(t, t % 60 !== 0) })
    }),
  )
}
