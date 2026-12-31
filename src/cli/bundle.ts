// 应用代码（`nsh build` 的输出）和 `src/runtime` 打成小程序能 `require` 的模块。
//
// 第一步用 esbuild 的代码拆分得到一组 ES 模块：没用到的组件去掉，懒加载的各成一块；
// 第二步把每一块改成 CommonJS，`import()` 换成 `require`，在分包里的换成 `require.async`。

import { readdir, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import * as esbuild from 'esbuild'

/** 小程序逻辑层能运行的语法；async 函数保留（运行时靠它识别异步 computed）。 */
const TARGET = 'es2018'
/**
 * 引擎不认识的正则写成字面量，整个文件都解析不了，改成运行时再构造：
 * iOS 16.4 以前没有后行断言；部分安卓没有 `\p{…}`（见 `unicode.ts`），它只出现在带 `u`、`v` 的正则里
 * （esbuild 自己的 `regexp-unicode-property-escapes` 漏掉方括号里的）。
 */
const SUPPORTED = { bigint: true, 'regexp-lookbehind-assertions': false, 'regexp-sticky-and-unicode-flags': false, 'regexp-set-notation': false }

/** 应用能导入的模块 → 运行时里的文件。 */
export const MODULES: Record<string, string> = {
  'nsh:rt': 'core/rt', nsh: 'api/index', 'nsh/base': 'base/index', 'nsh/base/plot': 'base/plot/index', 'nsh/mobile': 'api/mobile', 'nsh/extensions': 'api/extensions', 'nsh/desktop': 'api/desktop', 'nsh/updater': 'api/updater', 'nsh/i18n': 'api/i18n',
  'nsh/host': 'api/index', 'nsh/keymap': 'api/index', 'nsh/animated': 'api/index', 'nsh/gesture': 'api/index', 'nsh/native': 'api/index', 'nsh/device': 'api/index', 'nsh/accessibility': 'api/index', 'nsh/list': 'api/index', 'nsh/canvas': 'api/index', 'nsh/image': 'api/index', 'nsh/video': 'api/index', 'nsh/webview': 'api/index', 'nsh/web': 'api/web',
  buffer: 'node/buffer', crypto: 'node/crypto', path: 'node/path', url: 'node/url', zlib: 'node/zlib', os: 'node/os', console: 'node/console', 'fs/promises': 'node/fs', process: 'node/process', net: 'node/net', websocket: 'node/websocket',
}
/** 有登记动作的文件，不能因为没有用到导出就去掉。 */
const EFFECTS = /[\\/]runtime[\\/](main\.ts|elements[\\/]|input[\\/]|services[\\/](measure|pages|dialogs)|core[\\/])/

export interface Chunk { name: string; code: string; imports: string[]; lazy: string[]; entry: boolean }

/** `base/index.ts` 的导出 → 它们各自的文件。 */
async function componentFiles(runtime: string) {
  const index = await readFile(path.join(runtime, 'base/index.ts'), 'utf8')
  const files = new Map<string, string>()
  for (const [, names, from] of index.matchAll(/^export \{([^}]*)\} from '([^']+)'/gm)) for (const name of names.split(',')) if (name.trim()) files.set(name.trim(), path.join(runtime, 'base', from))
  return files
}
/**
 * 把 `import { A, B } from "nsh/base"` 拆成从各自的文件导入。
 * 代码拆分按文件计算谁用到谁：都经过同一个入口文件，用到一个组件就等于用到全部，懒加载的页面分不开。
 */
export function splitImports(code: string, files: Map<string, string>): string {
  const statement = /\s*import(?:\s*\{([^}]*)\}\s*from|[^"';]*?from)?\s*["']([^"']+)["']\s*;?/y
  let out = ''
  let end = 0
  for (let m = statement.exec(code); m; m = statement.exec(code)) {
    end = statement.lastIndex
    const names = m[2] === 'nsh/base' ? m[1]?.split(',').map((n) => n.trim()).filter(Boolean) : null
    if (!names?.every((n) => files.has(n.split(/\s+as\s+/)[0]))) out += m[0]
    else for (const n of names) out += `import{${n}}from${JSON.stringify(files.get(n.split(/\s+as\s+/)[0]))};`
  }
  return out + code.slice(end)
}

/** `nativeModule("nsh/base")` 要的是整个模块：打包时把它放进第二个参数，运行时没有别的办法按名字取。 */
export function nameModules(code: string): string {
  const name = /import\s*\{[^}]*\bnativeModule(?:\s+as\s+([\w$]+))?\s*[,}]/.exec(code)
  if (!name) return code
  const used = new Set<string>()
  const local = name[1] || 'nativeModule'
  const out = code.replace(/(?<![\w$.])([\w$]+)\(\s*(["'`])([^"'`]+)\2\s*\)/g, (all, call, _, module) => (call === local && MODULES[module] ? (used.add(module), `${call}(${JSON.stringify(module)},$module${[...used].indexOf(module)})`) : all))
  return [...used].map((module, i) => `import*as $module${i} from${JSON.stringify(module)};`).join('') + out
}

function resolver(runtime: string): esbuild.Plugin {
  return {
    name: 'nsh-runtime',
    setup(build) {
      build.onResolve({ filter: /^[a-z]/ }, ({ path: name }) => {
        const file = MODULES[name]
        if (file) return { path: path.join(runtime, `${file}.ts`), sideEffects: EFFECTS.test(path.join(runtime, `${file}.ts`)) }
        if (/^nsh[:/]/.test(name)) return { errors: [{ text: `weapp-ts 平台没有模块 ${name}` }] }
      })
      // 浏览器版用 DOM 解码字符引用，小程序没有 DOM。
      build.onResolve({ filter: /^decode-named-character-reference$/ }, async ({ path: name, pluginData, ...at }) => {
        if (pluginData === 'plain') return
        const found = await build.resolve(name, { ...at, pluginData: 'plain' })
        return { path: found.path.replace(/index\.dom\.js$/, 'index.js'), sideEffects: false }
      })
      // `prosemirror-tables` 只用它的装饰，那几个类由 `decor.ts` 提供。
      build.onResolve({ filter: /^prosemirror-view$/ }, () => ({ path: path.join(runtime, 'base/rich-editor/decor.ts'), sideEffects: false }))
      build.onResolve({ filter: /^\.\.?\// }, ({ path: name, resolveDir }) => {
        const file = path.resolve(resolveDir, name)
        if (file.startsWith(runtime)) return { path: file, sideEffects: EFFECTS.test(file) }
      })
    },
  }
}

/**
 * @param site `nsh build --split` 的输出目录
 * @param options.host 应用的 host 模块
 */
export async function bundleApp(site: string, runtime: string, options: { config: string; host: string | null; development: boolean }): Promise<Chunk[]> {
  // 临时目录在 macOS 上有两个写法（`/var`、`/private/var`），不统一会把同一个文件打包两份。
  site = await realpath(site)
  runtime = await realpath(runtime)
  const code = await readFile(path.join(site, 'bundle.js'), 'utf8')
  // 懒加载的代码块：`__nsh_import("Screen.js", [依赖])`。
  const ids = new Set<string>()
  for (const file of await readdir(site)) {
    if (!file.endsWith('.js')) continue
    const text = file === 'bundle.js' ? code : await readFile(path.join(site, file), 'utf8')
    for (const [, id] of text.matchAll(/__nsh_import\(\s*[`"']([^`"']+)[`"']/g)) ids.add(id.replace(/^\.\//, ''))
  }
  const loader = `const chunks = {\n${[...ids].map((id) => `  ${JSON.stringify(id)}: () => import(${JSON.stringify('site:' + id)}),`).join('\n')}\n}
export const __nsh_import = (id) => {
  const load = chunks[id.replace(/^\\.\\//, '')]
  return load ? load() : Promise.reject(new Error('没有代码块 ' + id))
}`
  const entry = `import { node, page, setup } from 'runtime:main'
import { config } from 'nsh-config'
setup({ config, load: () => import('site:bundle.js')${options.host ? `, host: () => import('app:host')` : ''} })
export { node, page }`
  const files = await componentFiles(runtime)
  const virtual: esbuild.Plugin = {
    name: 'nsh-entry',
    setup(build) {
      build.onResolve({ filter: /^(nsh-entry|nsh-config|nsh-loader)$/ }, ({ path: name }) => ({ path: name, namespace: 'nsh' }))
      build.onResolve({ filter: /^runtime:/ }, () => ({ path: path.join(runtime, 'main.ts') }))
      build.onResolve({ filter: /^site:/ }, ({ path: name }) => ({ path: path.join(site, name.slice(5)) }))
      build.onResolve({ filter: /^\// }, ({ path: file }) => (file.startsWith(runtime) ? { path: file, sideEffects: EFFECTS.test(file) } : undefined))
      build.onLoad({ filter: /\.js$/ }, async ({ path: file }) => (path.dirname(file) === site ? { contents: splitImports(nameModules(await readFile(file, 'utf8')), files), loader: 'js' } : undefined))
      build.onResolve({ filter: /^app:host$/ }, () => ({ path: options.host }))
      build.onLoad({ filter: /.*/, namespace: 'nsh' }, ({ path: name }) => ({
        contents: name === 'nsh-entry' ? entry : name === 'nsh-loader' ? loader : options.config,
        loader: 'js',
        resolveDir: site,
      }))
    },
  }
  const result = await esbuild
    .build({
      entryPoints: { app: 'nsh-entry' },
      outdir: '/out',
      bundle: true,
      splitting: true,
      format: 'esm',
      target: TARGET,
      supported: { ...SUPPORTED, 'dynamic-import': true },
      write: false,
      metafile: true,
      minify: !options.development,
      charset: 'utf8',
      treeShaking: true,
      loader: { '.tsv': 'text', '.txt': 'text' },
      chunkNames: '[name]-[hash]',
      legalComments: 'none',
      sourcemap: false,
      inject: ['nsh-loader', path.join(runtime, 'realm/index.ts')],
      define: { 'process.env.NODE_ENV': options.development ? '"development"' : '"production"' },
      plugins: [virtual, resolver(runtime)],
      logLevel: 'silent',
      logOverride: { 'import-is-undefined': 'warning' },
    })
    .catch((error) => {
      const lines = (error.errors || []).map((e: any) => `${e.text}${e.location ? `（${path.basename(e.location.file)}:${e.location.line}）` : ''}`)
      throw new Error(`应用代码不能转成小程序模块：\n${lines.join('\n') || error.message}`)
    })
  return Promise.all(
    result.outputFiles.map(async (file) => {
      const name = path.basename(file.path)
      const info = Object.entries(result.metafile.outputs).find(([key]) => path.basename(key) === name)[1]
      const targets = (kind: string) => info.imports.filter((i) => i.kind === kind && !i.external).map((i) => path.basename(i.path))
      return { name, code: file.text, imports: targets('import-statement'), lazy: targets('dynamic-import'), entry: name === 'app.js' }
    }),
  )
}

/** 一块 ES 模块 → CommonJS。`where` 给出别的块的 `require` 参数，`regexp` 是换掉 `RegExp` 的模块。 */
export async function toCommonJs(chunk: Chunk, where: (name: string) => { path: string; async: boolean }, minify: boolean, regexp: string | null = null) {
  const load = (name: string) => {
    const { path: to, async } = where(name)
    return async ? `require.async(${JSON.stringify(to)})` : `Promise.resolve().then(()=>require(${JSON.stringify(to)}))`
  }
  const source = chunk.code.replace(/\bimport\(\s*"\.\/([^"]+)"\s*\)/g, (all, name) => (chunk.lazy.includes(name) ? load(name) : all))
  const { code } = await esbuild.transform(source, { format: 'cjs', target: TARGET, supported: SUPPORTED, minify, charset: 'utf8', legalComments: 'none' })
  const head = regexp && /\bRegExp\b/.test(code) ? `var RegExp=require(${JSON.stringify(regexp)});\n` : ''
  return head + code.replace(/\brequire\("\.\/([^"]+)"\)/g, (all, name) => (chunk.imports.includes(name) ? `require(${JSON.stringify(where(name).path)})` : all))
}

