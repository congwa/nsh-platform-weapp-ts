// `Terminal`：画程序的输出，把打的字发回去。程序是应用的：WebSocket、自己写的命令行都行。

import { fontScale, reduceMotion, token } from '../../core/env.ts'
import { List } from '../../elements/list.ts'
import { textWidth } from '../../services/text.ts'
import { afterAnswer, api, computed, effect, host, look, NO_REF, part, show, signal, untracked, type Accessor, type Node, type Props } from '../parts.ts'
import { sink } from '../sink.ts'
import { Vt, type Color, type Run, type Style } from './vt.ts'

/** VS Code 的 16 色。 */
const ANSI = ['#000000', '#cd3131', '#0dbc79', '#e5e510', '#2472c8', '#bc3fbc', '#11a8cd', '#e5e5e5', '#666666', '#f14c4c', '#23d18b', '#f5f543', '#3b8eea', '#d670d6', '#29b8db', '#ffffff']
/** 量出大小之前最多记这么多字。 */
const EARLY = 200_000
const MONO = 'ui-monospace, Menlo, Consolas, monospace'

export function colorOf(c: Color, ansi: any[] = ANSI): string {
  if (Array.isArray(c)) return `rgb(${c.join(',')})`
  if (c < 16) return ansi[c]
  if (c >= 232) return `rgb(${[0, 0, 0].map(() => 8 + (c - 232) * 10).join(',')})`
  const level = (v: number) => (v ? 55 + v * 40 : 0)
  return `rgb(${[level(Math.floor((c - 16) / 36)), level(Math.floor((c - 16) / 6) % 6), level((c - 16) % 6)].join(',')})`
}

export function Terminal(props: Props): Node {
  const vt = new Vt(80, 24, untracked(() => props.scrollback) ?? 1000)
  const rev = signal(0)
  let queued = false
  const changed = () => {
    if (queued) return
    queued = true
    setTimeout(() => {
      queued = false
      rev.update((n) => n + 1)
    }, 16)
  }
  const report = () => {
    for (const e of vt.take()) {
      if (e.type === 'bell') props.onBell?.()
      else if (e.type === 'title') props.onTitleChange?.({ title: e.title })
      else if (!untracked(() => props.readOnly)) props.onData?.({ data: e.data })
    }
  }
  /** 量出大小之前收到的，那时按 80 列排。 */
  let early: string | null = ''
  const write = (data: string) => {
    vt.feed(String(data))
    if (early !== null) early = early.length + String(data).length > EARLY ? null : early + data
    changed()
    afterAnswer(report)
  }

  // 大小 ----
  const family = () => props.fontFamily ?? token('font-mono') ?? MONO
  const size = () => props.fontSize ?? 13
  const cell = computed(() => textWidth('0000000000', { fontSize: size() * fontScale(), fontFamily: family() }) / 10)
  const height = () => props.lineHeight ?? 18
  const box = signal({ width: 0, height: 0 }, { equals: (a, b) => a.width === b.width && a.height === b.height })
  let told = ''
  effect(() => {
    const [w, h, cw, lh] = [box().width, box().height, cell(), height() * fontScale()]
    if (w < cw || h < lh) return
    const [cols, rows] = [Math.floor(w / cw + 0.01), Math.floor(h / lh + 0.01)]
    if (told === `${cols},${rows}`) return
    told = `${cols},${rows}`
    vt.resize(cols, rows)
    // 第一次知道大小：先到的内容按这个宽度重排，不然超出的部分就丢了。
    if (early) vt.replay(early)
    early = null
    changed()
    untracked(() => props.onResize?.({ cols, rows }))
  })

  // 颜色 ----
  const ink = () => props.palette?.foreground ?? token('foreground')
  const paper = () => props.palette?.background ?? token('background')
  const styleOf = (s: Style): Props => {
    const ansi = props.palette?.ansi || ANSI
    let [fg, bg] = [s.fg === undefined ? null : colorOf(s.fg, ansi), s.bg === undefined ? null : colorOf(s.bg, ansi)]
    if (s.inverse) [fg, bg] = [bg ?? paper(), fg ?? ink()]
    const lines = [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ')
    return {
      ...(fg ? { color: s.hidden ? 'transparent' : fg } : s.hidden ? { color: 'transparent' } : {}), ...(bg ? { backgroundColor: bg } : {}),
      ...(s.bold ? { fontWeight: 'bold' } : {}), ...(s.italic ? { fontStyle: 'italic' } : {}), ...(s.dim ? { opacity: 0.6 } : {}), ...(lines ? { textDecorationLine: lines } : {}),
    }
  }

  // 输入 ----
  const focused = signal(false)
  const typedAt = signal(0)
  let field: Node | null = null
  const keys = sink()
  const send = (data: string) => {
    if (!data) return
    typedAt.update((n) => n + 1)
    toEnd()
    props.onData?.({ data })
  }
  const typed = ({ value: text }: { value: string }) => {
    const { gone, added, word } = keys.read(text)
    send((word ? '\x17' : '\x7f'.repeat(gone)) + added.replace(/\r?\n/g, '\r'))
  }
  const input = () =>
    part({
      tag: 'input', __keep: true, ref: (n: Node) => void (field = n),
      value: keys.value, onChange: typed, submitBehavior: 'submit', returnKeyType: 'send', autoCorrect: false, autoCapitalize: 'none', caret: false,
      onSubmit: () => send('\r'),
      onFocus: () => focused.set(true), 
      onBlur: () => {
        focused.set(false)
        keys.fill()
      },
      accessibilityLabel: () => props.accessibilityLabel,
      __base: () => ({ position: 'absolute', left: 0, right: 0, bottom: 0, height: height(), opacity: 0, zIndex: -1, fontSize: size(), color: 'transparent' }),
    })

  // 行 ----
  const data = computed(() => {
    rev()
    return { length: vt.count, at: (i: number) => i }
  }, { equals: (a, b) => a.length === b.length })
  const row = (_: any, index: Accessor<number>) => {
    const runs = computed<Run[]>(() => {
      rev()
      return vt.runs(index())
    }, { equals: (a, b) => a.length === b.length && a.every((r, i) => r.text === b[i].text && r.at === b[i].at && r.style === b[i].style) })
    const cursor = computed(() => {
      rev()
      return !props.readOnly && vt.cursorVisible && index() === vt.count - vt.rows + vt.y ? vt.x : null
    })
    return part(
      { __base: () => ({ position: 'relative', height: height() * fontScale() }) },
      () => {
        const list = runs()
        const cw = cell()
        return list.map((r, i) => part({ tag: 'text', selectable: true, __base: () => ({ position: 'absolute', top: 0, left: r.at * cw, noWrap: true, lineHeight: height(), ...(r.style.bg !== undefined || r.style.inverse ? { minWidth: (list[i + 1]?.at ?? r.at + r.text.length) * cw - r.at * cw } : {}), ...styleOf(r.style) }) }, r.text))
      },
      show(() => cursor() !== null, () => caret(cursor)),
    )
  }
  const caret = (at: Accessor<number | null>) => {
    const on = signal(true)
    effect(() => {
      typedAt()
      at()
      untracked(() => on.set(true))
      if (!focused() || !(props.cursorBlink ?? true) || reduceMotion()) return
      const timer = setInterval(() => on.set(!untracked(on)), 530)
      return () => clearInterval(timer)
    })
    return part({
      ...look(props, 'cursor'), testID: 'terminal-cursor', pointerEvents: 'none',
      __base: () => ({ position: 'absolute', top: 0, bottom: 0, left: (at() ?? 0) * cell(), width: cell(), ...(focused() ? { backgroundColor: ink() } : { borderWidth: 1, borderColor: ink() }), opacity: 0.6 }),
      __live: () => (on() ? {} : { opacity: 0 }),
    })
  }
  const list = List({
    get each() { return data() }, children: row, alignment: 'bottom', get estimatedItemSize() { return height() * fontScale() },
    get style() { return { flex: 1, minHeight: 0, ...(props.palette?.background ? { backgroundColor: props.palette.background } : {}) } },
    onLayout: ({ bounds }: any) => box.set(bounds.size),
  })
  const toEnd = () => list.scrollToEnd({ animated: false })

  const node = host(
    props,
    {
      skip: NO_REF,
      __base: () => ({ position: 'relative', display: 'flex', flexDirection: 'column', overflow: 'hidden', fontFamily: family(), fontSize: size(), color: ink() }),
      onPress: () => !untracked(() => props.readOnly) && field?.focus(),
    },
    list,
    show(() => !props.readOnly, input),
  )
  api(props, node, {
    write,
    reset() {
      vt.reset()
      if (early) early = ''
      changed()
    },
    text: async () => vt.text(),
    focus: () => void (!untracked(() => props.readOnly) && afterAnswer(() => field?.focus())),
    clearInput: keys.fill,
  })
  return node
}
