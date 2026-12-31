// 打包工具：命令行、配置、按组件拆导入、分包、写出工程。
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { MODULES, nameModules, splitImports, toCommonJs, type Chunk } from '../../src/cli/bundle.ts'
import { ignored, parse } from '../../src/cli/main.ts'
import { readApp } from '../../src/cli/config.ts'
import { openCommand } from '../../src/cli/devtools.ts'
import { PACK_LIMIT, placeChunks } from '../../src/cli/packs.ts'
import { commit, readRecord, sizedSvg } from '../../src/cli/project.ts'
import { propertiesIn, runsOf } from '../../src/cli/unicode.ts'
import { nodeWxml } from '../../src/cli/wxml.ts'
import { regexp } from '../../src/runtime/realm/regexp.ts'

const temporary = async (use: (dir: string) => Promise<void>) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nsh-weapp-ts-unit-'))
  try {
    await use(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('命令行', () => {
  const own = parse(['package', 'app', '--out=x', '--appid', 'wx1', '--offline'])
  assert.deepEqual([own.command, own.app, own.out, own.appid, own.flags], ['package', 'app', 'x', 'wx1', ['--offline']])
  assert.deepEqual(parse(['test', '--filter', 'foo', 'app', '--bail=3']).rest, ['--filter', 'foo', 'app', '--bail=3'])
  assert.throws(() => parse(['package', '--nope']), /没有选项 --nope/)
  assert.throws(() => parse(['package', '--out']), /需要一个值/)
})

test('监听源码：输出放在应用目录里也不会反复生成', () => {
  assert.deepEqual(['App.tsx', 'dist/app.json', 'distant.ts', '.nsh/x', 'node_modules/a/b.js'].map((f) => ignored(f, 'dist')), [false, true, false, true, true])
  assert.equal(ignored('App.tsx', '../out'), false)
})

test('配置：默认值、写错的字段', () =>
  temporary(async (dir) => {
    assert.throws(() => readApp(path.join(dir, 'none')), /没有/)
    await writeFile(path.join(dir, 'nsh.json'), '{"name":"甲","id":"a.b"}')
    await writeFile(path.join(dir, 'App.tsx'), '')
    const app = readApp(path.join(dir, 'App.tsx'))
    assert.deepEqual([app.root, app.name, app.id, app.weapp.package, app.weapp.navigation], [dir, '甲', 'a.b', 'auto', 'default'])
    const weapp = (value: any) => writeFile(path.join(dir, 'weapp.json'), JSON.stringify(value))
    await weapp({ navigtion: 'custom' })
    assert.throws(() => readApp(dir), /不认识的字段 navigtion/)
    await weapp({ keyboard: 'push' })
    assert.throws(() => readApp(dir), /keyboard 只能是/)
    for (const components of [{ map: 1 }, { "a'b": 'weapp/a' }]) {
      await weapp({ components })
      assert.throws(() => readApp(dir), /components/)
    }
  }))

test('`nsh/base` 的导入按文件拆开，字符串里的例子不动', () => {
  const files = new Map([['Button', '/r/controls.ts'], ['Editor', '/r/editor.ts']])
  const rest = 'const a="import { Button } from \\"nsh/base\\"";'
  assert.equal(
    splitImports(`import*as e from"nsh:rt";import{Button as t,Editor}from"nsh/base";import"./x.js";${rest}`, files),
    `import*as e from"nsh:rt";import{Button as t}from"/r/controls.ts";import{Editor}from"/r/editor.ts";import"./x.js";${rest}`,
  )
  // 不认识的名字留给打包器报错。
  assert.equal(splitImports('import{Nope}from"nsh/base";', files), 'import{Nope}from"nsh/base";')
})

test('`nativeModule` 按名字取自带的模块：打包时写进第二个参数', () => {
  assert.equal(nameModules('import{nativeModule as W}from"nsh";W(`nsh/base`);W("mine")'), 'import*as $module0 from"nsh/base";import{nativeModule as W}from"nsh";W("nsh/base",$module0);W("mine")')
  // 不是它的调用、没有导入它的文件，不动。
  for (const code of ['import{nativeModule}from"nsh";load("nsh/base")', 'W("nsh/base")']) assert.equal(nameModules(code), code)
})

test('模板：输入框、滚动区也带上无障碍属性', () => {
  const field = /<input [^>]*>/.exec(nodeWxml())[0]
  for (const name of ['role', 'disabled', 'expanded', 'haspopup', 'valuenow', 'valuemin', 'valuemax', 'valuetext']) assert.ok(field.includes(`aria-${name}=`), name)
  assert.match(/<scroll-view [^>]*>/.exec(nodeWxml())[0], /aria-busy=/)
})

test('分包：放得下就只有主包；懒加载的页面分开放，共用的留在主包', () => {
  const chunk = (name: string, imports: string[] = [], lazy: string[] = []): Chunk => ({ name, code: '', imports, lazy, entry: name === 'app.js' })
  const chunks = [chunk('app.js', ['core.js'], ['site.js']), chunk('core.js'), chunk('site.js', ['core.js'], ['a.js', 'b.js']), chunk('a.js', ['core.js', 'big.js', 'both.js']), chunk('big.js'), chunk('b.js', ['both.js']), chunk('both.js')]
  const place = (scale: number, mode: 'auto' | 'main' | 'split' = 'auto') =>
    placeChunks(chunks, new Map([['app.js', 0.1], ['core.js', 0.1], ['site.js', 0.1], ['a.js', 0.5], ['big.js', 0.4], ['b.js', 0.7], ['both.js', 0.05]].map(([n, s]) => [n as string, (s as number) * scale * PACK_LIMIT])), mode, 0)
  assert.equal(place(0.4).size, 0)
  assert.equal(place(1, 'main').size, 0)
  assert.deepEqual([...place(1)].sort(), [['a.js', 0], ['b.js', 1], ['big.js', 0]])
  assert.deepEqual([...place(0.4, 'split')].sort(), [['a.js', 0], ['b.js', 0], ['big.js', 0], ['both.js', 0]])
})

test('分包：共用代码多的页面放在一起，共用的只算一次大小', () => {
  const chunk = (name: string, imports: string[] = [], lazy: string[] = []): Chunk => ({ name, code: '', imports, lazy, entry: name === 'app.js' })
  const chunks = [chunk('app.js', [], ['a.js', 'b.js', 'c.js', 'd.js']), chunk('home.js'), chunk('a.js', ['x.js']), chunk('b.js', ['y.js']), chunk('c.js', ['x.js']), chunk('d.js', ['y.js']), chunk('x.js'), chunk('y.js')]
  // 入口动态导入的算启动代码，这里再隔一层。
  chunks[0].lazy = ['home.js']
  chunks[1].lazy = ['a.js', 'b.js', 'c.js', 'd.js']
  const sizes = new Map([['app.js', 0.1], ['home.js', 0.1], ['a.js', 0.2], ['b.js', 0.2], ['c.js', 0.15], ['d.js', 0.15], ['x.js', 0.5], ['y.js', 0.5]].map(([n, s]) => [n as string, (s as number) * PACK_LIMIT]))
  const at = placeChunks(chunks, sizes, 'auto', 0)
  assert.deepEqual([...at].sort(), [['a.js', 0], ['b.js', 1], ['c.js', 0], ['d.js', 1], ['x.js', 0], ['y.js', 1]])
})

test('生成被打断后，下次仍认得这个目录，用户的文件不动', () =>
  temporary(async (work) => {
    const out = path.join(work, 'out')
    // b 的位置被一个目录占着，写到一半失败。
    await mkdir(path.join(out, 'b'), { recursive: true })
    const files = new Map([['a', Buffer.from('1')], ['b', Buffer.from('2')]])
    await assert.rejects(commit(out, files, { files: [] }))
    const record = await readRecord(out)
    assert.deepEqual(record.files, ['a', 'b'])
    await rm(path.join(out, 'b'), { recursive: true })
    await writeFile(path.join(out, 'mine'), '我的')
    await commit(out, files, record)
    // 记录里指到外面的不删。
    await writeFile(path.join(work, 'victim'), '')
    await commit(out, files, { files: ['a', '../victim'] })
    assert.ok((await readdir(work)).includes('victim'))
    // 这次没有 b：删掉它，留下用户的。
    await commit(out, new Map([['a', Buffer.from('3')]]), await readRecord(out))
    assert.deepEqual([await readFile(path.join(out, 'a'), 'utf8'), await readFile(path.join(out, 'mine'), 'utf8')], ['3', '我的'])
    assert.ok(!(await readdir(out)).includes('b'))
  }))

test('Windows 上打开开发者工具：带空格的路径加引号', () => {
  const [command, args, options] = openCommand('C:\\Program Files (x86)\\cli.bat', 'D:\\my app', 'win32')
  assert.deepEqual([command, args[2], options.shell], ['"C:\\Program Files (x86)\\cli.bat"', '"D:\\my app"', true])
  assert.deepEqual(openCommand('/a b/cli', '/c d', 'darwin').slice(0, 2), ['/a b/cli', ['open', '--project', '/c d']])
})

test('代码块：只换真的 `import()`，字符串里的例子不动', async () => {
  const chunk = { name: 'app.js', imports: [], lazy: ['real.js'], entry: true, code: 'export const a = () => import("./real.js"), b = `import("./Demo")`' }
  const code = await toCommonJs(chunk, (name) => ({ path: `../packs/0/${name}`, async: true }), false)
  assert.ok(code.includes('require.async("../packs/0/real.js")') && code.includes('`import("./Demo")`'), code)
})

test('正则：`\\p{…}` 不留字面量，不认识它的引擎用码位表，结果相同', async () => {
  const source = 'export const a = /[\\p{L}_]\\P{N}/gu, b = /(?<=x)y/, c = /\\w+/y'
  const code = await toCommonJs({ name: 'app.js', imports: [], lazy: [], entry: true, code: source }, () => null, true, './regexp.js')
  assert.ok(code.startsWith('var RegExp=require("./regexp.js");'), code)
  assert.doesNotMatch(code, /[^\\]\\[pP]\{|\(\?<=x\)y\//)

  const names = propertiesIn('\\p{L} \\P{Nd} \\p{Script=Han} \\p{P} \\p{Nope}')
  assert.deepEqual(names, ['L', 'Nd', 'P', 'Script=Han'])
  class Old extends RegExp {
    constructor(source: any, flags?: string) {
      if (/\\p\{/i.test(source)) throw new SyntaxError('Invalid property name')
      super(source, flags)
    }
  }
  const Made = regexp(names, runsOf(names), Old as any)
  assert.equal(regexp(names, ''), RegExp)
  for (const pattern of ['[\\p{L}_]', '\\P{Nd}', '[^\\P{L}a]', '[\\P{L}\\p{Nd}]', '\\p{Script=Han}', '\\\\p|\\p{P}']) {
    const [mine, real] = [new Made(pattern, 'iu'), new RegExp(pattern, 'iu')]
    for (let c = 0; c < 0x20000; c++) if (mine.test(String.fromCodePoint(c)) !== real.test(String.fromCodePoint(c))) assert.fail(`${pattern} U+${c.toString(16)}`)
  }
  // 有 `lastIndex` 的不共用；不带 `u` 的原样交给引擎。
  assert.notEqual(new Made('\\p{L}', 'gu'), new Made('\\p{L}', 'gu'))
  assert.deepEqual([Made(/a/g).flags, new Made(/a/g, 'i').flags, new Made('a|b').source], ['g', 'i', 'a|b'])
})

test('只有 viewBox 的 SVG 补上宽高，写了宽或高的不动', () => {
  assert.equal(sizedSvg('<?xml version="1.0"?><svg stroke-width="2" viewBox="0 0 24 16"><path/></svg>'), '<?xml version="1.0"?><svg width="24" height="16" stroke-width="2" viewBox="0 0 24 16"><path/></svg>')
  for (const same of ['<svg height="16" viewBox="0 0 32 16"/>', '<svg/>', '<svg viewBox="0 0 0 0"/>', '']) assert.equal(sizedSvg(same), same)
})

test('官方的每个模块都能导入', () => {
  const official = ['nsh', 'nsh/base', 'nsh/base/plot', 'nsh/desktop', 'nsh/extensions', 'nsh/i18n', 'nsh/mobile', 'nsh/updater', 'nsh/web']
  const runtime = path.join(import.meta.dirname, '../../src/runtime')
  for (const name of official) assert.ok(MODULES[name] && existsSync(path.join(runtime, `${MODULES[name]}.ts`)), name)
})
