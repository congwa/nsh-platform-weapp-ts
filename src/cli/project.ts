// 生成微信开发者工具能打开的工程。

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'
import { bundleApp, toCommonJs } from './bundle.ts'
import type { App } from './config.ts'
import { PACK_LIMIT, placeChunks, TOTAL_LIMIT } from './packs.ts'
import { propertiesIn, regexpModule } from './unicode.ts'
import { nativeWxml, nodeWxml } from './wxml.ts'

const RECORD = '.nsh-weapp.json'
const TOURIST = 'touristappid'
const TOOL = 'nsh-platform-weapp-ts'

/** 这个包的根目录：从 `dist/cli.mjs` 和 `src/cli/*.ts` 都找得到。 */
const HOME = (() => {
  let dir = path.dirname(fileURLToPath(import.meta.url))
  while (!existsSync(path.join(dir, 'src/runtime'))) dir = path.dirname(dir)
  return dir
})()
const RUNTIME = path.join(HOME, 'src/runtime')
const SHELL = path.join(HOME, 'src/shell')

/** 只写了 `viewBox` 的 SVG 补上宽高：WebView 不拿它当图片的大小，会按 150×150 显示。 */
export function sizedSvg(svg: string): string {
  const [tag] = /<svg\b[^>]*>/i.exec(svg) || ['']
  const [, , , width, height] = /\sviewBox\s*=\s*["']\s*(\S+?)[\s,]+(\S+?)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/.exec(tag) || []
  if (!(Number(width) > 0 && Number(height) > 0) || /\s(width|height)\s*=/.test(tag)) return svg
  return svg.replace(tag, () => tag.replace(/^<svg/i, (name) => `${name} width="${width}" height="${height}"`))
}

/** 微信上传时会打包的素材类型；其余的压成 `.br`，运行时用 `readCompressedFile` 读。 */
const PACKED = /\.(png|jpe?g|gif|svg|json|cer|mp3|aac|m4a|mp4|wav|ogg|silk|wasm|br|cert)$/i

const json = (value: any) => JSON.stringify(value, null, 2) + '\n'
const compress = promisify(brotliCompress)
const brotli = (bytes: Buffer) => compress(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } })
const MB = 1024 * 1024
export const size = (bytes: number) => (bytes >= MB / 10 ? `${(bytes / MB).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`)

async function walk(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const name = prefix + entry.name
    if (entry.isDirectory()) out.push(...(await walk(path.join(dir, entry.name), name + '/')))
    else out.push(name)
  }
  return out
}
const plainObject = (v: any) => v && typeof v === 'object' && !Array.isArray(v)
/** 对象逐层合并，其余的以 `extra` 为准。 */
const merge = (base: any, extra: any): any => {
  const out = { ...base }
  for (const [key, value] of Object.entries(extra)) out[key] = plainObject(value) && plainObject(out[key]) ? merge(out[key], value) : value
  return out
}

export function runNsh(args: string[], options: { quiet?: boolean; cwd?: string } = {}): Promise<string> {
  const nsh = process.env.NSH || 'nsh'
  return new Promise((resolve, reject) => {
    const child = spawn(nsh, args, { stdio: options.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit', cwd: options.cwd })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', (data) => (output += data))
    child.on('error', (error: any) => reject(error.code === 'ENOENT' ? new Error(`没有找到 nsh 命令（${nsh}）：先安装 nsh，或用环境变量 NSH 指出它的位置`) : error))
    child.on('exit', (code) => (code === 0 ? resolve(output) : reject(Object.assign(new Error(`nsh ${args[0]} 失败（退出码 ${code}）\n${output}`), { code }))))
  })
}

function appJson(app: App, packs: number) {
  const { weapp, name } = app
  const window = weapp.darkMode
    ? { navigationBarBackgroundColor: '@navBackground', navigationBarTextStyle: '@navText', backgroundColor: '@background', backgroundTextStyle: '@backgroundText' }
    : { navigationBarBackgroundColor: '#ffffff', navigationBarTextStyle: 'black', backgroundColor: '#ffffff' }
  const names = Array.from({ length: packs }, (_, i) => `nsh-${i}`)
  // 应用自己的页面和分包加在后面：首页和放代码的分包不能少。
  const { pages = [], subPackages, subpackages = subPackages || [], ...rest } = weapp.app
  const own = ['pages/index/index', ...(weapp.webView ? ['pages/web/index'] : [])]
  const packages = [...names.map((n, i) => ({ root: `packs/${i}/`, name: n, pages: ['blank'] })), ...subpackages]
  return merge(
    {
      pages: [...own, ...pages.filter((p: string) => !own.includes(p))],
      window: { navigationBarTitleText: name, ...window, ...(weapp.navigation === 'custom' ? { navigationStyle: 'custom' } : {}), pageOrientation: 'auto' },
      ...(weapp.darkMode ? { darkmode: true, themeLocation: 'theme.json' } : {}),
      ...(packs ? { preloadRule: { 'pages/index/index': { network: 'wifi', packages: names } } } : {}),
      ...(packages.length ? { subPackages: packages } : {}),
      style: 'v2',
      sitemapLocation: 'sitemap.json',
    },
    rest,
  )
}
const THEME = {
  light: { navBackground: '#ffffff', navText: 'black', background: '#ffffff', backgroundText: 'dark' },
  dark: { navBackground: '#111111', navText: 'white', background: '#111111', backgroundText: 'light' },
}

type Add = (name: string, content: string | Buffer) => void

/** 应用登记的小程序组件：都放在应用的 `weapp/` 目录里，整个目录原样放进工程。 */
async function nativeFiles(app: App, add: Add) {
  const names = Object.keys(app.weapp.components)
  const usingComponents: Record<string, string> = {}
  for (const [i, name] of names.entries()) {
    const at = path.posix.normalize(app.weapp.components[name])
    if (!at.startsWith('weapp/')) throw new Error(`weapp.json 的 components.${name} 要在应用的 weapp/ 目录里`)
    for (const type of ['js', 'json', 'wxml']) if (!existsSync(path.join(app.root, `${at}.${type}`))) throw new Error(`没有组件文件 ${at}.${type}`)
    usingComponents[`c${i}`] = `/${at}`
  }
  if (names.length) for (const file of await walk(path.join(app.root, 'weapp'))) add(`weapp/${file}`, await readFile(path.join(app.root, 'weapp', file)))
  add('components/nsh-native/index.json', json({ component: true, usingComponents }))
  add('components/nsh-native/index.wxml', nativeWxml(names))
  return names
}

export interface Report { app: number; main: number; packs: number[]; total: number; appid: string }
export interface Options { out: string; appid?: string | null; development?: boolean; flags?: string[]; log?: (line: string) => void }

export async function writeProject(app: App, { out, appid = null, development = false, flags = [], log = () => {} }: Options): Promise<Report> {
  const previous = await readRecord(out)
  const work = await mkdtemp(path.join(os.tmpdir(), 'nsh-weapp-ts-'))
  try {
    const site = path.join(work, 'site')
    const [version] = await Promise.all([
      runNsh(['--version'], { quiet: true }),
      runNsh(['build', app.entry, '--release', '--split', '--out', site, ...flags], { quiet: true }),
    ])
    const { weapp } = app
    const capabilities = await readFile(path.join(site, 'capabilities.json'), 'utf8').then(JSON.parse, () => null)
    // 微信要在发请求时就定下分不分块，那时还不知道应用读不读 `response.body`：看代码里有没有。
    const scripts = (await readdir(site)).filter((name) => name.endsWith('.js'))
    const streams = (await Promise.all(scripts.map((name) => readFile(path.join(site, name), 'utf8')))).some((code) => /\.body\b|\{[^{}]*\bbody\b[^{}]*\}\s*=[^=>]/.test(code))
    const files = new Map<string, Buffer>()
    const add: Add = (name, content) => void files.set(name, Buffer.isBuffer(content) ? content : Buffer.from(content))

    // 素材 ------------------------------------------------------------------
    const assets: Record<string, { path: string; br?: boolean }> = {}
    const folder = path.join(site, 'assets')
    const names = existsSync(folder) ? await walk(folder) : []
    await Promise.all(
      names.map(async (name) => {
        const raw = await readFile(path.join(folder, name))
        const bytes = /\.svg$/i.test(name) ? Buffer.from(sizedSvg(raw.toString())) : raw
        // 文件名换成内容的摘要：微信对路径里的中文和特殊字符支持不一致。
        const plain = PACKED.test(name)
        const at = `assets/${createHash('sha256').update(name).update(bytes).digest('hex').slice(0, 16)}${path.extname(name).toLowerCase()}${plain ? '' : '.br'}`
        add(at, plain ? bytes : await brotli(bytes))
        assets[name] = plain ? { path: `/${at}` } : { path: `/${at}`, br: true }
      }),
    )

    // 外壳 ------------------------------------------------------------------
    for (const file of await walk(SHELL)) if (weapp.webView || !file.startsWith('pages/web/')) add(file, await readFile(path.join(SHELL, file)))
    add('components/nsh-node/index.wxml', nodeWxml())
    const components = await nativeFiles(app, add)
    for (const [name, bytes] of files) if (/^weapp\/.*\.js$/.test(name) && /[^\\]\\[pP]\{/.test(bytes.toString())) log(`警告：${name} 的正则里有 \\p{…}，部分安卓微信不认识，会打不开小程序`)

    // 代码 ------------------------------------------------------------------
    const config = {
      id: app.id, name: app.name, version: app.version, build: app.build, assets, components, baseUrl: weapp.baseUrl,
      navigation: weapp.navigation, keyboard: weapp.keyboard, webView: weapp.webView, followFontSize: weapp.followFontSize, darkMode: weapp.darkMode, development, capabilities, streams,
      nshVersion: /\d+\.\d+\.\d+\S*/.exec(version)?.[0] ?? '',
    }
    const chunks = await bundleApp(site, RUNTIME, { config: `export const config = ${JSON.stringify(config)}`, host: weapp.host ? path.resolve(app.root, weapp.host) : null, development })
    const sum = (test: (name: string) => boolean) => [...files].filter(([name]) => test(name)).reduce((n, [, bytes]) => n + bytes.length, 0)
    const rough = new Map(chunks.map((c) => [c.name, Buffer.byteLength(c.code)]))
    const properties = propertiesIn(chunks.map((c) => c.code).join('\n'))
    if (properties.length) add('nsh/regexp.js', await regexpModule(properties, RUNTIME))
    const packs = placeChunks(chunks, rough, weapp.package, sum(() => true) + 16 * 1024)
    const dirOf = (name: string) => (packs.has(name) ? `packs/${packs.get(name)}` : 'nsh')
    await Promise.all(
      chunks.map(async (chunk) => {
        const dir = dirOf(chunk.name)
        const where = (name: string) => {
          const to = path.posix.relative(dir, `${dirOf(name)}/${name}`)
          return { path: to.startsWith('.') ? to : `./${to}`, async: packs.has(name) && dirOf(name) !== dir }
        }
        add(`${dir}/${chunk.name}`, await toCommonJs(chunk, where, !development, properties.length ? where('regexp.js').path : null))
      }),
    )
    const count = new Set(packs.values()).size
    for (let i = 0; i < count; i++) {
      add(`packs/${i}/blank.js`, 'Page({})\n')
      add(`packs/${i}/blank.wxml`, '<view />\n')
      add(`packs/${i}/blank.json`, '{}\n')
    }

    // 工程文件 ---------------------------------------------------------------
    add('app.json', json(appJson(app, count)))
    if (weapp.darkMode) add('theme.json', json(THEME))
    add('sitemap.json', json({ rules: [{ action: 'allow', page: '*' }] }))
    const kept = await readFile(path.join(out, 'project.config.json'), 'utf8').then(JSON.parse).catch(() => ({}))
    const id = appid || weapp.appid || kept.appid || TOURIST
    // 在开发者工具里改过的留着；代码能不能运行取决于 `setting` 里这几项，每次都写。
    const defaults = { libVersion: 'latest', packOptions: { ignore: [{ type: 'file', value: RECORD }], include: [] } }
    add(
      'project.config.json',
      json(
        merge(
          merge(merge(defaults, kept), {
            description: `${app.name}（${app.id}），由 ${TOOL} 生成`,
            appid: id,
            projectname: app.name,
            compileType: 'miniprogram',
            // 代码已经是能直接运行的语法；再转一遍会把 async 函数改掉。
            setting: { es6: false, enhance: false, postcss: false, minified: false, minifyWXML: true, urlCheck: !development, ignoreUploadUnusedFiles: false },
          }),
          weapp.project,
        ),
      ),
    )

    await commit(out, files, previous)
    const report: Report = {
      app: sum((n) => n.endsWith('.js') && (n.startsWith('nsh/') || n.startsWith('packs/'))),
      main: sum((n) => !n.startsWith('packs/')),
      packs: Array.from({ length: count }, (_, i) => sum((n) => n.startsWith(`packs/${i}/`))),
      total: sum(() => true),
      appid: id,
    }
    log(`代码 ${size(report.app)}，主包 ${size(report.main)}${report.packs.map((n, i) => `，分包 ${i} ${size(n)}`).join('')}`)
    if (report.main > PACK_LIMIT) log('警告：主包超过 2 MB，不能上传。把大的素材放到网络上，或用 import() 拆出不常用的页面')
    if (report.packs.some((n) => n > PACK_LIMIT)) log('警告：有分包超过 2 MB，不能上传')
    if (report.total > TOTAL_LIMIT) log('警告：总大小超过 30 MB，不能上传')
    return report
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

interface Record_ { files: string[] }

export async function readRecord(out: string): Promise<Record_> {
  const text = await readFile(path.join(out, RECORD), 'utf8').catch(() => null)
  if (text) {
    try {
      return JSON.parse(text)
    } catch {
      throw new Error(`${path.join(out, RECORD)} 损坏了：删掉 ${out} 再生成`)
    }
  }
  if (existsSync(out) && (await readdir(out)).some((name) => name !== '.DS_Store')) throw new Error(`${out} 不是空目录，也不是以前生成的工程：换一个 --out`)
  return { files: [] }
}

/** 只写变了的文件，删掉上次有、这次没有的；用户自己加的文件不动。 */
export async function commit(out: string, files: Map<string, Buffer>, previous: Record_) {
  // 记录可能被改过：只认落在这个目录里的。
  previous = { files: previous.files.filter((name) => path.resolve(out, name).startsWith(path.resolve(out) + path.sep)) }
  // 先记下要写的文件：中途被打断，下次仍认得这个目录。
  await mkdir(out, { recursive: true })
  await writeFile(path.join(out, RECORD), json({ files: [...new Set([...previous.files, ...files.keys()])].sort() }))
  await Promise.all(previous.files.filter((name) => !files.has(name)).map((name) => rm(path.join(out, name), { force: true })))
  await Promise.all(
    [...files].map(async ([name, bytes]) => {
      const file = path.join(out, name)
      const old = await readFile(file).catch(() => null)
      if (old && old.equals(bytes)) return
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, bytes)
    }),
  )
  await writeFile(path.join(out, RECORD), json({ files: [...files.keys()].sort() }))
}
