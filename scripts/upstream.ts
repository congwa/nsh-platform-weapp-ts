// 换对照的官方版本时用：列出两个版本之间改过的官方用例，和还没有写结论的提交。
//
//   node scripts/upstream.ts            核对 test/compat/source.json 里的版本
//   node scripts/upstream.ts <提交>     和另一个版本比
//
// 结论写在 docs/upstream.md，每行开头是 `| [PR 号]`；没有 PR 号的提交写前 7 位。
// 有提交缺结论时以 1 退出。官方源码放在缓存目录，也可以用 NSH_SOURCE 指定本机的一份。
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const { repository, from, commit } = JSON.parse(readFileSync(join(root, 'test/compat/source.json'), 'utf8'))
const target = process.argv[2] || commit

/** 只改这些地方的提交和小程序无关：别的平台、命令行工具、网站、示例、CI。 */
const ELSEWHERE = /^(crates\/nsh-platform-(?!web)|crates\/nsh-(gpui|cli|tui|updater|gpu)|website|\.github|xtask|docs|examples|tests\/(?!compat)|Cargo|README|CHANGELOG|\.|scripts|skills|AGENTS|CLAUDE)/

const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] })
const has = (dir: string, id: string) => {
  try {
    execFileSync('git', ['-C', dir, 'cat-file', '-e', `${id}^{commit}`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function source(): string {
  const own = process.env.NSH_SOURCE
  const dir = own || join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'nsh-platform-weapp-ts', 'nsh')
  if (!own) {
    if (!existsSync(dir)) execFileSync('git', ['clone', '--quiet', '--bare', '--filter=blob:none', repository, dir], { stdio: 'inherit' })
    else if (![from, target].every((id) => has(dir, id))) git(dir, 'fetch', '--quiet', 'origin', '+refs/heads/*:refs/heads/*')
  }
  for (const id of [from, target]) if (!has(dir, id)) throw new Error(`${dir} 里没有提交 ${id}`)
  return dir
}

const dir = source()
const range = `${from.slice(0, 9)}..${target.slice(0, 9)}`
const commits = git(dir, 'log', '--reverse', '--no-renames', '--name-only', '--format=%x00%H%x09%s', range)
  .split('\0')
  .slice(1)
  .map((entry) => {
    const [head, ...files] = entry.split('\n').filter(Boolean)
    const [hash, title] = head.split('\t')
    return { key: /\(#(\d+)\)$/.exec(title)?.[1] || hash.slice(0, 7), title: title.replace(/ \(#\d+\)$/, ''), files }
  })
const related = commits.filter((c) => c.files.some((file) => !ELSEWHERE.test(file)))
const known = new Set([...readFileSync(join(root, 'docs/upstream.md'), 'utf8').matchAll(/^\| \[(\w+)\]/gm)].map((m) => m[1]))
const missing = related.filter((c) => !known.has(c.key))
const cases = git(dir, 'diff', '--no-renames', '--name-status', from, target, '--', 'tests/compat').trim().split('\n').filter(Boolean)

console.log(`${range}：${commits.length} 个提交，其中 ${related.length} 个要写结论，缺 ${missing.length} 个`)
for (const c of missing) console.log(`  ${c.key}  ${c.title}`)
console.log(`改过的官方用例文件：${cases.length} 个`)
for (const line of cases) console.log(`  ${line.replace('\t', '  ')}`)
if (missing.length) process.exitCode = 1
