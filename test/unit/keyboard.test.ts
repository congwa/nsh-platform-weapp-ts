// 电脑上的键盘：修饰键、焦点顺序、弹窗、派发顺序、keymap，和每个组件的方向键。挂在一棵真的树上，按键走假的 wx 事件。
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { beforeEach, test } from 'node:test'
import './setup.ts'
import { keymap } from '../../src/runtime/api/keymap.ts'
import { focused, keyboard } from '../../src/runtime/core/focus.ts'
import { emit, Node, walk } from '../../src/runtime/core/node.ts'
import { root as ownerRoot, signal, untracked } from '../../src/runtime/core/reactive.ts'
import { h, insert } from '../../src/runtime/core/rt.ts'
import { commit, islands, live, mount, onWake, resetTree, setRoot } from '../../src/runtime/core/tree.ts'
import { fields } from '../../src/runtime/elements/input.ts'
import '../../src/runtime/elements/scroll.ts'
import '../../src/runtime/elements/surfaces.ts'
import { wordsIn } from '../../src/runtime/elements/view.ts'
import { touches } from '../../src/runtime/input/touch.ts'
import { device } from '../../src/runtime/services/config.ts'
import { startKeyboard, stopKeyboard } from '../../src/runtime/services/keyboard.ts'
import { extendSelection, stepSelection, tabSelection, type Nav } from '../../src/runtime/base/table-keys.ts'
import { Range } from '../../src/runtime/base/numeric.ts'
import { resetPages, setBackHandler } from '../../src/runtime/services/pages.ts'
import { STATE } from '../../src/runtime/style/tailwind.ts'

registerHooks({ load: (url, context, next) => (url.endsWith('.tsv') ? { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(Array.from({ length: 20 }, (_, i) => `${String.fromCodePoint(0x1f600 + i)}\t0\t1.0\t\tface ${i}\tface`).join('\n'))}` } : next(url, context)) })
const base: any = await import('../../src/runtime/base/index.ts')
const plot: any = await import('../../src/runtime/base/plot/index.ts')

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const heard = new Map<string, Set<(e: any) => void>>()
const fire = (name: string, e: any) => [...(heard.get(name) || [])].forEach((fn) => fn(e))
/** 量到的位置：没说的都是 100 宽、20 高。 */
let rectOf: (node: Node, content: boolean) => any = () => null
const plain = (globalThis as any).wx
;(globalThis as any).wx = new Proxy(plain, {
  get(_, key: string) {
    const [, way, name] = /^(on|off)(KeyDown|KeyUp|AppHide)$/.exec(key) || []
    if (way) return (fn: any) => void (way === 'on' ? heard.set(name, (heard.get(name) || new Set()).add(fn)) : heard.get(name)?.delete(fn))
    if (key === 'getDeviceInfo') return () => ({ platform: device.platform })
    if (key !== 'createSelectorQuery') return plain[key]
    return () => {
      const ids: string[] = []
      const q: any = {
        in: () => q, select: (s: string) => (ids.push(s), q), boundingClientRect: () => q,
        exec: (done: any) => setTimeout(() => done(ids.map((id) => { const n = live.get(+id.slice(2)); return n && (rectOf(n, id[1] === 'w') || { left: 0, top: 0, width: 100, height: 20 }) })), 0),
      }
      return q
    }
  },
})

const NAMES: Record<string, string> = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', home: 'Home', end: 'End', enter: 'Enter', space: ' ', escape: 'Escape', tab: 'Tab', pageup: 'PageUp', pagedown: 'PageDown', delete: 'Delete', backspace: 'Backspace' }
const MODS: Record<string, string> = { ctrl: 'Control', alt: 'Alt', shift: 'Shift', cmd: 'Meta' }
let time = 0
const send = (type: 'KeyDown' | 'KeyUp', key: string, more: any = {}) => fire(type, { key, code: '', timeStamp: (time += 10), ...more })
/** 按一下：`shift+tab`。`hold` 是按住时再报几次。 */
async function press(keys: string, hold = 0) {
  const parts = keys.split('+')
  const name = parts.pop()!
  const key = NAMES[name] || (/^f\d+$/.test(name) ? name.toUpperCase() : parts.includes('shift') ? name.toUpperCase() : name)
  const flags = { altKey: String(parts.includes('alt')), shiftKey: String(parts.includes('shift')) }
  for (const m of parts) send('KeyDown', MODS[m])
  for (let i = 0; i <= hold; i++) send('KeyDown', key, flags)
  send('KeyUp', key, flags)
  for (const m of parts.reverse()) send('KeyUp', MODS[m])
  for (let i = 0; i < 6; i++) await sleep()
}

let page: Node
const host: any = { setData: (_: any, done: () => void) => void setTimeout(done, 0) }
onWake(() => queueMicrotask(commit))
const start = (platform: string) => {
  device.platform = platform
  startKeyboard()
}
beforeEach(async () => {
  stopKeyboard()
  await sleep(20)
  resetTree()
  resetPages()
  rectOf = () => null
  setBackHandler(() => false)
  page = new Node('root')
  setRoot(page)
  islands.set(page.id, host)
  mount(page)
  start('mac')
})
const show = async (make: () => any) => {
  ownerRoot(() => insert(page, untracked(make)))
  for (let i = 0; i < 10; i++) await sleep()
}
const button = (id: string, more: any = {}) => h('view', { testID: id, onPress: () => {}, ...more })
const at = () => focused()?.props.testID ?? null
const byId = (id: string) => {
  let out: Node | null = null
  walk(page, (n) => void (n.props.testID === id && (out ||= n)))
  return out!
}
const settle = async (ms = 0) => {
  for (let i = 0; i < 10; i++) await sleep()
  if (ms) await sleep(ms)
}

// 监听和修饰键 --------------------------------------------------------------

test('只有电脑上才监听，应用关掉时停下', () => {
  assert.equal(heard.get('KeyDown')!.size, 1)
  stopKeyboard()
  assert.equal(heard.get('KeyDown')!.size, 0)
  for (const platform of ['ios', 'android', 'devtools']) {
    start(platform)
    assert.equal(heard.get('KeyDown')!.size + heard.get('AppHide')!.size, 0, platform)
    assert.equal(keyboard.on, false)
  }
})

test('修饰键：Ctrl、Command 按自己的按下和抬起，Alt、Shift 跟着事件里的，切走以后都松开', async () => {
  const seen: any[] = []
  await show(() => h('view', { testID: 'a', focusable: true, onKeyDown: (e: any) => seen.push(e), onKeyUp: (e: any) => seen.push(e) }))
  byId('a').focus()
  assert.equal(at(), 'a')
  send('KeyDown', 'Control', { code: 'ControlLeft' })
  send('KeyDown', 'x', { code: 'KeyX', altKey: false, shiftKey: true })
  assert.deepEqual(seen.map((e) => [e.key, e.code, e.modifiers.control, e.modifiers.shift, e.repeat]), [['Control', 'ControlLeft', true, false, false], ['x', 'KeyX', true, true, false]])
  send('KeyDown', 'x', { code: 'KeyX', altKey: 'false', shiftKey: 'false' })
  assert.deepEqual([seen[2].repeat, seen[2].modifiers.shift], [true, false])
  send('KeyUp', 'Control', { code: 'ControlLeft' })
  assert.deepEqual([seen[3].key, seen[3].modifiers.control], ['Control', false])
  send('KeyDown', 'Meta')
  fire('AppHide', {})
  assert.equal(seen.length, 5, '切走时不补报抬起')
  send('KeyDown', 'x', { code: 'KeyX' })
  assert.deepEqual([seen[5].repeat, seen[5].modifiers], [false, { control: false, alt: false, shift: false, platform: false, altGraph: false }])
  assert.deepEqual(Object.keys(seen[5]), ['key', 'code', 'modifiers', 'repeat', 'defaultPrevented', 'timestamp', 'cancelled', 'isComposing'])
})

test('按着 Command 时 macOS 不报告别的键抬起：再按一次不算按住', async () => {
  let runs = 0
  const off = keymap.bind('cmd+k', () => runs++)
  send('KeyDown', 'Meta')
  send('KeyDown', 'k', { code: 'KeyK' })
  time += 300
  send('KeyDown', 'k', { code: 'KeyK' })
  assert.equal(runs, 2)
  send('KeyDown', 'k', { code: 'KeyK' })
  assert.equal(runs, 2, '隔得很近的是自动重复')
  send('KeyUp', 'Meta')
  send('KeyDown', 'k', { code: 'KeyK' })
  send('KeyDown', 'Meta')
  off()
})

// 焦点 ----------------------------------------------------------------------

test('Tab：按树的先后走能按的和 `focusable` 的，跳过禁用、藏起来的，两头绕回', async () => {
  await show(() => [button('a'), button('b', { focusable: false }), button('c', { disabled: true }), h('view', { disabled: true }, button('d')), h('view', { style: { display: 'none' } }, button('e')), h('view', { testID: 'f' }), h('view', { testID: 'g', focusable: true }), button('h')])
  const seen = []
  for (let i = 0; i < 4; i++) {
    await press('tab')
    seen.push(at())
  }
  await press('shift+tab')
  assert.deepEqual([...seen, at()], ['a', 'g', 'h', 'a', 'h'])
})

test('焦点的事件和状态：先失去再得到，在里面走动时外面的不变也不报，`focus-visible` 只在用键盘时有', async () => {
  const log: string[] = []
  const on = (id: string) => ({ onFocus: () => log.push(`+${id}`), onBlur: () => log.push(`-${id}`) })
  await show(() => h('view', { testID: 'out', onFocusIn: () => log.push('in'), onFocusOut: () => log.push('out') }, button('a', on('a')), button('b', on('b'))))
  await press('tab')
  await press('tab')
  assert.deepEqual(log, ['+a', 'in', '-a', '+b'])
  assert.ok(byId('out').states & STATE.focusWithin)
  assert.equal(byId('b').states & (STATE.focused | STATE.focusVisible), STATE.focused | STATE.focusVisible)
  byId('b').blur()
  assert.deepEqual(log.slice(4), ['-b', 'out'])
  byId('b').focus()
  // 指针按下：收回键盘给的焦点；应用再给时不显示。
  const down = (id: string) => {
    const touch = { identifier: 1, clientX: 5, clientY: 5 }
    touches.start(byId(id).id, { timeStamp: (time += 10), changedTouches: [touch], touches: [touch] })
    touches.end({ timeStamp: (time += 10), changedTouches: [touch] }, false)
  }
  down('a')
  assert.equal(focused(), null)
  byId('a').focus()
  assert.equal(byId('a').states & (STATE.focused | STATE.focusVisible), STATE.focused)
  await press('ctrl+j')
  assert.equal(byId('a').states & STATE.focusVisible, 0, '快捷键不算用键盘走动')
  await press('j')
  assert.ok(byId('a').states & STATE.focusVisible)
  stopKeyboard()
  start('windows')
  down('a')
  assert.equal(at(), 'a', 'Windows 上点击把焦点交给按钮')
})

test('手机上视图得不到焦点，和以前一样', async () => {
  stopKeyboard()
  start('ios')
  await show(() => button('a'))
  byId('a').focus()
  assert.equal(focused(), null)
  assert.equal(byId('a').states & STATE.focused, 0)
})

test('有焦点的视图禁用、藏起来或去掉时失去焦点', async () => {
  const [off, hide, gone] = [signal(false), signal(false), signal(false)]
  let blurs = 0
  await show(() => [h('view', { disabled: () => off() }, button('a', { onBlur: () => blurs++ })), h('view', { style: () => (hide() ? { display: 'none' } : {}) }, button('b')), () => (gone() ? null : button('c'))])
  for (const [id, by] of [['a', off], ['b', hide], ['c', gone]] as const) {
    byId(id).focus()
    assert.equal(at(), id)
    by.set(true)
    await settle()
    assert.equal(focused(), null, id)
  }
  assert.equal(blurs, 1)
})

test('弹窗：焦点只在里面走，关上时还给原来的；下面那个弹窗先关时还给更早的', async () => {
  const [one, two] = [signal(false), signal(false)]
  const modal = (open: () => boolean, id: string) => () => (open() ? h('modal', { animation: 'none' }, button(`${id}1`), button(`${id}2`)) : null)
  await show(() => [button('a'), button('b'), modal(one, 'x'), modal(two, 'y')])
  await press('shift+tab')
  assert.equal(at(), 'b')
  one.set(true)
  await settle()
  assert.equal(focused(), null)
  const seen = []
  for (let i = 0; i < 3; i++) {
    await press('tab')
    seen.push(at())
  }
  assert.deepEqual(seen, ['x1', 'x2', 'x1'])
  two.set(true)
  await settle()
  await press('tab')
  assert.equal(at(), 'y1')
  one.set(false)
  await settle()
  assert.equal(at(), 'y1')
  two.set(false)
  await settle()
  assert.equal(at(), 'b')
})

test('浮层里的停靠点接在锚点后面', async () => {
  const anchor = signal<Node | null>(null)
  await show(() => [button('a', { ref: (n: Node) => anchor.set(n) }), button('b'), h('overlay', { anchor: () => anchor() }, button('x'))])
  const seen = []
  for (let i = 0; i < 3; i++) {
    await press('tab')
    seen.push(at())
  }
  assert.deepEqual(seen, ['a', 'x', 'b'])
})

// 派发 ----------------------------------------------------------------------

test('派发：keymap 先接；没有接的从有焦点的视图往外报，再做默认动作；抬起总会报', async () => {
  const log: string[] = []
  await show(() => h('view', { onKeyDown: (e: any) => log.push(`外 ${e.key}`), onKeyUp: () => log.push('抬起') }, button('a', { onKeyDown: (e: any) => log.push(`里 ${e.key} ${e.defaultPrevented}`), onPress: (e: any) => log.push(`按 ${e.clickCount}`) }), button('b')))
  await press('tab')
  log.length = 0
  await press('enter')
  assert.deepEqual(log.splice(0), ['里 Enter false', '外 Enter', '按 0', '抬起'])
  await press('space', 2)
  assert.deepEqual(log.splice(0).filter((x) => x.startsWith('按')), ['按 0'], '按住只按一次')
  const off = keymap.bind('j', () => log.push('绑定'))
  await press('j')
  assert.deepEqual(log.splice(0), ['绑定', '抬起'])
  off()
  const through = keymap.bind('tab', () => log.push('路过'), { passThrough: true })
  await press('tab')
  assert.deepEqual(log.splice(0), ['路过', '里 Tab false', '外 Tab', '抬起'])
  assert.equal(at(), 'b')
  through()
})

test('captureKeys：留下的键不做默认动作，`text` 把打的字交给里面的输入框', async () => {
  const log: any[] = []
  const typed = signal('')
  await show(() => [
    h('view', { captureKeys: ['shift+tab', 'Return'] }, button('a', { onPress: () => log.push('按'), onKeyDown: (e: any) => e.key !== 'Shift' && log.push(e.defaultPrevented) })),
    h('view', { captureKeys: 'text' }, button('b'), h('input', { testID: 'field', value: () => typed(), onChange: (e: any) => typed.set(e.value) })),
  ])
  byId('a').focus()
  await press('shift+tab')
  await press('enter')
  assert.equal(at(), 'a')
  assert.deepEqual(log, [true, true])
  byId('b').focus()
  await press('q')
  assert.equal(typed(), 'q')
  assert.equal(byId('field').own.focus, true)
})

test('有焦点的是输入框时，不发给视图，也不走 Tab', async () => {
  let keys = 0
  await show(() => h('view', { onKeyDown: () => keys++ }, h('input', { testID: 'field' }), button('a')))
  fields.focused(byId('field'))
  assert.equal(at(), 'field')
  await press('x')
  assert.equal(keys, 0)
  // Tab 走到视图上时输入框失去焦点。
  await press('tab')
  assert.equal(at(), 'a')
  assert.equal(byId('field').own.focus, false)
})

test('Escape：先关浮层，再问应用的返回；浮层打开以后绑的先接', async () => {
  const log: string[] = []
  const open = signal(true)
  const offs = [keymap.bind('escape', () => log.push('屏幕的'))]
  await show(() => () => (open() ? h('overlay', { onRequestClose: () => (log.push('关'), open.set(false)) }, button('x')) : null))
  await press('escape')
  await press('escape')
  assert.deepEqual(log.splice(0), ['关', '屏幕的'])
  open.set(true)
  await settle()
  offs.push(keymap.bind('escape', () => log.push('后绑的')))
  await press('escape')
  assert.deepEqual(log.splice(0), ['后绑的'])
  offs.forEach((off) => off())
  open.set(false)
  await settle()
  setBackHandler(() => (log.push('返回'), true))
  await press('escape', 2)
  assert.deepEqual(log, ['返回'])
})

test('Shift+F10 在 Windows 上打开菜单', async () => {
  let at_: any
  await show(() => button('a', { onContextMenu: (e: any) => (at_ = e) }))
  await press('tab')
  await press('shift+f10')
  assert.equal(at_, undefined)
  stopKeyboard()
  start('windows')
  byId('a').focus()
  await press('shift+f10')
  assert.equal(at_.clickCount, 0)
})

// keymap --------------------------------------------------------------------

test('keymap.bind：最新的先接，按住默认只运行一次，键盘给的焦点上回车和空格归控件', async () => {
  const log: string[] = []
  const add = (keys: string, name: string, options?: any) => keymap.bind(keys, (e: any) => log.push(`${name} ${e.keystroke}`), options)
  let offs = [add('mod+K', '旧'), add('mod+k', '新')]
  await press('cmd+k')
  offs[1]()
  await press('cmd+k', 2)
  assert.deepEqual(log.splice(0), ['新 mod+k', '旧 mod+K'])
  offs[0]()
  offs = [add('alt+down', '重复', { repeat: true })]
  await press('alt+down', 2)
  assert.equal(log.splice(0).length, 3)
  offs[0]()
  await show(() => button('a', { onPress: () => log.push('按') }))
  byId('a').focus()
  offs = [add('space', '平常'), add('enter', '播放', { overFocused: 'pointer' })]
  await press('space')
  await press('enter')
  assert.deepEqual(log.splice(0), ['按', '按'])
  offs.push(add('space', '自己', { forFocus: true }))
  await press('space')
  assert.deepEqual(log.splice(0), ['自己 space'])
  offs.push(add('enter', '抢先', { overFocused: true }))
  await press('enter')
  assert.deepEqual(log.splice(0), ['抢先 enter'])
  offs.forEach((off) => off())
})

test('keymap：组件里绑的跟着组件去掉，系统的键绑不了，不同布局按美式键盘上的位置', async () => {
  let runs = 0
  const on = signal(true)
  const Bound = () => (keymap.bind({ 'shift+/': () => runs++, k: () => runs++ }), h('view'))
  await show(() => () => (on() ? h(Bound) : null))
  await press('shift+?')
  send('KeyDown', 'л', { code: 'KeyK' })
  send('KeyUp', 'л', { code: 'KeyK' })
  assert.equal(runs, 2)
  on.set(false)
  await settle()
  await press('k')
  assert.equal(runs, 2)
  for (const keys of ['cmd+q', 'alt+cmd+h']) assert.throws(() => keymap.bind(keys, () => {}), TypeError)
  stopKeyboard()
  start('windows')
  assert.throws(() => keymap.bind('alt+f4', () => {}), TypeError)
})

test('动作：根上绑的键运行最新的处理函数，取消、改绑、写了地方的都照官方', async () => {
  const log: any[] = []
  const offs = [keymap.onAction('app::Find', () => log.push('旧')), keymap.onAction('app::Find', (e: any) => log.push(e))]
  keymap.load([{ bindings: { 'mod+j': ['app::Find', { all: true }] } }, { context: 'Editor && !readonly', bindings: { 'mod+l': 'app::Find' } }])
  await press('cmd+j', 1)
  assert.deepEqual(log.splice(0), [{ action: 'app::Find', args: { all: true }, keystroke: 'cmd+j' }])
  await press('cmd+l')
  assert.deepEqual(log, [])
  const off = keymap.bind('mod+j', () => log.push('绑定'))
  await press('cmd+j')
  off()
  offs[1]()
  await press('cmd+j')
  assert.deepEqual(log.splice(0), ['绑定', '旧'])
  keymap.bind('mod+j', null)
  await press('cmd+j')
  offs[0]()
  assert.deepEqual(log, [])
  assert.deepEqual(keymap.keystrokesFor('command::Toggle'), ['shift+cmd+p'])
  for (const bad of ['find', 'app::find', 'a b::C']) assert.throws(() => keymap.onAction(bad, () => {}), TypeError, bad)
  for (const context of ['&&', 'A B', '(A', 'A ==']) assert.throws(() => keymap.load([{ context, bindings: { a: 'app::Find' } }]), TypeError, context)
})

// 组件 ----------------------------------------------------------------------

/** 依次按这些键，记下每次以后的焦点。 */
const travel = async (...keys: string[]) => {
  const out = []
  for (const key of keys) {
    await press(key)
    out.push(at())
  }
  return out
}

test('标签页：一个停靠点，停在选中的；方向键跟着书写方向，走到就切换', async () => {
  const chosen = signal('b')
  const rtl = signal(false)
  const tab = (id: string, more = {}) => h(base.Tab, { testID: id, get selected() { return chosen() === id }, onPress: () => chosen.set(id), ...more })
  await show(() => [button('0'), h(base.Tabs, { get style() { return { direction: rtl() ? 'rtl' : 'ltr' } }, children: () => [tab('a'), tab('b'), tab('x', { disabled: true }), tab('c')] }), button('1')])
  assert.deepEqual(await travel('tab', 'tab', 'tab', 'shift+tab', 'right', 'right', 'down', 'up', 'home', 'end'), ['0', 'b', '1', 'b', 'c', 'a', 'b', 'a', 'a', 'c'])
  assert.equal(chosen(), 'c')
  rtl.set(true)
  await settle()
  assert.deepEqual(await travel('right', 'left'), ['b', 'c'])
})

test('标签页写了 `orientation`：另一对方向键留给页面', async () => {
  const tab = (id: string) => h(base.Tab, { testID: id })
  await show(() => h(base.Tabs, { orientation: 'vertical', children: () => [tab('a'), tab('b')] }))
  assert.deepEqual(await travel('tab', 'right', 'down'), ['a', 'a', 'b'])
})

test('单选：走到就选中，没有 Home、End', async () => {
  const chosen = signal('a')
  const radio = (id: string) => h(base.Radio, { testID: id, get checked() { return chosen() === id }, onChange: () => chosen.set(id) })
  await show(() => h(base.RadioGroup, { children: () => ['a', 'b', 'c'].map(radio) }))
  assert.deepEqual(await travel('tab', 'left', 'home', 'right', 'down'), ['a', 'c', 'c', 'a', 'b'])
  assert.equal(chosen(), 'b')
})

test('工具栏：只移动不按，记着上次的位置，里面的切换按钮组一起走；有焦点的被禁用时换到下一个', async () => {
  let presses = 0
  const off = signal(false)
  const item = (id: string, more = {}) => h(base.Button, { testID: id, onPress: () => presses++, ...more })
  await show(() => [h(base.Toolbar, { children: () => [item('a'), h(base.ToggleGroup, { children: () => [h(base.Toggle, { testID: 't' })] }), h(base.Button, { testID: 'b', get disabled() { return off() } }), item('c')] }), button('z')])
  assert.deepEqual(await travel('tab', 'down', 'right', 'right', 'tab', 'shift+tab'), ['a', 'a', 't', 'b', 'z', 'b'])
  assert.equal(presses, 0)
  off.set(true)
  await settle()
  assert.equal(at(), 'c')
  assert.deepEqual(await travel('right', 'end', 'home'), ['a', 'c', 'a'])
})

test('切换按钮组：停在按下的那个', async () => {
  await show(() => h(base.ToggleGroup, { axis: 'horizontal', children: () => [h(base.Toggle, { testID: 'a' }), h(base.Toggle, { testID: 'b', pressed: true }), h(base.Toggle, { testID: 'c' })] }))
  assert.deepEqual(await travel('tab', 'down', 'right', 'right', 'left'), ['b', 'b', 'c', 'a', 'c'])
})

test('选择框：触发器上的方向键打开并点亮，回车选，打字按首字母找；Tab 关上走开，Escape 关上还在触发器上', async () => {
  const chosen = signal<string | null>(null)
  const log: any[] = []
  const items = ['苹果 Apple', 'Banana', 'Blueberry', 'Cherry'].map((title, i) => ({ value: `${i}`, title, disabled: i === 0 }))
  await show(() => [
    h(base.Select, { items, presentation: 'popover', get value() { return chosen() }, onChange: (e: any) => chosen.set(e.value), onOpenChange: (e: any) => log.push(`${e.open} ${e.reason}`), trigger: () => h('view', { testID: 's' }), renderItem: (e: any) => h('view', { testID: `i${e.value}` }) }),
    button('z'),
  ])
  await settle(60)
  const lit = () => {
    const rows: string[] = []
    walk(page, (n) => void (n.props.role === 'option' && n.states & STATE.focused && rows.push(n.props.accessibilityLabel)))
    return rows.join()
  }
  await press('tab')
  assert.equal(at(), 's')
  await press('down')
  await settle(80)
  assert.deepEqual([lit(), at()], ['Banana', 's'])
  await press('up')
  assert.equal(lit(), 'Cherry')
  await press('b')
  assert.equal(lit(), 'Banana')
  await press('b')
  assert.equal(lit(), 'Blueberry')
  await press('home')
  await press('pagedown')
  assert.equal(lit(), 'Cherry')
  await press('enter')
  await settle(80)
  assert.deepEqual([chosen(), log.splice(0)], ['3', ['true triggerPress', 'false select']])
  await press('b')
  assert.equal(chosen(), '1', '没打开时直接选')
  await press('enter')
  await settle(80)
  assert.equal(lit(), 'Banana')
  await press('escape')
  await settle(80)
  assert.deepEqual([at(), log.splice(0)], ['s', ['true triggerPress', 'false cancel']])
  await press('up')
  await settle(80)
  await press('tab')
  await settle(80)
  assert.deepEqual([at(), log.splice(0)], ['z', ['true triggerPress', 'false focus']])
})

test('选择框的面板：按键也归它，关上时焦点还给触发器', async () => {
  const chosen = signal('a')
  await show(() => h(base.Select, { items: [{ value: 'a', title: 'A' }, { value: 'b', title: 'B' }], get value() { return chosen() }, onChange: (e: any) => chosen.set(e.value), trigger: () => h('view', { testID: 's' }) }))
  await press('tab')
  await press('enter')
  await settle(400)
  await press('down')
  await press('enter')
  await settle(400)
  assert.deepEqual([chosen(), at()], ['b', 's'])
})

test('选了以后还没画完就按 Tab：先把焦点还给触发器，再从那里走', async () => {
  const chosen = signal('a')
  await show(() => [
    button('first'),
    h(base.Select, { items: [{ value: 'a', title: 'A' }, { value: 'b', title: 'B' }], get value() { return chosen() }, onChange: (e: any) => chosen.set(e.value), trigger: () => h('view', { testID: 's' }) }),
    button('next'),
  ])
  await press('tab')
  await press('tab')
  await press('enter')
  await settle(400)
  await press('down')
  // 两个键在同一帧里到。
  for (const key of ['Enter', 'Tab']) {
    send('KeyDown', key)
    send('KeyUp', key)
  }
  assert.deepEqual([chosen(), at()], ['b', 'next'])
  await settle(400)
  assert.equal(at(), 'next')
})

test('命令面板：没有搜索框时自己接按键', async () => {
  const log: string[] = []
  await show(() => h(base.Command, { testID: 'c', searchable: false, items: ['Open', 'Save', 'Quit'].map((label) => ({ id: label, label })), onSelect: (e: any) => log.push(e.id), onCancel: () => log.push('取消') }))
  await press('tab')
  assert.equal(at(), 'c')
  await press('down')
  await press('enter')
  await press('q')
  await press('enter')
  await press('escape')
  assert.deepEqual(log, ['Save', 'Quit', '取消'])
})

for (const presentation of ['popover', 'sheet'])
  test(`菜单（${presentation}）：键盘打开时焦点在第一项，上下绕着走，进出子菜单，关上还给触发器`, async () => {
    const log: string[] = []
    const item = (id: string, more: any = {}) => h(base.MenuItem, { testID: id, accessibilityLabel: id, onSelect: () => log.push(id), ...more })
    await show(() => [
      h(base.Menu, {
        presentation, trigger: () => button('m'),
        children: () => [item('Cut'), item('Off', { disabled: true }), h(base.Submenu, { trigger: () => item('Share'), children: () => [item('Mail'), item('Print')] }), item('Copy')],
      }),
      button('z'),
    ])
    const wait = () => settle(presentation === 'sheet' ? 400 : 120)
    await press('tab')
    await press('down')
    await wait()
    assert.deepEqual(await travel('down', 'down', 'down', 'up', 'home', 'c'), ['Share', 'Copy', 'Cut', 'Copy', 'Cut', 'Copy'])
    await press('up')
    await press('right')
    await wait()
    assert.equal(at(), 'Mail')
    await press('down')
    assert.equal(at(), 'Print')
    if (presentation === 'popover') {
      await press('left')
      await wait()
      assert.equal(at(), 'Share')
      await press('enter')
      await wait()
      await press('down')
    }
    await press('enter')
    await wait()
    assert.deepEqual([log, at()], [['Print'], 'm'])
    await press('up')
    await wait()
    assert.equal(at(), 'Copy')
    if (presentation === 'popover') {
      await press('tab')
      await wait()
      assert.equal(at(), 'z')
    }
  })

test('气泡：Escape 关上，焦点从里面还给触发器；点外面关的不还', async () => {
  await show(() => [h(base.Popover, { trigger: () => button('p'), children: () => button('in') }), button('z')])
  await press('tab')
  await press('enter')
  await settle(80)
  assert.deepEqual(await travel('tab', 'escape'), ['in', 'p'])
})

test('树：上下走就选中，右键展开再进去，左键收起再出来，回车打开，跟着书写方向', async () => {
  const log: string[] = []
  const chosen = signal<string | null>(null)
  const items = [{ id: 'src', label: 'src', children: [{ id: 'a', label: 'alpha' }, { id: 'b', label: 'beta', disabled: true }, { id: 'c', label: 'cat' }] }, { id: 'readme', label: 'README' }]
  await show(() => h(base.Tree, { testID: 't', items, get selected() { return chosen() }, onSelectedChange: (e: any) => chosen.set(e.selected), onExpand: (e: any) => log.push(`+${e.id}`), onCollapse: (e: any) => log.push(`-${e.id}`), onAction: (e: any) => log.push(`!${e.id}`) }))
  await press('tab')
  assert.equal(at(), 't')
  const go = async (...keys: string[]) => {
    const out = []
    for (const key of keys) {
      await press(key)
      out.push(chosen())
    }
    return out
  }
  assert.deepEqual(await go('down', 'right', 'right', 'down', 'down', 'down', 'up', 'left', 'left', 'left'), ['src', 'src', 'a', 'c', 'readme', 'src', 'readme', 'readme', 'readme', 'readme'])
  assert.deepEqual(log.splice(0), ['+src'])
  assert.deepEqual(await go('c', 'enter', 'left', 'left', 'end', 'home'), ['c', 'c', 'src', 'src', 'readme', 'src'])
  // 刚打过字，空格还算字。
  await settle(1050)
  await go('space')
  assert.deepEqual(log, ['!c', '-src', '+src'])
})

test('滑块的步子：停在格子上，`max` 不在格子上也停得到，翻页走十分之一', () => {
  const steps = (min: number, max: number, step: number, valid: number[]) => {
    const r = new Range(min, max, step)
    const walkBy = (from: number, up: boolean) => valid.reduce((out) => [...out, r.stepBy(out[out.length - 1], up)], [from])
    assert.deepEqual(walkBy(min, true), [...valid, max])
    assert.deepEqual(walkBy(max, false), [...[...valid].reverse(), min])
    for (let i = 1; i < valid.length; i++) {
      const [lo, hi] = [valid[i - 1], valid[i]]
      for (const f of [0.1, 0.5, 0.8, 0.95]) assert.deepEqual([r.stepBy(lo + (hi - lo) * f, false), r.stepBy(lo + (hi - lo) * f, true)], [lo, hi], `${min} ${max} ${step} ${f}`)
    }
  }
  steps(0, 10, 3, [0, 3, 6, 9, 10])
  steps(0, 1, 0.3, [0, 0.3, 0.6, 0.9, 1])
  steps(0, 0.3, 0.1, [0, 0.1, 0.2, 0.3])
  steps(-10, 0, 3, [-10, -7, -4, -1, 0])
  steps(0, 10, 3.5, [0, 3.5, 7, 10])
  steps(0, 2, 5, [0, 2])
  assert.deepEqual([new Range(0, 1, 0.1).stepBy(0.1 + 0.2, false), new Range(0, 1, 0.1).stepBy(0.1 + 0.2, true)], [0.2, 0.4])
  assert.deepEqual([new Range(0, 100, 1).page(40, true), new Range(0, 100, 1).page(95, true), new Range(0, 10, 5).page(0, true)], [50, 100, 5])
})

test('滑块：方向键加减，抬起时才报 onChangeEnd，区间两个停靠点，从右到左时左右换过来', async () => {
  const log: string[] = []
  const range = signal([20, 40])
  const rtl = signal('ltr')
  let api: any
  await show(() => h('view', { style: () => ({ direction: rtl() }) }, h(base.Slider, {
    ref: (r: any) => (api = r), get value() { return range() }, step: 5,
    onChange: (e: any) => (range.set(e.value), log.push(`${e.value}`)), onChangeEnd: (e: any) => log.push(`end ${e.value}`),
  })))
  api.focus()
  assert.equal(focused()!.props.role, 'adjustable')
  await press('right', 2)
  assert.deepEqual(log.splice(0), ['25,40', '30,40', '35,40', 'end 35,40'])
  await press('end')
  assert.deepEqual(log.splice(0), ['40,40', 'end 40,40'], '不越过另一个')
  await press('down')
  rtl.set('rtl')
  await settle()
  await press('right')
  await press('up')
  assert.deepEqual(range(), [35, 40])
  log.length = 0
  await press('tab')
  await press('pageup')
  await press('end')
  await press('home')
  assert.deepEqual(log.filter((x) => !x.startsWith('end')), ['35,50', '35,100', '35,35'])
})

test('取色：通道滑块和色板的方向键，Shift 一次十步', async () => {
  const log: string[] = []
  await show(() => h(base.ColorPicker, { defaultValue: '#ff0000', format: 'hsb', onChangeEnd: (e: any) => log.push(e.formatted), get children() { return [h(base.ColorArea, {}), h(base.ColorSlider, { channel: 'hue' }), h(base.ColorSwatch, { testID: 'red', color: '#f00' }), h(base.ColorSwatch, { testID: 'none' })] } }))
  await press('tab')
  for (const key of ['left', 'shift+left', 'down', 'pagedown', 'up']) await press(key)
  assert.deepEqual(log.splice(0), ['hsb(0 99% 100%)', 'hsb(0 89% 100%)', 'hsb(0 89% 99%)', 'hsb(0 89% 89%)', 'hsb(0 89% 90%)'])
  await press('tab')
  for (const key of ['right', 'shift+up', 'end', 'home']) await press(key)
  assert.deepEqual(log.map((x) => x.split(' ')[0]), ['hsb(1', 'hsb(11', 'hsb(360', 'hsb(0'])
  assert.deepEqual(await travel('tab', 'tab'), ['red', null], '没有颜色的色块不停')
})

test('轮播：自己、上一张、下一张和指示点有焦点时方向键换张；到头后焦点交给轮播', async () => {
  const index = signal(0)
  const log: any[] = []
  rectOf = (n, content) => (content ? { left: 0, top: 0, width: 300, height: 20 } : n.props.role === 'group' ? { left: 100 * n.parent!.children.filter((c) => c.props.role === 'group').indexOf(n), top: 0, width: 100, height: 20 } : null)
  await show(() => h(base.Carousel, { testID: 'c', get index() { return index() }, onChange: (e: any) => index.set(e.index), onFocus: () => log.push('focus'), onBlur: () => log.push('blur'),
    get children() { return [h(base.CarouselContent, { get children() { return ['a', 'b', 'c'].map((id) => h(base.CarouselItem, {}, button(id))) } }), h(base.CarouselPrevious, { testID: 'prev' }), h(base.CarouselNext, { testID: 'next' })] } }))
  await press('tab')
  assert.deepEqual([at(), log], ['c', ['focus']])
  const go = async (key: string) => (await press(key), index())
  assert.deepEqual([await go('right'), await go('left'), await go('end'), await go('home')], [1, 0, 2, 0])
  byId('a').focus()
  assert.equal(await go('right'), 0, '里面的内容有焦点时不归它')
  byId('next').focus()
  assert.equal(await go('right'), 1)
  await press('enter')
  await settle()
  assert.deepEqual([index(), at(), log], [2, 'c', ['focus']])
  focused()!.blur()
  assert.deepEqual(log, ['focus', 'blur'])
})

test('轮播：离开原来那一张以后，它停下的消息才到，不会换回去', async () => {
  const index = signal(0)
  rectOf = (n, content) => (content ? { left: 0, top: 0, width: 300, height: 20 } : n.props.role === 'group' ? { left: 100 * n.parent!.children.filter((c) => c.props.role === 'group').indexOf(n), top: 0, width: 100, height: 20 } : n.tag === 'scroll' ? { left: 0, top: 0, width: 100, height: 20 } : null)
  await show(() => h(base.Carousel, { testID: 'c', get index() { return index() }, onChange: (e: any) => index.set(e.index),
    get children() { return h(base.CarouselContent, { get children() { return ['a', 'b', 'c'].map((id) => h(base.CarouselItem, {}, button(id))) } }) } }))
  await settle(50)
  let scroller: Node
  walk(page, (n) => void (n.tag === 'scroll' && (scroller = n)))
  const stop = async (x: number) => {
    emit(scroller, 'onScrollEnd', { offset: { x, y: 0 } })
    await settle()
  }
  await stop(0)
  await press('tab')
  await press('right')
  await stop(0)
  assert.equal(index(), 1)
  await stop(100)
  assert.equal(index(), 1)
  // 真的滑回去，照样换。
  emit(scroller, 'onScrollDragStart', {})
  await stop(0)
  assert.equal(index(), 0)
})

test('图表：方向键走到有数据的那一行，Escape 收起，离开时也收起', async () => {
  const log: any[] = []
  const data = [{ x: 'a', y: 1 }, { x: 'b', y: null }, { x: 'c', y: 3 }]
  await show(() => [h(plot.Plot, { testID: 'p', data, x: 'x', y: 'y', onHoverChange: (e: any) => log.push(e.index) }), button('z')])
  await press('tab')
  assert.equal(at(), 'p')
  for (const key of ['right', 'right', 'end', 'right', 'home', 'escape', 'left', 'tab']) await press(key)
  assert.deepEqual(log, [0, 1, 2, 0, null, 2, null])
  assert.equal(at(), 'z')
})

test('数据表：选中怎么走，和官方的用例一致', () => {
  const nav = (more: any): Nav => ({ rows: 10, columns: [2, 0, 1], page: 4, row: false, column: false, cell: false, wrap: false, ...more })
  const [rows, columns, cells, all] = [nav({ row: true }), nav({ column: true }), nav({ cell: true }), nav({ row: true, column: true, cell: true })]
  const cell = (row: number, column: number) => ({ row, column })
  const cases: [Nav, any, string, any][] = [
    [rows, null, 'down', { row: 0 }], [rows, { row: 3 }, 'up', { row: 2 }], [rows, { row: 0 }, 'up', { row: 0 }], [rows, { row: 9 }, 'down', { row: 9 }], [rows, { row: 3 }, 'pagedown', { row: 7 }], [rows, { row: 8 }, 'pagedown', { row: 9 }],
    [rows, { row: 3 }, 'pageup', { row: 0 }], [rows, { row: 5 }, 'home', { row: 0 }], [rows, { row: 5 }, 'end', { row: 9 }], [rows, { row: 5 }, 'left', null], [{ ...rows, wrap: true }, { row: 0 }, 'up', { row: 9 }], [{ ...rows, wrap: true }, { row: 9 }, 'down', { row: 0 }],
    [columns, null, 'right', { column: 2 }], [columns, { column: 2 }, 'right', { column: 0 }], [columns, { column: 1 }, 'right', { column: 1 }], [columns, { column: 0 }, 'left', { column: 2 }], [columns, { column: 0 }, 'end', { column: 1 }], [columns, { column: 0 }, 'down', null],
    [nav({ row: true, column: true }), { row: 4 }, 'right', { column: 2 }], [nav({ row: true, column: true }), { column: 0 }, 'down', { row: 0 }],
    [cells, null, 'right', cell(0, 2)], [cells, cell(1, 0), 'down', cell(2, 0)], [cells, cell(1, 0), 'right', cell(1, 1)], [cells, cell(1, 0), 'home', cell(1, 2)], [cells, cell(1, 0), 'end', cell(1, 1)], [cells, cell(8, 0), 'pagedown', cell(9, 0)], [{ ...cells, wrap: true }, cell(1, 1), 'right', cell(1, 2)],
    [all, { row: 3 }, 'down', { row: 4 }], [all, { row: 3 }, 'right', cell(3, 2)], [all, { column: 2 }, 'right', { column: 0 }], [all, { column: 0 }, 'down', cell(0, 0)], [{ ...rows, rows: 0 }, null, 'down', null], [nav({}), null, 'down', null], [columns, null, 'up', null],
  ]
  for (const [n, from, by, to] of cases) assert.deepEqual(stepSelection(n, from, by), to, `${JSON.stringify(from)} ${by}`)
  const range = (start: any, end: any, active: any = null) => ({ range: { start: cell(start[0], start[1]), end: cell(end[0], end[1]), active: active && cell(active[0], active[1]) } })
  const extend: [any, string, any][] = [
    [cell(1, 0), 'down', range([1, 0], [2, 0])], [range([1, 0], [2, 0]), 'right', range([1, 0], [2, 1])], [range([1, 0], [0, 2]), 'end', range([1, 0], [0, 1])], [range([1, 0], [0, 2]), 'pagedown', range([1, 0], [4, 2])],
    [range([1, 0], [2, 0], [2, 0]), 'down', range([1, 0], [3, 0], [2, 0])], [cell(0, 2), 'up', cell(0, 2)], [cell(9, 1), 'down', cell(9, 1)], [range([9, 1], [8, 1]), 'down', cell(9, 1)], [null, 'down', null], [{ row: 1 }, 'down', null], [{ column: 0 }, 'right', null],
  ]
  for (const [from, by, to] of extend) assert.deepEqual(extendSelection({ ...cells, wrap: true }, from, by), to, `shift ${JSON.stringify(from)} ${by}`)
  assert.deepEqual([tabSelection(cells, null, false), tabSelection(cells, cell(0, 1), false), tabSelection(cells, cell(9, 1), false), tabSelection(cells, cell(1, 2), true), tabSelection(cells, cell(0, 2), true), tabSelection(rows, null, false)], [cell(0, 2), cell(1, 2), null, cell(0, 1), null, null])
})

test('数据表：整张表一个停靠点，方向键选，回车打开，空格排序，Escape 先取消选中再离开', async () => {
  const log: any[] = []
  rectOf = (n) => (n.tag === 'scroll' ? { left: 0, top: 0, width: 400, height: 200 } : null)
  await show(() => [
    h(base.DataTable, {
      testID: 't', columns: [{ key: 'a', title: 'A', sortable: true }, { key: 'b', title: 'B' }], data: Array.from({ length: 50 }, (_, i) => ({ a: i, b: `b${i}` })), cellSelectable: true, cellRangeSelectable: true,
      onSelectionChange: ({ selection: s }: any) => log.push(s && (s.range ? `${s.range.start.row},${s.range.start.column}-${s.range.end.row},${s.range.end.column}` : `${s.row},${s.column}`)),
      onRowActivate: (e: any) => log.push(`open ${e.row}`), onSortChange: (e: any) => log.push(e.sort),
    }),
    button('z'),
  ])
  await press('tab')
  assert.equal(at(), 't')
  for (const key of ['down', 'down', 'right', 'shift+down', 'enter', 'end', 'tab', 'escape']) await press(key)
  assert.deepEqual(log.splice(0), ['0,0', '1,0', '1,1', '1,1-2,1', 'open 1', '1,1', '2,0', null])
  await press('escape')
  assert.equal(at(), null)
  await press('tab')
  await press('shift+tab')
  assert.deepEqual(log.splice(0), ['49,1'], '往回走从最后一格开始')
  await press('tab')
  assert.equal(at(), 'z', '最后一格再往后，焦点离开')
})

test('日历：日子是一个停靠点，方向键按天、按周走，翻月，跳过禁用的，范围预览跟着走', async () => {
  const log: any[] = []
  await show(() => h('view', { style: { direction: 'ltr' } }, h(base.Calendar, {
    range: true, defaultMonth: '2024-03-10', disabledMatcher: { from: '2024-03-12', to: '2024-03-13' }, itemClass: 'x',
    onChangeStart: (e: any) => log.push(e.value), onChange: (e: any) => log.push(e.value), previousAccessibilityLabel: 'prev', nextAccessibilityLabel: 'next',
  })))
  const day = () => focused()?.props.accessibilityLabel
  const go = async (...keys: string[]) => {
    const out = []
    for (const key of keys) {
      await press(key)
      out.push(day())
    }
    return out
  }
  assert.deepEqual(await go('tab', 'tab', 'tab', 'tab', 'tab'), ['prev', '3', '2024', 'next', '2024-03-01'])
  assert.deepEqual(await go('left', 'right', 'down', 'right', 'right', 'right', 'right', 'right'), ['2024-02-29', '2024-03-01', '2024-03-08', '2024-03-09', '2024-03-10', '2024-03-11', '2024-03-14', '2024-03-15'])
  assert.deepEqual(await go('home', 'end', 'pagedown', 'shift+pageup', 'pagedown', 'pageup'), ['2024-03-10', '2024-03-16', '2024-04-16', '2023-04-16', '2023-05-16', '2023-04-16'])
  await press('enter')
  assert.deepEqual(log.splice(0), [['2023-04-16', null]])
  await go('right', 'right')
  const middle: string[] = []
  walk(page, (n) => void (n.props['data-range-preview-middle'] && middle.push(n.props.accessibilityLabel)))
  assert.deepEqual(middle, ['2023-04-17'])
  await press('space')
  assert.deepEqual(log, [['2023-04-16', '2023-04-18']])
  assert.deepEqual(await go('tab', 'shift+tab'), ['prev', '2023-04-16'], '离开以后回到选中的那天')
})

test('日历：选月份、选年份也用方向键，选完焦点回到日子', async () => {
  await show(() => h(base.Calendar, { defaultMonth: '2024-03-10', yearRange: [2000, 2050], previousAccessibilityLabel: 'prev', nextAccessibilityLabel: 'next' }))
  const go = async (...keys: string[]) => {
    const out = []
    for (const key of keys) {
      await press(key)
      out.push(focused()?.props.accessibilityLabel)
    }
    return out
  }
  await go('tab', 'tab')
  await press('enter')
  assert.deepEqual(await go('tab', 'tab', 'right', 'down', 'home', 'end', 'end', 'enter'), ['2024', '3', '4', '7', '7', '9', '9', '2024-09-01'])
  await go('shift+tab', 'shift+tab')
  await press('enter')
  assert.deepEqual(await go('tab', 'tab', 'down', 'pagedown', 'pageup', 'left', 'left', 'left', 'left', 'left', 'left', 'left', 'left', 'left', 'left', 'enter'), ['next', '2024', '2029', '2049', '2029', '2028', '2027', '2026', '2025', '2024', '2023', '2022', '2021', '2020', '2019', '2019-09-01'])
})

test('日期选择：打开时焦点在日子上，选了还给触发器，Delete 清空', async () => {
  const log: any[] = []
  await show(() => h(base.DatePicker, { defaultValue: '2024-03-10', cleanable: true, presentation: 'popover', trigger: () => h('view', { testID: 'd' }), onChange: (e: any) => log.push(e.value) }))
  await press('tab')
  assert.equal(at(), 'd')
  await press('enter')
  await settle(80)
  assert.equal(focused()!.props.accessibilityLabel, '2024-03-10')
  await press('right')
  await press('enter')
  await settle(80)
  assert.deepEqual([at(), log.splice(0)], ['d', ['2024-03-11']])
  await press('delete')
  assert.deepEqual(log, [null])
  assert.equal(await travel('tab').then((x) => x[0]), 'd', '清除按钮不停')
})

test('表情：没有搜索框时整个组件接方向键，按显示的行走，选完还在原处', async () => {
  const log: any[] = []
  await show(() => h(base.EmojiPicker, { testID: 'e', searchable: false, columns: 8, recent: [String.fromCodePoint(0x1f602)], onHighlightChange: (e: any) => log.push(e.highlighted.label), onSelect: (e: any) => log.push(`选 ${e.label}`), onCancel: () => log.push('取消') }))
  await press('tab')
  assert.equal(at(), 'e')
  for (const key of ['down', 'down', 'right', 'right', 'down', 'end', 'up', 'home', 'enter', 'escape']) await press(key)
  assert.deepEqual(log, ['face 2', 'face 0', 'face 1', 'face 2', 'face 10', 'face 19', 'face 11', 'face 2', '选 face 2', '取消'])
})

test('录快捷键：有焦点时按键只归它，Escape 停下，Backspace 清空', async () => {
  const log: any[] = []
  keymap.bind('mod+k', () => log.push('快捷键'))
  await show(() => [h(base.ShortcutInput, { testID: 's', onChange: (e: any) => log.push(e.value), onFocus: () => log.push('focus'), onBlur: () => log.push('blur') }), button('z')])
  await press('tab')
  await press('cmd+shift+k')
  await press('cmd+k', 2)
  assert.deepEqual(log.splice(0), ['focus', 'shift+cmd+k', 'cmd+k'])
  assert.equal(wordsIn(byId('s')), '⌘K')
  await press('tab')
  await press('enter')
  send('KeyDown', '&', { code: 'Digit1', altKey: 'false', shiftKey: 'false' })
  send('KeyUp', '&', { code: 'Digit1' })
  await press('backspace')
  assert.deepEqual([at(), log.splice(0)], ['s', ['enter', '1', '']])
  await press('escape')
  assert.deepEqual([at(), log.splice(0)], [null, ['blur']])
  await press('cmd+k')
  assert.deepEqual(log, ['快捷键'])
})

test('分页：换页后焦点跟到那一页；上一页、下一页走到头才跟', async () => {
  const page_ = signal(1)
  await show(() => h(base.Pagination, { get page() { return page_() }, totalPages: 5, onChange: (e: any) => page_.set(e.page), previousAccessibilityLabel: 'prev', nextAccessibilityLabel: 'next' }))
  const words = () => wordsIn(focused()!)
  await press('tab')
  await press('tab')
  await press('enter')
  assert.deepEqual([page_(), words()], [2, '2'])
  for (let i = 0; i < 4; i++) await press('tab')
  assert.equal(focused()!.props.accessibilityLabel, 'next')
  await press('enter')
  assert.deepEqual([page_(), focused()!.props.accessibilityLabel], [3, 'next'])
  await press('enter')
  await press('enter')
  assert.deepEqual([page_(), words()], [5, '5'])
})

test('分栏的分隔条：Windows 上能得到焦点，方向键一次挪 10；macOS 上不停', async () => {
  const log: any[] = []
  const vertical = signal(false)
  const panels = () => h(base.ResizablePanelGroup, { get axis() { return vertical() ? 'vertical' : 'horizontal' }, onResize: (e: any) => log.push(e.sizes.join()), get children() { return [h(base.ResizablePanel, { testID: 'a' }), h(base.ResizablePanel, { testID: 'b' })] } })
  rectOf = (n) => (n.props.testID === 'b' ? { left: 201, top: 0, width: 200, height: 50 } : { left: 0, top: 0, width: n.props.testID === 'a' ? 200 : 401, height: 50 })
  await show(panels)
  await settle()
  await press('tab')
  assert.equal(focused(), null)
  stopKeyboard()
  start('windows')
  await show(panels)
  await settle()
  await press('tab')
  assert.equal(focused()!.props.role, 'splitter')
  await press('right', 1)
  await press('left')
  assert.deepEqual(log, ['210,190', '220,180', '210,190'])
  // 换了方向，跟着换成那个方向的键。
  log.length = 0
  rectOf = (n) => (n.props.testID === 'b' ? { left: 0, top: 201, width: 50, height: 200 } : { left: 0, top: 0, width: 50, height: n.props.testID === 'a' ? 200 : 401 })
  vertical.set(true)
  await settle()
  await press('right')
  assert.deepEqual(log, [])
  await press('down')
  assert.equal(log.length, 1)
})

test('一叠通知：有通知时 Escape 报 onCancel；没有通知或 closeOnEscape 关掉时不拿', async () => {
  const log: any[] = []
  const [some, close] = [signal(false), signal(true)]
  keymap.bind('escape', () => log.push('应用'))
  await show(() => h(base.ToastStack, { onCancel: () => log.push('cancel'), get closeOnEscape() { return close() }, get children() { return () => (some() ? h(base.Toast, null, '好了') : null) } }))
  await press('escape')
  some.set(true)
  await settle()
  await press('escape')
  close.set(false)
  await settle()
  await press('escape')
  assert.deepEqual(log, ['应用', 'cancel', '应用'])
})

test('停靠区：拖动标签途中按 Escape 取消，松手什么也不变', async () => {
  const log: any[] = []
  keymap.bind('escape', () => log.push('应用'))
  await show(() => h(base.DockArea, { compact: false, defaultLayout: { center: { type: 'tabs', id: 1, panels: ['a', 'b'], activeIndex: 0 } }, renderPanel: ({ id }: any) => h('text', null, id), onLayoutChange: () => log.push('layout'), renderTab: (t: any) => h('text', null, t.panel) }))
  await settle()
  const tabs: Node[] = []
  walk(page, (n) => void (n.props.role === 'tab' && tabs.push(n)))
  log.length = 0
  assert.equal(tabs.length, 2)
  emit(tabs[0], 'onResponderGrant', { pageX: 5, pageY: 5 })
  await settle()
  await press('ctrl+shift+escape')
  assert.deepEqual(log, [])
  await press('escape')
  assert.deepEqual(log, ['应用'])
  emit(tabs[0], 'onResponderRelease', {})
  assert.deepEqual(log, ['应用'])
})

test('命令面板有了搜索框：自己不再有焦点，关掉搜索框也不会接着接按键', async () => {
  const log: any[] = []
  const searchable = signal(false)
  await show(() => h(base.Command, { testID: 'c', get searchable() { return searchable() }, items: ['Open', 'Save'].map((label) => ({ id: label, label })), onSelect: (e: any) => log.push(e.id) }))
  await press('tab')
  assert.equal(at(), 'c')
  searchable.set(true)
  await settle()
  assert.equal(at(), null)
  searchable.set(false)
  await settle()
  await press('down')
  await press('enter')
  assert.deepEqual([at(), log], [null, []])
})

test('菜单关上再打开：方向键照样从末一项往上走', async () => {
  const open = signal(false)
  await show(() => h(base.Menu, { presentation: 'popover', get open() { return open() }, onOpenChange: (e: any) => open.set(e.open), trigger: () => h('view', { testID: 't' }), get children() { return ['a', 'b', 'c'].map((id) => h(base.MenuItem, { testID: id }, id)) } }))
  await press('tab')
  for (let i = 0; i < 2; i++) {
    await press('up')
    await settle(20)
    assert.equal(at(), 'c')
    await press('up')
    assert.equal(at(), 'b')
    await press('escape')
    await settle(i ? 0 : 5)
    assert.equal(at(), 't')
  }
})

test('菜单项选了以后应用把焦点给了别处：关上时不抢回来', async () => {
  const chosen: string[] = []
  await show(() => [h(base.Menu, { presentation: 'popover', trigger: () => h('view', { testID: 't' }), get children() { return h(base.MenuItem, { testID: 'a', onSelect: () => { chosen.push('a'); byId('new').focus() } }, 'a') } }), button('new')])
  await press('tab')
  await press('enter')
  await settle(20)
  await press('enter')
  await settle(300)
  assert.deepEqual([chosen, at()], [['a'], 'new'])
})

test('提示：Windows 上键盘把焦点移过来就显示，离开就收起；macOS 上不', async () => {
  for (const platform of ['mac', 'windows']) {
    stopKeyboard()
    start(platform)
    const log: any[] = []
    await show(() => [button(`${platform}1`, { tooltip: h(base.Tooltip, { onOpenChange: (e: any) => log.push([e.open, e.reason]) }, '提示') }), button(`${platform}2`)])
    byId(`${platform}2`).focus()
    await press('shift+tab')
    assert.equal(at(), `${platform}1`)
    await press('tab')
    assert.deepEqual(log, platform === 'mac' ? [] : [[true, 'focus'], [false, 'focus']])
  }
})
