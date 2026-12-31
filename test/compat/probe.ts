// 打进用例应用里的检查程序：用 weapp.json 的 `host` 模块带进去，和应用用同一份运行时。
// 选择器按官方的规则在节点树上找（nsh-compat 的 `apps.rs`），找到以后量页面上真正画出来的结果。

import { emit, isNode, type Node } from '../../src/runtime/core/node.ts'
import { blur, focus, focused, isStop, keyboard, moved } from '../../src/runtime/core/focus.ts'
import { env, islands, live, pending, revision, root, setStates } from '../../src/runtime/core/tree.ts'
import { screenOf, stacks } from '../../src/runtime/services/pages.ts'
import { statusBar } from '../../src/runtime/services/status-bar.ts'
import { hostEvent } from '../../src/runtime/services/host.ts'
import { batch } from '../../src/runtime/core/reactive.ts'
import { STATE } from '../../src/runtime/style/tailwind.ts'

const page = globalThis as any
const { document, getComputedStyle, DOMMatrix } = page

// 找节点 ----------------------------------------------------------------------

const isText = (node: Node | null) => node?.tag === 'text'
/** 段落里嵌套的文字不是单独的视图。 */
const isView = (node: Node) => node.tag !== 'raw' && !(isText(node) && isText(node.parent))
/** 官方的文字是变过大小写的。 */
const CASES: Record<string, (v: string) => string> = { uppercase: (v) => v.toUpperCase(), lowercase: (v) => v.toLowerCase(), capitalize: (v) => v.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) }
const wordsIn = (node: Node): string => {
  if (node.tag !== 'raw') return node.children.map(wordsIn).join('')
  const text = String(node.props.text ?? '')
  return CASES[inherited(node.parent, 'textTransform')]?.(text) ?? text
}
const textOf = (node: Node) => (isText(node) ? wordsIn(node) : null)
/** 段落里的视图算段落的子节点，不管隔着几层嵌套的文字。 */
const inside = (node: Node): Node[] => node.children.flatMap((n) => (isView(n) ? [n] : n.tag === 'raw' ? [] : inside(n)))
/** 按画的先后：`zIndex` 高的在后面。 */
const views = (node: Node): Node[] => {
  const level = (n: Node) => Number(n.sheet?.zIndex) || 0
  return inside(node).sort((a, b) => level(a) - level(b))
}

/** `shown`：看得到的；`attached`：加上藏起来的；`all`：再加上被盖住的屏。 */
type Reach = 'shown' | 'attached' | 'all'
function walk(reach: Reach): Node[] {
  const out: Node[] = []
  const visit = (node: Node) => {
    if (node !== root) {
      if (!node.mounted || (reach === 'shown' && node.sheet?.visibility === 'hidden' && node.tag !== 'screen')) return
      out.push(node)
    }
    const list = views(node)
    if (node.tag !== 'stack') return list.forEach(visit)
    const screens = list.filter((n) => n.tag === 'screen' && !screenOf(n).popped)
    ;(reach === 'all' ? screens : screens.slice(-1)).forEach(visit)
  }
  if (root) visit(root)
  const top = out.filter((n) => n.tag === 'modal').pop()
  if (!top) return out
  const within = (n: Node | null): boolean => !!n && (n === top || within(n.parent))
  return [...out.filter(within), ...out.filter((n) => !within(n))]
}

function select(selector: string, reach: Reach): Node | null {
  const [, kind, want] = /^(\w+):([^]*)$/.exec(selector) || []
  if (kind === 'parent') return select(want, reach)?.parent || null
  if (kind === 'below') {
    const node = select(want, reach)
    const siblings = node?.parent ? views(node.parent) : []
    return siblings[siblings.indexOf(node) - 1] || null
  }
  if (kind === 'scroll') {
    for (let n = select(want, reach)?.parent; n; n = n.parent) if (n.tag === 'scroll') return n
    return null
  }
  const test: Record<string, (n: Node) => boolean> = {
    id: (n) => n.props.testID === want,
    label: (n) => n.props.accessibilityLabel === want,
    text: (n) => textOf(n)?.trim() === want,
    span: (n) => !!textOf(n)?.includes(want),
    node: (n) => n.id === Number(want),
  }
  return walk(reach).find(test[kind]) || null
}
const shown = (selector: string) => {
  const node = select(selector, 'shown')
  return node === root || walk('shown').includes(node) ? node : null
}
const view = (selector: string) => shown(selector) || select(selector, 'attached') || select(selector, 'all')

/** `span:<字>` 落在哪一段文字里：最里面的那个 `<Text>`。 */
function runOf(node: Node, want: string): Node {
  let left = textOf(node).indexOf(want)
  let found = node
  for (;;) {
    let inner: Node | null = null
    for (const child of found.children) {
      const { length } = wordsIn(child)
      if (left < length) {
        if (child.tag !== 'raw') inner = child
        break
      }
      left -= length
    }
    if (!inner) return found
    found = inner
  }
}

// 页面上的元素 ----------------------------------------------------------------

/** 组件里的编号带着组件的前缀。后开的页面在后面。 */
const elementAt = (id: string) => document.getElementById(id) || document.querySelector(`[id$="--${id}"]`)
const elementOf = (node: Node | null) => (node ? elementAt(`n${node.id}`) : null)
const rectOf = (node: Node) => {
  const b = elementOf(node)?.getBoundingClientRect()
  return b && { x: b.x, y: b.y, width: b.width, height: b.height }
}
const turned = (el: any, stop: any) => {
  for (let e = el; e && e !== stop?.parentElement; e = e.parentElement) if (e.nodeType === 1 && getComputedStyle(e).transform !== 'none') return true
  return false
}

/** 嵌套的文字里的视图，上级是整个段落。 */
const paragraphOf = (node: Node): Node => (isText(node) && isText(node.parent) ? paragraphOf(node.parent) : node)
/** 相对上级的位置和大小，不算变换和滚动，和官方的 `frame` 一样。`snapped`：官方把四条边对齐到整像素。 */
function frameOf(node: Node): { box: number[]; slack: number; snapped?: number[] } | null {
  const at = boxOf(node)
  // 倒过来的列表：小程序把整个列表上下翻转，官方是从下往上排。
  const flipped = at && [node.parent, node.parent?.parent].some((n) => n?.own?.flip) && elementOf(node.parent.own?.flip ? node.parent.children[0] : node.parent)
  return flipped ? { box: [at.box[0], flipped.offsetHeight - at.box[1] - at.box[3], at.box[2], at.box[3]], slack: at.slack } : at
}
function boxOf(node: Node): { box: number[]; slack: number; snapped?: number[] } | null {
  const el = elementOf(node)
  if (!el) return null
  const own = getComputedStyle(el)
  if (own.display === 'none') return { box: [0, 0, 0, 0], slack: 0.5 }
  // 文字里的视图跟着基线：浏览器的基线只落在整像素上。
  const slack = isText(node.parent) ? 1.01 : 0.5
  const outer = node.away || !node.parent || own.position === 'fixed' ? null : elementOf(paragraphOf(node.parent))
  if (!turned(el, outer)) {
    const a = el.getBoundingClientRect()
    if (!outer) return { box: [a.x, a.y, a.width, a.height], slack }
    const b = outer.getBoundingClientRect()
    const [x, y] = [b.x - outer.scrollLeft, b.y - outer.scrollTop]
    const on = Math.round
    return { box: [a.x - x, a.y - y, a.width, a.height], slack, snapped: [on(a.x) - on(x), on(a.y) - on(y), on(a.right) - on(a.x), on(a.bottom) - on(a.y)] }
  }
  // 有变换时用布局里的数，浏览器只给整数。
  let [x, y] = [0, 0]
  let e = el
  for (; e && e !== outer && !(outer && !outer.contains(e)); e = e.offsetParent) {
    x += e.offsetLeft + (e === el ? 0 : e.clientLeft)
    y += e.offsetTop + (e === el ? 0 : e.clientTop)
  }
  if (outer && e === outer) {
    x += outer.clientLeft
    y += outer.clientTop
  } else if (outer) {
    x -= outer.offsetLeft
    y -= outer.offsetTop
  }
  return { box: [x, y, el.offsetWidth, el.offsetHeight], slack: 1.01 }
}
function originOf(node: Node): number[] | null {
  let [x, y] = [0, 0]
  for (let n = node; n; n = n.away ? null : n.parent) {
    const at = frameOf(n)
    if (!at) return null
    x += at.box[0]
    y += at.box[1]
  }
  return [x, y]
}

// 样式 ------------------------------------------------------------------------

const hex = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')
/** 浏览器给的颜色 → `#rrggbbaa`。 */
function colorText(css: string): string {
  const srgb = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/.exec(css)
  if (srgb) return `#${[srgb[1], srgb[2], srgb[3]].map((v) => hex(Number(v) * 255)).join('')}${hex(Number(srgb[4] ?? 1) * 255)}`
  const m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(css)
  return m ? `#${hex(+m[1])}${hex(+m[2])}${hex(+m[3])}${hex(Number(m[4] ?? 1) * 255)}` : css
}
/** 浏览器把透明度存成两位小数，差一级算相同。 */
const near = (a: string, b: string) => a === b || (/^#\w{8}$/.test(a) && /^#\w{8}$/.test(b) && [1, 3, 5, 7].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1))
/** 一段 CSS 里的颜色和数都写成一样的。 */
const plainCss = (css: string) => css.replace(/rgba?\([^)]*\)|color\(srgb [^)]*\)/g, colorText).replace(/-?\d*\.\d+/g, (n) => String(+Number(n).toFixed(2)))
/** 脚本里的长度不带单位。 */
const withPx = (text: string) => text.replace(/(^|[\s,(])(-?\d+(?:\.\d+)?)(?=$|[\s,)])/g, (_, a, n) => `${a}${n}px`)

const px = (v: string) => `${v}px`
const same = (v: string) => v
const list = (v: string) => v.replace(/, /g, ' ')
/** 样式的名字 → [CSS 属性, 脚本里的写法怎么变成 CSS]。两边都让浏览器算一遍再比。 */
const CSS: Record<string, [string[], (v: string) => string]> = {
  borderRadius: [['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'], px],
  borderWidth: [['border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width'], px],
  borderColor: [['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'], same],
  borderStyle: [['border-top-style'], same],
  fontSize: [['font-size'], px],
  lineHeight: [['line-height'], (v) => (v === '0' ? '1.2' : `${v}px`)],
  letterSpacing: [['letter-spacing'], (v) => (v === '0' ? 'normal' : `${v}px`)],
  textDecorationThickness: [['text-decoration-thickness'], px],
  textUnderlineOffset: [['text-underline-offset'], px],
  textShadowColor: [['text-shadow'], same],
  fontVariant: [['font-variant'], (v) => list(v) || 'normal'],
  fontFeatureSettings: [['font-feature-settings'], (v) => v || 'normal'],
  fontVariationSettings: [['font-variation-settings'], (v) => v || 'normal'],
  outlineWidth: [['outline-width'], px],
  outlineOffset: [['outline-offset'], px],
  transform: [['transform'], (v) => v.replace(/(translate[XY]?|perspective)\(([^)]*)\)/g, (_, name, args) => `${name}(${withPx(args)})`)],
  transformOrigin: [['transform-origin'], withPx],
  boxShadow: [['box-shadow'], withPx],
  filter: [['filter'], (v) => v.replace(/(blur|drop-shadow)\(([^)]*)\)/g, (_, name, args) => `${name}(${withPx(args)})`)],
  backdropFilter: [['backdrop-filter'], (v) => v.replace(/blur\(([^)]*)\)/g, (_, args) => `blur(${withPx(args)})`)],
  backgroundImage: [['background-image'], withPx],
  maskImage: [['mask-image'], withPx],
  clipPath: [['clip-path'], (v) => v.replace(/^(\w+)\(([^]*)\)$/, (_, name, args) => `${name}(${withPx(args)})`)],
  transitionDuration: [['transition-duration'], (v) => `${v}ms`],
  transitionDelay: [['transition-delay'], (v) => `${v}ms`],
  animationDuration: [['animation-duration'], (v) => `${v}ms`],
  animationDelay: [['animation-delay'], (v) => `${v}ms`],
  animationName: [['animation-name'], (v) => `nsh-${v}`],
  writingDirection: [['direction'], (v) => (v === 'auto' ? 'ltr' : v)],
}
/** 直接同名的。 */
for (const key of ['backgroundColor', 'color', 'opacity', 'fontWeight', 'fontStyle', 'textTransform', 'textDecorationLine', 'textDecorationColor', 'textDecorationStyle', 'outlineColor', 'outlineStyle', 'mixBlendMode', 'visibility', 'overflow', 'backfaceVisibility', 'transitionTimingFunction', 'animationTimingFunction', 'animationIterationCount',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']) {
  CSS[key] = [[key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())], /(Width|Radius)$/.test(key) ? px : same]
}
const CURVES: Record<string, string> = { ease: 'cubic-bezier(0.25, 0.1, 0.25, 1)', linear: 'cubic-bezier(0, 0, 1, 1)', 'ease-in': 'cubic-bezier(0.42, 0, 1, 1)', 'ease-out': 'cubic-bezier(0, 0, 0.58, 1)', 'ease-in-out': 'cubic-bezier(0.42, 0, 0.58, 1)' }

let bench: any = null
/** 让浏览器算 `css`，得到和 `getComputedStyle` 一样的写法。 */
function computed(el: any, names: string[], css: string): string[] {
  bench ||= document.body.appendChild(document.createElement('div'))
  const own = getComputedStyle(el)
  bench.style.cssText = `position:fixed;left:-9999px;top:0;box-sizing:border-box;width:${el.offsetWidth}px;height:${el.offsetHeight}px;border:0 solid;outline-style:solid;color:${own.color}`
  for (const name of names) bench.style.setProperty(name, css)
  const style = getComputedStyle(bench)
  return names.map((name) => bench.style.getPropertyValue(name) ? style.getPropertyValue(name) : `浏览器不认识 ${css}`)
}
const SIDES: Record<string, string> = { 'to top': '0deg', 'to right': '90deg', 'to bottom': '180deg', 'to left': '270deg' }
const normal = (name: string, value: string) => {
  if (name.endsWith('timing-function')) return CURVES[value] || value
  if (name === 'visibility') return value === 'collapse' ? 'hidden' : value
  return plainCss(value).replace(/\((to (?:top|right|bottom|left)), /g, (_, side) => `(${SIDES[side]}, `).replace(/linear-gradient\((?=#)/g, 'linear-gradient(180deg, ')
}

/** 写在元素上的一段 CSS（浏览器算完就看不出原来写法的）。 */
const inlineOf = (node: Node, name: string) => new RegExp(`(?:^|;)${name}:([^;]*)`).exec(String((node.data as any)?.s || ''))?.[1]

const GROUPS: [string, string][] = [['colors', 'background-color'], ['opacity', 'opacity'], ['transform', 'transform'], ['shadow', 'box-shadow'], ['shape', 'border-radius'], ['clip-path', 'clip-path']]
/** 微信里另有写法的：直接从页面数据里取，写成脚本的样子。 */
const SPECIAL: Record<string, (node: Node, el: any, want: string) => string | undefined> = {
  pointerEvents: (node) => node.sheet.pointerEvents ?? 'auto',
  numberOfLines(node, el) {
    const style = getComputedStyle(el)
    return style.webkitLineClamp !== 'none' ? style.webkitLineClamp : style.whiteSpace === 'nowrap' ? '1' : '0'
  },
  /** 不限行数时看不出来。 */
  textOverflow: (node, el, want) => (node.sheet.numberOfLines ? getComputedStyle(el).textOverflow : String(node.sheet.textOverflow ?? want)),
  /** 官方只有左右，`start`、`end` 按方向算好。 */
  textAlign(_, el, want) {
    const { textAlign, direction } = getComputedStyle(el)
    if (want === 'auto') return textAlign === 'start' ? want : textAlign
    return textAlign === 'start' || textAlign === 'end' ? ((textAlign === 'start') === (direction === 'ltr') ? 'left' : 'right') : textAlign
  },
  userSelect: (node) => ((node.data as any)?.z ? 'text' : 'none'),
  transitionProperty(node, el) {
    const own = getComputedStyle(el)
    // 时长是 0 时不过渡，运行时不发：看应用写的。
    if (own.transitionDuration === '0s') return ({ boxShadow: 'shadow', borderRadius: 'shape' } as any)[node.sheet.transitionProperty] || (GROUPS.every(([group]) => String(node.sheet.transitionProperty).includes({ shadow: 'shadow', shape: 'borderRadius' }[group] || group)) ? 'all' : String(node.sheet.transitionProperty ?? 'all'))
    const names = own.transitionProperty.split(', ')
    if (names[0] === 'none') return 'none'
    const found = GROUPS.filter(([, name]) => names.includes(name)).map(([group]) => group)
    return found.length === GROUPS.length ? 'all' : found.join(', ')
  },
  textShadowOffset: (_, el, want) => shadowPart(el, 'offset', want),
  textShadowRadius: (_, el, want) => shadowPart(el, 'radius', want),
  textShadowColor: (_, el, want) => shadowPart(el, 'color', want),
  /** 测试页面把字体都换掉了，看应用给的名字。 */
  fontFamily: (node) => inherited(node, 'fontFamily'),
  placeholderColor: (node) => cssColor(/color:([^;]*)/.exec((node.data as any)?.f?.pc || '')?.[1]),
  caretColor: (node) => cssColor((node.data as any)?.f?.cc),
  // 图片取回来以后才画蒙版。
  tintColor: (node) => cssColor(/background-color:([^;]*)/.exec((node.data as any)?.m?.t || '')?.[1] ?? node.sheet.tintColor),
}
const inherited = (node: Node, key: string) => {
  for (let n = node; n; n = n.parent) if (n.sheet?.[key] !== undefined) return String(n.sheet[key])
  return undefined
}
const cssColor = (css: string | undefined) => (css ? colorText(computed(document.body, ['color'], css)[0]) : undefined)
/** 官方的文字只有一层阴影，小程序每一层都画：有一层对得上就算。 */
function shadowPart(el: any, part: 'color' | 'offset' | 'radius', want: string) {
  const layers = [...String(getComputedStyle(el).textShadow).matchAll(/(rgba?\([^)]*\)|color\([^)]*\)) (\S+)px (\S+)px (\S+)px/g)].map((m) => ({ color: colorText(m[1]), offset: `width=${+m[2]} height=${+m[3]}`, radius: String(+m[4]) }))
  return (layers.find((layer) => near(layer[part], want)) || layers[0])?.[part]
}

/** 图片在框里的位置：`left 50% top 0%`。 */
function positionOf(node: Node, want: string): string | undefined {
  const css = node.sheet.objectPosition
  const [a] = computed(document.body, ['object-position'], css === undefined ? '50% 50%' : String(css))
  const [b] = computed(document.body, ['object-position'], withPx(want))
  return a === b ? want : a
}

const WORDS = new Set(['color', 'fontSize', 'fontWeight', 'fontFamily', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textTransform', 'textDecorationLine', 'textDecorationColor', 'textDecorationStyle', 'textDecorationThickness', 'textUnderlineOffset', 'fontVariant', 'fontFeatureSettings', 'fontVariationSettings', 'writingDirection'])
/** 微信没有、运行时也没有发给页面的样式。 */
export const NO_STYLE = ['cursor', 'selectionColor', 'borderCurve', 'accentColor', 'glassEffect', 'animationFrameRate']

function style(selector: string, key: string, want: string): string | null {
  const found = view(selector)
  if (!found) return '没有这个视图'
  const node = selector.startsWith('span:') && WORDS.has(key) ? runOf(found, selector.slice(5)) : found
  let el = elementOf(node)
  if (!el) return '没有画出来'
  if (node.tag === 'input' && WORDS.has(key)) el = el.querySelector('input,textarea') || el
  if (NO_STYLE.includes(key)) return `小程序没有 ${key}`
  if (key === 'objectPosition') {
    const at = positionOf(node, want)
    return at === want ? null : `${key} 是 ${at}`
  }
  if (SPECIAL[key]) {
    const got = SPECIAL[key](node, el, want)
    return got !== undefined && near(got, want) ? null : `${key} 是 ${got}`
  }
  if (!CSS[key]) return `检查程序不认识样式 ${key}`
  const [names, toCss] = CSS[key]
  const own = getComputedStyle(el)
  const got = names.map((name) => normal(name, own.getPropertyValue(name)))
  // 没有线的边框宽度是 0，官方那边线的样式仍是默认的 `solid`。
  if (key === 'borderStyle' && got[0] === 'none') got[0] = 'solid'
  if (key === 'outlineWidth' && own.outlineStyle === 'none') got[0] = '0px'
  if (/^transitionTiming/.test(key) && own.transitionDuration === '0s') got[0] = normal(names[0], String(node.sheet.transitionTimingFunction ?? got[0]))
  const wanted = computed(el, names, toCss(want)).map((v, i) => normal(names[i], v))
  if (key === 'transform') return sameMatrix(got[0], wanted[0]) || sameMatrix(deepened(node, el, got[0]), wanted[0]) ? null : `transform 是 ${inlineOf(node, 'transform') || 'none'}`
  if (key === 'animationName') return got[0].replace(/^.*(nsh-)/, '$1') === toCss(want) ? null : `animationName 是 ${got[0]}`
  const fits = got.map((v, i) => near(v, wanted[i]) || sameNumber(v, wanted[i]))
  // 四个角不一样时，官方的 `borderRadius` 是没有单独写的角用的那个。
  if (key === 'borderRadius' ? fits.some(Boolean) : fits.every(Boolean)) return null
  return `${key} 是 ${[...new Set(got)].join(' / ')}，要 ${[...new Set(wanted)].join(' / ')}`
}
const sameNumber = (a: string, b: string) => /^-?[\d.]+(px|ms|s)?$/.test(a) && a.replace(/[\d.-]+/, '') === b.replace(/[\d.-]+/, '') && Math.abs(parseFloat(a) - parseFloat(b)) < 0.02
/** 官方把上级的透视算进自己的变换里，小程序写在上级上。 */
function deepened(node: Node, el: any, own: string) {
  const outer = elementOf(node.parent)
  const { perspective, perspectiveOrigin } = getComputedStyle(outer || el)
  if (perspective === 'none') return own
  const [px, py] = perspectiveOrigin.split(' ').map(parseFloat)
  const [ox, oy] = getComputedStyle(el).transformOrigin.split(' ').map(parseFloat)
  const [left, top] = el.offsetParent === outer ? [0, 0] : [outer.offsetLeft, outer.offsetTop]
  const [x, y] = [px - (el.offsetLeft - left) - ox, py - (el.offsetTop - top) - oy]
  return `translate(${x}px, ${y}px) perspective(${perspective}) translate(${-x}px, ${-y}px) ${own === 'none' ? '' : own}`
}
function sameMatrix(a: string, b: string) {
  const [m, n] = [a, b].map((t) => new DOMMatrix(t === 'none' ? '' : t).toFloat64Array())
  return [...m].every((v: number, i: number) => Math.abs(v - n[i]) < 0.02)
}

function noStyle(selector: string, key: string): string | null {
  const node = view(selector)
  if (!node) return '没有这个视图'
  const el = elementOf(node)
  if (NO_STYLE.includes(key)) return null
  if (SPECIAL[key] || WORDS.has(key) || key === 'objectPosition') return node.sheet[key] === undefined ? null : `${key} 是 ${node.sheet[key]}`
  const [names] = CSS[key] || []
  if (!names) return `检查程序不认识样式 ${key}`
  const own = getComputedStyle(el)
  const blank = computed(el, names, 'initial')
  const got = names.map((name) => own.getPropertyValue(name))
  if (/Width$/.test(key) && got.every((v) => v === '0px')) return null
  // 四边不一样时，官方没有合在一起的这一项。
  if (names.length > 1 && got.some((v) => v !== got[0])) return null
  // 没有边框时，边框的颜色和样式看不出来。
  if (/^(border|outline).*(Color|Style)$/.test(key)) return node.sheet[key] === undefined && names.every((_, i) => node.sheet[`border${['Top', 'Right', 'Bottom', 'Left'][i]}Color`] === undefined) ? null : `${key} 是 ${got}`
  return got.every((v, i) => v === blank[i] || (key === 'outlineWidth' && own.outlineStyle === 'none')) ? null : `${key} 是 ${got}`
}

// 属性 ------------------------------------------------------------------------

const attr = (el: any, name: string) => el?.getAttribute(`aria-${name}`) ?? undefined
/** 官方的角色 → 小程序的 `aria-role`。 */
const ROLES: Record<string, string> = { image: 'img', imagebutton: 'button', header: 'heading', adjustable: 'slider', search: 'searchbox', cell: 'gridcell', splitter: 'separator' }
const flat = (value: Record<string, any>) => Object.entries(value).filter(([, v]) => v !== undefined && v !== false && v !== '').map(([k, v]) => `${k}=${v}`).join(' ') || '{}'
const speaks = (node: Node, el: any) => String(attr(node.tag === 'input' ? el.querySelector('input,textarea') : el, 'label') ?? '').split('，')

/** 编辑器这类组件的名字写在外面，输入框在里面。 */
const field = (key: string, map: (v: any) => any = same) => (node: Node) => {
  const v = (inputIn(node)?.data as any)?.f?.[key]
  return v === undefined ? undefined : String(map(v))
}
const scroller = (key: string, map: (v: any) => any = same) => (node: Node) => {
  const v = (node.data as any)?.e?.[key]
  return v === undefined ? undefined : String(map(v))
}
const given = (key: string, fallback?: string) => (node: Node) => {
  const v = node.props[key]
  return v === undefined || v === null ? fallback : typeof v === 'object' ? flat(v) : String(v)
}
/** 动画值取现在的数。 */
function live2(node: Node, _: any, __: string, key: string): string | undefined {
  const value = node.props[key]
  if (value === undefined || value === null) return undefined
  const now = (v: any) => (typeof v === 'object' && typeof v?.live === 'function' ? v.live() : v)
  return typeof now(value) === 'object' ? flat(Object.fromEntries(Object.entries(value).map(([k, v]) => [k, now(v)]))) : round(now(value))
}
/** 滚过去看：每个吸顶的从滚到哪里开始停住、到哪里被推走。读完放回原处，应用收不到滚动。 */
function stickies(el: any, want: string): string {
  const [top, last] = [el.scrollTop, el.scrollHeight - el.clientHeight]
  const wanted = [...want.matchAll(/start=(\S+) end=([^\s,]+)/g)].map((m) => [Number(m[1]), Number(m[2])])
  const out: string[] = []
  for (const child of el.querySelectorAll('*')) {
    const own = getComputedStyle(child)
    if (own.position !== 'sticky' || own.top === 'auto') continue
    const seat = (y: number) => {
      el.scrollTop = y
      return child.getBoundingClientRect().top - el.getBoundingClientRect().top
    }
    const inset = parseFloat(own.top)
    const start = seat(0) - inset
    const [from, to] = wanted[out.length] || [start, Infinity]
    // 一开始就停着的，看不出更早的开头；会动的 `top` 官方按 0 算。
    const begins = [start, start + inset].some((v) => Math.abs(v - from) < 1) || (start <= 0 && from <= 0)
    const stays = start > last || Math.abs(seat(Math.min(last, start + 1, to)) - inset) < 1
    const pushed = seat(last) < inset - 0.6
    // 滚不到那么远的看不出来。
    const ends = to >= last ? !pushed : pushed && Math.abs(seat(to) - inset) < 1 && seat(Math.min(last, to + 5)) < inset - 1
    out.push(begins && stays && ends ? `start=${from} end=${to}` : `start=${round(start)} end=${pushed ? round(last - (inset - seat(last))) : 'Infinity'}`)
  }
  el.scrollTop = top
  return out.slice(0, wanted.length).join(', ')
}
const srcOf = (el: any) => decodeURIComponent(String(el?.getAttribute('src') || ''))

/** 每个属性在页面上的样子，写成脚本里的写法。没有列出的，小程序没有。 */
const PROPS: Record<string, (node: Node, el: any, want: string, key?: string, ...rest: any[]) => string | undefined> = {
  role: (node, box, want, _, el = node.tag === 'input' ? box.querySelector('input,textarea') : box) => ((attr(el, 'role') || 'none') === (ROLES[want] || want) ? want : attr(el, 'role') || 'none'),
  accessible: (node) => String(!!(node.data as any)?.y && !(node.data as any).y.h && node.props.accessible !== false),
  accessibilityLabel: (node, el, want) => (speaks(node, el).join('，') === want || speaks(node, el).join('，').startsWith(`${want}，`) ? want : speaks(node, el).join('，') || undefined),
  accessibilityHint: (node, el, want) => (speaks(node, el).join('，').endsWith(want) ? want : speaks(node, el).join('，') || undefined),
  accessibilityDescription: (node, el, want) => (speaks(node, el).join('，').includes(want) ? want : speaks(node, el).join('，') || undefined),
  accessibilityState(node, el) {
    if (node.tag === 'input') el = el.querySelector('input,textarea')
    const on = (name: string) => (attr(el, name) === 'true' ? 'true' : undefined)
    // `aria-*` 没有写过的和写成 false 的，只有 `checked`、`expanded` 分得开。
    return flat({ disabled: on('disabled'), selected: on('selected'), checked: attr(el, 'checked') || undefined, busy: on('busy'), expanded: attr(el, 'expanded') || undefined, hasPopup: on('haspopup') })
  },
  accessibilityValue(node, el, want) {
    const text = /(?:^| )text=(.*)$/.exec(want)?.[1]
    if (node.tag === 'input') el = el.querySelector('input,textarea')
    const written = node.tag === 'input' && el.value === text ? text : undefined
    const said = attr(el, 'valuetext') || written || (text !== undefined && ((attr(el, 'label') || '').split('，').includes(text) || attr(el, 'valuenow') === text) ? text : undefined)
    // 没有范围的进度，读屏按百分比报：官方只有文字。
    if (text !== undefined && !want.includes('now=') && said === text) return want
    return flat({ min: attr(el, 'valuemin'), max: attr(el, 'valuemax'), now: attr(el, 'valuenow'), text: said })
  },
  accessibilityElementsHidden: (_, el) => String(attr(el, 'hidden') === 'true'),
  hitSlop(node) {
    const out: any = {}
    for (const [, side, n] of String((node.data as any)?.q || '').matchAll(/(\w+):-(\d[\d.]*)px/g)) if (+n) out[side] = +n
    return flat(out)
  },
  focusable: (node) => (node.props.focusable !== undefined || node.hears('onPress') || node.tag === 'input' || isStop(node) ? String(node.props.focusable ?? isStop(node)) : undefined),
  delayLongPress: given('delayLongPress'),
  panActivation: given('panActivation'),
  selectableView: (node) => (node.tag === 'view' && node.props.selectable ? 'true' : undefined),
  testID: given('testID'),
  // 输入框
  value: (_, el) => el.querySelector('input,textarea')?.value,
  placeholder: (node, el, want) => (node.tag !== 'image' ? el.querySelector('input,textarea')?.placeholder : (node.data as any)?.m?.p && (node.props.placeholder === want || node.props.placeholder?.url === want) ? want : (node.data as any)?.m?.p || undefined),
  masked: field('pw'),
  readonly: field('ro'),
  multiline: field('b'),
  maxLength: field('mx'),
  keyboardType: (node, _, want) => ((node.data as any)?.f?.y === ({ 'number-pad': 'number', numeric: 'digit', 'decimal-pad': 'digit', 'phone-pad': 'number', default: 'text' } as any)[want] ? want : (node.data as any)?.f?.y),
  returnKeyType: field('cf', (v) => (v === 'done' ? 'default' : v)),
  submitBehavior: (node, _, want) => ((node.data as any)?.f?.kh === (want === 'submit') ? want : undefined),
  caret: field('cc', (v) => v !== 'transparent'),
  autoFocus: given('autoFocus', 'false'),
  selectTextOnFocus: given('selectTextOnFocus', 'false'),
  selectedRange: given('selectedRange'),
  // 图片、视频
  src: (node, el, want) => (node.props.src === want || String(node.props.src?.uri ?? node.props.src) === want || srcOf(el.querySelector('img,video')).includes(want) ? want : srcOf(el.querySelector('img,video'))),
  resizeMode: (node) => ({ fill: 'stretch', none: 'center', 'scale-down': 'scale-down' } as any)[node.sheet.objectFit] || node.sheet.objectFit || node.props.resizeMode || (node.tag === 'video' ? 'contain' : 'cover'),
  blurRadius: (node) => String(/blur\(([\d.]+)px\)/.exec((node.data as any)?.m?.z || '')?.[1] ?? 0),
  fadeDuration: given('fadeDuration'),
  muted: (node) => String((node.data as any)?.d?.m),
  repeat: (node) => String((node.data as any)?.d?.l),
  controls: (node) => String((node.data as any)?.d?.c),
  paused: given('paused', 'false'),
  rate: given('rate', '1'),
  progressUpdateInterval: given('progressUpdateInterval', '250'),
  // 滚动区
  horizontal: (node) => String(!!(node.data as any)?.h),
  scrollbar: scroller('h'),
  scrollable: (node) => String(!!((node.data as any)?.e?.x || (node.data as any)?.e?.y)),
  pagingEnabled: scroller('p'),
  bounces: scroller('b'),
  refreshing: scroller('f'),
  refreshIndicator: (node) => ((node.data as any)?.e?.o === 'none' ? `height=${(node.data as any).e.n}` : undefined),
  decelerationRate: (node, _, want) => (!!(node.data as any)?.e?.d === Number(want) < 0.995 ? want : undefined),
  contentOffset(node, el) {
    const y = node.own?.flip ? elementOf(node.children[0]).offsetHeight - el.clientHeight - el.scrollTop : el.scrollTop
    return flat({ x: Math.round(el.scrollLeft * 10) / 10 || undefined, y: Math.round(y * 10) / 10 || undefined })
  },
  zoomScale: (node) => String(/scale\(([\d.]+)\)/.exec((node.data as any)?.w || '')?.[1] ?? 1),
  contentInset: given('contentInset', '{}'),
  centerContent: given('centerContent', 'false'),
  fadingEdgeLength: (node) => (typeof node.props.fadingEdgeLength === 'number' ? flat({ start: node.props.fadingEdgeLength, end: node.props.fadingEdgeLength }) : given('fadingEdgeLength', '{}')(node)),
  snapToInterval: given('snapToInterval', '0'),
  snapToOffsets: (node) => (node.props.snapToOffsets || []).join(', '),
  snapToAlignment: given('snapToAlignment', 'start'),
  minimumZoomScale: given('minimumZoomScale', '1'),
  maximumZoomScale: given('maximumZoomScale', '1'),
  // 只在逻辑层里用到的：取应用给的，效果由 `events` 组和单元测试查。
  keyboardDismissMode: given('keyboardDismissMode', 'none'),
  zoomable: given('zoomable', 'true'),
  scrollValue: live2,
  pullValue: live2,
  pan: live2,
  pinch: live2,
  rotation: live2,
  volume: given('volume', '1'),
  stickyHeaderIndices: (_, el, want) => stickies(el, want),
  // 屏
  title: given('title'),
  popOnBack: given('popOnBack', 'true'),
  headerVisible: given('headerVisible', 'true'),
  animation(node) {
    if (node.tag !== 'modal') return given('animation', 'default')(node)
    const { s = '' } = node.data as any
    return s.includes('nsh-rise') ? 'slide' : s.includes('nsh-appear') ? 'fade' : node.props.animation === 'none' ? 'none' : `看不出来：${s}`
  },
}

/** 对象的字段不分先后。 */
const alike = (a: string | undefined, b: string) => !!a && a.includes('=') && !a.includes(',') && a.split(' ').sort().join(' ') === b.split(' ').sort().join(' ')
const PLATFORM = /^(ios|android|macos|desktop|web)\./
function prop(selector: string, name: string, want: string): string | null {
  const node = view(selector)
  if (!node) return '没有这个视图'
  const key = name.replace(PLATFORM, '')
  const read = PROPS[key]
  if (!read) return `小程序没有 ${key}`
  const el = elementOf(node)
  if (!el) return '没有画出来'
  const got = read(node, el, want, key)
  return got === want || alike(got, want) ? null : `${key} 是 ${got}`
}
function noProp(selector: string, name: string): string | null {
  const node = view(selector)
  if (!node) return '没有这个视图'
  const key = name.replace(PLATFORM, '')
  if (!PROPS[key]) return node.props[key] === undefined || node.props[key] === null || node.props[key] === false ? null : `${key} 是 ${node.props[key]}`
  const got = PROPS[key](node, elementOf(node), '', key)
  return got === undefined || ['', '{}', 'none', 'false', '0', '-1'].includes(got) || node.props[key] === undefined ? null : `${key} 是 ${got}`
}

// 画布 ------------------------------------------------------------------------

const round = (n: number) => String(Math.round(n * 1000) / 1000 || 0)
const quote = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
const logs = new WeakMap<object, string[]>()
const gradients = new WeakMap<object, string>()
/** 记下每个画布最近一次画的命令，写法照官方的 `drawing.rs`。 */
function recordCanvases() {
  const { prototype } = page.HTMLCanvasElement
  const make = prototype.getContext
  const width = Object.getOwnPropertyDescriptor(prototype, 'width')
  Object.defineProperty(prototype, 'width', { ...width, set(v) { logs.get(this)?.splice(0); width.set.call(this, v) } })
  const known = new WeakSet()
  prototype.getContext = function (kind: string, ...rest: any[]) {
    const cx = make.call(this, kind, ...rest)
    if (kind !== '2d' || known.has(cx)) return cx
    known.add(cx)
    const log: string[] = []
    logs.set(this, log)
    record(cx, log)
    return cx
  }
}
function record(cx: any, log: string[]) {
  const proto = Object.getPrototypeOf(cx)
  let path: string[] = []
  const words = (args: any[]) => args.map((a) => (typeof a === 'number' ? round(a) : Array.isArray(a) ? a.map(round).join(' ') : a === false ? '' : String(a))).join(' ').trim()
  const wrap = (name: string, note: (args: any[]) => string | null) => {
    if (typeof proto[name] !== 'function') return
    cx[name] = function (...args: any[]) {
      const text = note(args)
      if (text !== null) log.push(text)
      return proto[name].apply(cx, args)
    }
  }
  for (const name of ['save', 'restore', 'translate', 'scale', 'rotate', 'fillRect', 'strokeRect', 'clearRect']) wrap(name, (args) => `${name} ${words(args)}`.trim())
  wrap('setTransform', () => null)
  wrap('beginPath', () => ((path = []), 'beginPath'))
  for (const name of ['moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'closePath', 'roundRect']) wrap(name, (args) => {
    if (name === 'roundRect') {
      const r = [args[4] ?? 0].flat()
      args = [...args.slice(0, 4), r[0], r[1] ?? r[0], r[2] ?? r[0], r[3] ?? r[1] ?? r[0]]
    }
    const text = `${name} ${words(args)}`.trim()
    path.push(text)
    return text
  })
  // 小程序的画布不接受路径对象，运行时借当前路径来画：两种写法都记。
  for (const name of ['fill', 'stroke', 'clip']) wrap(name, (args) => {
    const rule = args[0] === 'evenodd' ? ' evenodd' : ''
    log.push(`${name} path(${path.join(', ')})${rule}`)
    return name + rule
  })
  wrap('setLineDash', ([dash]) => `setLineDash ${dash.length ? dash.map(round).join(' ') : 'none'}`)
  for (const name of ['fillText', 'strokeText']) wrap(name, ([text, ...rest]) => `${name} ${quote(text)} ${words(rest)}`)
  for (const name of ['createLinearGradient', 'createRadialGradient', 'createConicGradient']) {
    cx[name] = (...args: number[]) => {
      const made = proto[name].apply(cx, args)
      gradients.set(made, `${name}(${args.map(round).join(', ')})`)
      const add = made.addColorStop.bind(made)
      made.addColorStop = (at: number, color: string) => {
        gradients.set(made, `${gradients.get(made)} addColorStop(${round(at)}, ${cssColor(color)})`)
        add(at, color)
      }
      return made
    }
  }
  for (const name of ['fillStyle', 'strokeStyle', 'shadowColor', 'lineWidth', 'lineCap', 'lineJoin', 'miterLimit', 'lineDashOffset', 'globalAlpha', 'shadowBlur', 'globalCompositeOperation', 'textAlign', 'textBaseline', 'font']) {
    const own = Object.getOwnPropertyDescriptor(proto, name)
    Object.defineProperty(cx, name, {
      configurable: true,
      get: () => own.get.call(cx),
      set(v) {
        log.push(`${name} ${typeof v === 'object' ? gradients.get(v) : /Style$|Color$/.test(name) ? cssColor(v) : typeof v === 'number' ? round(v) : name === 'font' ? fontText(v) : v}`)
        own.set.call(cx, name === 'font' ? String(v).replace(/((?:^|\s)[\d.]+px)\s+.*$/, '$1 NshApprox') : v)
      },
    })
  }
}
const fontText = (font: string) => String(font).replace(/^400 /, '').replace(/system-ui,.*$/, 'sans-serif').replace(/ui-monospace,.*$/, 'monospace')

function drawingOf(selector: string): string[] | null {
  const node = view(selector)
  let canvas = elementOf(node)?.querySelector('canvas')
  if (!canvas) {
    // 图表的各个标记画在同一块画布上，官方是一个标记一块、垫在它的文字下面。
    let plot = node || view(selector.replace(/^(below:)+/, ''))
    while (plot && plot.tag !== 'plot') plot = plot.parent
    canvas = elementOf(plot)?.querySelector('canvas')
  }
  return canvas ? logs.get(canvas) || [] : node ? [] : null
}
const matches = (op: string, want: string) => (want.endsWith('...') ? op.startsWith(want.slice(0, -3)) : op === want)

// 动画 ------------------------------------------------------------------------

/** 绑在视图上的动画现在让它成了什么样；自己没有时看里面第一个有的。 */
function animated(selector: string, name: string, want: string): string | null {
  const node = view(selector)
  if (!node) return '没有这个视图'
  const [key, index] = name.split('.')
  if (key === 'slot') return `小程序的画布没有单独的动画参数 ${name}`
  const el = elementOf(node)
  if (!el) return '没有画出来'
  if (key !== 'transform') return style(selector, key, want)
  const steps = [...String(el.style.transform).matchAll(/(\w+)\(([^)]*)\)/g)].flatMap(([, , args]) => args.split(',').map((v) => parseFloat(v)))
  return Math.abs(steps[Number(index)] - Number(want)) < 0.5 ? null : `transform 是 ${el.style.transform || 'none'}`
}

// 事件 ------------------------------------------------------------------------

/** 脚本里的名字 → 节点上听的名字，和官方的 `event_kinds` 一样：组件的在前。 */
const HEARD: Record<string, string[]> = {
  onCancel: ['onRequestClose', 'onCancel'], onOpenChange: ['onRequestClose', 'onOpenChange'], onOpen: ['onShow', 'onOpen'], onClose: ['onDismiss', 'onClose'],
  // 组件听的是焦点进出自己里面。
  onFocus: ['onFocus', 'onFocusIn'], onBlur: ['onBlur', 'onFocusOut'],
}
const namesOf = (name: string) => HEARD[name] || [name]
function listener(node: Node, name: string): [Node, string] | null {
  for (const own of namesOf(name)) for (let n = node; n; n = n.parent) if (n.hears(own) && !(own === 'onPress' && n.props.disabled)) return [n, own]
  return null
}
const listens = (selector: string, name: string) => {
  const node = view(selector)
  if (!node) return '没有这个视图'
  return namesOf(name).some((own) => node.hears(own)) ? null : `没有听 ${name}`
}

const mimeOf = (uri: string) => ({ txt: 'text/plain', png: 'image/png', pdf: 'application/pdf' } as Record<string, string>)[uri.split('.').pop()] || 'application/octet-stream'
const point = (f: any, x: string, y: string) => ({ x: f[x] ?? 0, y: f[y] ?? 0 })
/** 脚本里的键 → 处理函数收到的样子。 */
function payload(node: Node, name: string, f: Record<string, any>): any {
  const page = (originOf(node) || [0, 0]).map(Math.round)
  const position = point(f, 'position.x', 'position.y')
  const flag = (key: string) => f[`modifiers.${key}`] === true
  const modifiers = { control: flag('control'), alt: flag('alt'), shift: flag('shift'), platform: flag('platform'), altGraph: false }
  const pagePosition = { x: page[0] + position.x, y: page[1] + position.y }
  switch (name) {
    case 'onMouseMove': case 'onMouseEnter': case 'onMouseLeave':
      return { position, pagePosition, modifiers, pressedButton: f.pressedButton ?? null }
    case 'onContextMenu':
      return { position, pagePosition, modifiers, pointerType: f.pointerType === undefined ? 'mouse' : f.pointerType === 'null' ? null : f.pointerType }
    case 'onPress': case 'onPressDown': case 'onPressUp': case 'onLongPress':
      return { position, pagePosition, modifiers, clickCount: 1 }
    case 'onChange': return 'text' in f ? { value: String(f.text) } : f
    case 'onPaste': return { html: '', files: [], uris: [], tooLarge: [], ...f, text: String(f.text ?? '') }
    case 'onCaretMove': {
      const size = { width: 0, height: 0 }
      return { bounds: { origin: { x: 0, y: 0 }, size }, pageBounds: { origin: { x: page[0], y: page[1] }, size } }
    }
    case 'onFileDragEnter': case 'onFileDrop':
      return { uris: f.uris || [], mimeTypes: (f.uris || []).map(mimeOf), links: [], position, pagePosition, modifiers }
    case 'onSelectionChange': {
      if (!('text' in f)) return f
      const end = (name: string) => (f[`${name}Key`] === undefined ? {} : { [name]: { key: String(f[`${name}Key`]), offset: f[`${name}Offset`] } })
      return { text: String(f.text), dragging: f.dragging === true, ...end('anchor'), ...end('focus') }
    }
    case 'onSubmit': return { text: String(f.text ?? '') }
    case 'onPanStart': case 'onPanEnd':
      return { cancelled: false, origin: point(f, 'origin.x', 'origin.y'), translation: point(f, 'translationX', 'translationY'), velocity: point(f, 'velocityX', 'velocityY') }
    case 'onScrollEnd': case 'onScrollDragStart': case 'onScrollDragEnd': case 'onMomentumStart': case 'onMomentumEnd':
      return { offset: point(f, 'x', 'y') }
    case 'onLoad': return 'width' in f ? { ...('duration' in f && { duration: f.duration }), size: { width: f.width, height: f.height } } : f
    default: return Object.keys(f).length ? f : undefined
  }
}
function event(selector: string, name: string, fields: Record<string, any>): string | null {
  // 宿主的事件不属于哪个视图。
  if (name === 'onHost') return void hostEvent(fields.event, fields.payload), null
  const node = shown(selector)
  if (!node) return '没有这个视图'
  // 焦点跟着走，处理函数由焦点的变化来调用。
  if (name === 'onFocus' || name === 'onBlur') {
    const input = fieldOf(selector)
    const field = input && elementOf(input)?.querySelector('input,textarea')
    const here = field && document.activeElement === field
    if (name === 'onFocus') here || (input || node).focus()
    else if (here) input.blur()
    else if (input) batch(() => emit(input, name))
    else blur(node)
    return null
  }
  const found = listener(node, name)
  if (!found) return `没有听 ${name}`
  if (name === 'onKeyDown' || name === 'onKeyUp') {
    // 按键往上冒。
    let stopped = false
    const sent = { ...payload(node, name, fields), preventDefault() {}, stopPropagation: () => (stopped = true) }
    batch(() => { for (let n = found[0]; n && !stopped; n = n.parent) emit(n, name, sent) })
    return null
  }
  batch(() => emit(found[0], found[1], payload(found[0], name, fields)))
  return null
}

function state(selector: string, names: string[]): string | null {
  const node = shown(selector)
  if (!node) return '没有这个视图'
  if (names.includes('hovered')) return '触摸屏没有悬停'
  // 能得到焦点的真的把焦点给它，组件才收得到进出。
  const real = keyboard.on && isStop(node)
  if (real) names.includes('focused') ? focus(node) : focused() === node && moved(null)
  batch(() => {
    setStates(node, STATE.pressed, names.includes('pressed'))
    setStates(node, STATE.focused | STATE.focusVisible, names.includes('focused'))
    if (!real) for (const n of inOrder(node)) setStates(n, STATE.focusWithin, names.includes('focused'))
  })
  return null
}

// 点按、打字、滚动 --------------------------------------------------------------

const inOrder = (node: Node | null): Node[] => (node ? [node, ...inOrder(node.parent)] : [])
/** 手指按下去碰到的是不是这个节点，或它里面的。 */
function reaches(node: Node, x: number, y: number) {
  if (x < 0 || y < 0 || x >= page.innerWidth || y >= page.innerHeight) return false
  // Chrome 会把手指挪到 10 像素内能点的元素（输入框）上，除非按着的这个自己就能点。
  document.elementFromPoint(x, y)?.addEventListener('click', () => {})
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) {
    const id = /(?:^|--)n(\d+)$/.exec(el.id)?.[1]
    if (id) return inOrder(live.get(Number(id))).includes(node)
  }
  return false
}
function tapAt(selector: string) {
  const hit = shown(selector)
  if (!hit) return { error: '没有这个视图' }
  let inner = hit
  let press: Node | null = null
  if (selector.startsWith('span:')) {
    inner = runOf(hit, selector.slice(5))
    for (let n = inner; n && n !== hit; n = n.parent) if (n.hears('onPress')) { press = n; break }
  }
  press ||= listener(hit, 'onPress')?.[0] || null
  if (!press) return { error: '没有能点的' }
  const el = elementOf(press === hit || !selector.startsWith('span:') ? hit : press)
  const b = (el?.getClientRects()[0] && el.getBoundingClientRect()) || null
  const at = b && [b.x + b.width / 2, b.y + b.height / 2]
  return { id: press.id, at: at && reaches(press, at[0], at[1]) ? at : null, why: why(b, at) }
}
/** 手指碰不到的原因，写进报告。 */
function why(b: DOMRect | null, at: number[] | null): string {
  if (!b) return '没有画出来'
  if (b.width < 2 || b.height < 2) return '不到两点大'
  if (at[0] < 0 || at[1] < 0 || at[0] >= page.innerWidth || at[1] >= page.innerHeight) return '在屏幕外面'
  for (let el = document.elementFromPoint(at[0], at[1]); el; el = el.parentElement) {
    const id = /(?:^|--)n(\d+)$/.exec(el.id)?.[1]
    if (!id) continue
    // 盖在上面的是弹层还是同一层里的东西：后一种多半是排版的问题。
    const over = live.get(Number(id))
    const layer = (n: Node | null): Node | null => (!n || n.tag === 'overlay' ? n : layer(n.parent))
    return layer(over) ? '被弹层盖住' : `被别的视图盖住（${over.tag} ${over.props?.accessibilityLabel ?? over.props?.id ?? id}）`
  }
  return '被页面以外的东西盖住'
}
/** 手指碰不到时（一个点大的开关、伸出屏幕的）直接发，官方的 `tap` 也只发 `onPress`。 */
function press(id: number) {
  const node = live.get(id)
  const b = rectOf(node) || { x: 0, y: 0, width: 0, height: 0 }
  const position = { x: b.width / 2, y: b.height / 2 }
  batch(() => emit(node, 'onPress', { position, pagePosition: { x: b.x + position.x, y: b.y + position.y }, modifiers: { control: false, alt: false, shift: false, platform: false, altGraph: false }, clickCount: 1 }))
}
/** 它和外面的、可能滑过来盖住它的弹层，都没有在播的动画；无限循环的不算。 */
function still(selector: string): boolean {
  const el = elementOf(shown(selector))
  return !(document as any).getAnimations().some((motion: any) => motion.playState === 'running' && motion.effect.getComputedTiming().endTime < 5000 && (motion.effect.target.contains(el) || page.getComputedStyle(motion.effect.target).position === 'fixed'))
}
function pointIn(selector: string, x: number, y: number) {
  const node = shown(selector)
  const b = node && rectOf(node)
  return b ? { at: [b.x + x, b.y + y], hit: node.sheet.pointerEvents !== 'box-none' && reaches(node, b.x + x, b.y + y) } : null
}
/** 编辑器这类组件，名字写在外面，输入框在里面。 */
const inputIn = (node: Node | null): Node | null => (!node || node.tag === 'input' ? node : node.children.map(inputIn).find(Boolean) || null)
const fieldOf = (selector: string) => inputIn(shown(selector))
/** 被弹层盖住的、自己不接触摸的（`box-none`），官方照样把触摸交给它：在它的元素上发出触摸。 */
let poked: any = null
function poke(phase: string, at: number[] | null, selector?: string) {
  if (selector) poked = { el: elementOf(shown(selector)), at }
  poked.at = at || poked.at
  const touch = new page.Touch({ identifier: 0, target: poked.el, clientX: poked.at[0], clientY: poked.at[1], pageX: poked.at[0], pageY: poked.at[1] })
  const down = phase === 'start' || phase === 'move' ? [touch] : []
  const sheet = selector && shown(selector).sheet
  const own = sheet && sheet.pointerEvents
  if (own === 'box-none') sheet.pointerEvents = 'auto'
  poked.el.dispatchEvent(new page.TouchEvent(`touch${phase}`, { bubbles: true, cancelable: true, touches: down, targetTouches: down, changedTouches: [touch] }))
  if (own === 'box-none') sheet.pointerEvents = own
}
function edit(selector: string): string | null {
  if (!shown(selector)) return '没有这个视图'
  const node = fieldOf(selector)
  if (!node) return '不是输入框'
  node.focus()
  return null
}
const typing = (selector: string) => {
  const field = elementOf(fieldOf(selector))?.querySelector('input,textarea')
  if (!field || document.activeElement !== field) return '输入框没有焦点'
  // 测试环境的输入框不认 `selection-start`、`selection-end`，在这里照着选：全选着的（`selectTextOnFocus`）打字会换掉。
  const { ss = -1, se = -1 } = (fieldOf(selector).data as any)?.f || {}
  const end = field.value.length
  field.setSelectionRange?.(ss < 0 ? end : Math.min(ss, end), ss < 0 || se < 0 ? end : Math.min(se, end))
  return null
}
function scroll(selector: string, x: number, y: number): string | null {
  const node = shown(selector)
  const el = elementOf(node)
  if (node?.tag !== 'scroll' || !el) return '不是滚动区'
  el.scrollTo(x, y)
  return null
}

// 每一步 ----------------------------------------------------------------------

const texts = () => walk('shown').filter((n) => {
  if (!isText(n)) return false
  const b = elementOf(n)?.getBoundingClientRect()
  return b && (b.width > 0 || b.height > 0)
}).map((n) => textOf(n).trim())
/** 官方把量到的文字进到整像素。 */
const near2 = (got: number[] | undefined, want: number[], slack = 0.5, snapped = got) => !!got && want.every((v, i) => Math.abs(got[i] - v) < slack || snapped[i] === v || Math.ceil(got[i] - 0.01) === v)

const READ: Record<string, (args: any) => string | null> = {
  expect(want: string) {
    const all = texts()
    if (all.includes(want)) return null
    const like = all.map((text) => ({ text, n: [...text].findIndex((c, i) => c !== want[i]) })).map(({ text, n }) => ({ text, n: n < 0 ? text.length : n })).sort((a, b) => b.n - a.n)[0]
    return like?.n > 3 ? `没有显示，最像的是 ${like.text.slice(0, 500)}` : '没有显示'
  },
  absent: (want: string) => (texts().includes(want) ? '还在显示' : null),
  frame([selector, ...want]: [string, ...number[]]) {
    const node = view(selector)
    if (!node) return '没有这个视图'
    const at = frameOf(node)
    return near2(at?.box, want, at?.slack, at?.snapped) ? null : `位置和大小是 ${at?.box.map(round).join(' ')}`
  },
  origin([selector, ...want]: [string, ...number[]]) {
    const node = view(selector)
    if (!node) return '没有这个视图'
    const at = originOf(node)
    return near2(at, want, 1.01) ? null : `在 ${at?.map(round).join(' ')}`
  },
  prop: ([selector, name, want]) => prop(selector, name, want),
  noprop: ([selector, name]) => noProp(selector, name),
  style: ([selector, name, want]) => style(selector, name, want),
  nostyle: ([selector, name]) => noStyle(selector, name),
  drawing([selector, want]) {
    const ops = drawingOf(selector)
    return !ops ? '没有这个视图' : ops.some((op) => matches(op, want)) ? null : ops.length ? `没有画 ${want}：${ops.join('；').slice(0, 600)}` : '什么都没有画'
  },
  nodrawing([selector, want]) {
    const ops = drawingOf(selector)
    const op = ops?.find((op) => matches(op, want))
    return !ops ? '没有这个视图' : op ? `画了 ${op}` : null
  },
  animated: ([selector, name, want]) => animated(selector, name, want),
  listens: ([selector, name]) => listens(selector, name),
  log: (want: string) => (printed.some((line) => line.includes(want)) ? null : '没有输出'),
  statusbar(want: Record<string, string>) {
    // 微信只能改文字的颜色，藏不掉状态栏。
    const { foreground = 'auto', animated = false } = statusBar()
    const got: Record<string, string> = { foreground, animated: String(animated), hidden: 'false' }
    return Object.keys(want).every((key) => got[key] === want[key]) ? null : flat({ ...got, hidden: 'false' })
  },
}

const rest = (ms: number) => new Promise((done) => page.setTimeout(done, ms))
/** 等到对得上，或到时间。返回最后看到的不同。 */
async function wait(step: string, args: any, ms: number): Promise<string | null> {
  const end = Date.now() + ms
  for (;;) {
    let found: string | null
    try {
      found = READ[step](args)
    } catch (error) {
      found = `检查出错：${(error as Error)?.message}`
    }
    if (found === null || Date.now() > end) return found
    await rest(16)
  }
}
/** 等页面安静下来：这么久没有新数据。 */
async function settle(ms: number, quiet = 100) {
  const end = Date.now() + ms
  let seen = revision
  let at = Date.now()
  while (Date.now() < end && Date.now() - at < quiet) {
    await rest(10)
    if (revision === seen && !pending) continue
    seen = revision
    at = Date.now()
  }
}

const printed: string[] = []
for (const name of ['log', 'info', 'warn', 'error', 'debug']) {
  const own = page.console[name]
  page.console[name] = (...args: any[]) => {
    printed.push(args.map(String).join(' '))
    own.apply(page.console, args)
  }
}
recordCanvases()

/** `tests.ts` 用：页面上现在的视图，按画的先后；位置按窗口算。 */
const snapshot = () => {
  const list = walk('shown')
  return list.map((n) => {
    const { r: role, d: disabled, u: current } = (n.data as any)?.y || {}
    const b = rectOf(n)
    return { id: n.id, up: list.indexOf(n.parent), testID: n.props.testID, label: n.props.accessibilityLabel, text: textOf(n)?.trim(), role: role || n.props.role, disabled: !!disabled, current: current || undefined, box: b && { x: b.x, y: b.y, width: b.width, height: b.height } }
  })
}
page.compat = { snapshot, wait, settle, texts, event, state, tapAt, press, poke, pointIn, still, focus: edit, typing, drawn: drawingOf, words: (selector: string) => wordsIn(view(selector)), scroll, view, shown, elementOf, rectOf, frameOf, styleOf: (el: any) => getComputedStyle(el), isNode, env, stacks, islands, live, root: () => root }
export default {}
