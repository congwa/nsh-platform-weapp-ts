// 类名和 `style` 变成 CSS：阴影、变换、行高、颜色；接口的参数检查。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import { addTranslations, installTranslations, setLocale } from '../../src/runtime/api/i18n.ts'
import { keymap, shortcutLabel } from '../../src/runtime/api/keymap.ts'
import { setTheme, token } from '../../src/runtime/api/device.ts'
import { Animated, createAnimatedValue } from '../../src/runtime/motion/animated.ts'
import { keyboardFrame, syncEnv, systemLanguage } from '../../src/runtime/core/env.ts'
import { env } from '../../src/runtime/core/tree.ts'
import { AudioPlayer } from '../../src/runtime/services/audio.ts'
import { Haptics, MediaSession, Notifications, Picker, UrlScheme } from '../../src/runtime/services/device.ts'
import { parseColor } from '../../src/runtime/style/color.ts'
import { applyStyle, toCss, type Sheet } from '../../src/runtime/style/css.ts'
import { applyRules, parseClasses, STATE } from '../../src/runtime/style/tailwind.ts'

const scope = { env, states: 0, place: 0, data: null, group: () => null, container: () => null } as any
/** 类名先生效，`style` 盖在上面。 */
function css(classes: string, style?: any) {
  const sheet: Sheet = {}
  applyRules(sheet, parseClasses(classes), scope, false)
  if (style) applyStyle(sheet, style, env)
  return toCss(sheet, env)
}

test('样式：输入框有焦点时，focus: 和 focus-visible: 都生效', () => {
  const rules = parseClasses('focus:opacity-50 focus-visible:z-10')
  const look = (states: number) => {
    const sheet: Sheet = {}
    for (const late of [false, true]) applyRules(sheet, rules, { ...scope, states }, late)
    return sheet
  }
  assert.deepEqual(look(0), {})
  assert.equal(look(STATE.focused).zIndex, undefined)
  const both = look(STATE.focused | STATE.focusVisible)
  assert.equal(both.opacity, 0.5)
  assert.equal(both.zIndex, 10)
})
test('样式：阴影的颜色和透明度分开写', () => {
  assert.match(css('shadow-sm shadow-[#ff0000]/50'), /box-shadow:[^;]*(rgba\(255, ?0, ?0, ?0?\.5\)|#ff000080)/)
  assert.notEqual(css('shadow-sm/20'), css('shadow-sm'))
  assert.match(css('drop-shadow-md drop-shadow-[#00ff00]'), /filter:drop-shadow\(/)
})
test('样式：只写了轮廓的线型，线宽是默认的 3', () => {
  assert.match(css('', { outlineStyle: 'dashed' }), /outline-width:3px/)
  assert.match(css('', { outlineStyle: 'dashed', outlineWidth: 1 }), /outline-width:1px/)
})

test('样式：transform-none 留下类名写的位移；style 的 transform 只换掉三维和倾斜', () => {
  assert.match(css('translate-x-2 transform-none'), /translate\w*\(8px/)
  assert.match(css('translate-x-2 rotate-z-45', { transform: [{ scale: 2 }] }), /translate.*scale\(2/)
})
test('样式：leading 总是盖过 text-* 自带的行高；color-mix 留着插值空间', () => {
  assert.match(css('leading-10 text-sm'), /line-height:40px/)
  assert.match(css('text-sm leading-10'), /line-height:40px/)
  assert.match(css('', { backgroundColor: 'color-mix(in srgb, currentColor 50%, transparent)' }), /color-mix\(in srgb,/)
})
test('主题：写错时报错，保留原来的；token 给 #rrggbbaa', () => {
  setTheme({ cssVars: { light: { brand: '#138a5a' }, dark: { brand: '#138a5a' } } } as any)
  assert.throws(() => setTheme({ cssVars: { light: { brand: '#zzz' } } } as any), TypeError)
  assert.equal(token('brand'), '#138a5aff')
})
test('动画：参数一样的 diffClamp 是同一个节点', () => {
  const value = createAnimatedValue(0)
  assert.equal(Animated.diffClamp(value, 0, 50), Animated.diffClamp(value, 0, 50))
})
test('keymap：照官方的规则读按键', () => {
  keymap.bind('meta+shift+K', 'app::Find')
  assert.deepEqual(keymap.keystrokesFor('app::Find'), ['shift+cmd+k'])
  keymap.bind('cmd+shift+k', null)
  assert.deepEqual(keymap.keystrokesFor('app::Find'), [])
  for (const bad of ['', 'mod+nonsense', 'mod+k mod+s', 'shift+?', 'mod+mod+k', 'constructor', 'f25', 'mod-k']) assert.throws(() => keymap.bind(bad, () => {}), TypeError, bad)
  assert.throws(() => keymap.load([{ bindings: { 'cmd+1': 'a::B', 'cmd+oops': 'a::B' } }]), TypeError)
  assert.deepEqual(keymap.keystrokesFor('a::B'), [])
  assert.equal(shortcutLabel('mod+oops'), null)
})
test('系统接口：参数不对时报错', async () => {
  assert.throws(() => new AudioPlayer('a.mp3', { volume: 2 }), RangeError)
  assert.throws(() => Haptics.impact('loud'), TypeError)
  assert.throws(() => UrlScheme.setUrl('a b'), TypeError)
  assert.throws(() => UrlScheme.setUrl('app://a', { history: 'sideways' }), TypeError)
  assert.throws(() => (MediaSession.playbackState = 'stopped'), TypeError)
  assert.throws(() => MediaSession.setActionHandler('seekto', () => {}), TypeError)
  await assert.rejects(Picker.pickImages({ multiple: true, limit: 0 }), RangeError)
  await assert.rejects(Picker.pickFiles({ maxSize: -1 }), RangeError)
  await assert.rejects(Notifications.setBadge(1.5), RangeError)
  await assert.rejects(Notifications.show({ id: '', title: 'T' }), RangeError)
})
test('音频：地址有错时先报 error 事件，再拒绝', async () => {
  const seen: string[] = []
  const player = new AudioPlayer('missing.mp3')
  player.on('error', () => seen.push('error'))
  await player.play().catch(() => seen.push('rejected'))
  assert.deepEqual(seen, ['error', 'rejected'])
  assert.equal(player.state, 'error')
})

test('样式：env(keyboard-inset-height) 是键盘的高度', () => {
  keyboardFrame.set({ height: 300, duration: 250 })
  syncEnv()
  assert.match(css('', { paddingBottom: 'calc(env(keyboard-inset-height) + 20px)' }), /padding-bottom:(320px|calc\(300px \+ 20px\))/)
  keyboardFrame.set({ height: 0, duration: 250 })
  syncEnv()
})

test('样式：过渡的默认值，类名有时长，style 没有；all 不含宽高', () => {
  const moved = (classes: string, style?: any) => /transition-duration:(\w+)/.exec(css(classes, style))?.[1]
  assert.deepEqual([moved('transition'), moved('transition duration-300'), moved('duration-300 transition'), moved('duration-300')], ['150ms', '300ms', '300ms', '300ms'])
  assert.deepEqual([moved('', { transitionProperty: 'opacity' }), moved('', { transitionDuration: '0.2s' }), moved('transition', { transitionProperty: 'none' })], [undefined, '200ms', undefined])
  assert.doesNotMatch(css('transition-all'), /[:,](all|width|height)[,;]/)
  assert.match(css('', { transitionDuration: 200 }), /transition-timing-function:ease(;|$)/)
})
test('书写方向：按应用的文字实际显示的语言，应用自己选的优先', () => {
  const user = systemLanguage()
  const rtl = (translations: string[], language: string) => {
    installTranslations(JSON.stringify({ translations: Object.fromEntries(translations.map((tag) => [tag, { hello: tag }])) }))
    systemLanguage.set(language)
    syncEnv()
    return env.rtl
  }
  assert.equal(rtl(['ar', 'en'], 'ar-SA'), true)
  // 没有阿拉伯语：显示英文，从左到右。
  assert.equal(rtl(['en', 'zh-CN'], 'ar-SA'), false)
  assert.equal(rtl(['ar', 'en'], 'fr-FR'), false)
  // 没有翻译时按用户的语言。
  assert.equal(rtl([], 'ar-SA'), true)
  assert.equal(rtl(['en'], 'ar-SA'), false)
  addTranslations({ ar: { hello: 'مرحبا' } })
  syncEnv()
  assert.equal(env.rtl, true)
  assert.equal(rtl(['en'], 'en-US'), false)
  setLocale('ar')
  syncEnv()
  assert.equal(env.rtl, true)
  setLocale(null)
  assert.equal(rtl([], user), false)
})
test('颜色：color-mix 最多套 64 层，再深的不算颜色', () => {
  for (const [open, close] of [['color-mix(in srgb, ', ', red)'], ['color-mix(in srgb, ', ' 40%, red)'], ['color-mix(in srgb, red, ', ')'], ['color-mix(in srgb, red, 40% ', ')']]) {
    const nest = (leaf: string, mixes: number) => parseColor(open.repeat(mixes) + leaf + close.repeat(mixes))?.map(Math.round) ?? null
    assert.deepEqual(nest('red', 64), [255, 0, 0, 1])
    assert.equal(nest('red', 65), null)
    // 最里面的颜色函数也算一层。
    assert.deepEqual(nest('rgb(255 0 0)', 63), [255, 0, 0, 1])
    assert.equal(nest('rgb(255 0 0)', 64), null)
    assert.equal(nest('red', 10_000), null)
  }
})
