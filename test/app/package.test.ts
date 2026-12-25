// 从命令行打包出来的工程。
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { promisify } from 'node:util'

const HOME = path.join(import.meta.dirname, '../..')
const work = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'weapp-ts-test-')))
const app = path.join(work, 'app')
const out = path.join(work, 'out')
const run = (...args: string[]) => promisify(execFile)(process.execPath, [path.join(HOME, 'bin/nsh-platform-weapp-ts.mjs'), ...args]).then((r) => r.stdout, (e) => Promise.reject(new Error(e.stderr || e.message)))
const read = (file: string) => readFileSync(path.join(out, file), 'utf8')
const all = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(dir, e.name)) : [path.join(dir, e.name)]))
const total = (dir: string) => all(dir).reduce((n, file) => n + statSync(file).size, 0)

before(async () => {
  await promisify(execFile)(process.execPath, [path.join(HOME, 'scripts/build.mjs')], { cwd: HOME })
  cpSync(path.join(HOME, 'test/apps/tasks'), app, { recursive: true, filter: (file) => path.basename(file) !== '.nsh' })
  await run('package', app, '--out', out, '--appid', 'wx0123456789abcdef')
}, { timeout: 60000 })
after(() => rmSync(work, { recursive: true, force: true }))

test('工程完整，没有 wasm，每个 require 都找得到', () => {
  const config = JSON.parse(read('app.json'))
  for (const page of config.pages) for (const type of ['js', 'json', 'wxml']) assert.ok(existsSync(path.join(out, `${page}.${type}`)), `${page}.${type}`)
  const files = all(out)
  assert.deepEqual(files.filter((f) => f.endsWith('.wasm')), [])
  for (const file of files.filter((f) => f.endsWith('.js'))) {
    for (const [, to] of readFileSync(file, 'utf8').matchAll(/\brequire(?:\.async)?\("(\.[^"]+)"\)/g)) assert.ok(existsSync(path.resolve(path.dirname(file), to)) || existsSync(path.resolve(path.dirname(file), `${to}.js`)), `${file} → ${to}`)
  }
})

test('大小：没有用到的组件不进包', () => {
  const size = total(out)
  assert.ok(size < 700 * 1024, `${Math.round(size / 1024)} KB`)
  const code = all(out).filter((f) => f.endsWith('.js')).map((f) => readFileSync(f, 'utf8')).join('')
  assert.ok(!code.includes('prosemirror') && !code.includes('KaTeX'))
})

test('再次生成：AppID 和用户的文件留着，多出来的旧文件删掉', async () => {
  writeFileSync(path.join(out, 'project.private.config.json'), '{"mine":true}')
  const settings = JSON.parse(read('project.config.json'))
  writeFileSync(path.join(out, 'project.config.json'), JSON.stringify({ ...settings, libVersion: '3.8.0', condition: { miniprogram: 1 }, setting: { ...settings.setting, es6: true, uglifyFileName: true } }))
  const record = JSON.parse(read('.nsh-weapp.json'))
  writeFileSync(path.join(out, 'old.js'), '')
  writeFileSync(path.join(out, '.nsh-weapp.json'), JSON.stringify({ files: [...record.files, 'old.js'] }))
  await run('package', app, '--out', out)
  const config = JSON.parse(read('project.config.json'))
  assert.deepEqual([config.appid, config.libVersion, config.condition, config.setting.es6, config.setting.uglifyFileName], ['wx0123456789abcdef', '3.8.0', { miniprogram: 1 }, false, true])
  assert.equal(read('project.private.config.json'), '{"mine":true}')
  assert.ok(!existsSync(path.join(out, 'old.js')))
})

test('应用自己的页面和分包加在后面', async () => {
  writeFileSync(path.join(app, 'weapp.json'), JSON.stringify({ app: { pages: ['mine/index'], subPackages: [{ root: 'more/', pages: ['a'] }], debug: true } }))
  await run('package', app, '--out', out)
  rmSync(path.join(app, 'weapp.json'))
  const config = JSON.parse(read('app.json'))
  assert.deepEqual([config.pages, config.subPackages, config.debug], [['pages/index/index', 'mine/index'], [{ root: 'more/', pages: ['a'] }], true])
})

test('不往别人的目录里写', async () => {
  const before = all(app).sort()
  await assert.rejects(run('package', app, '--out', app), /不是空目录/)
  assert.deepEqual(all(app).filter((f) => !f.includes('.nsh')).sort(), before.filter((f) => !f.includes('.nsh')))
})

test('参数写错时说明原因', async () => {
  await assert.rejects(run('package', app, '--nope'), /没有选项 --nope/)
  await assert.rejects(run('package', path.join(work, 'none')))
})
