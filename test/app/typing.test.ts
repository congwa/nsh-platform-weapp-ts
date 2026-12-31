// 富文本里打字的结果。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

// 在标题和一段文字之间新起一段再打字。每一条的结果都来自官方 nsh 0.11.0 的网页版：同样的按键，再读 Markdown。
// 图片那条除外：0.11.0 之后图片默认自成一段，按官方主干的源码写。
const cases: [string, string][] = JSON.parse(readFileSync(path.join(import.meta.dirname, 'typing.json'), 'utf8'))
for (let part = 0; part < 4; part++) {
  test(`富文本：打字、回车、退格的结果和官方一致（${part + 1}/4）`, { ...skip, timeout: 60000 }, async () => {
    const wrong: any[] = []
    for (const [typed, expected] of cases.filter((_, i) => i % 4 === part)) {
      await p.tap('清空')
      await p.until(`document.activeElement.tagName === 'TEXTAREA'`)
      await keys(`\r${typed}`)
      const got = ((await value()) as string).replace(/[\u200b\n|]+/g, '|').replace(/^# 头/, '').replace(/尾\|?$/, '').replace(/^\||\|$/g, '')
      if (got !== expected.replace(/^\||\|$/g, '')) wrong.push([typed, expected, got])
    }
    assert.deepEqual(wrong, [])
  })
}
