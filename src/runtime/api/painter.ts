// `Canvas` 的绘图上下文：包着微信的 2D 画布，接受动画值，坐标按 point 算。

import { AnimatedNode, subscribe } from '../motion/animated.ts'
import { resolveColors, familyOf } from '../style/css.ts'
import { env } from '../core/tree.ts'
import { mediaDenied } from '../services/access.ts'
import { imageSource } from '../services/assets.ts'

type Command = [string, ...any[]]
const num = (v: any): number => (typeof v === 'number' ? v : v instanceof AnimatedNode ? v.number() : Number(v) || 0)
const PATH = ['moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'closePath']

/** SVG 路径 → 绘图命令。 */
export function parsePath(d: string): Command[] {
  const out: Command[] = []
  const tokens = d.match(/[a-df-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []
  let i = 0
  let [x, y, sx, sy, cx, cy] = [0, 0, 0, 0, 0, 0]
  let last = ''
  let cmd = ''
  const read = () => Number(tokens[i++])
  /** 圆弧的两个标志位可能和后面的数连着写：`a1 1 0 011 1`。 */
  const flag = () => {
    const t = tokens[i]
    if (t.length > 1 && /^[01]/.test(t)) {
      tokens[i] = t.slice(1)
      return Number(t[0])
    }
    return read()
  }
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i])) cmd = tokens[i++]
    else if (cmd === 'M') cmd = 'L'
    else if (cmd === 'm') cmd = 'l'
    else if (!cmd || /z/i.test(cmd)) break
    const rel = cmd === cmd.toLowerCase()
    const [bx, by] = rel ? [x, y] : [0, 0]
    const up = cmd.toUpperCase()
    if (up === 'M' || up === 'L') {
      x = bx + read()
      y = by + read()
      if (up === 'M') [sx, sy] = [x, y]
      out.push([up === 'M' ? 'moveTo' : 'lineTo', x, y])
    } else if (up === 'H' || up === 'V') {
      if (up === 'H') x = bx + read()
      else y = by + read()
      out.push(['lineTo', x, y])
    } else if (up === 'C' || up === 'S') {
      const smooth = /[CS]/.test(last)
      const [ax, ay] = up === 'C' ? [bx + read(), by + read()] : smooth ? [2 * x - cx, 2 * y - cy] : [x, y]
      cx = bx + read()
      cy = by + read()
      x = bx + read()
      y = by + read()
      out.push(['bezierCurveTo', ax, ay, cx, cy, x, y])
    } else if (up === 'Q' || up === 'T') {
      const smooth = /[QT]/.test(last)
      if (up === 'Q') [cx, cy] = [bx + read(), by + read()]
      else [cx, cy] = smooth ? [2 * x - cx, 2 * y - cy] : [x, y]
      x = bx + read()
      y = by + read()
      out.push(['quadraticCurveTo', cx, cy, x, y])
    } else if (up === 'A') {
      const [rx, ry, turn, large, sweep] = [Math.abs(read()), Math.abs(read()), (read() * Math.PI) / 180, flag(), flag()]
      const [ex, ey] = [bx + read(), by + read()]
      out.push(...arc(x, y, rx, ry, turn, large, sweep, ex, ey))
      x = ex
      y = ey
    } else if (up === 'Z') {
      out.push(['closePath'])
      x = sx
      y = sy
    }
    last = up
  }
  return out
}

/** SVG 的端点式圆弧 → 圆心式。 */
function arc(x: number, y: number, rx: number, ry: number, turn: number, large: number, sweep: number, ex: number, ey: number): Command[] {
  if (!rx || !ry) return [['lineTo', ex, ey]]
  if (x === ex && y === ey) return []
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  const [dx, dy] = [(x - ex) / 2, (y - ey) / 2]
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy]
  const over = (px / rx) ** 2 + (py / ry) ** 2
  if (over > 1) {
    rx *= Math.sqrt(over)
    ry *= Math.sqrt(over)
  }
  const k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px))) * (large === sweep ? -1 : 1)
  const [ox, oy] = [(k * rx * py) / ry, (-k * ry * px) / rx]
  const [cx, cy] = [cos * ox - sin * oy + (x + ex) / 2, sin * ox + cos * oy + (y + ey) / 2]
  const from = Math.atan2((py - oy) / ry, (px - ox) / rx)
  const to = Math.atan2((-py - oy) / ry, (-px - ox) / rx)
  return [['ellipse', cx, cy, rx, ry, turn, from, to, !sweep]]
}

/** 反复 `path.addPath(path)` 会成倍变长，到这么多为止。 */
const MAX_COMMANDS = 2 ** 20
export class Path2D {
  /** @internal */
  commands: Command[] = []
  constructor(path?: Path2D | string) {
    if (path instanceof Path2D) this.commands = path.commands.slice()
    else if (typeof path === 'string') this.commands = parsePath(path)
  }
  addPath(path: Path2D) {
    // 先记下长度：可以把自己接在后面。
    const count = path.commands.length
    if (this.commands.length + count > MAX_COMMANDS) throw new RangeError(`Path2D：路径超过 ${MAX_COMMANDS} 段`)
    for (let i = 0; i < count; i++) this.commands.push(path.commands[i])
  }
}
for (const name of PATH) (Path2D.prototype as any)[name] = function (...args: any[]) { this.commands.push([name, ...args]) }

function roundRect(cx: any, x: number, y: number, w: number, h: number, radii: any) {
  const r = (Array.isArray(radii) ? radii : [radii ?? 0]).map(num)
  if (cx.roundRect) {
    cx.roundRect(x, y, w, h, r)
    return
  }
  const [tl, tr = tl, br = tl, bl = tr] = r.map((v) => Math.min(Math.abs(v), Math.abs(w) / 2, Math.abs(h) / 2))
  cx.moveTo(x + tl, y)
  cx.arcTo(x + w, y, x + w, y + h, tr)
  cx.arcTo(x + w, y + h, x, y + h, br)
  cx.arcTo(x, y + h, x, y, bl)
  cx.arcTo(x, y, x + w, y, tl)
  cx.closePath()
}
function run(cx: any, [name, ...args]: Command) {
  if (name === 'roundRect') roundRect(cx, num(args[0]), num(args[1]), num(args[2]), num(args[3]), args[4])
  else cx[name](...args.map((a) => (typeof a === 'boolean' ? a : num(a))))
}

/** 画布的 `font` 不接受行高和主题字体名：`500 14px/20px mono` → `500 14px ui-monospace,…`。 */
export const canvasFont = (font: string) => {
  const m = /^(.*?\d(?:px|pt|r?em|%))(?:\s*\/\s*\S+)?\s+(.+)$/.exec(font)
  return m ? `${m[1]} ${familyOf(m[2])}` : font
}

export interface Pictures { get(uri: string): any | null }

/** 应用里 `cx instanceof CanvasRenderingContext2D` 用的类。 */
export class CanvasRenderingContext2D {}
const gradients = new WeakSet<object>()
export class CanvasGradient {
  static [Symbol.hasInstance](v: any) { return typeof v === 'object' && v !== null && gradients.has(v) }
}

/** @param heard 用到的动画值，变了要重画 */
export function createPainter(canvas: any, ratio: number, pictures: Pictures, ink: () => string, heard?: Set<AnimatedNode>) {
  const cx = canvas.getContext('2d')
  const see = (v: any) => {
    if (v instanceof AnimatedNode) heard?.add(v)
    return v
  }
  const paint = (v: any): any => {
    if (v instanceof AnimatedNode) return String(see(v).live())
    if (typeof v !== 'string') return v
    return /currentcolor/i.test(v) ? ink() : resolveColors(v.includes('(') ? v : v, env)
  }
  // 画布自己的当前路径，和画它时坐标变换的编号。
  let current: Command[] = []
  let turn = 0
  let turns = 0
  let turned = 0
  let mixed = false
  const add = (c: Command) => {
    if (!current.length) { turned = turn; mixed = false } else if (turned !== turn) mixed = true
    current.push(c)
    run(cx, c)
  }
  /** 小程序的画布不接受 `Path2D`：借当前路径来画，用完放回去。 */
  const shape = <T>(path: Path2D, use: () => T): T => {
    cx.beginPath()
    for (const c of path.commands) {
      c.forEach(see)
      run(cx, c)
    }
    const out = use()
    if (!mixed && turned === turn) {
      cx.beginPath()
      for (const c of current) run(cx, c)
    }
    return out
  }
  /** `fill(path, rule)`、`fill(rule)`、`fill()`。 */
  const onPath = (name: string) => (path?: any, rule?: any) => {
    const go = () => (rule ? cx[name](rule) : cx[name]())
    if (path instanceof Path2D) return void shape(path, go)
    rule = path
    go()
  }
  const test = (name: string) => (...args: any[]) => {
    const path = args[0] instanceof Path2D ? args.shift() : null
    const [x, y, ...rest] = args
    const go = () => cx[name](x * ratio, y * ratio, ...rest)
    return path ? shape(path, go) : go()
  }
  const gradient = (make: () => any, colorOf = (s: string) => paint(s)) => {
    const g = make()
    gradients.add(g)
    const add = g.addColorStop.bind(g)
    g.addColorStop = (offset: number, color: string) => add(Math.min(1, Math.max(0, num(offset))), colorOf(color))
    return g
  }
  const own: any = Object.assign(Object.create(CanvasRenderingContext2D.prototype), {
    /** 组件库自己用：取数并记住用到的动画值。 */
    read: (v: any) => num(see(v)),
    canvas: { width: canvas.width / ratio, height: canvas.height / ratio },
    fill: onPath('fill'), stroke: onPath('stroke'), clip: onPath('clip'),
    isPointInPath: test('isPointInPath'), isPointInStroke: test('isPointInStroke'),
    resetTransform: () => cx.setTransform(ratio, 0, 0, ratio, 0, 0),
    setTransform: (...a: any[]) => cx.setTransform(...(a.map((v) => num(see(v)) * ratio) as [number, number, number, number, number, number])),
    setLineDash: (list: any[]) => cx.setLineDash(list.map(num)),
    getLineDash: () => (cx.getLineDash ? cx.getLineDash() : []),
    fillText: (text: string, ...a: any[]) => cx.fillText(String(text), ...a.filter((v) => v !== undefined).map((v) => num(see(v)))),
    strokeText: (text: string, ...a: any[]) => cx.strokeText(String(text), ...a.filter((v) => v !== undefined).map((v) => num(see(v)))),
    measureText(text: string) {
      const m = cx.measureText(String(text))
      const size = Number(/([\d.]+)px/.exec(cx.font)?.[1]) || 16
      return { width: m.width, fontBoundingBoxAscent: m.fontBoundingBoxAscent ?? size * 0.93, fontBoundingBoxDescent: m.fontBoundingBoxDescent ?? size * 0.24 }
    },
    createLinearGradient: (...a: [number, number, number, number]) => gradient(() => cx.createLinearGradient(...a)),
    createRadialGradient: (...a: [number, number, number, number, number, number]) => gradient(() => cx.createRadialGradient(...a)),
    // 没有锥形渐变的基础库用一个空的线性渐变代替。
    createConicGradient: (...a: [number, number, number]) => gradient(() => (cx.createConicGradient ? cx.createConicGradient(...a) : cx.createLinearGradient(0, 0, own.canvas.width, 0))),
    drawImage(source: any, ...args: any[]) {
      const uri = typeof source === 'string' ? source : source?.url
      const image = uri ? pictures.get(uri) : source?.canvas || source
      if (!image) return
      const a = args.map((v) => num(see(v)))
      // 只给位置时按文件名里的倍率（`@3x`）算大小。
      const density = Number(/@(\d+(?:\.\d+)?)x\.[^./]+$/.exec(uri || '')?.[1] || 1)
      if (a.length <= 2) cx.drawImage(image, a[0] || 0, a[1] || 0, source?.size?.width ?? image.width / density, source?.size?.height ?? image.height / density)
      else cx.drawImage(image, ...(a as [number, number, number, number]))
    },
  })
  for (const name of PATH) own[name] = (...args: any[]) => add([name, ...args.map(see)])
  own.beginPath = () => { current = []; cx.beginPath() }
  for (const name of ['save', 'restore', 'fillRect', 'strokeRect', 'clearRect']) own[name] = (...args: any[]) => cx[name](...args.map((v) => num(see(v))))
  for (const name of ['translate', 'scale', 'rotate', 'transform', 'setTransform', 'resetTransform']) {
    const apply = own[name] || ((...args: any[]) => cx[name](...args.map((v) => num(see(v)))))
    own[name] = (...args: any[]) => { turn = ++turns; apply(...args) }
  }
  const kept: Record<string, any> = {}
  const define = (name: string, set: (v: any) => void, initial: any) => {
    kept[name] = initial
    Object.defineProperty(own, name, { get: () => kept[name], set(v) { kept[name] = v; set(v) } })
  }
  for (const name of ['fillStyle', 'strokeStyle', 'shadowColor']) define(name, (v) => (cx[name] = paint(v)), '#000000')
  for (const [name, initial] of Object.entries({ lineWidth: 1, miterLimit: 10, lineDashOffset: 0, globalAlpha: 1, shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0 })) define(name, (v) => (cx[name] = num(see(v)) * (name.startsWith('shadow') ? ratio : 1)), initial)
  for (const [name, initial] of Object.entries({ lineCap: 'butt', lineJoin: 'miter', globalCompositeOperation: 'source-over', textAlign: 'start', textBaseline: 'alphabetic', fontVariantNumeric: 'normal' })) define(name, (v) => (cx[name] = v), initial)
  define('font', (v) => (cx.font = canvasFont(v)), '10px sans-serif')
  const save = own.save
  const stack: [Record<string, any>, number][] = []
  own.save = () => {
    stack.push([{ ...kept }, turn])
    save()
  }
  own.restore = () => {
    const last = stack.pop()
    if (last) {
      Object.assign(kept, last[0])
      turn = last[1]
    }
    cx.restore()
  }
  cx.setTransform(ratio, 0, 0, ratio, 0, 0)
  return own
}

/** 画布里用的图片：异步装好，装好后调用 `ready`。 */
export function createPictures(canvas: any, ready: () => void): Pictures {
  const known = new Map<string, { image: any; ok: boolean }>()
  return {
    get(uri) {
      const entry = known.get(uri)
      if (entry) return entry.ok ? entry.image : null
      if (typeof canvas.createImage !== 'function') return null
      const made = { image: canvas.createImage(), ok: false }
      known.set(uri, made)
      made.image.onload = () => {
        made.ok = true
        ready()
      }
      made.image.onerror = () => {}
      const refused = mediaDenied('a canvas image', uri)
      if (refused) console.warn(`[nsh] ${refused.message}`)
      else made.image.src = imageSource(uri)
      return null
    },
  }
}

export { subscribe }
