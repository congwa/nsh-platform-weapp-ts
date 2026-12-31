// 设备测试：打包 test/apps/device，用微信开发者工具运行自动检查，结果存到 results/devtools.json。
//
//   npm run test:device                      运行自动检查
//   npm run test:device -- --package         只打包，在开发者工具里打开后给手机和 PC 端扫码
//     --keyboard resize                      键盘高度交给应用（手工检查里有一项要这样打包）
//     --appid wx…                            小程序的 AppID；以后再打包时沿用
//
// 驱动开发者工具用微信的 `miniprogram-automator`。它不在依赖里，用到时自己装，见下面的 INSTALL。
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { readApp } from '../../src/cli/config.ts'
import { findDevtools } from '../../src/cli/devtools.ts'
import { writeProject } from '../../src/cli/project.ts'
import { problems, type Report } from './report.ts'

const ROOT = join(import.meta.dirname, '../..')
const APP = join(ROOT, 'test/apps/device')
const OUT = join(import.meta.dirname, 'dist')
const RESULTS = join(import.meta.dirname, 'results')
const AUTOMATOR = 'miniprogram-automator'
const INSTALL = `没有装 ${AUTOMATOR}（微信的开发者工具驱动，不在依赖里）。装上再运行：
  npm install --no-save ${AUTOMATOR}`
const DEVTOOLS = `没有找到微信开发者工具。从 https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html 安装并登录，
在“设置 → 安全”里打开服务端口；命令行工具不在默认位置时，用 WECHAT_DEVTOOLS_CLI 指出它。`

/** 用到的那部分 `miniprogram-automator`。 */
export interface MiniProgram {
  evaluate(run: () => unknown): Promise<any>
  on(event: string, listener: (detail: any) => void): unknown
  close(): Promise<void>
}
export interface Automator { launch(options: { cliPath: string; projectPath: string; timeout: number; trustProject: boolean }): Promise<MiniProgram> }

const git = (...args: string[]) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim()
/** 提交号。有没提交的改动时带上 `-dirty`，结果文件自己不算。 */
function commit() {
  const changed = git('status', '--porcelain', '--', '.', ':!test/device/results')
  return git('rev-parse', '--short=9', 'HEAD') + (changed ? '-dirty' : '')
}

export interface Pack { out: string; appid: string | null; keyboard: 'adjust' | 'resize' }
async function pack({ out, appid, keyboard }: Pack) {
  const app = readApp(APP)
  const build = commit()
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  await writeProject({ ...app, version, build, weapp: { ...app.weapp, keyboard } }, { out, appid, log: (line) => console.log(`  ${line}`) })
  return build
}

/** 等应用把结果写进存储。`since` 以前的、别的提交的是上次留下的。 */
export async function collect(program: MiniProgram, { commit, since, timeout = 300_000, every = 1000 }: { commit: string; since: number; timeout?: number; every?: number }): Promise<Report> {
  const thrown: string[] = []
  program.on('exception', (detail) => thrown.push(String(detail?.message ?? detail)))
  const end = Date.now() + timeout
  for (;;) {
    const text = await program.evaluate(() => wx.getStorageSync('nsh:device-report'))
    const report = typeof text === 'string' && text ? JSON.parse(text) : null
    if (report?.finished && report.commit === commit && Date.parse(report.date) >= since) return report
    if (Date.now() > end) throw new Error(`${timeout / 1000} 秒没有等到结果${thrown.length ? `，小程序里的报错：\n${thrown.join('\n')}` : ''}`)
    await new Promise((done) => setTimeout(done, every))
  }
}

/** 外面的东西，测试时换成假的。 */
export interface Tools {
  devtools(): string | null
  automator(): Promise<Automator | null>
  pack(options: Pack): Promise<string>
  results: string
  timeout?: number
  every?: number
}
const real: Tools = {
  devtools: findDevtools,
  automator: () => import(AUTOMATOR).then((m) => m.default, (error) => (error?.code === 'ERR_MODULE_NOT_FOUND' ? null : Promise.reject(error))),
  pack,
  results: RESULTS,
}

/** 返回退出码。 */
export async function main(argv: string[], tools: Tools = real): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { package: { type: 'boolean' }, keyboard: { type: 'string', default: 'adjust' }, appid: { type: 'string' }, out: { type: 'string', default: OUT } } })
  const keyboard = values.keyboard as Pack['keyboard']
  if (keyboard !== 'adjust' && keyboard !== 'resize') throw new Error('--keyboard 只能是 adjust 或 resize')
  const options: Pack = { out: values.out, appid: values.appid ?? null, keyboard }
  if (values.package) {
    const build = await tools.pack(options)
    console.log(`✓ ${options.out}（${build}，keyboard ${keyboard}）
  用微信开发者工具打开它，点“预览”，在手机或 PC 端微信里扫码。
  做完检查后点“复制结果”，存成 ${relative(process.cwd(), tools.results) || '.'}/<环境>.json（ios、android、windows、mac），再运行 node scripts/devices.ts`)
    return 0
  }
  const cli = tools.devtools()
  const automator = await tools.automator()
  const missing = [!cli ? DEVTOOLS : !existsSync(cli) ? `WECHAT_DEVTOOLS_CLI 指的 ${cli} 不存在。` : '', automator ? '' : INSTALL].filter(Boolean)
  if (missing.length) {
    console.error(`${missing.join('\n\n')}\n\n没有运行设备测试，没有写结果文件。只要打包的话，加 --package。`)
    return 1
  }
  const build = await tools.pack(options)
  const since = Date.now()
  const program = await automator.launch({ cliPath: cli, projectPath: options.out, timeout: 60_000, trustProject: true }).catch((error) => {
    throw new Error(`${error.message}\n开发者工具没有打开工程：看看有没有登录，“设置 → 安全”里的服务端口有没有打开`)
  })
  let report: Report
  try {
    report = await collect(program, { commit: build, since, timeout: tools.timeout, every: tools.every })
  } finally {
    await program.close()
  }
  const wrong = problems(report)
  if (wrong.length) throw new Error(`结果不对，没有写文件：\n${wrong.join('\n')}`)
  for (const item of report.auto) console.log(`${{ pass: '✓', fail: '✗' }[item.status] ?? '－'} ${item.title} ${JSON.stringify(item.value)}${item.note ? ` ${item.note}` : ''}`)
  const file = join(tools.results, 'devtools.json')
  await mkdir(tools.results, { recursive: true })
  await writeFile(file, JSON.stringify(report, null, 2) + '\n')
  console.log(`→ ${file}`)
  return report.auto.some((item) => item.status === 'fail') ? 1 : 0
}

if (process.argv[1] === import.meta.filename) {
  main(process.argv.slice(2)).then(
    (code) => void (process.exitCode = code),
    (error) => {
      console.error(`错误：${error.message}`)
      process.exitCode = 1
    },
  )
}
