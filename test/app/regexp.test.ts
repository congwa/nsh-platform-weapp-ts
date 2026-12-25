// 部分安卓微信不认识正则里的 `\p{…}`：带编辑器和文档的应用也要能打开。
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { readApp } from '../../src/cli/config.ts'
import { writeProject } from '../../src/cli/project.ts'
import { open } from '../harness/run.ts'
import { skip } from './kit.ts'

const app = path.join(import.meta.dirname, '../apps/editors')
let project = ''
before(async () => {
  project = await mkdtemp(path.join(os.tmpdir(), 'weapp-ts-regexp-'))
  await writeProject(readApp(app), { out: project })
})
after(() => rm(project, { recursive: true, force: true }))

test('包里没有写成字面量的 `\\p{…}` 和后行断言', async () => {
  const files = (await readdir(project, { recursive: true })).filter((f) => f.endsWith('.js'))
  assert.ok(files.includes(path.join('nsh', 'regexp.js')))
  for (const file of files) {
    const code = await readFile(path.join(project, file), 'utf8')
    // 字符串里的反斜杠是成对的，字面量里是单个。
    const found = /(?:^|[^\\])(?:\\\\)*\\[pP]\{.{0,40}/.exec(code) || /[=(,:]\/[^/\n]*\(\?<[=!][^/\n]*\/[a-z]*[.,)]/.exec(code)
    assert.equal(found?.[0], undefined, file)
  }
})

test('引擎不认识 `\\p{…}`：打得开，各页照常', skip, async () => {
  const p = await open(app, { project, oldRegExp: true })
  try {
    for (const [page, text] of [['富文本', '⟦'], ['代码', '⟦a'], ['文档', '标题']]) {
      await p.tap(page)
      await p.until(`pages.at(-1).element.innerText.includes(${JSON.stringify(text)})`)
    }
    assert.equal(await p.evaluate(`(() => { try { new (/x/.constructor)('\\\\p{L}', 'u') } catch (e) { return e.message } })()`), 'Invalid property name')
    assert.deepEqual(await p.evaluate('window.errors || []'), [])
  } finally {
    await p.close()
  }
})
