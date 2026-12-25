// 自己画文字的组件，用真实的按键操作。
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { chrome, open, sleep, type Opened } from '../harness/run.ts'

const skip = { skip: chrome ? false : '没有 Chrome' }
let p: Opened
before(async () => (p = await open(path.join(import.meta.dirname, '../apps/editors'))), { timeout: 60000 })
after(() => p && p.close())
/** ⟦⟧ 里显示的是组件报告的内容。 */
const value = () => p.evaluate(`/⟦([\\s\\S]*)⟧/.exec(pages.at(-1).element.innerText)?.[1]`)
async function keys(text: string) {
  for (const char of text) {
    if (char === '\b') await p.press('Backspace', 8)
    else if (char === '\r') await p.press('Enter', 13)
    else await p.send('Input.dispatchKeyEvent', { type: 'char', text: char })
  }
  await sleep(60)
}

test('代码编辑器：点哪一行就在哪一行，点空白处到末尾', skip, async () => {
  await p.tap('代码')
  await p.until(`pages.at(-1).element.innerText.includes("⟦a")`)
  await p.tap([180, 66])
  await p.until(`document.activeElement.tagName === 'TEXTAREA'`)
  await keys('x')
  assert.equal(await value(), 'a\nbx')
  await sleep(400) // 隔得太近算双击
  await p.tap([180, 48])
  await keys('y')
  assert.equal(await value(), 'ay\nbx')
  await sleep(400)
  await p.tap([180, 200])
  await keys('z')
  assert.equal(await value(), 'ay\nbxz')
})

test('代码编辑器：自动缩进、配对括号、退格', skip, async () => {
  await keys('\rif (a) {\rb()')
  assert.equal(await value(), 'ay\nbxz\nif (a) {\n  b()\n}')
  await keys('\b\b')
  assert.equal(await value(), 'ay\nbxz\nif (a) {\n  b\n}')
})

test('终端：打的字交给应用，写回的显示出来', skip, async () => {
  await p.tap('终端')
  await p.tap([180, 150])
  await p.until(`document.activeElement.tagName === 'INPUT'`)
  await keys('ls\rpwd')
  await p.until(`/\\$ ls[\\s\\S]*\\$ pwd/.test(pages.at(-1).element.innerText)`)
})

test('文档和十万行的表格', skip, async () => {
  await p.tap('文档')
  await p.waitText('标题')
  await p.tap('表格')
  await p.waitText('第 0 行')
  assert.ok((await p.evaluate(`pages.at(-1).element.innerText.match(/第 \\d+ 行/g).length`)) < 80)
  assert.deepEqual(await p.errors(), [])
})

test('富文本：滚到还没有建的一段，停在正中间', skip, async () => {
  await p.tap('长文')
  await p.waitText('第 0 段')
  const off = `(() => { const e = [...document.querySelectorAll('text')].find((e) => e.textContent === '目标'); let s = e; while (s && !(s.scrollHeight > s.clientHeight + 500)) s = s.parentElement; if (!s) return null; const [a, b] = [e, s].map((n) => n.getBoundingClientRect()); return Math.abs(a.y + a.height / 2 - b.y - b.height / 2) })()`
  for (let i = 0; i < 2; i++) {
    await p.tap('居中')
    await p.until(`${off} !== null && ${off} < 3`, '停在正中间')
    await sleep(500)
    assert.ok((await p.evaluate(off)) < 3, '停下后没有再移开')
    await p.tap('回顶')
    await p.waitText('第 0 段')
  }
})

test('分栏：手柄的内容随按下重画，拖动不中断', skip, async () => {
  await p.tap('分栏')
  await p.waitText('分栏 未拖')
  const [x, y] = await p.until(`(() => { const e = [...document.querySelectorAll('text')].find((e) => e.textContent === '柄'); if (!e) return null; const b = e.getBoundingClientRect(); return b.x > 90 && [b.x + b.width / 2, b.y + b.height / 2] })()`, '手柄到位')
  await p.drag([x, y], [x + 60, y])
  await p.waitText('分栏 160/214')
  await p.waitText('柄')
})

test('停靠区：宽屏时分栏占满', { ...skip, timeout: 40000 }, async () => {
  const wide = await open(path.join(import.meta.dirname, '../apps/editors'), { width: 1024, height: 768 })
  try {
    await wide.tap('停靠')
    await wide.waitText('面板丙')
    await sleep(300)
    const box = (text: string) => wide.evaluate(`(() => { const e = [...document.querySelectorAll('text')].filter((e) => e.textContent === '${text}' && e.getBoundingClientRect().width).at(-1); const b = e.parentElement.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.width)] })()`)
    assert.deepEqual(await box('面板丁'), [0, 200])
    assert.deepEqual(await box('面板甲'), [200, 300])
    const [left, width] = await box('面板丙')
    assert.ok(left >= 500 && left <= 502 && left + width === 1024, `${left} ${width}`)
    assert.deepEqual(await wide.errors(), [])
  } finally {
    await wide.close()
  }
})
