// 设备测试在 Node 里能查的部分：统计、期望值、结果的格式、驱动开发者工具（假的）、README 的一节。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'
import { read, render, replace } from '../../scripts/devices.ts'
import { cases, runCases } from '../apps/device/cases.ts'
import { autoChecks, manualChecks } from '../apps/device/checks.ts'
import { delays, durations, percentile, type Update } from '../apps/device/stats.ts'
import { FILE } from '../device/expected.ts'
import { problems, type Report } from '../device/report.ts'
import { main, type Automator, type Tools } from '../device/run.ts'

const sample = (change: Partial<Report> = {}): Report => ({
  schema: 1, version: '0.12.0', commit: 'abc123456', date: new Date().toISOString(), finished: true,
  environment: { brand: 'Apple', model: 'iPhone 15', system: 'iOS 18.1', platform: 'ios', wechat: '8.0.50', sdk: '3.8.0', webview: 'AppleWebKit/605.1.15' },
  auto: autoChecks.map(({ id, title }) => ({ id, title, status: 'pass', value: id === 'startup' ? { appLaunch: 812, evaluateScript: null, firstRender: 90 } : id === 'scroll' ? { p95: 31.6 } : null, note: null })),
  manual: manualChecks.map(({ id, title, pc }) => ({ id, title, status: pc ? 'skip' : 'pass', value: null })),
  ...change,
})
const update = (id: number, pending: number, end: number, more: Partial<Update> = {}): Update => ({ id, parent: null, merged: false, pending, start: pending, end, ...more })

test('统计：没有数据时是 null，不是 0；合并的和被带起来的更新不重复算', () => {
  assert.equal(percentile([], 0.95), null)
  assert.equal(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 0.95), 95)
  assert.equal(percentile([7], 0.95), 7)
  assert.deepEqual(durations([update(1, 0, 10), update(2, 2, 9, { parent: 1 }), update(1, 5, 10, { merged: true }), update(3, 20, 25, { parent: 99 }), update(4, NaN, 1)]), [10, 5])
})

test('统计：打字到显示，算到这次按键引起的最后一次更新', () => {
  assert.deepEqual(delays([1000, 1100, 1200], [update(1, 1002, 1020), update(2, 1030, 1060), update(3, 1101, 1130)]), [60, 30])
  // 时间戳不是从同一个起点算的。
  assert.deepEqual(delays([1000], [update(1, 3, 9)]), [])
})

test('正则和标准对象的期望值是最新的', async () => {
  assert.equal(new Set(cases.map(([name]) => name)).size, cases.length)
  assert.deepEqual(JSON.parse(readFileSync(FILE, 'utf8')), await runCases())
})

test('结果的格式：缺项、没做完、带用户标识的不收', () => {
  assert.deepEqual(problems(sample()), [])
  assert.match(problems(sample({ finished: false })).join(), /没有做完/)
  assert.match(problems(sample({ commit: null })).join(), /没有提交号/)
  assert.match(problems(sample({ auto: sample().auto.slice(1) })).join(), /auto 和清单里的检查对不上/)
  const manual = sample().manual
  assert.match(problems(sample({ manual: [{ ...manual[0], status: 'ok' }, ...manual.slice(1)] })).join(), /ime 的结果是 ok/)
  assert.match(problems(sample({ manual: [{ ...manual[0], value: { openid: 'x' } }, ...manual.slice(1)] })).join(), /openid 不能写进结果/)
  assert.match(problems(sample({ manual: [{ ...manual[0], value: { text: 'miniProgram/wx0123456789abcdef' } }, ...manual.slice(1)] })).join(), /像是用户或小程序的编号/)
  assert.deepEqual(problems(null), ['不是对象'])
})

/** 假的开发者工具：应用先留着上次的结果，再写新的。 */
async function drive(change: Partial<Tools> & { report?: Report; launch?: Automator['launch'] } = {}, argv: string[] = []) {
  const results = path.join(await mkdtemp(path.join(os.tmpdir(), 'nsh-weapp-device-')), 'results')
  const said: string[] = []
  const quiet = [mock.method(console, 'log', (text: string) => void said.push(text)), mock.method(console, 'error', (text: string) => void said.push(text))]
  const seen = { packed: [] as any[], launched: [] as any[], closed: 0 }
  const stored = [undefined, '', JSON.stringify(sample({ date: '2020-01-01T00:00:00Z' })), JSON.stringify(sample({ commit: 'other' })), JSON.stringify(sample({ finished: false }))]
  const tools: Tools = {
    devtools: () => process.execPath,
    automator: async () => ({
      launch: change.launch ?? (async (options) => {
        seen.launched.push(options)
        return {
          evaluate: async (run) => {
            const text = stored.length ? stored.shift() : JSON.stringify({ ...(change.report ?? sample()), date: new Date().toISOString() })
            ;(globalThis as any).wx = { getStorageSync: (key: string) => (key === 'nsh:device-report' ? text : null) }
            return run()
          },
          on: () => {},
          close: async () => void seen.closed++,
        }
      }),
    }),
    pack: async (options) => (seen.packed.push(options), 'abc123456'),
    results, every: 1, timeout: 500,
    ...change,
  }
  try {
    const code = await main(argv, tools).catch((error: Error) => error)
    const files = existsSync(results) ? await readdir(results) : []
    const saved = files.length ? JSON.parse(readFileSync(path.join(results, files[0]), 'utf8')) : null
    return { code, files, saved, said: said.join('\n'), ...seen }
  } finally {
    for (const q of quiet) q.mock.restore()
    delete (globalThis as any).wx
    await rm(path.dirname(results), { recursive: true, force: true })
  }
}

test('驱动开发者工具：跳过上次的和别的提交的结果，存成 devtools.json', async () => {
  const done = await drive()
  assert.equal(done.code, 0)
  assert.deepEqual(done.files, ['devtools.json'])
  assert.deepEqual(problems(done.saved), [])
  assert.equal(done.launched[0].cliPath, process.execPath)
  assert.equal(done.launched[0].projectPath, done.packed[0].out)
  assert.equal(done.closed, 1)
})

test('驱动开发者工具：有检查失败时照样存结果，退出码是 1', async () => {
  const auto = sample().auto.map((item) => (item.id === 'fonts' ? { ...item, status: 'fail', note: '字体没有装上' } : item))
  const done = await drive({ report: sample({ auto }) })
  assert.equal(done.code, 1)
  assert.equal(done.saved.auto[3].note, '字体没有装上')
  assert.match(done.said, /✗ 字体、离屏画布测字/)
})

test('驱动开发者工具：等不到结果、结果不对、打不开时不写文件', async () => {
  const late = await drive({ report: sample({ commit: 'other' }), timeout: 30 })
  assert.match(String(late.code), /没有等到结果/)
  const wrong = await drive({ report: sample({ manual: [] }) })
  assert.match(String(wrong.code), /结果不对，没有写文件/)
  const closed = await drive({ launch: () => Promise.reject(new Error('Failed to launch')) })
  assert.match(String(closed.code), /Failed to launch[^]*服务端口/)
  assert.deepEqual([late.files, wrong.files, closed.files], [[], [], []])
  assert.deepEqual([late.closed, wrong.closed], [1, 1])
})

test('没有开发者工具、没有装驱动时说明怎么装，以非 0 退出', async () => {
  const none = await drive({ devtools: () => null, automator: async () => null })
  assert.equal(none.code, 1)
  assert.match(none.said, /没有找到微信开发者工具[^]*npm install --no-save miniprogram-automator[^]*没有写结果文件/)
  assert.match((await drive({ devtools: () => '/nowhere/cli' })).said, /\/nowhere\/cli 不存在/)
  assert.deepEqual([none.packed, none.files], [[], []])
})

test('只打包：键盘的方式和 AppID 传给打包，不启动开发者工具', async () => {
  const done = await drive({ devtools: () => null }, ['--package', '--keyboard', 'resize', '--appid', 'wx1', '--out', '/x'])
  assert.deepEqual([done.code, done.packed, done.launched], [0, [{ out: '/x', appid: 'wx1', keyboard: 'resize' }], []])
  assert.match(String((await drive({}, ['--keyboard', 'other'])).code), /只能是 adjust 或 resize/)
})

test('README 的“已验证的环境”', async () => {
  assert.equal(render(new Map()), '还没有。')
  const failed = sample({ manual: sample().manual.map((item) => (item.id === 'dock' ? { ...item, status: 'fail' } : item)) })
  const text = render(new Map([['android', failed], ['devtools', sample()]]))
  const lines = text.split('\n')
  assert.match(lines[2], /^\| 微信开发者工具 \| Apple iPhone 15 iOS 18.1 \| 8.0.50 \| 3.8.0 \| AppleWebKit\/605.1.15 \| 7 项通过 \| 11 项符合，2 项不适用 \| \d{4}-\d\d-\d\d \| `abc123456` \|$/)
  assert.match(lines[3], /^\| 安卓 .*10 项符合，1 项不符合/)
  assert.match(text, /\| 微信开发者工具 \| 812 ms \| 没有 \| 90 ms \| 32 ms \| 没有 \|/)
  assert.match(text, /没有通过的：\n\n- 安卓：DockArea 的抽屉$/)
  const readme = '前\n<!-- devices:start -->\n旧\n<!-- devices:end -->\n后\n'
  const next = replace(readme, '新')
  assert.equal(next, '前\n<!-- devices:start -->\n新\n<!-- devices:end -->\n后\n')
  assert.equal(replace(next, '新'), next)
  assert.throws(() => replace('没有标记', '新'), /加上这两行/)
})

test('读结果文件：没有目录时是空的，不对的报出文件名', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nsh-weapp-device-'))
  try {
    assert.equal(read(path.join(dir, 'none')).size, 0)
    await writeFile(path.join(dir, 'ios.json'), JSON.stringify(sample()))
    assert.deepEqual([...read(dir).keys()], ['ios'])
    await writeFile(path.join(dir, 'mac.json'), '{}')
    assert.throws(() => read(dir), /mac\.json 不对/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
