// 设备测试的应用：在 Chrome 里能跑完，复制出来的结果合格；只有微信才有的数据是「没有」。
import assert from 'node:assert/strict'
import path from 'node:path'
import { after, before, test } from 'node:test'
import * as esbuild from 'esbuild'
import { chrome, open, sleep, type Opened } from '../harness/run.ts'
import { problems } from '../device/report.ts'

const skip = { skip: chrome ? false : '没有 Chrome' }
const APP = path.join(import.meta.dirname, '../apps/device')
let plain: Opened
let timed: Opened
const DONE = `!!stored.get('nsh:device-report')`
before(async () => {
  if (!chrome) return
  plain = await open(APP)
  timed = await open(APP, { performance: true })
  await Promise.all([plain, timed].map((p) => p.until(DONE, '自动检查做完', 60000)))
}, { timeout: 120000 })
after(() => Promise.all([plain, timed].map((p) => p && p.close())))

/** 点“复制结果”，读剪贴板。 */
const copied = async (p: Opened) => {
  await p.evaluate(`window.clipboard = ''; pages.at(-1).element.querySelector('scroll-view').scrollTop = 0`)
  await sleep(100)
  await p.tap('复制结果')
  return JSON.parse(await p.until('window.clipboard'))
}
const byId = (items: any[]) => Object.fromEntries(items.map((item) => [item.id, item]))

test('自动检查全部跑完，没有报错；复制出来的 JSON 除了没有提交号都合格', skip, async () => {
  const report = await copied(plain)
  assert.deepEqual(problems(report), ['没有提交号：用 npm run test:device 打包'])
  assert.deepEqual(problems({ ...report, commit: 'abc' }), [])
  const auto = byId(report.auto)
  assert.deepEqual(Object.fromEntries(report.auto.map((item) => [item.id, item.status])), { startup: 'pass', lazy: 'pass', standard: 'pass', fonts: 'pass', storage: 'pass', scroll: 'none', typing: 'none' }, JSON.stringify(report.auto))
  assert.ok(auto.storage.value.bytes > 1 << 20)
  assert.ok(auto.scroll.value.position > 30000)
  assert.deepEqual(await plain.errors(), [])
})

test('微信才有的数据：没有接口时是 null，屏上写「没有」', skip, async () => {
  const { environment, auto } = await copied(plain)
  const { startup, scroll, typing } = byId(auto)
  assert.deepEqual(startup.value, { appLaunch: null, evaluateScript: null, firstRender: null })
  assert.deepEqual([scroll.value.p95, scroll.value.count, typing.value.p95, typing.value.count], [null, null, null, null])
  assert.equal(environment.webview, null)
  assert.match(await plain.text(), /appLaunch 没有，evaluateScript 没有，firstRender 没有/)
})

test('有测速接口时：滚动和打字的更新都收得到', skip, async () => {
  const { startup, scroll, typing } = byId((await copied(timed)).auto)
  assert.deepEqual(startup.value, { appLaunch: 321, evaluateScript: 45, firstRender: 67 })
  assert.ok(scroll.value.count > 20 && scroll.value.p95 > 0, JSON.stringify(scroll))
  // 每个字都对上一次更新。
  assert.equal(typing.value.count, 37)
})

test('懒加载的屏在分包里', skip, async () => {
  assert.ok((await plain.calls()).some(([name]) => name === 'subpackage'))
})

test('期望值和 Chrome 自己的结果相同', skip, async () => {
  const { outputFiles } = await esbuild.build({ entryPoints: [path.join(APP, 'cases.ts')], bundle: true, write: false, format: 'iife', globalName: 'own', target: 'esnext' })
  const { default: expected } = await import('../apps/device/expected.json', { with: { type: 'json' } })
  assert.deepEqual(await plain.evaluate(`(() => { ${outputFiles[0].text}; return own.runCases() })()`), expected)
})

test('手工检查：每一屏都打得开；判断留在存储里，出现在结果里', skip, async () => {
  const rows = await plain.evaluate(`[...pages.at(-1).element.querySelectorAll('text')].filter((e) => e.textContent === '打开').length`)
  const { manual } = await copied(plain)
  assert.equal(rows, manual.length)
  const button = (label: string, i: number) => `(() => { const e = [...pages.at(-1).element.querySelectorAll('text')].filter((e) => e.textContent === '${label}')[${i}]; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })()`
  const press = async (label: string, i: number) => {
    const at = await plain.evaluate(button(label, i))
    await sleep(80)
    await plain.tap(at)
  }
  for (let i = 0; i < rows; i++) {
    await press('打开', i)
    await plain.until('pages.length === 2', `打开 ${manual[i].id}`)
    await plain.until(`pages.at(-1).element.innerText.trim()`, `${manual[i].id} 有内容`)
    await plain.evaluate('back()')
    await plain.until('pages.length === 1')
    await sleep(350)
  }
  await press('符合', 0)
  await press('不符合', 1)
  const after = byId((await copied(plain)).manual)
  assert.deepEqual([after.ime.status, after['keyboard-adjust'].status, after.overlays.status, after['pc-keys'].status], ['pass', 'fail', 'todo', 'skip'])
  assert.equal(await plain.evaluate(`JSON.parse(stored.get('nsh:device-manual')).manual.ime`), 'pass')
  assert.deepEqual(await plain.errors(), [])
})
