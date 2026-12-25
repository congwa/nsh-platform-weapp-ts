// 公式 → SVG。
//
// KaTeX 把 TeX 排成一棵带 CSS 类名和样式的树，靠浏览器的 CSS 摆放。这里自己按同样的规则摆：
// 每个节点先量出宽度，再从左到右画；`vlist` 是竖着叠的几行，每行给出相对基线的位置。
// 字用轮廓画，不需要装字体。单位：根的字号是 1000。

// @ts-expect-error 没有放进类型声明的导出。
import { __renderToHTMLTree } from 'katex'

import { textWidth } from '../../services/text.ts'
import { glyph, hasFont } from './glyphs.ts'

interface Tree { classes?: string[]; style?: Record<string, string>; children?: Tree[]; height?: number; depth?: number; text?: string; italic?: number; attributes?: Record<string, string> }
interface Context { size: number; family: string; bold: boolean; italic: boolean; align: 'left' | 'center' | 'right'; color: string }
/** `room` 是它所在那一行的宽度，撑满（`fluid`）的线和箭头用。 */
interface Box { width: number; fluid?: boolean; draw(x: number, y: number, room: number): void }

const SIZES = [0, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.2, 1.44, 1.728, 2.074, 2.488]
/** 类名改的字体：族、粗、斜。 */
const FONTS: Record<string, [string?, boolean?, boolean?]> = {
  textbf: [, true], textit: [, , true], textrm: ['Main'], mainrm: ['Main', , false], textsf: ['SansSerif'], texttt: ['Typewriter'],
  mathnormal: ['Math', , true], mathit: ['Main', , true], mathrm: [, , false], mathbf: ['Main', true], boldsymbol: ['Math', true, true], amsrm: ['AMS'], mathbb: ['AMS'], textbb: ['AMS'], mathcal: ['Caligraphic'],
  mathfrak: ['Fraktur'], textfrak: ['Fraktur'], mathboldfrak: ['Fraktur', true], textboldfrak: ['Fraktur', true], mathtt: ['Typewriter'], mathscr: ['Script'], textscr: ['Script'],
  mathsf: ['SansSerif'], mathboldsf: ['SansSerif', true], textboldsf: ['SansSerif', true], mathsfit: ['SansSerif', , true], mathitsf: ['SansSerif', , true], textitsf: ['SansSerif', , true],
  'small-op': ['Size1'], 'large-op': ['Size2'], 'delim-size1': ['Size1'], 'delim-size4': ['Size4'],
}
/** 类名自带的左右内边距。 */
const PADS: Record<string, [number, number]> = { 'x-arrow-pad': [0.5, 0.5], 'cd-arrow-pad': [0.27778, 0.55556], boxpad: [0.3, 0.3], 'cancel-pad': [0.2, 0.2], anglpad: [0.03889, 0.03889] }
const MARGINS: Record<string, [number, number]> = { 'cancel-lap': [-0.2, -0.2], angl: [0, 0.03889], 'katex-root': [0.2777777778, -0.5555555556] }
/** 自己不占高度、画一条横线的。 */
const LINES = new Set(['frac-line', 'overline-line', 'underline-line', 'katex-hline', 'katex-hdashline'])
/** 里面放着 SVG 的。 */
const PICTURES = new Set(['hide-tail', 'katex-stretchy', 'katex-overlay'])

const em = (value: string | undefined, size: number) => {
  const n = parseFloat(value || '')
  return Number.isNaN(n) ? 0 : /px$/.test(value) ? n * (1000 / 16) : n * size
}
const round = (n: number) => +n.toFixed(2)
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const isSvg = (node: Tree) => !!node.attributes && !node.classes
const EMPTY: Box = { width: 0, draw() {} }

/** 单位是字号。`picture` 是图片相对基线起点的位置，可以比公式大。 */
export interface Formula { width: number; ascent: number; descent: number; svg: string; picture: { left: number; top: number; width: number; height: number } }

class Layout {
  out: string[] = []
  numbers = 0
  /** 画到的范围。 */
  ink = { left: 0, top: 0, right: 0, bottom: 0 }

  cover(left: number, top: number, right: number, bottom: number) {
    const { ink } = this
    this.ink = { left: Math.min(ink.left, left), top: Math.min(ink.top, top), right: Math.max(ink.right, right), bottom: Math.max(ink.bottom, bottom) }
  }

  rect(x: number, y: number, w: number, h: number, color: string) {
    if (!(w > 0 && h > 0)) return
    this.cover(x, y, x + w, y + h)
    this.out.push(`<path fill="${color}" d="M${round(x)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}z"/>`)
  }
  row(children: Tree[], c: Context): Box {
    const boxes = children.map((child) => this.box(child, c))
    return {
      width: boxes.reduce((n, b) => n + b.width, 0),
      fluid: boxes.length === 1 && boxes[0].fluid,
      draw(x, y, room) {
        for (const b of boxes) {
          b.draw(x, y, room)
          x += b.width
        }
      },
    }
  }
  box(node: Tree, c: Context): Box {
    if (node.text !== undefined) return this.symbol(node, c)
    return this.span(node, c)
  }
  fonted(classes: string[], style: Record<string, string>, c: Context): Context {
    let next = { ...c }
    const reset = classes.findIndex((name) => name.startsWith('reset-size'))
    if (reset >= 0) next.size = (c.size * SIZES[+classes[reset + 1].slice(4)]) / SIZES[+classes[reset].slice(10)]
    for (const name of classes) {
      const font = FONTS[name]
      if (font) next = { ...next, family: font[0] ?? next.family, bold: font[1] ?? next.bold, italic: font[2] ?? next.italic }
    }
    const big = classes.includes('delimsizing') && reset < 0 && classes.find((name) => /^size[1-4]$/.test(name))
    if (big) next.family = `Size${big[4]}`
    if (style.color) next.color = style.color
    return next
  }
  symbol(node: Tree, outer: Context): Box {
    const c = this.fonted(node.classes, node.style, outer)
    const shape = (c.bold ? 'Bold' : '') + (c.italic ? 'Italic' : '') || 'Regular'
    const fonts = [`${c.family}-${shape}`, `${c.family}-${c.italic ? 'Italic' : 'Regular'}`, `${c.family}-Regular`, `${c.family}-Italic`, `Main-${shape}`, 'Main-Regular'].filter(hasFont)
    const parts = [...node.text].map((char) => {
      const code = char.codePointAt(0)
      for (const font of fonts) {
        const g = glyph(font, code)
        if (g) return { width: (g.width * c.size) / 1000, path: g.path, char }
      }
      const width = code === 0x200b ? 0 : (textWidth(char, { fontSize: 100, fontWeight: c.bold ? 700 : 400 }) * c.size) / 100
      return { width, path: '', char: code === 0xa0 || code === 0x200b ? '' : char }
    })
    const [left, right] = [em(node.style.marginLeft, c.size), node.style.marginRight ? em(node.style.marginRight, c.size) : (node.italic || 0) * c.size]
    const lower = em(node.style.top, c.size)
    return {
      width: left + parts.reduce((n, p) => n + p.width, 0) + right,
      draw: (x, y) => {
        x += left
        y += lower
        if (c.color !== 'transparent') this.cover(x, y - (node.height || 0) * c.size, x + parts.reduce((n, p) => n + p.width, 0), y + (node.depth || 0) * c.size)
        for (const p of parts) {
          if (c.color === 'transparent') continue
          if (p.path) this.out.push(`<path fill="${c.color}" transform="translate(${round(x)} ${round(y)})${c.size === 1000 ? '' : ` scale(${+(c.size / 1000).toFixed(4)})`}" d="${p.path}"/>`)
          else if (p.char) this.out.push(`<text fill="${c.color}" x="${round(x)}" y="${round(y)}" font-family="system-ui,-apple-system,sans-serif" font-size="${round(c.size)}"${c.bold ? ' font-weight="700"' : ''}>${escape(p.char)}</text>`)
          x += p.width
        }
      },
    }
  }

  span(node: Tree, outer: Context): Box {
    const classes = node.classes || []
    const style = node.style || {}
    const has = (name: string) => classes.includes(name)
    const c = this.fonted(classes, style, outer)
    const { size } = c
    const length = (name: string) => em(style[name], size)
    if (has('msupsub') || has('svg-align')) c.align = 'left'
    if (has('mfrac') || has('op-limits') || has('katex-accent') || has('x-arrow') || has('mover') || has('munder') || has('col-align-c')) c.align = 'center'
    if (has('col-align-l')) c.align = 'left'
    if (has('col-align-r')) c.align = 'right'

    let made: Box
    if (has('vlist-t')) made = this.vlist(node, c)
    else if (classes.some((name) => LINES.has(name))) made = this.line(length('borderBottomWidth'), has('katex-hdashline'), c.color)
    else if (classes.some((name) => PICTURES.has(name)) || node.children?.some(isSvg)) made = this.picture(node, c)
    else if (has('katex-rule')) {
      const [width, height, up] = [length('borderRightWidth'), length('borderTopWidth'), length('bottom')]
      made = { width, draw: (x, y) => this.rect(x, y - up - height, width, height, c.color) }
    } else if (has('vertical-separator')) {
      const [width, height, down] = [Math.max(length('borderRightWidth'), 20), length('height'), -length('verticalAlign')]
      const dashed = style.borderRightStyle === 'dashed'
      return { width: 0, draw: (x, y) => (dashed ? this.dashes(x - width / 2, y + down - height, height, width, c.color, true) : this.rect(x - width / 2, y + down - height, width, height, c.color)) }
    } else if (has('llap') || has('rlap') || has('clap')) {
      const inner = this.row(node.children.filter((child) => !child.classes?.includes('katex-strut')), c)
      const shift = has('llap') ? 1 : has('clap') ? 0.5 : 0
      return { width: 0, draw: (x, y) => inner.draw(x - inner.width * shift, y, inner.width) }
    } else if (has('nulldelimiter')) made = { ...EMPTY, width: 0.12 * size }
    else if (has('eqn-num')) made = this.symbol({ text: `(${++this.numbers})`, classes: [], style: {} }, c)
    else if (has('cd-label-left') || has('cd-label-right')) {
      const inner = this.row(node.children, c)
      const left = has('cd-label-left')
      return { width: 0, draw: (x, y, room) => inner.draw(left ? x + room / 2 - 0.3 * size - inner.width : x + room / 2 + 0.3 * size, y, inner.width) }
    } else made = this.row(node.children || [], c)

    if (has('cd-vert-arrow')) {
      const inner = made
      made = { width: inner.width, draw: (x, y) => inner.draw(x, y, inner.width) }
    }
    if (has('reflectbox')) {
      const inner = made
      made = {
        width: inner.width,
        draw: (x, y, room) => {
          this.out.push(`<g transform="translate(${round(2 * x + inner.width)} 0) scale(-1 1)">`)
          inner.draw(x, y, room)
          this.out.push('</g>')
        },
      }
    }
    if (has('accent-body') && !has('accent-full')) made = { ...made, width: 0 }
    return this.framed(made, node, c, classes)
  }
  /** 边距、位移、背景。 */
  framed(inner: Box, node: Tree, c: Context, classes: string[]): Box {
    const style = node.style || {}
    const length = (name: string) => em(style[name], c.size)
    const extra = (table: Record<string, [number, number]>, side: 0 | 1) => classes.reduce((n, name) => n + (table[name]?.[side] || 0) * c.size, 0)
    const [padLeft, padRight] = [length('paddingLeft') + extra(PADS, 0), length('paddingRight') + extra(PADS, 1)]
    const [left, right] = [length('marginLeft') + extra(MARGINS, 0), length('marginRight') + extra(MARGINS, 1)]
    const content = style.width && !/%/.test(style.width) ? length('width') : Math.max(inner.width, length('minWidth'))
    const [dx, dy] = [length('left'), length('top')]
    const raise = classes.includes('katex-strut') || !style.verticalAlign ? 0 : length('verticalAlign')
    const back = style.backgroundColor && !classes.some((name) => PICTURES.has(name)) ? style.backgroundColor : ''
    return {
      width: left + padLeft + content + padRight + right,
      fluid: inner.fluid,
      draw: (x, y, room) => {
        if (back) this.rect(x + left, y - (node.height || 0) * 1000, Math.max(content, room), ((node.height || 0) + (node.depth || 0)) * 1000, back)
        inner.draw(x + left + padLeft + dx, y + dy - raise, style.width ? content : Math.max(room - left - right - padLeft - padRight, content))
      },
    }
  }
  line(width: number, dashed: boolean, color: string): Box {
    return { width: 0, fluid: true, draw: (x, y, room) => (dashed ? this.dashes(x, y - width, room, width, color, false) : this.rect(x, y - width, room, width, color)) }
  }
  dashes(x: number, y: number, length: number, width: number, color: string, vertical: boolean) {
    const step = width * 6
    for (let at = 0; at < length; at += step) {
      const size = Math.min(step / 2, length - at)
      this.rect(vertical ? x : x + at, vertical ? y + at : y, vertical ? width : size, vertical ? size : width, color)
    }
  }

  /** 竖着叠的几行。每行里先是一个撑高的柱子，再是内容；内容的基线在 `top` + 柱子高。 */
  vlist(node: Tree, c: Context): Box {
    const list = node.children[0]?.children.find((cell) => cell.classes?.includes('vlist'))
    const rows = (list?.children || []).filter((row) => row.children?.length).map((row) => {
      const own = this.fonted(row.classes || [], row.style, c)
      if (row.classes?.includes('svg-align')) own.align = 'left'
      const strut = row.children[0].classes?.includes('pstrut') ? row.children[0] : null
      const inner = this.framed(this.row(strut ? row.children.slice(1) : row.children, own), { style: { ...row.style, top: '' } }, own, row.classes || [])
      return { inner, align: own.align, y: em(row.style.top, c.size) + em(strut?.style.height, c.size) }
    })
    const width = Math.max(0, ...rows.map((r) => r.inner.width))
    return {
      width,
      draw(x, y) {
        for (const r of rows) {
          const free = Math.max(0, width - r.inner.width)
          r.inner.draw(x + (r.inner.fluid || r.align === 'left' ? 0 : r.align === 'center' ? free / 2 : free), y + r.y, width)
        }
      },
    }
  }

  /** 拉长的箭头、根号、括号：里面是一张或几张 SVG，底边在基线上。 */
  picture(node: Tree, c: Context): Box {
    const style = node.style || {}
    const height = em(style.height, c.size) || (node.height || 0) * 1000
    const classes = node.classes
    return {
      width: Math.max(em(style.minWidth, c.size), em(style.width, c.size)),
      fluid: !style.width || /%/.test(style.width),
      draw: (x, y, room) => {
        const width = style.width && !/%/.test(style.width) ? em(style.width, c.size) : room
        if (classes.includes('fbox') || classes.includes('fcolorbox')) {
          const border = em(style.borderWidth, c.size) || 0.04 * c.size
          const color = style.borderColor || c.color
          if (style.backgroundColor) this.rect(x, y - height, width, height, style.backgroundColor)
          this.rect(x, y - height, width, border, color)
          this.rect(x, y - border, width, border, color)
          this.rect(x, y - height, border, height, color)
          this.rect(x + width - border, y - height, border, height, color)
          return
        }
        if (style.backgroundColor) this.rect(x, y - height, width, height, style.backgroundColor)
        if (classes.includes('angl')) {
          this.rect(x, y - height, width, 0.049 * c.size, c.color)
          this.rect(x + width - 0.049 * c.size, y - height, 0.049 * c.size, height, c.color)
          return
        }
        if (classes.includes('katex-sout')) return this.rect(x, y - 0.08 * c.size, width, 0.08 * c.size, c.color)
        for (const child of node.children || []) this.image(child, x, y, width, height, c)
      },
    }
  }
  image(node: Tree, x: number, y: number, width: number, height: number, c: Context) {
    const classes = node.classes || []
    if (isSvg(node)) {
      this.cover(x, y - height, x + width, y)
      const { viewBox, preserveAspectRatio } = node.attributes
      const inner = node.children.map((child: any) => (child.toMarkup() as string).replace(/"([\d.]+)em"/g, (_, n) => `"${round(+n * c.size)}"`)).join('')
      const view = viewBox ? ` viewBox="${viewBox}" preserveAspectRatio="${preserveAspectRatio || 'xMidYMid'}"` : ''
      this.out.push(`<svg x="${round(x)}" y="${round(y - height)}" width="${round(width)}" height="${round(height)}"${view} overflow="hidden" fill="${c.color}" stroke="${c.color}">${inner.replace(/<path /g, '<path stroke="none" ')}</svg>`)
      return
    }
    // 几段拼成一条：左右两半的箭头、三段的大括号。
    const parts: Record<string, [number, number]> = { 'halfarrow-left': [0, 0.502], 'halfarrow-right': [0.498, 0.502], 'brace-left': [0, 0.251], 'brace-center': [0.25, 0.5], 'brace-right': [0.749, 0.251] }
    const name = classes.find((n) => parts[n])
    const [from, share] = parts[name] || [0, 1]
    for (const child of node.children || []) this.image(child, x + width * from, y, width * share, height, c)
  }
}

/** 编号和公式之间至少空这么多。 */
const TAG_GAP = 1000
/** `tex` 有错时抛出。 */
export function formula(tex: string, display: boolean): Formula {
  const tree: Tree = __renderToHTMLTree(tex, { displayMode: display, throwOnError: true, strict: 'ignore', trust: false })
  const find = (node: Tree): Tree => (node.classes?.includes('katex-html') ? node : (node.children || []).map(find).find(Boolean))
  const layout = new Layout()
  const context: Context = { size: 1000, family: 'Main', bold: false, italic: false, align: 'left', color: 'currentColor' }
  // `\\` 换行：每行几个 base。
  const lines: { children: Tree[]; gap: number }[] = [{ children: [], gap: 0 }]
  let tag: Tree | null = null
  for (const child of find(tree).children) {
    if (child.classes.includes('katex-newline')) lines.push({ children: [], gap: em(child.style?.marginTop, 1000) })
    else if (child.classes.includes('katex-tag')) tag = child
    else lines[lines.length - 1].children.push(child)
  }
  // 几行时每行至少有一行字高。
  const least = lines.length > 1 ? { up: 0.9, down: 0.3 } : { up: 0, down: 0 }
  const rows = lines.filter((l) => l.children.length).map((l) => ({ ...l, box: layout.row(l.children, context), up: 1000 * Math.max(least.up, ...l.children.map((b) => b.height || 0)), down: 1000 * Math.max(least.down, ...l.children.map((b) => b.depth || 0)) }))
  const label = tag ? layout.row([tag], context) : null
  const body = Math.max(0, ...rows.map((r) => r.box.width))
  const width = body + (label ? TAG_GAP + label.width : 0)
  const ascent = Math.max(rows[0]?.up || 0, label ? 750 : 0)
  let y = 0
  rows.forEach((r, i) => {
    if (i) y += rows[i - 1].down + r.up + r.gap
    r.box.draw(display ? (body - r.box.width) / 2 : 0, y, r.box.width)
  })
  if (label) label.draw(body + TAG_GAP, y / 2, label.width)
  const descent = y + (rows[rows.length - 1]?.down || 0)
  // 斜体会超出自己的框一点。
  layout.cover(-60, -ascent, width + 60, descent)
  const { left, top, right, bottom } = layout.ink
  const [w, h] = [right - left, bottom - top + 60]
  return {
    width: width / 1000, ascent: ascent / 1000, descent: descent / 1000,
    picture: { left: left / 1000, top: (top - 30) / 1000, width: w / 1000, height: h / 1000 },
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${round(w / 10)}" height="${round(h / 10)}" viewBox="${round(left)} ${round(top - 30)} ${round(w)} ${round(h)}">${layout.out.join('')}</svg>`,
  }
}
