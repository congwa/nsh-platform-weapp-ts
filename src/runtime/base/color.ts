// 取色：色板、通道滑块、输入框、色块。模型记着灰色和黑白时的色相，拖过去再拖回来颜色不丢。

import { env, rtlAbove, warnOnce } from '../core/tree.ts'
import { formatColor, fromLinear, hslToRgb, parseColor, rgbToOklab, type Rgba } from '../style/color.ts'
import { tokenText } from '../style/theme.ts'
import { decimal } from './numeric.ts'
import { grab } from './grab.ts'
import { onKeys } from './keys.ts'
import { bits, computed, context, effect, FILL, host, look, part, show, signal, untracked, type Node, type Props, type Signal } from './parts.ts'

type Triple = [number, number, number]
type Space = 'rgb' | 'hsl' | 'hsb' | 'oklch'
const CHANNELS: Record<Space, string[]> = { rgb: ['red', 'green', 'blue'], hsl: ['hue', 'saturation', 'lightness'], hsb: ['hue', 'saturation', 'brightness'], oklch: ['lightness', 'chroma', 'hue'] }

interface Spec { max: number; step: number; digits: number }
function specOf(space: Space, channel: string): Spec {
  const spec = (max: number, step: number, digits: number) => ({ max, step, digits })
  if (channel === 'alpha') return spec(100, 1, 0)
  if (space === 'rgb') return spec(255, 1, 0)
  if (space === 'oklch') return channel === 'lightness' ? spec(100, 0.1, 1) : channel === 'chroma' ? spec(0.4, 0.001, 3) : spec(360, 0.1, 1)
  return channel === 'hue' ? spec(360, 1, 0) : spec(100, 1, 0)
}
const resolve = (space: Space, channel: string): [Space, string] => [space, channel === 'alpha' || CHANNELS[space].includes(channel) ? channel : CHANNELS[space][0]]
const segments = (space: Space, channel: string) => (channel === 'alpha' ? 1 : space === 'oklch' ? 12 : channel === 'hue' ? 6 : space === 'hsl' && channel === 'lightness' ? 2 : 1)

const EPS = 1e-6
const GRAY = 2e-4
const mod = (a: number, n: number) => ((a % n) + n) % n
function hueOf([r, g, b]: Triple, max: number, d: number) {
  return d <= 0 ? 0 : max === r ? 60 * mod((g - b) / d, 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4)
}
function toHsb(rgb: Triple): Triple {
  const [max, min] = [Math.max(...rgb), Math.min(...rgb)]
  return [hueOf(rgb, max, max - min), max <= 0 ? 0 : ((max - min) / max) * 100, max * 100]
}
function toHsl(rgb: Triple): Triple {
  const [max, min] = [Math.max(...rgb), Math.min(...rgb)]
  const l = (max + min) / 2
  return [hueOf(rgb, max, max - min), max === min ? 0 : ((max - min) / (1 - Math.abs(2 * l - 1))) * 100, l * 100]
}
const fromHsb = ([h, s, b]: Triple): Triple => {
  const f = (n: number) => {
    const k = mod(n + h / 60, 6)
    return (b / 100) * (1 - (s / 100) * Math.min(1, Math.max(0, Math.min(k, 4 - k))))
  }
  return [f(5), f(3), f(1)]
}
const toOklch = (rgb: Triple): Triple => {
  const [l, a, b] = rgbToOklab(rgb.map((c) => c * 255))
  const c = Math.hypot(a, b)
  return [l * 100, c, c < GRAY ? 0 : mod((Math.atan2(b, a) * 180) / Math.PI, 360)]
}
function oklchLinear([L, c, h]: Triple): Triple {
  const [l, a, b] = [L / 100, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z]
}
/** 显示不出来的颜色降低彩度，亮度和色相不变。 */
function fromOklch([l, c, h]: Triple): Triple {
  const inside = (rgb: Triple) => rgb.every((v) => v >= -1e-6 && v <= 1 + 1e-6)
  let linear = oklchLinear([l, c, h])
  if (!inside(linear)) {
    let [low, high] = [0, c]
    for (let i = 0; i < 20; i++) {
      const mid = (low + high) / 2
      if (inside(oklchLinear([l, mid, h]))) low = mid
      else high = mid
    }
    linear = oklchLinear([l, low, h])
  }
  return linear.map((v) => fromLinear(Math.min(1, Math.max(0, v)))) as Triple
}

export class Model {
  rgb: Triple
  alpha: number
  hsl: Triple
  hsb: Triple
  oklch: Triple
  constructor(rgb: Triple, alpha: number, before?: Model | null) {
    this.rgb = rgb.map((c) => Math.min(1, Math.max(0, c))) as Triple
    this.alpha = Math.min(1, Math.max(0, alpha))
    this.hsb = toHsb(this.rgb)
    this.hsl = toHsl(this.rgb)
    this.oklch = toOklch(this.rgb)
    if (!before) return
    if (this.hsb[1] < EPS || this.hsb[2] < EPS) this.hsb[0] = before.hsb[0]
    if (this.hsb[2] < EPS) this.hsb[1] = before.hsb[1]
    const flat = this.hsl[2] < EPS || this.hsl[2] > 100 - EPS
    if (this.hsl[1] < EPS || flat) this.hsl[0] = before.hsl[0]
    if (flat) this.hsl[1] = before.hsl[1]
    if (this.oklch[1] < GRAY) this.oklch[2] = before.oklch[2]
  }
  static of([r, g, b, a]: Rgba, before?: Model) {
    return new Model([r / 255, g / 255, b / 255], a, before)
  }
  triple(space: Space): Triple {
    return space === 'rgb' ? (this.rgb.map((c) => c * 255) as Triple) : ([...this[space]] as Triple)
  }
  channel(space: Space, channel: string) {
    return channel === 'alpha' ? this.alpha * 100 : this.triple(space)[CHANNELS[space].indexOf(channel)]
  }
  withTriple(space: Space, t: Triple): Model {
    const rgb = space === 'rgb' ? (t.map((c) => c / 255) as Triple) : space === 'hsl' ? (hslToRgb(t[0], t[1] / 100, t[2] / 100).map((c) => c / 255) as Triple) : space === 'hsb' ? fromHsb(t) : fromOklch(t)
    const next = new Model(rgb, this.alpha, this)
    if (space !== 'rgb') next[space] = t
    return next
  }
  withChannel(space: Space, channel: string, value: number): Model {
    if (!Number.isFinite(value)) return this
    const v = Math.min(specOf(space, channel).max, Math.max(0, value))
    if (channel === 'alpha') return Object.assign(this.withTriple('rgb', this.triple('rgb')), { alpha: v / 100, hsl: this.hsl, hsb: this.hsb, oklch: this.oklch })
    const t = this.triple(space)
    t[CHANNELS[space].indexOf(channel)] = v
    return this.withTriple(space, t)
  }
  get rgba(): Rgba {
    return [...this.rgb.map((c) => Math.round(c * 255)), this.alpha] as Rgba
  }
  css(opaque = false) {
    const [r, g, b, a] = this.rgba
    return formatColor([r, g, b, opaque ? 1 : a])
  }
  /** 报给应用的写法：总带透明度。 */
  get full() {
    return this.hex.length === 7 ? `${this.hex}ff` : this.hex
  }
  /** `#rrggbb`，不透明时省去透明度。 */
  get hex() {
    const [r, g, b, a] = this.rgba
    return '#' + [r, g, b, ...(Math.round(a * 255) === 255 ? [] : [Math.round(a * 255)])].map((c) => c.toString(16).padStart(2, '0')).join('')
  }
  track(space: Space, channel: string, t: number): string {
    const v = specOf(space, channel).max * t
    if (channel === 'alpha') return this.withChannel(space, channel, v).css()
    if (channel === 'hue' && (space === 'hsb' || space === 'hsl')) return this.withTriple(space, [v, 100, space === 'hsb' ? 100 : 50]).css(true)
    return this.withChannel(space, channel, v).css(true)
  }
  format(format: string) {
    if (!format || format === 'hex') return this.hex
    const alpha = Math.round(this.alpha * 255) === 255 ? '' : ` / ${decimal(this.alpha, 2)}`
    if (format === 'rgb') return `rgb(${this.rgb.map((c) => Math.round(c * 255)).join(' ')}${alpha})`
    if (format === 'oklch') return `oklch(${decimal(this.oklch[0], 1)}% ${decimal(this.oklch[1], 3)} ${decimal(this.oklch[2], 1)}${alpha})`
    const [a, b, c] = format === 'hsb' ? this.hsb : this.hsl
    return `${format}(${decimal(a, 1)} ${decimal(b, 1)}% ${decimal(c, 1)}%${alpha})`
  }
}
const read = (text: any): Rgba | null => (text == null ? null : parseColor(String(text), (name) => tokenText(name, env.dark)))
const hexOf = (c: Rgba) => Model.of(c).hex
/** 用户敲的颜色：CSS 写法、不带 `#` 的十六进制、`hsb()`。 */
export function parseInput(text: string, before: Model): Model | null {
  const t = text.trim()
  const css = read(t) || (/^([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(t) ? read('#' + t) : null)
  if (css) return Model.of(css, before)
  const m = /^hsb\(\s*([\d.]+)[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?\s*(?:\/\s*([\d.]+)(%?)\s*)?\)$/i.exec(t)
  if (!m) return null
  const next = before.withTriple('hsb', [mod(Number(m[1]), 360), Math.min(100, Number(m[2])), Math.min(100, Number(m[3]))])
  next.alpha = m[4] === undefined ? 1 : Math.min(1, Number(m[4]) / (m[5] ? 100 : 1))
  return next
}

interface Picker { model: Signal<Model>; disabled: () => boolean; set(next: Model): boolean; end(): void }
const PickerContext = context<Picker | null>(null)
const BLACK: Rgba = [0, 0, 0, 1]
function find(name: string): Picker {
  const picker = PickerContext()
  if (picker) return picker
  warnOnce(`color:${name}`, `${name} 不在 ColorPicker 里，选的颜色没有去处`)
  const model = signal(Model.of(BLACK))
  return { model, disabled: () => false, set: (next) => (model.set(next), true), end() {} }
}

export function ColorPicker(props: Props) {
  const model = signal(Model.of(read(untracked(() => props.value ?? props.defaultValue)) || BLACK))
  // 报出去的颜色原样回来时，不拿它重算：十六进制比模型粗。
  const reported: string[] = []
  effect(() => {
    const color = read(props.value)
    if (!color) return
    const hex = hexOf(color)
    const at = reported.indexOf(hex)
    if (at >= 0) return void reported.splice(0, at + 1)
    reported.length = 0
    untracked(() => {
      if (hex !== model().hex) model.set(Model.of(color, model()))
    })
  })
  const emit = (name: 'onChange' | 'onChangeEnd') => {
    const now = untracked(model)
    const formatted = now.format(untracked(() => props.format))
    if (reported.length > 30) reported.shift()
    const back = read(formatted)
    reported.push(now.hex, ...(back && hexOf(back) !== now.hex ? [hexOf(back)] : []))
    props[name]?.({ value: now.full, formatted })
  }
  const picker: Picker = {
    model, disabled: () => !!props.disabled,
    set(next) {
      const now = untracked(model)
      if (String([next.hsb, next.hsl, next.oklch, next.alpha]) === String([now.hsb, now.hsl, now.oklch, now.alpha])) return false
      model.set(next)
      emit('onChange')
      return true
    },
    end: () => emit('onChangeEnd'),
  }
  return host(props, { disabled: () => !!props.disabled }, PickerContext.Provider({ value: picker, get children() { return props.children } }))
}

/** 滑块的键：`x`、`y` 是左右、上下走几步；Shift 和翻页一次十步。 */
const thumbKeys = (x: (by: number) => void, y: (by: number) => void) => ({
  right: () => x(1), left: () => x(-1), up: () => y(1), down: () => y(-1),
  'shift+right': () => x(10), 'shift+left': () => x(-10), 'shift+up': () => y(10), 'shift+down': () => y(-10),
  pageup: () => y(10), pagedown: () => y(-10),
})
const pct = (f: number) => `${+(f * 100).toFixed(3)}%`

export function ColorArea(props: Props) {
  const picker = find('ColorArea')
  const disabled = () => !!props.disabled || picker.disabled()
  const at = (channel: string) => picker.model().channel('hsb', channel) / 100
  let from = { x: 0, y: 0 }
  let size = { width: 0, height: 0 }
  /** 从右到左：饱和度从右边开始。 */
  let mirrored = false
  const place = (x: number, y: number) => {
    if (!size.width || !size.height || untracked(disabled)) return
    const now = untracked(picker.model)
    const cut = (f: number) => Math.round(Math.min(1, Math.max(0, f)) * 100)
    picker.set(now.withTriple('hsb', [now.hsb[0], cut(mirrored ? 1 - x / size.width : x / size.width), cut(1 - y / size.height)]))
  }
  let node: Node = null
  const shade = (to: string) => `linear-gradient(to bottom,rgba(0,0,0,0),#000),linear-gradient(to ${to},#fff,rgba(255,255,255,0))`
  const hue = () => new Model([0, 0, 0], 1).withTriple('hsb', [picker.model().hsb[0], 100, 100]).css(true)
  const nudge = (x: number, y: number) => {
    const now = picker.model()
    const [hue, s, b] = now.triple('hsb')
    const cut = (v: number) => Math.min(100, Math.max(0, Math.round(v)))
    picker.set(now.withTriple('hsb', [hue, cut(s + x), cut(b + y)]))
    picker.end()
  }
  const thumb = part({
    ...look(props, 'thumb'), disabled, focusable: true, role: 'adjustable', accessibilityLabel: () => props.accessibilityLabel,
    accessibilityValue: () => ({ min: 0, max: 100, now: picker.model().hsb[2], text: picker.model().hex }),
    __base: () => ({ position: 'absolute', pointerEvents: 'none', translate: ['-50%', '-50%'], left: pct(at('saturation')), top: pct(1 - at('brightness')), __rtl: { left: pct(1 - at('saturation')) }, ...(props.fillThumb ? { backgroundColor: picker.model().css(true) } : {}) }),
  })
  onKeys(thumb, thumbKeys((by) => nudge(by, 0), (by) => nudge(0, by)))
  node = host(
    props,
    {
      disabled, skip: { accessibilityLabel: 1 },
      ...grab({
        enabled: () => !disabled(), rail: () => node,
        start(p, box) {
          from = p
          size = box
          mirrored = rtlAbove(node)
          place(p.x, p.y)
        },
        move: (d) => place(from.x + d.x, from.y + d.y),
        end: () => void (untracked(disabled) || picker.end()),
      }),
    },
    part({ ...look(props, 'panel'), __states: () => bits({ disabled: disabled() }), __base: () => ({ ...FILL, overflow: 'hidden', pointerEvents: 'none', backgroundColor: hue(), backgroundImage: shade('right'), __rtl: { backgroundImage: shade('left') } }) }),
    thumb,
  )
  return node
}

/** 透明部分后面的格子。 */
const checkerboard = (props: Props, swatch: boolean) =>
  show(() => props.checkerboardColor, () =>
    part({
      __base: () => {
        const color = props.checkerboardColor
        const cell = Math.max(1, props.checkerboardSize ?? 4)
        return { ...FILL, pointerEvents: 'none', backgroundImage: `conic-gradient(transparent 25%,${color} 0 50%,transparent 0 75%,${color} 0)`, backgroundSize: `${cell * 2}px ${cell * 2}px`, ...(swatch ? { borderRadius: 'inherit' } : {}) }
      },
    }))

export function ColorSlider(props: Props) {
  const picker = find('ColorSlider')
  const disabled = () => !!props.disabled || picker.disabled()
  const pair = () => resolve(props.colorSpace ?? 'hsb', props.channel ?? 'hue')
  const vertical = () => props.axis === 'vertical'
  const spec = () => specOf(...pair())
  const value = () => picker.model().channel(...pair())
  const fraction = () => Math.min(1, Math.max(0, value() / spec().max))
  effect(() => {
    const [space, channel] = [props.colorSpace ?? 'hsb', props.channel ?? 'hue']
    if (resolve(space, channel)[1] !== channel) warnOnce(`channel:${space}/${channel}`, `ColorSlider：${space} 没有 ${channel} 通道`)
  })
  let track: Node = null
  let from = 0
  let length = 0
  let mirrored = false
  let changed = false
  const setAt = (points: number) => {
    if (length <= 0 || untracked(disabled)) return
    const [[space, channel], { max, step, digits }] = untracked(() => [pair(), spec()] as const)
    const raw = Math.min(1, Math.max(0, points / length)) * max
    const v = Number(Math.min(max, Math.round(raw / step) * step).toFixed(digits))
    changed = picker.set(untracked(picker.model).withChannel(space, channel, v)) || changed
  }
  const gesture = (onThumb: boolean) =>
    grab({
      enabled: () => !disabled(), rail: () => track,
      start(at, box) {
        length = untracked(vertical) ? box.height : box.width
        mirrored = !untracked(vertical) && rtlAbove(track)
        from = onThumb ? untracked(fraction) * length : untracked(vertical) ? length - at.y : mirrored ? length - at.x : at.x
        if (!onThumb) setAt(from)
      },
      move: (d) => setAt(from + (untracked(vertical) ? -d.y : mirrored ? -d.x : d.x)),
      end: () => void (untracked(disabled) || picker.end()),
    })
  const colors = computed(() => {
    const [space, channel] = pair()
    const [n, m] = [segments(space, channel), picker.model()]
    return Array.from({ length: n + 1 }, (_, k) => m.track(space, channel, k / n)).join(',')
  })
  // 轨道在根视图里的位置，滑块按它定位。
  const rail = signal({ x: 0, y: 0, width: 0, height: 0 }, { equals: (a, b) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height })
  track = part(
    { ...look(props, 'track'), __states: () => bits({ disabled: disabled() }), __base: { overflow: 'hidden', pointerEvents: 'none' }, onLayout: ({ bounds }: any) => rail.set({ ...bounds.origin, ...bounds.size }) },
    checkerboard(props, false),
    part({ __base: () => ({ ...FILL, backgroundImage: `linear-gradient(to ${vertical() ? 'top' : 'right'},${colors()})`, __rtl: vertical() ? {} : { backgroundImage: `linear-gradient(to left,${colors()})` } }) }),
  )
  const thumb = part({
    ...look(props, 'thumb'), disabled, focusable: true, role: 'adjustable', accessibilityLabel: () => props.accessibilityLabel,
    accessibilityValue: () => ({ min: 0, max: spec().max, now: value(), text: decimal(value(), spec().digits) }),
    __base: () => {
      const [r, f] = [rail(), fraction()]
      const fill = props.fillThumb ? { backgroundColor: picker.model().css(pair()[1] !== 'alpha') } : {}
      return { position: 'absolute', translate: ['-50%', '-50%'], ...(vertical() ? { top: r.y + (1 - f) * r.height, left: r.x + r.width / 2 } : { left: r.x + f * r.width, top: r.y + r.height / 2, __rtl: { left: r.x + (1 - f) * r.width } }), ...fill }
    },
    ...gesture(true),
  })
  const put = (to: number) => {
    const [[space, channel], { max, digits }] = [pair(), spec()]
    picker.set(picker.model().withChannel(space, channel, Number(Math.min(max, Math.max(0, to)).toFixed(digits))))
    picker.end()
  }
  const nudge = (by: number) => put(value() + by * spec().step)
  onKeys(thumb, { ...thumbKeys(nudge, nudge), home: () => put(0), end: () => put(spec().max) }, { fixed: untracked(vertical) })
  return host(props, { disabled, skip: { accessibilityLabel: 1 }, ...gesture(false) }, track, thumb)
}

export function ColorField(props: Props) {
  const picker = find('ColorField')
  const disabled = () => !!props.disabled || picker.disabled()
  const draft = signal<string | null>(null)
  const pair = () => (props.channel ? resolve(props.colorSpace ?? 'hsb', props.channel) : null)
  const written = () => {
    const p = pair()
    return p ? decimal(picker.model().channel(...p), specOf(...p).digits) : picker.model().format(props.format)
  }
  const commit = () => {
    const text = untracked(draft)
    if (text === null) return
    draft.set(null)
    if (untracked(disabled)) return
    const next = untracked(pair) ? null : parseInput(text, untracked(picker.model))
    if (next) picker.set(next)
    picker.end()
  }
  return host(props, {
    tag: 'input', disabled, value: () => draft() ?? written(), placeholder: () => props.placeholder ?? '', keyboardType: () => (pair() ? 'decimal-pad' : 'default'), accessibilityLabel: () => props.accessibilityLabel,
    onChange: ({ value }: any) => {
      if (untracked(disabled)) return
      draft.set(value)
      const p = untracked(pair)
      const n = Number(value.trim())
      if (p && value.trim() && Number.isFinite(n)) picker.set(untracked(picker.model).withChannel(...p, n))
    },
    onBlur: commit,
    onSubmit: commit,
  })
}

export function ColorSwatch(props: Props) {
  const picker = PickerContext()
  const disabled = () => !!props.disabled || !!picker?.disabled()
  const given = () => read(props.color)
  const shown = () => given() || picker?.model().rgba || BLACK
  return host(
    props,
    {
      disabled, role: 'button', focusable: () => !!given(), __base: { overflow: 'hidden' }, accessibilityLabel: () => props.accessibilityLabel ?? hexOf(shown()),
      accessibilityState: () => ({ selected: !!given() && !!picker && hexOf(given()) === picker.model().hex }), selectedStyle: () => props.selectedStyle,
      onPress: () => {
        const color = untracked(given)
        if (!color || untracked(disabled)) return
        if (picker) {
          picker.set(Model.of(color, untracked(picker.model)))
          picker.end()
        }
        props.onPress?.({ color: Model.of(color).full })
      },
    },
    checkerboard(props, true),
    part({ __base: () => ({ ...FILL, pointerEvents: 'none', borderRadius: 'inherit', backgroundColor: formatColor(shown()) }) }),
    () => props.children,
  )
}

/** 官方在没有屏幕取色的平台上禁用它，小程序也没有。 */
export const ColorEyeDropper = (props: Props) => host(props, { disabled: true, role: 'button', accessibilityLabel: () => props.accessibilityLabel }, () => props.children)
