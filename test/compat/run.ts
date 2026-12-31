// 官方兼容用例：打包官方的用例应用，在无界面的 Chrome 里照脚本逐步对照。
//
//   npm run test:compat                          全部
//   npm run test:compat -- base paint            只跑这几组
//   npm run test:compat -- base/base-tabs        只跑一个用例
//   npm run test:compat -- --shard 1/4 base      分片
//   npm run test:compat -- --report 目录         写 `compat[-1-4].json` 和 `compat[-1-4].md`
//   npm run test:compat -- --jobs 2              同时开几个 Chrome，默认 4
//   npm run test:compat -- --list | --once       只列出用例；失败的不重跑
//
// 用例按 `source.json` 里的提交取到缓存目录；设了 `NSH_SOURCE` 就从本机的仓库取同一个提交。
// 和预期不同、预期过期都以 1 退出。

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { readApp } from '../../src/cli/config.ts'
import { writeProject } from '../../src/cli/project.ts'
import { chrome, open, type Opened } from '../harness/run.ts'
import { approxFont } from './font.ts'
import { Bench, parseScript, type Case, type Check, type Outcome } from './steps.ts'
import { runTest, testsIn } from './tests.ts'

const HERE = import.meta.dirname
/**
 * 和小程序有关的组。脚本里没有写平台，按手机运行，窗口 390 × 844。
 * 不跑的：`android`、`macos`、`windows` 查各系统自己的属性和能力；`desktop`、`terminal` 查窗口、托盘和终端界面；
 * `browser` 按桌面浏览器运行（`platform web desktop`，文字放大 2 倍），查 `web={{…}}` 和鼠标。
 */
export const GROUPS = ['base', 'core', 'events', 'layout', 'modules', 'paint', 'props', 'web']
/**
 * 除了脚本，官方还有用 `nsh/test` 写的用例。`events`、`web` 里的查的是 `nsh test` 自己的拖动、多指、时钟和断言，不跑。
 */
const TESTED = ['base']
const REASONS = ['input-keys', 'paste-ime', 'a11y-action', 'mouse', 'platform', 'wechat', 'gpu', 'environment', 'text-metrics']
const VIEWPORT = { width: 390, height: 844 }
/** 等一步对得上的时间：预期不同的只看一眼，够发现它变得一致。 */
const [PATIENCE, GLANCE] = [2000, 400]
const FONT = 'NshApprox'

interface Expected { case: string; step: string; reason: string; note?: string }
interface Result { case: string; step: string; status: 'same' | 'expected' | 'new' | 'stale'; reason?: string; found?: string; direct?: string }

// 参数 ------------------------------------------------------------------------

const options: { shard: [number, number]; report: string | null; jobs: number; list: boolean; once: boolean; only: string[] } = { shard: [1, 1], report: null, jobs: 4, list: false, once: false, only: [] }
const args = process.argv.slice(2)
while (args.length) {
  const arg = args.shift()
  if (arg === '--shard') options.shard = args.shift().split('/').map(Number) as [number, number]
  else if (arg === '--report') options.report = path.resolve(args.shift())
  else if (arg === '--jobs') options.jobs = Number(args.shift())
  else if (arg === '--list') options.list = true
  else if (arg === '--once') options.once = true
  else if (arg.startsWith('--')) throw new Error(`不认识的参数 ${arg}`)
  else options.only.push(arg.replace(/\/$/, ''))
}
for (const name of options.only) if (!GROUPS.includes(name.split('/')[0])) throw new Error(`没有 ${name}：能跑的组是 ${GROUPS.join('、')}`)
if (!(options.shard[0] >= 1 && options.shard[0] <= options.shard[1])) throw new Error('--shard 写成 1/4')

// 用例 ------------------------------------------------------------------------

const { repository, commit } = JSON.parse(readFileSync(path.join(HERE, 'source.json'), 'utf8'))
const git = (dir: string, ...rest: string[]) => execFileSync('git', ['-C', dir, ...rest], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] })
const has = (dir: string) => {
  try {
    execFileSync('git', ['-C', dir, 'cat-file', '-e', `${commit}^{commit}`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
/** 用例复制一份再打包：`nsh build` 会在应用目录里写类型声明。 */
function fetchCases(to: string) {
  let dir = process.env.NSH_SOURCE
  if (!dir) {
    dir = path.join(process.env.XDG_CACHE_HOME || path.join(homedir(), '.cache'), 'nsh-platform-weapp-ts', 'nsh')
    if (!existsSync(dir)) execFileSync('git', ['clone', '--quiet', '--bare', '--filter=blob:none', repository, dir], { stdio: 'inherit' })
    else if (!has(dir)) git(dir, 'fetch', '--quiet', 'origin', '+refs/heads/*:refs/heads/*')
  }
  if (!has(dir)) throw new Error(`${dir} 里没有提交 ${commit}`)
  execFileSync('tar', ['-x', '-C', to], { input: git(dir, 'archive', commit, 'tests/compat/cases'), maxBuffer: 1 << 28 })
  return path.join(to, 'tests/compat/cases')
}

/**
 * 官方按 iPhone 运行，iPhone 接上键盘也报告按键；微信只有电脑上才报告，键盘焦点也只在那时才有。
 * 有硬件按键、或者动了视图焦点的用例按 macOS 运行（`mod` 和 iPhone 一样是 Command），其余按 iPhone。
 */
const platformOf = (one: Case) => (one.test ? /platform: "(windows|macos)"/.exec(readFileSync(one.test, 'utf8'))?.[1].replace('macos', 'mac') || 'ios' : one.steps.some(({ line }) => /^key (?!\w+:)|^(event|listens) .* on(Focus|Blur)$|^state .* focused$/.test(line)) ? 'mac' : 'ios')

/** 按步数排开，每一片差不多一样长。 */
function shardOf(cases: Case[], [index, count]: [number, number]): Case[] {
  const loads = Array(count).fill(0)
  const mine: Case[] = []
  for (const one of [...cases].sort((a, b) => b.steps.length - a.steps.length)) {
    const at = loads.indexOf(Math.min(...loads))
    loads[at] += one.steps.length + 5
    if (at === index - 1) mine.push(one)
  }
  return mine
}

// 运行 ------------------------------------------------------------------------

const title = (one: Case) => `${one.group}/${one.name}`
const appOf = (one: Case) => one.app || one.group
const expected: Expected[] = JSON.parse(readFileSync(path.join(HERE, 'expected.json'), 'utf8'))
const keyOf = (name: string, step: string) => `${name}\n${step}`
const wanted = new Map(expected.map((e) => [keyOf(e.case, e.step), e]))
if (wanted.size !== expected.length) throw new Error('expected.json 里有重复的步骤')
for (const e of expected) if (!REASONS.includes(e.reason)) throw new Error(`expected.json 的 ${e.case} 有不认识的 reason：${e.reason}`)

async function checksOf(one: Case): Promise<Record<string, Check>> {
  const file = path.join(HERE, 'checks', `${one.name}.ts`)
  return existsSync(file) ? (await import(pathToFileURL(file).href)).default : {}
}

const font = approxFont(FONT).toString('base64')
/** 换上官方估算用的字体，行高按字号的 1.2 倍不取整，关掉浏览器自己的折行规则：官方按宽度直接折，不看词。 */
const PREPARE = `(() => {
  const style = document.createElement('style')
  style.textContent = '*{font-family:${FONT}!important;font-synthesis:none!important;line-break:anywhere}body{line-height:1.2}'
  new MutationObserver((_, seen) => document.documentElement && (seen.disconnect(), document.documentElement.append(style))).observe(document, { childList: true })
  const face = new FontFace('${FONT}', 'url(data:font/ttf;base64,${font})')
  document.fonts.add(face)
  window.fontReady = face.load().then(() => true)
})()`

/** 每个用例一个新页面：同一个 Chrome 里重新打开。 */
async function fresh(page: Opened, one: Case, size?: { width?: number; height?: number }) {
  await page.send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, ...size, deviceScaleFactor: 2, mobile: true })
  await page.evaluate('void (window.old = true)')
  await page.send('Page.navigate', { url: page.origin })
  await page.until('!window.old && window.compat && window.fontReady && compat.root()?.mounted && compat.root().children.length', `${title(one)} 打开`, 20000)
  await page.evaluate('window.fontReady')
}

async function runCase(page: Opened, one: Case): Promise<Result[]> {
  const judge = (step: string, { found, direct }: Outcome): Result => {
    const known = wanted.get(keyOf(title(one), step))
    const base = { case: title(one), step, ...(direct && { direct }) }
    if (found === null) return { ...base, status: known ? 'stale' : 'same', ...(known && { reason: known.reason }) }
    return known ? { ...base, status: 'expected', reason: known.reason, found } : { ...base, status: 'new', found }
  }
  if (one.test) return (await runTest(one, (size) => fresh(page, one, size).then(() => new Bench(page, PATIENCE)))).map(({ step, found }) => judge(step, { found }))
  await fresh(page, one)
  const bench = new Bench(page, PATIENCE)
  const checks = await checksOf(one)
  for (const step of Object.keys(checks)) if (!one.steps.some((s) => s.id === step)) throw new Error(`checks/${one.name}.ts 的步骤不在脚本里：${step}`)
  const out: Result[] = []
  for (const { id, line } of one.steps) {
    const known = wanted.get(keyOf(title(one), id))
    bench.patience = known ? GLANCE : PATIENCE
    let outcome: Outcome
    try {
      outcome = checks[id] ? { found: await checks[id](bench, line) } : await bench.run(line)
    } catch (error) {
      outcome = { found: `运行出错：${(error as Error).message.split('\n')[0]}` }
    }
    out.push(judge(id, outcome))
  }
  return out
}
const failed = (results: Result[]) => results.some((r) => r.status === 'new' || r.status === 'stale')

async function main() {
  if (!chrome) throw new Error('没有找到 Chrome：用环境变量 CHROME 指出它的位置')
  const work = mkdtempSync(path.join(tmpdir(), 'nsh-weapp-compat-'))
  const began = Date.now()
  try {
    const source = fetchCases(work)
    const all = GROUPS.flatMap((group) => [
      ...parseScript(group, readFileSync(path.join(source, group, 'script.txt'), 'utf8')).cases,
      ...(TESTED.includes(group) ? testsIn(source, group) : []),
    ])
    for (const name of options.only) if (name.includes('/') && !all.some((one) => title(one) === name)) throw new Error(`没有用例 ${name}`)
    for (const e of expected) if (!all.some((one) => title(one) === e.case && (one.test || one.steps.some((s) => s.id === e.step)))) throw new Error(`expected.json 里的步骤不在脚本里：${e.case} ${e.step}`)
    const picked = all.filter((one) => !options.only.length || options.only.some((name) => name === one.group || name === title(one)))
    const cases = shardOf(picked, options.shard)
    if (options.list) {
      for (const one of cases) console.log(`${title(one)}  ${one.steps.length} 步`)
      return
    }

    const projects = new Map<string, string>()
    await Promise.all([...new Set(cases.map(appOf))].map(async (name) => {
      const app = readApp(path.join(source, name))
      const out = path.join(work, 'projects', name.replace('/', '-'))
      await writeProject({ ...app, weapp: { ...app.weapp, keyboard: 'resize', host: path.join(HERE, 'probe.ts') } }, { out, development: false })
      projects.set(name, out)
    }))

    // 中途被打断时，也要把开着的 Chrome 关掉。
    const opened = new Set<Opened>()
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void Promise.all([...opened].map((page) => page.close())).finally(() => process.exit(130)))
    const results: Result[] = []
    const flaky: { case: string; steps: Result[] }[] = []
    // 同一个应用、同一个平台的排在一起，少开几次 Chrome。
    const kindOf = (one: Case) => `${appOf(one)} ${platformOf(one)}`
    const queue = [...cases].sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || kindOf(a).localeCompare(kindOf(b)))
    const worker = async () => {
      let page: Opened | null = null
      let kind = ''
      const close = async () => {
        opened.delete(page)
        await page?.close()
      }
      const renew = async (one: Case) => {
        await close()
        page = await open(appOf(one), { project: projects.get(appOf(one)), ...VIEWPORT, language: 'en', platform: platformOf(one) })
        opened.add(page)
        // 官方跑用例时是协调世界时。
        await page.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
        // 几个 Chrome 同时开着，没有焦点的页面收不到输入框的 `focus`。
        await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
        // 用例里的图片和视频不真的去取，一直等着：加载到哪一步由脚本的 `event` 说。
        await page.send('Fetch.enable', { patterns: ['Image', 'Media'].map((resourceType) => ({ urlPattern: 'https://*', resourceType })) })
        await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PREPARE })
        kind = kindOf(one)
      }
      try {
        for (let one = queue.shift(); one; one = queue.shift()) {
          if (kindOf(one) !== kind) await renew(one)
          const attempt = async () => {
            try {
              return await runCase(page, one)
            } catch (error) {
              // 页面卡死时换一个新的 Chrome。
              await renew(one)
              return (one.test ? [{ id: '打开' }] : one.steps).map((s): Result => ({ case: title(one), step: s.id, status: 'new', found: `用例没有跑完：${(error as Error).message.split('\n')[0]}` }))
            }
          }
          let own = await attempt()
          if (failed(own) && !options.once) {
            const again = await attempt()
            if (!failed(again)) flaky.push({ case: title(one), steps: own.filter((r) => r.status === 'new' || r.status === 'stale') })
            own = again
          }
          results.push(...own)
          process.stderr.write(failed(own) ? 'x' : '.')
        }
      } finally {
        await close()
      }
    }
    await Promise.all(Array.from({ length: Math.min(options.jobs, queue.length) }, worker))
    process.stderr.write('\n')

    const report = { commit, shard: options.shard.join('/'), cases: cases.length, seconds: Math.round((Date.now() - began) / 1000), ...summarize(results), flaky, results }
    console.log(textOf(report))
    if (options.report) {
      await mkdir(options.report, { recursive: true })
      const name = `compat${options.shard[1] > 1 ? `-${options.shard.join('-')}` : ''}`
      await writeFile(path.join(options.report, `${name}.json`), JSON.stringify(report, null, 1) + '\n')
      await writeFile(path.join(options.report, `${name}.md`), textOf(report) + '\n')
    }
    if (failed(results)) process.exitCode = 1
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

const tally = (words: string[]) => words.reduce((sum: Record<string, number>, word) => ({ ...sum, [word]: (sum[word] || 0) + 1 }), {})
function summarize(results: Result[]) {
  const count = (status: Result['status']) => results.filter((r) => r.status === status).length
  const reasons = Object.fromEntries(REASONS.map((reason) => [reason, results.filter((r) => r.status === 'expected' && r.reason === reason).length]).filter(([, n]) => n))
  return { steps: results.length, same: count('same'), expected: count('expected'), reasons, new: count('new'), stale: count('stale'), direct: tally(results.flatMap((r) => (r.direct ? [r.direct.replace(/（.*/, '')] : []))) }
}

function textOf(r: any): string {
  const rows = (status: string) => r.results.filter((x: Result) => x.status === status).map((x: Result) => `- ${x.case}：\`${x.step}\`${x.found ? ` —— ${x.found}` : ''}`)
  const part = (name: string, lines: string[]) => (lines.length ? ['', `## ${name}（${lines.length}）`, '', ...lines] : [])
  return [
    `# 官方兼容用例 ${r.commit.slice(0, 9)}`, '',
    `第 ${r.shard} 片，${r.cases} 个用例，${r.steps} 步，${r.seconds} 秒：`,
    `- 一致 ${r.same}`,
    `- 手指碰不到、直接发给节点的点按：${Object.entries(r.direct).map(([why, n]) => `${why} ${n}`).join('，') || '没有'}`,
    `- 预期不同 ${r.expected}${Object.keys(r.reasons).length ? `：${Object.entries(r.reasons).map(([k, n]) => `${k} ${n}`).join('，')}` : ''}`,
    `- 新的不同 ${r.new}`, `- 预期已过期 ${r.stale}`,
    ...part('新的不同', rows('new')), ...part('预期已过期', rows('stale')),
    ...part('第二次才通过', r.flaky.flatMap((f: any) => f.steps.map((x: Result) => `- ${f.case}：\`${x.step}\` —— ${x.found || '变得一致'}`))),
  ].join('\n')
}

await main()
