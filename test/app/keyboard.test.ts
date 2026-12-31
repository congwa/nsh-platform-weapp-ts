// 电脑上的键盘：Chrome 真实的按键转成微信的按键事件。焦点在输入框里时不报告。
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { open, type Opened } from '../harness/run.ts'
import { center, skip, TEXT } from './kit.ts'

const openKeys = (platform?: string) => open(path.join(import.meta.dirname, '../apps/keys'), { platform })
const see = (p: Opened, text: string) => p.until(`${TEXT}.includes(${JSON.stringify(text)})`, text)
const key = (p: Opened, type: 'keyDown' | 'keyUp', name: string, code = name, modifiers = 0) => p.send('Input.dispatchKeyEvent', { type, key: name, code, modifiers })
/** 按着修饰键按一下。 */
async function chord(p: Opened, mod: string, bit: number, name: string, code: string) {
  await key(p, 'keyDown', mod, `${mod}Left`, bit)
  await key(p, 'keyDown', name, code, bit)
  await key(p, 'keyUp', name, code, bit)
  await key(p, 'keyUp', mod, `${mod}Left`)
}

let p: Opened
before(async () => {
  p = await openKeys('mac')
  await see(p, '就绪')
}, { timeout: 60000 })
after(() => p && p.close())

const color = (label: string) => p.evaluate(`(() => { let e = [...pages.at(-1).element.querySelectorAll('text')].find((x) => x.textContent === '${label}'); while (e && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)') e = e.parentElement; return getComputedStyle(e).backgroundColor })()`)

test('弹窗里焦点出不去，Esc 关上后焦点还给触发的按钮', skip, async () => {
  const plain = await color('打开')
  await p.press('Tab')
  await p.press('Shift')
  assert.notEqual(await color('打开'), plain, 'focus-visible')
  await p.press('Enter')
  await see(p, '弹窗一')
  for (const name of ['Tab', 'Enter', 'Tab', 'Enter', 'Tab', 'Enter', 'Escape']) await p.press(name)
  await see(p, '就绪按了一按了二按了一关')
  await p.press(' ')
  await see(p, '弹窗一')
  await p.press('Escape')
  await see(p, '关关')
})

test('方向键：标签页、滑块、选择', skip, async () => {
  await p.press('Tab')
  await p.press('ArrowRight')
  await see(p, '标签b')
  await p.press('End')
  await see(p, '标签c')
  await p.press('Tab')
  await p.press('ArrowRight')
  await p.press('ArrowRight')
  await see(p, '滑块22')
  await p.press('Tab')
  await p.press('Enter')
  await see(p, '中')
  await p.press('ArrowDown')
  await p.press('Enter')
  await see(p, '尺寸m')
})

test('录快捷键：录的时候应用的快捷键不触发，停下以后又触发', skip, async () => {
  await p.press('Tab')
  await chord(p, 'Meta', 4, 'k', 'KeyK')
  await see(p, '录到cmd+k')
  assert.ok(!(await p.evaluate(`${TEXT}.includes('快捷键标')`)))
  await p.press('Escape')
  await chord(p, 'Meta', 4, 'k', 'KeyK')
  await see(p, '关关快捷键')
})

test('焦点在输入框里时没有按键，打字和快捷键都不触发', skip, async () => {
  const field = `pages.at(-1).element.querySelector('input')`
  await p.tap(await p.evaluate(center(field)))
  await p.until(`document.activeElement === ${field}`)
  await p.type('xk')
  await see(p, '名字xk')
  await key(p, 'keyDown', 'x', 'KeyX')
  await key(p, 'keyUp', 'x', 'KeyX')
  await chord(p, 'Meta', 4, 'k', 'KeyK')
  const words: string = await p.evaluate(TEXT)
  assert.ok(!words.includes('上级收到x'))
  assert.equal(words.match(/快捷键/g)!.length, 1)
  assert.deepEqual(await p.errors(), [])
})

test('手机上不监听按键', skip, async () => {
  const phone = await openKeys()
  try {
    await see(phone, '就绪')
    for (const name of ['Tab', 'Enter', 'Escape']) await phone.press(name)
    assert.equal(await phone.evaluate(TEXT + `.startsWith('就绪标签a')`), true)
    assert.deepEqual(await phone.evaluate(`[window.keyboardListeners(), window.errors]`), [0, []])
  } finally {
    await phone.close()
  }
})
