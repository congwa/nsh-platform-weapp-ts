// 应用的 `nsh.json` 和 `weapp.json`。

import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

export interface Weapp {
  appid: string
  navigation: 'default' | 'custom'
  keyboard: 'adjust' | 'resize'
  package: 'auto' | 'main' | 'split'
  webView: boolean
  darkMode: boolean
  followFontSize: boolean
  baseUrl: string
  components: Record<string, string>
  host: string | null
  app: Record<string, any>
  project: Record<string, any>
}
export interface App { root: string; entry: string; name: string; id: string; version: string; build: string | null; weapp: Weapp }

const oneOf = (...list: string[]) => (v: any) => list.includes(v) || `只能是 ${list.join('、')}`
const flag = (v: any) => typeof v === 'boolean' || '要是 true 或 false'
const object = (v: any) => (v && typeof v === 'object' && !Array.isArray(v)) || '要是对象'
const text = (v: any) => typeof v === 'string' || '要是字符串'

/** `weapp.json` 的字段：默认值和检查。 */
const FIELDS: Record<keyof Weapp, [any, (v: any) => true | string]> = {
  appid: ['', text],
  /** default：微信的导航栏；custom：应用自己画，安全区和胶囊位置由环境给出。 */
  navigation: ['default', oneOf('default', 'custom')],
  /** adjust：微信把页面上推；resize：键盘高度交给应用（`keyboardFrame()`）。 */
  keyboard: ['adjust', oneOf('adjust', 'resize')],
  /** auto：主包放不下时把懒加载的代码放进分包；main / split 强制。 */
  package: ['auto', oneOf('auto', 'main', 'split')],
  /** 用 `<web-view>` 页面打开 https 链接，域名要登记成业务域名。 */
  webView: [false, flag],
  darkMode: [true, flag],
  /** 跟随微信的字体大小设置。 */
  followFontSize: [true, flag],
  baseUrl: ['https://app.invalid/', (v) => URL.canParse(v) || '要是完整的网址'],
  /** 原生组件：`{ 名字: "weapp/map/index" }`，不带扩展名。 */
  components: [{}, (v) => (v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([name, x]) => /^[\w.:/-]+$/.test(name) && typeof x === 'string')) || '要是 { 名字: 路径 }，名字只用字母、数字和 _ . : / -'],
  /** `host.call(名字)` 调用的模块。 */
  host: [null, text],
  /** 合并进 app.json 和 project.config.json。 */
  app: [{}, object],
  project: [{}, object],
}

const readJson = (file: string) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${file} 不是正确的 JSON：${(error as Error).message}`)
  }
}

/** @param target 入口文件或应用目录 */
export function readApp(target: string): App {
  const given = path.resolve(target)
  if (!existsSync(given)) throw new Error(`没有 ${given}`)
  const folder = statSync(given).isDirectory()
  let root = folder ? given : path.dirname(given)
  while (!existsSync(path.join(root, 'nsh.json'))) {
    const up = path.dirname(root)
    if (up === root) throw new Error(`${given} 和它的上级目录里都没有 nsh.json`)
    root = up
  }
  const nsh = readJson(path.join(root, 'nsh.json'))
  if (nsh.root) throw new Error('这是 Rust 写的应用：weapp-ts 平台只能运行 TSX 应用，用 nsh-platform-weapp（--target weapp）')
  const file = path.join(root, 'weapp.json')
  const own = existsSync(file) ? readJson(file) : {}
  const weapp: any = {}
  for (const [name, [fallback]] of Object.entries(FIELDS)) weapp[name] = fallback
  for (const [name, value] of Object.entries(own)) {
    if (!(name in FIELDS)) throw new Error(`weapp.json 里不认识的字段 ${name}（有 ${Object.keys(FIELDS).join('、')}）`)
    const verdict = FIELDS[name as keyof Weapp][1](value)
    if (verdict !== true) throw new Error(`weapp.json 的 ${name} ${verdict}`)
    weapp[name] = value
  }
  const entry = folder ? path.resolve(given, given === root && nsh.entry ? nsh.entry : 'App.tsx') : given
  return { root, entry, name: nsh.name || path.basename(root), id: nsh.id || path.basename(root), version: nsh.version || '0.0.0', build: nsh.build ?? null, weapp }
}
