// 组件里不依赖画面的部分：差异、补丁、着色、文档、流式补全、数学公式、停靠布局、隐藏输入框。
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { build } from 'esbuild'
import './setup.ts'
import { diffLines } from '../../src/runtime/base/diff/algorithm.ts'
import { DiffModel, acceptHunk, inlineOf, revertHunk } from '../../src/runtime/base/diff/model.ts'
import { parsePatch } from '../../src/runtime/base/diff/patch.ts'
import { fromPatch } from '../../src/runtime/base/diff/source.ts'
import { highlight, languageOf, loadLanguage } from '../../src/runtime/base/code/index.ts'
import { parseHtml, parseMarkdown, plainText } from '../../src/runtime/base/document/index.ts'
import { repairStreaming } from '../../src/runtime/base/document/streaming.ts'
import { addPanel, clone, groupsOf, movePanel, normalize, panelsOf } from '../../src/runtime/base/dock/layout.ts'
import { sink } from '../../src/runtime/base/sink.ts'
import { batch, root, signal } from '../../src/runtime/core/reactive.ts'
import { emit, walk, type Node } from '../../src/runtime/core/node.ts'
import { fields } from '../../src/runtime/elements/input.ts'
import { Editor } from '../../src/runtime/base/editor/index.ts'
import { DiffView } from '../../src/runtime/base/diff/view.ts'
import * as R from '../../src/runtime/base/rich-editor/api.ts'
import { RichEditor } from '../../src/runtime/base/rich-editor/view.ts'
import { slots } from '../../src/runtime/base/slots.ts'
import { backdrop, fading } from '../../src/runtime/base/popup.ts'
import { AnimatedValue } from '../../src/runtime/motion/animated.ts'
import { sheetOf } from '../../src/runtime/core/tree.ts'

let seed = 7
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n

test('差异：随机改动后，按结果能从旧的拼出新的', () => {
  for (let round = 0; round < 300; round++) {
    const line = () => ['a', 'b', '}', '', 'foo()', `x${random(20)}`][random(6)] + '\n'
    const before = Array.from({ length: random(40) }, line)
    const after = [...before]
    for (let i = random(8); i >= 0; i--) after.splice(random(after.length + 1), random(3), ...Array.from({ length: random(3) }, line))
    const out: string[] = []
    let at = 0
    for (const h of diffLines(before, after)) {
      out.push(...before.slice(at, h.old[0]), ...after.slice(h.new[0], h.new[1]))
      at = h.old[1]
    }
    assert.deepEqual([...out, ...before.slice(at)], after)
  }
})

test('差异：逐处接受、撤回，行内标出改动', () => {
  const [before, after] = ['a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n']
  const model = DiffModel.of(before, after, false)
  assert.equal(model.hunks.length, 2)
  assert.equal(acceptHunk(model, model.hunks[0]), 'a\nB\nc\nd\n')
  assert.equal(revertHunk(model, model.hunks[0]), 'a\nb\nc\nd\ne\n')
  const [removed, added] = inlineOf('let count = 1', 'let total = 1', 'word')
  assert.deepEqual([removed, added], [[[4, 9]], [[4, 9]]])
})

test('补丁：新建、改名、没有换行符的结尾', () => {
  const files = parsePatch(
    'diff --git a/x b/y\nsimilarity index 90%\nrename from x\nrename to y\n--- a/x\n+++ b/y\n@@ -1,2 +1,2 @@ f()\n a\n-b\n+c\n\\ No newline at end of file\ndiff --git a/n b/n\nnew file mode 100644\n--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+hi\n',
  )
  assert.deepEqual(
    files.map((f) => [f.oldPath, f.newPath, f.renamed, f.hunks.length]),
    [
      ['x', 'y', true, 1],
      [null, 'n', false, 1],
    ],
  )
  assert.throws(() => parsePatch('@@ -1,2 +1,2 @@\n a\n'))
})

test('补丁：不计空白时，隔开的两处不互相抵消', () => {
  const patch = '--- a/x\n+++ b/x\n@@ -1,2 +1 @@\n-moved\n a\n@@ -20 +19,2 @@\n b\n+moved\n'
  for (const ignore of [false, true]) assert.equal(fromPatch(patch, null, ignore).model.hunks.length, 2, String(ignore))
  assert.equal(fromPatch('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a  b\n+a b\n', null, true).model.hunks.length, 0)
})

test('着色：TSX 里的标签、模板字符串和正则', async () => {
  const code = 'const a = `x${b}` // hi\nreturn <View id="1">{/a+/g}</View>'
  const id = languageOf('tsx')
  await loadLanguage(id)
  const kinds = highlight(id, code)!.map((line, i) => line.map(([from, to, kind]) => [code.split('\n')[i].slice(from, to), kind]))
  const flat = new Map(kinds.flat().map(([text, kind]) => [text, kind]))
  assert.equal(flat.get('const'), 'keyword')
  assert.equal(flat.get('// hi'), 'comment')
  assert.equal(flat.get('return'), 'keyword')
  assert.ok(flat.has('"1"') && flat.has('/a+/g'), JSON.stringify(kinds))
  assert.equal(languageOf('没有这种语言'), '')
})

test('Markdown 和 HTML 读成同一种文档', () => {
  const kinds = (d: any) => d.blocks.map((b: any) => b.type)
  const markdown = parseMarkdown('# 标题\n\n段落 **粗** `码`\n\n- [x] 一\n- 二\n\n| a | b |\n|---|:-:|\n| 1 | 2 |\n\n```js\nx\n```\n')
  assert.deepEqual(kinds(markdown), ['heading', 'paragraph', 'list', 'table', 'codeBlock'])
  const html = parseHtml('<h1>标题</h1><p>段落 <b>粗</b> <code>码</code></p><table><tr><th>a</th></tr><tr><td>1</td></tr></table>')
  assert.deepEqual(kinds(html), ['heading', 'paragraph', 'table'])
  assert.equal(plainText(html).split('\n')[0], '标题')
  assert.ok(plainText(markdown).includes('段落 粗 码'))
})

test('HTML：重复写的样式取看得懂的最后一个，藏起来的不读，公式读 TeX', () => {
  const text = (html: string) => plainText(parseHtml(html)).trim()
  assert.equal(text('<p>a<span style="display:none">b</span><span style="display:none;display:block">c</span></p>'), 'ac')
  assert.equal(text('<p>a<span style="display:none !important;display:block">b</span><span style="display:none;display:bogus">c</span></p>'), 'a')
  const math = (html: string) => JSON.stringify(parseHtml(html).blocks)
  assert.match(math('<p><math><semantics><mi>x</mi><annotation encoding="application/x-tex">\\alpha</annotation></semantics></math></p>'), /alpha/)
  assert.match(math('<p><math class="ltx_Math" alttext="\\beta"><mi>y</mi></math></p>'), /beta/)
})

test('Markdown：前言块没有收尾时，开头是分隔线，后面照常读', () => {
  const kinds = (source: string) => parseMarkdown(source, { frontmatter: true } as any).blocks.map((b: any) => b.type)
  assert.deepEqual(kinds('---\n- a\n- b'), ['rule', 'list'])
  assert.deepEqual(kinds('---\na: 1\n---\n- b'), ['custom', 'list'])
})

test('流式输出：没写完的强调和代码先补上', () => {
  assert.equal(repairStreaming('a **b').trim(), 'a **b**')
  assert.equal(repairStreaming('a `b').trim(), 'a `b`')
  assert.equal(repairStreaming('a **b** c').trim(), 'a **b** c')
})

test('数学公式：排得出字形，宽度为正，写错的给出错误', async () => {
  // 字形表是文本文件，Node 不能直接导入。
  const { outputFiles } = await build({
    entryPoints: [path.join(import.meta.dirname, '../../src/runtime/base/math/layout.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    loader: { '.txt': 'text' },
    logLevel: 'error',
  })
  const { formula } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)
  for (const tex of ['x^2', '\\frac{a}{b}', '\\sqrt[3]{x}', '\\sum_{i=0}^n i', '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', '\\text{中文}'])
    assert.ok(formula(tex, true).width > 0, tex)
  assert.throws(() => formula('\\frac{a', true))
})

test('停靠布局：拆开、并回去、空的组消失', () => {
  const layout = normalize({ center: { type: 'tabs', panels: ['a', 'b', 'c'] } })
  const [group] = groupsOf(layout)
  movePanel(layout, 'c', { group: group.id, side: 'right' })
  assert.deepEqual(
    groupsOf(layout).map((g) => g.panels),
    [['a', 'b'], ['c']],
  )
  const right = groupsOf(layout)[1]
  movePanel(layout, 'c', { group: groupsOf(layout)[0].id, index: 0 })
  assert.deepEqual(
    groupsOf(layout).map((g) => g.panels),
    [['c', 'a', 'b']],
  )
  assert.ok(!groupsOf(layout).some((g) => g.id === right.id))
  addPanel(layout, 'd', 'left', 200)
  assert.deepEqual([panelsOf(layout.left!.layout), layout.left!.size], [['d'], 200])
  assert.deepEqual(normalize(clone(layout)), layout)
})

test('隐藏输入框：打字、退格、换词、长按删除', () => {
  const s = sink()
  const start = s.value()
  assert.deepEqual(s.read(`${start}ab`), { gone: 0, length: 0, added: 'ab', word: false })
  assert.deepEqual(s.read(`${start}a`), { gone: 1, length: 1, added: '', word: false })
  // 输入法把拼音换成汉字。
  assert.deepEqual(s.read(`${start}啊`), { gone: 1, length: 1, added: '啊', word: false })
  s.read(start)
  assert.equal(s.read(start.slice(1)).gone, 1)
  assert.equal(s.read(start.slice(4)).word, true)
})

test('长列表：滚动时行号对应的格子不换', () =>
  root(() => {
    const range = signal<[number, number]>([0, 5])
    const own = slots(range)
    const shown = () => own.list().map((slot) => own.item(slot)())
    const first = shown()
    range.set([2, 7])
    const next = shown()
    assert.deepEqual([...next].sort(), [2, 3, 4, 5, 6])
    for (const row of [2, 3, 4]) assert.equal(first.indexOf(row), next.indexOf(row), `第 ${row} 行`)
  }))

test('隐藏输入框：清空以后晚到的内容不再插入一遍', () => {
  const s = sink()
  const start = s.value()
  let text = ''
  const holds = (t: string) => text.endsWith(t)
  const feed = (value: string) => {
    const { gone, length, added } = s.read(value, holds)
    text = (gone ? text.slice(0, text.length - length) : text) + added
  }
  feed(`${start}n`)
  feed(`${start}ni`)
  feed(`${start}你`)
  assert.equal(text, '你')
  s.fill()
  assert.notEqual(s.value(), start)
  // 失去焦点后，微信又补发了一次。
  feed(`${start}你`)
  assert.equal(text, '你')
  feed(`${s.value()}好`)
  assert.equal(text, '你好')
})

/** 挂上一个组件，往隐藏输入框里打字。 */
const mounted = (make: () => any) => {
  const node: Node = root(() => batch(make))
  const nodes: Node[] = []
  walk(typeof node === 'function' ? (node as any)() : node, (n: Node) => void nodes.push(n))
  const field: any = nodes.find((n) => n.tag === 'input')
  return {
    nodes,
    /** 输入框里原有的内容后面接着 `text`；返回当时的内容。 */
    type(text: string, base: string = String(field.props.value)) {
      field.own ??= { typed: base, shown: base, focus: true, selection: null, caret: null }
      fields.input(field, { value: base + text, cursor: base.length + text.length })
      return base
    },
    blur: () => fields.blurred(field),
    focus: () => emit(field, 'onFocus', {}),
  }
}

test('代码编辑器：应用晚一步传回来的文本不盖掉后来打的字', () => {
  const value = signal('')
  const said: string[] = []
  const code = mounted(() => Editor({ get value() { return value() }, onChange: (e: any) => said.push(e.value) } as any))
  const base = code.type('a')
  code.type('ab', base)
  code.type('abc', base)
  assert.deepEqual(said, ['a', 'ab', 'abc'])
  value.set('a')
  code.type('abcd', base)
  assert.equal(said.at(-1), 'abcd')
  // 没有报告过的文本照样换上。
  value.set('new')
  code.type('!')
  assert.ok(said.at(-1)!.includes('new'), said.at(-1))
})

test('代码编辑器：行号由应用写，只问看得见的行和首尾', () => {
  const asked = new Set<number>()
  const { nodes } = mounted(() => Editor({ defaultValue: 'a\n'.repeat(999) + 'b', lineNumbers: (line: number) => (asked.add(line), `#${line}`) } as any))
  // 行号栏跟滚动区一样高，应用写在它上面的底色才铺得满。
  assert.ok(nodes.some((n: any) => n.props.__base?.paddingLeft === 12 && n.props.__base.alignSelf === 'stretch'))
  const texts = nodes.filter((n) => n.tag === 'raw').map((n) => n.props.text)
  assert.ok(texts.includes('#0'), texts.slice(0, 10).join())
  assert.ok(asked.has(999) && asked.size < 300, String(asked.size))
})

test('输入法组字时光标移走：不删别处的字', async () => {
  let ref: any
  const caret = (line: number, column: number) => ref.setSelections([{ anchor: { line, column }, head: { line, column } }])
  const code = mounted(() => Editor({ defaultValue: 'hello world\nsecond', ref: (r: any) => (ref = r) }))
  caret(1, 6)
  const base = code.type('n')
  code.type('ni', base)
  caret(0, 5)
  code.type('你', base)
  assert.equal(await ref.value(), 'hello你 world\nsecondni')

  const session = R.createRichEditor({ extensions: [R.StarterKit], content: 'hello world', format: 'text' })
  const rich = mounted(() => RichEditor({ editor: session }))
  session.run(R.setTextSelection(12))
  const from = rich.type('n')
  rich.type('ni', from)
  session.run(R.setTextSelection(6))
  rich.type('你', from)
  assert.equal(session.getText(), 'hello你 worldni')
  rich.blur()
  rich.type('你', from)
  assert.equal(session.getText(), 'hello你 worldni')
})

test('字数满了：放不下的拼音不会让换字时删掉别的字', () => {
  const session = R.createRichEditor({ extensions: [R.StarterKit], content: '123456789', format: 'text', plugins: [R.characterCount({ limit: 10 })] })
  const rich = mounted(() => RichEditor({ editor: session }))
  session.run(R.setTextSelection(10))
  const base = rich.type('n')
  rich.type('ni', base)
  rich.type('你', base)
  assert.equal(session.getText(), '123456789你')
})

const timed = (run: () => void) => {
  const start = performance.now()
  run()
  return performance.now() - start
}

test('差异：隔一行改一行的大文件', () => {
  const before = Array.from({ length: 30_000 }, (_, i) => `line ${i}\n`)
  const after = before.map((line, i) => (i % 2 ? line : `new ${i}\n`))
  let hunks = 0
  // 原来的做法和行数的平方成正比，要几秒。
  assert.ok(timed(() => (hunks = diffLines(before, after).length)) < 2500)
  assert.equal(hunks, 15_000)
})

test('一行很长的代码：不为每个记号建一个节点', async () => {
  await loadLanguage(languageOf('json'))
  const line = JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ id: i, ok: true })))
  const texts = (nodes: Node[]) => nodes.length
  assert.ok(texts(mounted(() => Editor({ defaultValue: line, language: 'json' })).nodes) < 5000)
  assert.ok(texts(mounted(() => DiffView({ oldText: line, newText: `${line} `, language: 'json' } as any)).nodes) < 5000)
})

test('HTML：没有关的标签不会越积越多，嵌套几千层也读得出来', () => {
  const deepest = (blocks: any[]): number => Math.max(0, ...blocks.map((b) => 1 + deepest(b.content || b.children || [])))
  const open = parseHtml('<p><b>x'.repeat(3000))
  assert.equal(open.blocks.length, 3000)
  assert.ok(deepest(open.blocks) < 10)
  assert.equal(plainText(parseHtml('<div>'.repeat(20_000) + '甲' + '</div>'.repeat(20_000) + '乙')).replace(/\s/g, ''), '甲乙')
  assert.ok(plainText(parseHtml('<b>'.repeat(20_000) + '甲')).includes('甲'))
  assert.ok(timed(() => parseHtml('<a '.repeat(40_000))) < 1500)
  assert.equal(plainText(parseHtml('<p>1 <a')).trim(), '1 <a')
  assert.ok(plainText(parseMarkdown('>'.repeat(5000) + ' 甲')).includes('甲'))
  assert.equal(plainText(parseHtml('<p>a<i>b<p>c</i>d')).replace(/\s/g, ''), 'abcd')
})

test('文档：扩展的正则可以匹配空，不会停在原地', () => {
  const extension = { name: 'tag', pattern: '(?:#\\w+)?' }
  const found: any[] = []
  const visit = (list: any[]) => list.forEach((n) => (n.type === 'custom' && found.push(n), visit(n.content || n.children || [])))
  visit(parseMarkdown('a😀b #x 😀', undefined, [extension]).blocks)
  assert.equal(found.length, 1)
})

test('补全：一个词只问一次，晚到的答复按后来打的字筛选；行内补全单独编号', async () => {
  const [asked, inline]: any[][] = [[], []]
  let ref: any
  let value = ''
  const code = mounted(() => Editor({
    completion: true, inlineCompletionDelay: 5, ref: (r: any) => (ref = r), onChange: (e: any) => (value = e.value),
    onCompletionRequest: (e: any) => asked.push([e.id, e.query]), onInlineCompletionRequest: (e: any) => inline.push(e.id),
  } as any))
  code.focus()
  code.type('pr', code.type('p'))
  assert.deepEqual(asked, [[1, 'p']])
  // 应用一直没给列表：停下来就问行内补全。
  await new Promise((done) => setTimeout(done, 30))
  assert.deepEqual(inline, [1])
  // 位置是请求时的：那时只有一个 `p`。
  ref.presentCompletions(1, [{ label: 'print', range: { start: { line: 0, column: 0 }, end: { line: 0, column: 1 } } }])
  await new Promise((done) => setTimeout(done, 30))
  code.type('\t')
  code.blur()
  assert.equal(value, 'print')
})

test('遮罩：淡入乘上应用写的不透明度', () => {
  root((dispose) => {
    const fade = new AnimatedValue(0)
    const shown = (props: any) => {
      const node = backdrop(props, { __fade: fading(fade) })
      return () => sheetOf(node).opacity.live()
    }
    const [bare, styled, classed] = [shown({}), shown({ backdropStyle: { opacity: 0.4 } }), shown({ backdropClass: 'opacity-50' })]
    assert.deepEqual([bare(), styled(), classed()], [0, 0, 0])
    fade.set(0.5)
    assert.deepEqual([bare(), styled(), classed()], [0.5, 0.2, 0.25])
    fade.set(1)
    assert.deepEqual([bare(), styled(), classed()], [1, 0.4, 0.5])
    dispose()
  })
})
