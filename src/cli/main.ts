// `nsh <命令> --target weapp-ts` 调用的程序。

import { watch } from 'node:fs'
import path from 'node:path'
import { readApp, type App } from './config.ts'
import { openProject } from './devtools.ts'
import { runNsh, writeProject } from './project.ts'

export const VERSION = '0.12.0-beta.1'

const USAGE = `nsh-platform-weapp-ts：把 Native Shell 的 TSX 应用打成微信小程序，不使用 WebAssembly

用法（经由 nsh，它在 PATH 里找到这个程序）：
  nsh package [应用] --target weapp-ts [--out 目录] [--appid ID]
  nsh run     [应用] --target weapp-ts [--appid ID]
  nsh dev     [应用] --target weapp-ts [--appid ID]
  nsh test    [应用] --target weapp-ts

命令：
  package   生成小程序工程（默认在 .nsh/out/weapp-ts）
  run       生成到 .nsh/weapp-ts，用微信开发者工具打开
  dev       同 run，源码变化时重新生成
  test      用 nsh 的无界面引擎运行应用的测试

选项：
  -o, --out 目录    package 写到哪里
      --appid ID    小程序的 AppID（默认取 weapp.json，再没有时用游客号）
      --offline     不联网
  -h, --help        帮助
  -V, --version     版本

应用根目录的 weapp.json 配置见 README。`

interface Options { command: string; app: string | null; out: string | null; appid: string | null; flags: string[]; rest: string[] }

export function parse(argv: string[]): Options {
  const options: Options = { command: '', app: null, out: null, appid: null, flags: [], rest: [] }
  const args = [...argv]
  while (args.length) {
    const arg = args.shift()
    const [name, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg]
    const value = () => {
      const v = inline === undefined ? args.shift() : inline
      if (v === undefined) throw new Error(`${name} 需要一个值`)
      return v
    }
    if (name === '-h' || name === '--help') options.command = 'help'
    else if (name === '-V' || name === '--version') options.command = 'version'
    else if (options.command === 'test') {
      // 参数按原来的顺序交给 `nsh test`：哪个是应用、哪个是选项的值由它分。
      options.rest.push(arg)
    } else if (name === '-o' || name === '--out') options.out = value()
    else if (name === '--appid') options.appid = value()
    else if (name === '--offline') options.flags.push('--offline')
    else if (name === '-v' || name === '--verbose' || name === '--release') continue
    else if (arg.startsWith('-')) throw new Error(`weapp-ts 平台没有选项 ${arg}\n\n${USAGE}`)
    else if (!options.command) options.command = arg
    else if (options.app === null) options.app = arg
    else throw new Error(`多余的参数 ${arg}\n\n${USAGE}`)
  }
  return options
}

/** 不算源码变化的路径：点开头的、依赖，以及放在应用目录里的输出（否则会一直重新生成）。 */
export function ignored(file: string, out: string) {
  if (/(^|[\\/])(\.|node_modules([\\/]|$))/.test(file)) return true
  return !!out && !out.startsWith('..') && !path.isAbsolute(out) && (file === out || file.startsWith(out + path.sep))
}

/** 源码变化时重新生成。同一时间只跑一次，期间的变化合成下一次。 */
function watchApp(app: App, out: string, build: () => Promise<any>) {
  let timer: any = null
  let running = false
  let again = false
  const run = async () => {
    if (running) {
      again = true
      return
    }
    running = true
    const started = Date.now()
    try {
      await build()
      console.log(`✓ 已重新生成（${Date.now() - started} ms）`)
    } catch (error) {
      console.error(`错误：${(error as Error).message}`)
    }
    running = false
    if (again) {
      again = false
      void run()
    }
  }
  return watch(app.root, { recursive: true }, (_, file) => {
    if (!file || ignored(String(file), path.relative(app.root, out))) return
    clearTimeout(timer)
    timer = setTimeout(run, 150)
  })
}

export async function main(argv: string[]): Promise<number> {
  const options = parse(argv)
  const log = (line: string) => console.log(`  ${line}`)
  switch (options.command) {
    case '':
    case 'help':
      console.log(USAGE)
      return 0
    case 'version':
      console.log(`nsh-platform-weapp-ts ${VERSION}`)
      return 0
    case 'test':
      console.log('测试由 nsh 的无界面引擎运行，不经过小程序平台的运行时')
      await runNsh(['test', ...options.rest])
      return 0
    case 'package': {
      const app = readApp(options.app || '.')
      const out = path.resolve(options.out || path.join(app.root, '.nsh/out/weapp-ts'))
      await writeProject(app, { out, appid: options.appid, flags: options.flags, log })
      console.log(`✓ 小程序工程：${out}\n  用微信开发者工具打开它预览和上传`)
      return 0
    }
    case 'run':
    case 'dev': {
      const app = readApp(options.app || '.')
      const out = path.resolve(options.out || path.join(app.root, '.nsh/weapp-ts'))
      const build = () => writeProject(readApp(options.app || '.'), { out, appid: options.appid, development: true, flags: options.flags, log })
      await build()
      console.log(`✓ 小程序工程：${out}`)
      if (!(await openProject(out))) console.log('没有找到微信开发者工具：手动打开上面的目录，或用 WECHAT_DEVTOOLS_CLI 指出它的 cli')
      if (options.command === 'run') return 0
      watchApp(app, out, build)
      console.log('正在监听源码变化，Ctrl+C 结束')
      return new Promise(() => {})
    }
    default:
      throw new Error(`weapp-ts 平台没有命令 ${options.command}\n\n${USAGE}`)
  }
}
