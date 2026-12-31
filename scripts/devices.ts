// 从 test/device/results/*.json 生成 README 的“已验证的环境”，写在这两行注释之间：
//
//   <!-- devices:start -->
//   <!-- devices:end -->
//
//   node scripts/devices.ts            改写 README.md
//   node scripts/devices.ts --check    只检查，不一致时以 1 退出
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { problems, type Item, type Report } from '../test/device/report.ts'

const [START, END] = ['<!-- devices:start -->', '<!-- devices:end -->']
/** 结果文件的名字 → 环境，按这个顺序列出。 */
const NAMES: Record<string, string> = { devtools: '微信开发者工具', ios: 'iPhone', android: '安卓', windows: 'PC 端（Windows）', mac: 'PC 端（macOS）' }

const cell = (text: unknown) => String(text ?? '没有').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
const row = (...cells: unknown[]) => `| ${cells.map(cell).join(' | ')} |`
const table = (head: string[], rows: unknown[][]) => [row(...head), row(...head.map(() => '---')), ...rows.map((r) => row(...r))].join('\n')
const count = (items: Item[], status: string) => items.filter((item) => item.status === status).length
const summary = (items: Item[], words: [string, string][]) => words.map(([status, word]) => [count(items, status), word]).filter(([n]) => n).map(([n, word]) => `${n} 项${word}`).join('，')
const ms = (value: unknown) => (typeof value === 'number' ? `${Math.round(value)} ms` : null)

/** @param reports 环境的名字（文件名去掉 `.json`）→ 结果 */
export function render(reports: Map<string, Report>): string {
  if (!reports.size) return '还没有。'
  const order = Object.keys(NAMES)
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
  const all = [...reports].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b)).map(([name, report]) => ({ name: NAMES[name] ?? name, report, value: (id: string) => report.auto.find((item) => item.id === id)?.value }))
  const failed = all.flatMap(({ name, report }) => [...report.auto, ...report.manual].filter((item) => item.status === 'fail').map((item) => `- ${name}：${item.title}${item.note ? `（${item.note.replace(/\s+/g, ' ')}）` : ''}`))
  return [
    table(
      ['环境', '机型、系统', '微信', '基础库', 'WebView', '自动检查', '手工检查', '日期', '提交'],
      all.map(({ name, report: { environment: e, auto, manual, date, commit } }) => [
        name, [e.brand, e.model, e.system].filter(Boolean).join(' ') || null, e.wechat, e.sdk, e.webview,
        summary(auto, [['pass', '通过'], ['fail', '失败'], ['none', '没有数据']]), summary(manual, [['pass', '符合'], ['fail', '不符合'], ['todo', '没有做'], ['skip', '不适用']]), date.slice(0, 10), `\`${commit}\``,
      ]),
    ),
    '实测的时间（“没有”是这个环境不提供）：',
    table(
      ['环境', '启动 `appLaunch`', '`evaluateScript`', '`firstRender`', '列表滚动时单次更新的 P95', '打字到显示的 P95'],
      all.map(({ name, value }) => [name, ms(value('startup')?.appLaunch), ms(value('startup')?.evaluateScript), ms(value('startup')?.firstRender), ms(value('scroll')?.p95), ms(value('typing')?.p95)]),
    ),
    ...(failed.length ? ['没有通过的：', failed.join('\n')] : []),
  ].join('\n\n')
}

export function replace(readme: string, section: string): string {
  const [from, to] = [readme.indexOf(START), readme.indexOf(END)]
  if (from < 0 || to < from) throw new Error(`README.md 里没有 ${START} 和 ${END}：在“已验证的环境”标题下面加上这两行`)
  return `${readme.slice(0, from + START.length)}\n${section}\n${readme.slice(to)}`
}

export function read(dir: string): Map<string, Report> {
  const files = (existsSync(dir) ? readdirSync(dir) : []).filter((name) => name.endsWith('.json')).sort()
  return new Map(files.map((name) => {
    const report = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    const wrong = problems(report)
    if (wrong.length) throw new Error(`${name} 不对：\n${wrong.join('\n')}`)
    return [basename(name, '.json'), report]
  }))
}

if (process.argv[1] === import.meta.filename) {
  const root = join(import.meta.dirname, '..')
  const file = join(root, 'README.md')
  try {
    const old = readFileSync(file, 'utf8')
    const reports = read(join(root, 'test/device/results'))
    const next = replace(old, render(reports))
    if (old === next) console.log(`README.md 是最新的（${reports.size} 个环境）`)
    else if (process.argv.includes('--check')) throw new Error('README.md 的“已验证的环境”和结果文件不一致：运行 node scripts/devices.ts')
    else {
      writeFileSync(file, next)
      console.log(`已改写 README.md（${reports.size} 个环境）`)
    }
  } catch (error) {
    console.error(`错误：${(error as Error).message}`)
    process.exitCode = 1
  }
}
