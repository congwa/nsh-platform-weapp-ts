// 官方脚本的一行 → 触摸、按键和对页面的检查。
// 每个指令的含义以官方跑用例的程序为准：longbridge/nsh-compat 的 `src/apps.rs`、`values.rs`、`drawing.rs`。

import type { Opened } from '../harness/run.ts'

export interface Step { /** 在这个用例里的编号，写进 `expected.json`：一行的原文，重复的带 ` #2`。 */ id: string; line: string }
export interface Case { group: string; name: string; steps: Step[]; /** 用 `nsh/test` 写的（`tests.ts`）：文件和它打开的应用。 */ test?: string; app?: string }
/** `null` 是一致；`direct` 是手指碰不到、改成直接发的原因。 */
export interface Outcome { found: string | null; direct?: string }
/** 换掉官方查法的检查：返回 `null` 是一致，不然是看到的样子。 */
export type Check = (t: Bench, line: string) => Promise<string | null>

const PRESET = /^(viewport|platform|fontscale) /
/** 脚本按 `tap id:case-<用例>` 分段；`covers` 是声明，不是步骤。 */
export function parseScript(group: string, script: string): { cases: Case[]; preset: string[] } {
  const lines = script.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#') && !line.startsWith('covers '))
  const cases: Case[] = []
  const preset: string[] = []
  for (const line of lines) {
    if (PRESET.test(line)) {
      preset.push(line)
      continue
    }
    const start = /^tap id:case-(\S+)$/.exec(line)
    if (start) cases.push({ group, name: start[1], steps: [] })
    else if (!cases.length) cases.push({ group, name: 'start', steps: [] })
    const { steps } = cases[cases.length - 1]
    const count = steps.filter((s) => s.line === line).length
    steps.push({ id: count ? `${line} #${count + 1}` : line, line })
  }
  return { cases, preset }
}

/** `text:"有 空格" 其余`、`id:x 其余` → [选择器, 其余]。 */
export function selector(arg: string): [string, string] {
  const quoted = /^([^\s"]*:)"([^"]*)"\s*([^]*)$/.exec(arg)
  if (quoted) return [quoted[1] + quoted[2], quoted[3]]
  const at = arg.indexOf(' ')
  return at < 0 ? [arg, ''] : [arg.slice(0, at), arg.slice(at + 1)]
}
/** `a=1 b="两 个"`；同一个键写几次是列表。 */
export function fields(text: string): Record<string, any> {
  const out: Record<string, any> = {}
  for (const [, key, quoted, bare] of text.matchAll(/([^\s=]+)=(?:"([^"]*)"|(\S*))/g)) {
    const value = quoted !== undefined ? quoted : bare === 'true' ? true : bare === 'false' ? false : bare !== '' && !Number.isNaN(Number(bare)) ? Number(bare) : bare
    if (key === 'uris') (out.uris ||= []).push(String(value))
    else out[key] = value
  }
  return out
}
const SELECTOR = /^(id|label|text|span|scroll|parent|below):/

/** 名字 → 微信 `onKeyDown` 里的 `key`、`code`。 */
const KEYS: Record<string, [string, string]> = {
  up: ['ArrowUp', 'ArrowUp'], down: ['ArrowDown', 'ArrowDown'], left: ['ArrowLeft', 'ArrowLeft'], right: ['ArrowRight', 'ArrowRight'], enter: ['Enter', 'Enter'], return: ['Enter', 'Enter'], tab: ['Tab', 'Tab'], escape: ['Escape', 'Escape'], esc: ['Escape', 'Escape'],
  space: [' ', 'Space'], backspace: ['Backspace', 'Backspace'], delete: ['Delete', 'Delete'], home: ['Home', 'Home'], end: ['End', 'End'], pageup: ['PageUp', 'PageUp'], pagedown: ['PageDown', 'PageDown'],
}
const MODS: Record<string, [string, string, number]> = { shift: ['Shift', 'ShiftLeft', 8], ctrl: ['Control', 'ControlLeft', 2], alt: ['Alt', 'AltLeft', 1], cmd: ['Meta', 'MetaLeft', 4], mod: ['Meta', 'MetaLeft', 4] }
const VIRTUAL: Record<string, number> = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34, Shift: 16, Control: 17, Alt: 18, Meta: 91 }
const js = JSON.stringify

/** 换成另一行来查；`at` 是每一步的编号 → 换成的那一行。 */
export const instead = (at: Record<string, string>): Record<string, Check> => Object.fromEntries(Object.entries(at).map(([id, line]) => [id, (t) => t.as(line)]))
/** 依次做几行，第一个对不上的就是结果。 */
export const all = (...lines: string[]): Check => async (t) => {
  for (const line of lines) {
    const found = await t.as(line)
    if (found !== null) return `${line}：${found}`
  }
  return null
}
/** `tap` 这一步 700 毫秒后 `name` 还在，`later` 那一步查的就是这个。 */
export const lingers = (tap: string, name: string, later: string): Record<string, Check> => {
  const there = new WeakMap<Bench, boolean>()
  return {
    [tap]: async (t, line) => {
      const found = await t.as(line)
      await new Promise((done) => setTimeout(done, 700))
      there.set(t, await t.ask(`view(${js(name)}) !== null`))
      return found
    },
    [later]: async (t) => (there.get(t) ? null : '700 毫秒后已经不在了'),
  }
}
/** 应用写出来的文字里有环境定的数（编号、时间）：给出这一步的 `expect` 里要放宽的地方。 */
export const loosely = (loosen: (pattern: string) => string): Check => async (t, line) => {
  const want = line.slice('expect '.length).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const found = await t.until(`((pattern) => compat.texts().some((text) => pattern.test(text)))(new RegExp(${js(`^${loosen(want)}$`)}))`, `没有合得上的：${loosen(want)}`)
  return found && `${found}；${await t.ask(`texts().filter((text) => text.slice(0, 4) === ${js(line.slice(7, 11))}).join(' / ')`)}`
}
/** 官方是一整段文字，小程序分成几段：连起来看。 */
export const joined = (selector: string, want: string): Check => (t) => t.until(`compat.words(${js(selector)}).includes(${js(want)})`, `连起来没有 ${want}`)
/** 鼠标移到图表上 → 手指按住滑到那里；移开 → 抬手。 */
export const scrub = (steps: string[]): Record<string, Check> => Object.fromEntries(steps.map((id) => [id, (t, line) => {
  const [, name, event, x, y] = /^event (\S+) (\S+)(?: position\.x=(\S+) position\.y=(\S+))?$/.exec(line)
  return event === 'onMouseMove' ? t.hover(name, Number(x), Number(y)) : t.leave()
}]))

/** 一个用例开着的页面。 */
export class Bench {
  page: Opened
  /** 对不上时等多久。 */
  patience: number
  private finger: { origin: [number, number]; send: (phase: string, at?: number[]) => Promise<any> } | null = null
  private hovering: string | null = null
  constructor(page: Opened, patience: number) {
    this.page = page
    this.patience = patience
  }
  ask = <T = any>(code: string): Promise<T> => this.page.evaluate(`compat.${code}`)
  settle = () => this.ask('settle(1000)')
  wait = (step: string, args: any, ms = this.patience): Promise<string | null> => this.ask(`wait(${js(step)}, ${js(args)}, ${ms})`)
  /** 等一段代码为真，`null` 是等到了。 */
  async until(code: string, what: string, ms = this.patience): Promise<string | null> {
    const end = Date.now() + ms
    for (;;) {
      if (await this.page.evaluate(`!!(${code})`).catch(() => false)) return null
      if (Date.now() > end) return what
      await new Promise((done) => setTimeout(done, 30))
    }
  }
  bounds = (name: string): Promise<{ x: number; y: number; width: number; height: number } | null> => this.ask(`rectOf(compat.view(${js(name)}))`)

  /** 弹层还在滑进来时等它停下，手指才不会按到别处。 */
  private async rested<T extends { at?: number[] | null }>(name: string, find: () => Promise<T | null>): Promise<T | null> {
    let last = await find()
    for (const end = Date.now() + 1500; Date.now() < end;) {
      await new Promise((done) => setTimeout(done, 32))
      if (!(await this.ask(`still(${js(name)})`))) continue
      const next = await find()
      if (js(next) === js(last)) return next
      last = next
    }
    return last
  }

  /** 换一行指令来查：官方的查法在小程序里对不上位置时用。 */
  async as(line: string): Promise<string | null> {
    return (await this.run(line)).found
  }
  /** 图表在触摸屏上按住横着滑来看，和官方在手机上一样：滑到那里，一直按着。 */
  async hover(name: string, x: number, y: number): Promise<string | null> {
    if (this.hovering !== name) {
      await this.leave()
      const { found } = await this.touch(`start ${/\s/.test(name) ? name.replace(/:([^:]*)$/, ':"$1"') : name} ${x + (x < 30 ? 20 : -20)} ${y}`)
      if (found) return found
      this.hovering = name
      for (const at of [15, 10, 5]) await this.touch(`move ${x + (x < 30 ? at : -at)} ${y}`)
    }
    return (await this.touch(`move ${x} ${y}`)).found
  }
  /** 画布上现在画着的命令里，有没有一条合得上。 */
  async drawn(name: string, pattern: RegExp): Promise<string | null> {
    return this.until(`(compat.drawn(${js(name)}) || []).some((op) => ${pattern}.test(op))`, `没有画 ${pattern}`)
  }
  async leave(): Promise<string | null> {
    if (!this.hovering) return null
    this.hovering = null
    return (await this.touch('end')).found
  }

  async tap(name: string): Promise<Outcome> {
    await this.leave()
    await this.settle()
    const target = await this.rested(name, () => this.ask(`tapAt(${js(name)})`))
    if (target.error) return { found: target.error }
    if (!target.at) return await this.ask(`press(${target.id})`), { found: null, direct: target.why }
    await this.point('touchStart', target.at)
    await new Promise((done) => setTimeout(done, 30))
    await this.point('touchEnd')
    return { found: null }
  }
  /** 手指只有一个点那么大：浏览器会把粗一点的手指挪到旁边的输入框上。 */
  point = (type: string, at?: number[]) => this.page.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1], id: 0, radiusX: 0, radiusY: 0 }] : [] })
  private async touch(arg: string): Promise<Outcome> {
    const [phase, rest] = [arg.split(' ')[0], arg.slice(arg.indexOf(' ') + 1)]
    await this.settle()
    if (phase === 'start') {
      const [name, at] = selector(rest)
      const [x, y] = at.split(' ').map(Number)
      const place = await this.rested(name, () => this.ask(`pointIn(${js(name)}, ${x}, ${y})`))
      if (!place) return { found: '没有这个视图' }
      const real = (phase: string, at?: number[]) => this.point(`touch${phase[0].toUpperCase()}${phase.slice(1)}`, phase === 'end' || phase === 'cancel' ? undefined : at)
      const poke = (phase: string, at?: number[]) => this.ask(`poke(${js(phase)}, ${js(at || null)}${phase === 'start' ? `, ${js(name)}` : ''})`)
      this.finger = { origin: [place.at[0] - x, place.at[1] - y], send: place.hit ? real : poke }
      await this.finger.send('start', place.at)
      return { found: null, ...(!place.hit && { direct: '触摸' }) }
    }
    if (!this.finger) return { found: '没有手指按着' }
    const at = arg.includes(' ') ? rest.split(' ').map(Number) : null
    const place = at && [this.finger.origin[0] + at[0], this.finger.origin[1] + at[1]]
    // 抬手前先移到那里：抬起的事件里没有位置。
    if (place) await this.finger.send('move', place)
    if (phase !== 'move') {
      await this.finger.send(phase, place)
      this.finger = null
    }
    return { found: null }
  }
  private async type(arg: string): Promise<Outcome> {
    const [name, text] = selector(arg)
    await this.settle()
    const wrong = await this.ask(`focus(${js(name)})`)
    if (wrong) return { found: wrong }
    const late = await this.until(`compat.typing(${js(name)}) === null`, '输入框没有得到焦点')
    if (late) return { found: late }
    for (const char of text) {
      await this.page.send('Input.dispatchKeyEvent', { type: 'char', text: char })
      await this.ask('settle(300, 20)')
    }
    return { found: null }
  }
  private async key(arg: string): Promise<Outcome> {
    await this.settle()
    if (SELECTOR.test(arg)) {
      const [name, key] = selector(arg)
      return { found: await this.ask(`event(${js(name)}, "onKeyPress", ${js({ key: key.trim() })})`) }
    }
    const parts = arg.trim().toLowerCase().split('+')
    const last = parts.pop()
    const [key, code] = KEYS[last] || [parts.includes('shift') ? last.toUpperCase() : last, /[a-z]/.test(last) ? `Key${last.toUpperCase()}` : `Digit${last}`]
    // 真的按键：焦点在输入框里时由浏览器编辑文字，微信不报告；不在时测试环境转成 `wx.onKeyDown`。
    let modifiers = 0
    const send = (type: string, key: string, code: string) => {
      const text = type === 'rawKeyDown' && !(modifiers & 7) ? (key === 'Enter' ? '\r' : key.length === 1 ? key : undefined) : undefined
      return this.page.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : type, key, code, text, modifiers, windowsVirtualKeyCode: VIRTUAL[key] ?? key.toUpperCase().charCodeAt(0) })
    }
    const held = parts.map((name) => MODS[name])
    for (const [key, code, bit] of held) {
      modifiers |= bit
      await send('rawKeyDown', key, code)
    }
    await send('rawKeyDown', key, code)
    await send('keyUp', key, code)
    for (const [key, code, bit] of held.reverse()) {
      modifiers &= ~bit
      await send('keyUp', key, code)
    }
    return { found: null }
  }

  async run(line: string): Promise<Outcome> {
    const at = line.indexOf(' ')
    const [step, arg] = at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 1)]
    const [name, rest] = selector(arg)
    const look = async (args: any, still = false) => {
      if (still) await this.settle()
      return { found: await this.wait(step, args) }
    }
    switch (step) {
      case 'expect': return look(arg)
      case 'absent': return look(arg, true)
      case 'log': return look(arg)
      case 'frame': case 'origin': return look([name, ...rest.split(' ').map(Number)])
      case 'prop': case 'style': case 'animated': {
        const [, key, want] = /^(\S+)\s?([^]*)$/.exec(rest)
        return look([name, key, want.trim()])
      }
      case 'noprop': case 'nostyle': case 'nodrawing': return look([name, rest.trim()], true)
      case 'drawing': case 'listens': return look([name, rest.trim()])
      case 'statusbar': return look(Object.fromEntries(Object.entries(fields(arg)).map(([k, v]) => [k, String(v)])))
      // 没有别的参数：整行都是选择器，可以有空格。
      case 'tap': return this.tap(rest ? arg : name)
      case 'touch': return this.touch(arg)
      case 'type': return this.type(arg)
      case 'key': return this.key(arg)
      case 'wait':
        await new Promise((done) => setTimeout(done, Number(arg)))
        return { found: null }
      case 'event': {
        await this.settle()
        const [, event, given] = /^(\S+)\s?([^]*)$/.exec(rest)
        return { found: await this.ask(`event(${js(name)}, ${js(event)}, ${js(fields(given))})`) }
      }
      case 'scroll': {
        await this.settle()
        const [x, y] = rest.split(' ').map(Number)
        return { found: await this.ask(`scroll(${js(name)}, ${x}, ${y})`) }
      }
      case 'state': return { found: await this.ask(`state(${js(name)}, ${js(rest.trim().split(/\s+/))})`) }
      case 'keyboard': {
        const [height, duration] = arg.split(' ').map(Number)
        await this.page.evaluate(`window.fire('KeyboardHeightChange', ${js({ height, duration })})`)
        return { found: null }
      }
      case 'pixelratio': {
        const { width, height } = await this.page.evaluate('({ width: innerWidth, height: innerHeight })')
        await this.page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: Number(arg), mobile: true })
        await this.page.evaluate(`window.fire('WindowResize', { size: { windowWidth: innerWidth, windowHeight: innerHeight } })`)
        return { found: null }
      }
      default: return { found: `检查程序不认识指令 ${step}` }
    }
  }
}
