// `scroll`：`<scroll-view enhanced>` 加一层装内容的视图。

import { defineElement, emit, type Data, type Node } from '../core/node.ts'
import { env, rtlAbove, sheetOf, touch } from '../core/tree.ts'
import { applyStyle, toCss, type Sheet } from '../style/css.ts'
import { applyRules, parseClasses } from '../style/tailwind.ts'
import { leftOf, letGo, newScroll, resized, scrollTo, type Scroll } from '../input/scroll.ts'
import { AnimatedValue } from '../motion/animated.ts'
import { common } from './view.ts'

/** 写在滚动区上、但管内容怎么排的属性，移到装内容的视图上。 */
const INNER = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap', 'alignItems', 'alignContent', 'justifyContent', 'justifyItems', 'flexDirection', 'flexWrap', 'gridTemplateColumns', 'gridTemplateRows', 'gridAutoColumns', 'gridAutoRows', 'gridAutoFlow']

const no = { group: () => null, container: () => null }
export function contentSheet(node: Node, sheet: Sheet): Sheet {
  const { horizontal, contentStyle, contentClass, contentInset, centerContent } = node.props
  const inner: Sheet = { flexDirection: horizontal ? 'row' : 'column' }
  if (sheet.display === 'grid') inner.display = 'grid'
  for (const key of INNER) {
    if (sheet[key] === undefined) continue
    inner[key] = sheet[key]
    delete sheet[key]
  }
  const rules = typeof contentClass === 'string' ? parseClasses(contentClass) : null
  const scope = { env, states: node.states, place: 0, data: null, ...no }
  if (rules) applyRules(inner, rules, scope, false)
  if (contentStyle) applyStyle(inner, contentStyle, env)
  if (rules) applyRules(inner, rules, scope, true)
  // 比视口小的内容撑到一样大。
  if (Number(inner.flexGrow) > 0 || centerContent) inner[horizontal ? 'minWidth' : 'minHeight'] = '100%'
  if (centerContent) Object.assign(inner, { alignItems: 'center', justifyContent: 'center' })
  delete inner.flexGrow
  delete inner.flexShrink
  delete inner.flexBasis
  if (contentInset) for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
    const extra = contentInset[side.toLowerCase()]
    if (extra) inner[`margin${side}`] = extra
  }
  const zoom = (node.own as Scroll)?.zoom
  if (zoom && zoom !== 1) {
    inner.transform = `scale(${zoom})`
    inner.transformOrigin = '0 0'
  }
  return inner
}

const isPercent = (child: Node) => {
  const sheet = sheetOf(child)
  return ['width', 'minWidth', 'flexBasis'].some((key) => parseFloat(sheet[key]) > 0 && String(sheet[key]).endsWith('%'))
}

/** 滚动区两端的渐隐，只在那一端还有内容时出现。 */
function fadeOf(node: Node): string {
  const { fadingEdgeLength: fade, horizontal } = node.props
  const s: Scroll = node.own
  if (!fade || !s.content || !node.rect) return ''
  const [start, end] = typeof fade === 'number' ? [fade, fade] : [fade.start || 0, fade.end || 0]
  const [length, total, at] = horizontal ? [node.rect.width, s.content.width, leftOf(node)] : [node.rect.height, s.content.height, s.offset.y]
  const [a, b] = [at > 1 ? start : 0, at < total - length - 1 ? end : 0]
  if (!a && !b) return ''
  const mask = `linear-gradient(${horizontal ? 'to right' : 'to bottom'},transparent,#000 ${a}px,#000 calc(100% - ${b}px),transparent)`
  return `;-webkit-mask-image:${mask};mask-image:${mask}`
}

export function scrollData(node: Node): Data {
  const p = node.props
  const s: Scroll = node.own
  const on = p.scrollable !== false && !s.locked
  const own = p.refreshIndicator?.height > 0 ? p.refreshIndicator.height : 0
  return {
    x: (!!p.horizontal || !!p.__both) && on,
    y: (!p.horizontal || !!p.__both) && on,
    l: s.aim[0],
    t: s.aim[1],
    a: s.aim[2],
    p: !!p.pagingEnabled,
    b: p.bounces !== false,
    h: p.scrollbar !== false,
    r: node.hears('onRefresh') && !p.horizontal,
    f: !!p.refreshing || s.pulling,
    d: p.decelerationRate === 'fast' || (typeof p.decelerationRate === 'number' && p.decelerationRate < 0.995),
    o: own ? 'none' : env.dark ? 'white' : 'black',
    n: own || 45,
  }
}

const bordersOf = (sheet: Sheet) => (Number(sheet.borderTopWidth) || 0) + (Number(sheet.borderBottomWidth) || 0)

defineElement('scroll', {
  kind: 's',
  base: { flexShrink: 1, overflow: 'hidden' },
  describe(node, out, sheet) {
    node.own ||= newScroll()
    node.own.rtl = !!node.props.horizontal && (sheet.direction ? sheet.direction === 'rtl' : rtlAbove(node))
    common(node, out)
    const inner: Sheet = (node.own.inner = contentSheet(node, sheet))
    if (node.own.list?.props.alignment === 'bottom') Object.assign(inner, { minHeight: '100%', justifyContent: 'flex-end' })
    out.w = toCss(inner, env)
    out.h = !!node.props.horizontal
    // 子节点的百分比按视口算：装内容的一层和视口一样宽，让内容溢出，末尾放一块量总宽的。
    const percent = out.h && node.children.filter((c) => c.tag !== 'raw' && !c.away).slice(0, 3).some(isPercent)
    if (percent) {
      const gap = typeof inner.columnGap === 'number' ? inner.columnGap : 0
      inner.width = '100%'
      delete inner.minWidth
      out.w = toCss(inner, env)
      const [start, end] = node.own.rtl ? ['right', 'left'] : ['left', 'right']
      const pad = Number(node.own.rtl ? inner.paddingLeft : inner.paddingRight) || 0
      out.z = `width:${pad}px;margin-${start}:${-gap}px;margin-${end}:${-pad}px`
    }
    node.own.percent = percent
    if (out.h && node.own.fills && node.rect?.height > 0 && inner.height === undefined) {
      inner.height = node.rect.height - bordersOf(sheet)
      out.w = toCss(inner, env)
    }
    if (sheet.display === 'flex' || sheet.display === 'grid') delete sheet.display
    out.s = fadeOf(node) + (node.own.list ? ';overflow-anchor:none' : '') + (node.own.flip ? ';transform:scaleY(-1)' : '')
    out.e = scrollData(node)
  },
  prop(node, name, value) {
    const s: Scroll = node.own
    if (!s) return
    if (name === 'contentOffset' && value && !node.mounted) s.aim = [value.x || 0, value.y || 0, false]
    if (name === 'scrollable' && value === false) letGo(node)
    if (name === 'zoomScale' && typeof value === 'number') s.zoom = value
    if (name === 'refreshing') {
      if (value) s.pulling = false
      const { pullValue, refreshIndicator } = node.props
      if (pullValue instanceof AnimatedValue) pullValue.set(value ? refreshIndicator?.height || 0 : 0)
    }
  },
  attach(node) {
    const { contentOffset: at, zoomScale, scrollValue } = node.props
    if (typeof zoomScale === 'number') node.own.zoom = zoomScale
    if (at && (at.x || at.y || (node.own.rtl && !node.own.list && at.x === 0))) scrollTo(node, at.x || 0, at.y || 0, false)
    else if (scrollValue instanceof AnimatedValue) scrollValue.set(0)
    node.own.list?.attached()
  },
  // 视口比横向的内容高时，内容撑到一样高：微信的 `scroll-view` 里面还有几层，百分比高度传不进去。
  measured(node) {
    const { tall, list }: Scroll = node.own
    list?.measured()
    if (!node.props.horizontal) return
    if (tall && node.rect && node.sheet && tall < node.rect.height - bordersOf(node.sheet) - 0.5) node.own.fills = true
    if (node.own.fills) touch(node)
  },
  placed(node) {
    resized(node)
    const { content: size, tall, list }: any = node.own
    list?.checked()
    // 微信把不满一屏的内容也报成一屏高，列表要的是行加起来的高度。
    const content = size && list && !node.props.horizontal && tall ? { width: size.width, height: tall } : size
    const key = content ? `${Math.round(content.width)},${Math.round(content.height)}` : ''
    if (key === node.own.sized) return
    node.own.sized = key
    emit(node, 'onContentSizeChange', { size: { ...content } })
  },
  detach(node) {
    clearTimeout(node.own.timer)
    clearTimeout(node.own.late)
    node.own.list?.detached()
  },
})
