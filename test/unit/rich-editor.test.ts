// 富文本：格式互转、命令、插件、块树、排行、拖放。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import * as R from '../../src/runtime/base/rich-editor/api.ts'
import { coreOf } from '../../src/runtime/base/rich-editor/session.ts'
import { Blocks, DOC } from '../../src/runtime/base/rich-editor/blocks.ts'
import { Flow, type Face, type Run } from '../../src/runtime/base/rich-editor/flow.ts'
import { draggedRange, dropTarget, dropped } from '../../src/runtime/base/rich-editor/drop.ts'
import { TableMap, tableAround } from '../../src/runtime/base/rich-editor/tables.ts'
import { piecesOf } from '../../src/runtime/base/rich-editor/pieces.ts'
import { RichEditor } from '../../src/runtime/base/rich-editor/view.ts'
import { batch, root } from '../../src/runtime/core/reactive.ts'
import { emit, walk, type Node } from '../../src/runtime/core/node.ts'
import { fields } from '../../src/runtime/elements/input.ts'

const editor = (content: string, format: any = 'markdown', more: any = {}) =>
  R.createRichEditor({ extensions: [R.StarterKit, R.TableKit], content, format, ...more })

test('Markdown、HTML、JSON 互转', () => {
  const source = '# 标题\n\n段落 **粗** *斜* ~~删~~ `码`\n\n- 一\n- 二\n\n1. 甲\n\n> 引用\n\n```js\nlet a\n```\n\n---\n\n| a | b |\n| - | - |\n| 1 | 2 |'
  const a = editor(source)
  const again = editor(a.getMarkdown())
  assert.deepEqual(again.doc, a.doc)
  assert.deepEqual(editor(a.getHTML(), 'html').getText(), a.getText())
  assert.deepEqual(R.createRichEditor({ extensions: [R.StarterKit, R.TableKit], content: a.doc }).doc, a.doc)
})

test('命令：标记、标题、列表、撤销', () => {
  const e = editor('甲乙\n\n丙')
  e.run(R.selectAll())
  assert.ok(e.run(R.toggleMark('bold')))
  assert.equal(e.getMarkdown().trim(), '**甲乙**\n\n**丙**')
  assert.ok(e.isActive('bold'))
  e.run(R.undo())
  assert.equal(e.getMarkdown().trim(), '甲乙\n\n丙')
  e.run(R.toggleList('bulletList', 'listItem'))
  assert.equal(e.getMarkdown().trim(), '- 甲乙\n- 丙')
  // 选中整个文档时没有可以提出来的列表项，官方也是这样。
  assert.equal(e.can(R.liftListItem('listItem')), false)
  e.run(R.setTextSelection(3))
  assert.equal(e.can(R.liftListItem('listItem')), true)
})

test('字数上限', () => {
  const e = editor('', 'markdown', { plugins: [R.characterCount({ limit: 3 })] })
  e.run(R.insertText('ab'))
  e.run(R.insertText('cdef'))
  assert.ok(e.getText().length <= 3, e.getText())
})

test('块树：没有变的块保留编号，表格的下级是格子', () => {
  const e = editor('甲\n\n乙\n\n| a | b |\n| - | - |\n| 1 | 2 |')
  const core = coreOf(e)
  const tree = new Blocks(core.state.doc)
  const [first, second, table] = tree.of(DOC)
  assert.equal(tree.of(table.id).length, 4)
  core.dispatch(core.state.tr.insertText('新', 1))
  tree.sync(core.state.doc)
  const after = tree.of(DOC)
  assert.equal(after[0].id, first.id)
  assert.notEqual(after[0].node, first.node)
  assert.equal(after[1], second)
  assert.equal(tree.pos(second.id), 4)
  assert.equal(tree.textAt(4 + 1)?.id, second.id)
})

const face: Face = { size: 10, family: null, weight: undefined, spacing: 0, lineHeight: 20, align: 'left', transform: null }
const run = (doc: number, text: string, more: Partial<Run> = {}): Run => ({
  doc,
  docSize: text.length,
  text,
  face,
  before: 0,
  after: 0,
  width: 0,
  height: 0,
  ...more,
})

test('排行：英文按词、汉字按字，标点不放行首，长词拆开', () => {
  const lines = (text: string, width: number) => {
    const flow = new Flow([run(0, text)], face, width)
    return flow.lines.map((l) => text.slice(l.from, l.to))
  }
  assert.deepEqual(lines('aa bb cc', 26), ['aa bb ', 'cc'])
  assert.deepEqual(lines('一二三四五', 30), ['一二三', '四五'])
  assert.deepEqual(lines('一二三，四', 30), ['一二', '三，四'])
  assert.deepEqual(lines('abcdefgh', 20), ['abcd', 'efgh'])
  assert.deepEqual(lines('a\nb', 100), ['a', 'b'])
})

test('排行：点哪里得到哪个位置，光标画回同一个地方', () => {
  const flow = new Flow([run(0, 'aa bb '), run(6, 'cc dd', { before: 4, after: 4 })], face, 40)
  for (let doc = 0; doc <= 11; doc++) {
    const box = flow.caret(doc, false)
    assert.equal(flow.hit(box.x + 0.1, box.y + 5).pos, doc)
  }
  assert.equal(flow.rects(1, 9).length, flow.lines.length)
})

test('小段：标记、装饰、空段落', () => {
  const core = coreOf(editor('a **b** c'))
  const node = core.state.doc.firstChild!
  const pieces = piecesOf(node, 1, [], [], () => false)
  assert.deepEqual(
    pieces.map((p: any) => [p.doc, p.text]),
    [
      [0, 'a '],
      [2, 'b'],
      [3, ' c'],
    ],
  )
  const empty = coreOf(editor('')).state.doc.firstChild!
  assert.deepEqual(
    piecesOf(empty, 1, [], [], () => false),
    [{ kind: 'fill', doc: 0 }],
  )
})

test('拖动：段落换位置；列表唯一的一项拖走，列表也不留下', () => {
  const e = editor('甲\n\n乙\n\n- 丙')
  const core = coreOf(e)
  const tree = new Blocks(core.state.doc)
  const boxes = new Map([...tree.all()].map((b, i) => [b.id, { x: 0, y: i * 20, width: 100, height: 20 }]))
  const slice = (range: [number, number]) => core.state.doc.slice(...range)
  const source = draggedRange(core.state, 0)
  const to = dropTarget(core.state, tree, (id) => boxes.get(id), { x: 5, y: 35 }, slice(source))
  assert.equal(to, 6)
  assert.equal(dropped(core.state, slice(source), to!, source)!.doc.textContent, '乙甲丙')
  const item = core.state.doc.content.size - core.state.doc.lastChild!.nodeSize + 1
  const moved = dropped(core.state, slice([item, item + 5]), 0, [item, item + 5])!
  assert.deepEqual(
    moved.doc.children.slice(0, 3).map((n) => n.type.name),
    ['bulletList', 'paragraph', 'paragraph'],
  )
})

const timed = (run: () => void) => {
  const start = performance.now()
  run()
  return performance.now() - start
}

test('Markdown：很长的一段写出得快，会变成链接的地方照样转义', () => {
  const long = editor('a.b:c x@y '.repeat(12_000), 'text')
  assert.ok(timed(() => long.getMarkdown()) < 1500)
  for (const text of ['看https://a.cn', 'www.a.cn', '中www.a.cn', 'x@y.com', 'a/x@y.com', '12. a', 'http://', 'a:b.c@d', '见 x@y.com。', 'xmpp:a@b.c/d'])
    assert.equal(editor(editor(text, 'text').getMarkdown()).getText(), text, text)
  assert.equal(editor('看https://a.cn', 'text').getMarkdown().trim(), '看https\\://a.cn')
})

test('嵌套几千层的 HTML、Markdown 也读得进来', () => {
  assert.ok(editor('>'.repeat(5000) + ' 甲').getText().includes('甲'))
  assert.ok(editor('<div>'.repeat(5000) + '甲', 'html').getText().includes('甲'))
})

test('排行：不从表情中间断开，小段很多时也快', () => {
  const text = '👨‍👩‍👧🇨🇳👍🏽'.repeat(3)
  const flow = new Flow([run(0, text)], face, 25)
  assert.ok(flow.lines.every((l) => /^(👨‍👩‍👧|🇨🇳|👍🏽)*$/u.test(text.slice(l.from, l.to))))
  // 语法着色的代码：一行几个小段，几千行。
  const runs = Array.from({ length: 16_000 }, (_, i) => run(i * 5, i % 4 === 3 ? 'abc;\n' : 'abcd '))
  assert.ok(timed(() => new Flow(runs, face, 0).drawn()) < 1500)
})

// 表格 ------------------------------------------------------------------------

const cell = (text: string, colspan = 1, rowspan = 1) => ({ type: 'tableCell', attrs: { colspan, rowspan }, content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }] })
const table = (...rows: any[][]) => editor({ type: 'doc', content: [{ type: 'paragraph' }, { type: 'table', content: rows.map((content) => ({ type: 'tableRow', content })) }, { type: 'paragraph' }] } as any, 'json')
const tableOf = (e: any) => {
  let found: any
  coreOf(e).state.doc.descendants((node, pos) => {
    if (node.type.name === 'table') found ??= { node, pos }
    return !found
  })
  return found
}
/** `a|b/c|d`；合并的格子在它占的每个位置都写一遍。 */
const grid = (e: any) => {
  const { node } = tableOf(e)
  const { map, width, height } = TableMap.get(node)
  return Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => node.nodeAt(map[y * width + x]).textContent).join('|')).join('/')
}
const cellAt = (e: any, x: number, y: number) => {
  const { node, pos } = tableOf(e)
  const { map, width } = TableMap.get(node)
  return pos + 1 + map[y * width + x]
}
const caretIn = (e: any, x: number, y: number) => e.run(R.setTextSelection(cellAt(e, x, y) + 2))
const pasteHtml = (e: any, html: string) => coreOf(e).paste('', html, false)
const press = (e: any, key: string) => coreOf(e).prop('handleKeyDown', (f) => f(coreOf(e).view, { key, keyCode: 0, preventDefault() {}, stopPropagation() {} }))

test('表格：粘贴合并过的格子，放在跨行跨列的格子上', () => {
  const merged = '<table><tr><td>P</td><td>Q</td></tr><tr><td>R</td><td rowspan="2">T</td></tr></table>'
  const a = table([cell('a'), cell('b')], [cell('c'), cell('d')])
  caretIn(a, 1, 1)
  assert.ok(pasteHtml(a, merged))
  assert.equal(grid(a), 'a|b|/c|P|Q/|R|T/||T')
  a.run(R.undo())
  assert.equal(grid(a), 'a|b/c|d')
  // 贴在跨行的格子中间：那一格切开，内容留在上面。
  const b = table([cell('a', 1, 2), cell('b')], [cell('c')])
  b.run({ command: 'setCellSelection', anchorCell: cellAt(b, 1, 1), headCell: cellAt(b, 1, 1) })
  assert.ok(pasteHtml(b, '<table><tr><td>P</td></tr></table>'))
  assert.equal(grid(b), 'a|b/a|P')
  const c = table([cell('a'), cell('b', 1, 2)], [cell('c')], [cell('d'), cell('e')])
  caretIn(c, 0, 1)
  assert.ok(pasteHtml(c, '<table><tr><td>P</td><td>Q</td></tr></table>'))
  assert.equal(grid(c), 'a|b/P|Q/d|e')
  // 选中的格子重复着填满，多出来的跨度剪掉。
  const d = table([cell('a'), cell('b'), cell('c')], [cell('d'), cell('e'), cell('f')])
  d.run({ command: 'setCellSelection', anchorCell: cellAt(d, 0, 0), headCell: cellAt(d, 2, 1) })
  assert.ok(pasteHtml(d, '<table><tr><td colspan="2" rowspan="3">P</td></tr><tr></tr><tr></tr></table>'))
  assert.equal(grid(d), 'P|P|P/P|P|P')
})

test('表格：合并到底的格子里按 Tab，光标到新的一行', () => {
  const e = table([cell('a')], [cell('b', 1, 2)], [])
  caretIn(e, 0, 1)
  press(e, 'Tab')
  assert.equal(grid(e), 'a/b/b/')
  assert.equal(coreOf(e).state.selection.$from.parent.textContent, '')
  assert.ok(tableAround(coreOf(e).state.selection.$from))
})

test('表格：选中所有的行或列时，能不能删和删不删得掉说的一样', () => {
  const e = table([cell('a'), cell('b')], [cell('c'), cell('d')])
  e.run({ command: 'setCellSelection', anchorCell: cellAt(e, 0, 0), headCell: cellAt(e, 1, 1) })
  for (const command of ['deleteRow', 'deleteColumn']) assert.deepEqual([e.can({ command }), e.run({ command })], [false, false])
})

test('表格：随机编辑后仍然是矩形，全部撤销回到开头', () => {
  let seed = 5
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const commands = 'addColumnBefore addColumnAfter deleteColumn addRowBefore addRowAfter deleteRow mergeCells mergeCells splitCell toggleHeaderColumn toggleHeaderRow toggleHeaderCell'.split(' ')
  for (let round = 0; round < 150; round++) {
    let n = 0
    const [w, h] = [1 + random(4), 1 + random(4)]
    const e = table(...Array.from({ length: h }, () => Array.from({ length: w }, () => cell(String.fromCharCode(97 + n++)))))
    const core = coreOf(e)
    const start = JSON.stringify(e.doc)
    let copied: any = null
    for (let i = 0; i < 15 && tableOf(e); i++) {
      const map = TableMap.get(tableOf(e).node)
      const any = () => cellAt(e, random(map.width), random(map.height))
      const kind = random(20)
      const letters = () => grid(e).replace(/[^a-z]/g, '').split('').sort().join('')
      if (kind < 6) e.run({ command: 'setCellSelection', anchorCell: any(), headCell: any() })
      else if (kind < 8) e.run(R.setTextSelection(any() + 2))
      else if (kind < 10) copied = core.state.selection.content()
      else if (kind < 12) copied && core.paste('', '', false, copied)
      else if (kind < 13) pasteHtml(e, '<table><tr><td colspan="2">P</td><td>Q</td></tr><tr><td>R</td><td>S</td><td rowspan="3">T</td></tr></table>')
      else if (kind < 15) {
        const row = random(2)
        const [before, size] = [letters(), row ? map.height : map.width]
        e.run({ command: row ? 'moveTableRow' : 'moveTableColumn', from: random(size), to: random(size), table: tableOf(e).pos })
        assert.equal(letters(), before)
      } else e.run({ command: commands[random(commands.length)] })
      core.state.doc.check()
      core.state.doc.descendants((node) => node.type.name !== 'table' || assert.equal(TableMap.get(node).problems, null))
    }
    while (e.undoDepth) e.run(R.undo())
    assert.equal(JSON.stringify(e.doc), start)
  }
})

const brief = (n: any): any => (n.type === 'text' ? n.text : n.type === 'image' ? '图' : `${n.type}(${(n.content || []).map(brief).join(',')})`)
const picture = { type: 'image', attrs: { src: 'a.png' } }
const p = (...content: any[]) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) })

test('图片是单独的一块，读的时候从文字里拆出来', () => {
  const read = (content: any, format?: any) => brief(editor(content, format).doc)
  assert.equal(read({ type: 'doc', content: [p('a ', { type: 'hardBreak' }, picture, ' b')] }, null), 'doc(paragraph(a),图,paragraph(b))')
  assert.equal(read({ type: 'doc', content: [p(picture)] }, null), 'doc(图)')
  assert.equal(read('<p><img src="a.png"></p><h1><a href="x"><img src="a.png"></a><br>题</h1>', 'html'), 'doc(图,图,paragraph(题))')
  assert.equal(read('<ul><li><p><img src="a.png"></p></li><li>甲<img src="a.png"></li></ul>', 'html'), 'doc(bulletList(listItem(paragraph(),图),listItem(paragraph(甲),图)))')
  const e = editor('a ![x](a.png) b\n\n- ![q](d.png "T")')
  assert.equal(brief(e.doc), 'doc(paragraph(a),图,paragraph(b),bulletList(listItem(paragraph(),图)))')
  assert.deepEqual(editor(e.getMarkdown()).doc, e.doc)
  const details = { type: 'doc', content: [{ type: 'details', content: [{ type: 'detailsSummary', content: [{ type: 'text', text: 's' }, picture] }, { type: 'detailsContent', content: [p('x')] }] }] }
  assert.equal(brief(R.createRichEditor({ extensions: [R.StarterKit, R.richExtension('details')], content: details }).doc), 'doc(details(detailsSummary(s),detailsContent(图,paragraph(x))))')
  const inline = R.createRichEditor({ extensions: [R.StarterKit.configure({ image: { inline: true } })], content: 'a ![x](a.png) b', format: 'markdown' })
  assert.equal(brief(inline.doc), 'doc(paragraph(a ,图, b))')
})

test('被拦下的改动、钩子里的改动、空的粘贴', () => {
  const seen: any[] = []
  let e: any
  const hook = new R.RichEditorPlugin('hook')
    .filterTransaction((tr: any) => {
      if (e && tr.docChanged) seen.push(e.getText(), e.run(R.insertText('z')))
      return e?.getText() !== '甲乙'
    })
    .handlePaste((slice: any) => (seen.push(slice), true))
  e = editor('甲', 'markdown', { plugins: [hook] })
  e.run(R.setTextSelection(2))
  assert.equal(e.run(R.insertText('乙')), true)
  assert.equal(e.run(R.insertText('丙')), false)
  assert.equal(e.getText(), '甲乙')
  assert.deepEqual(seen, ['甲', false, '甲乙', false])
  assert.ok(e.pasteText(''))
  assert.deepEqual(seen[4], {})
})

test('视图装饰跟着文档走，`style` 是 CSS 声明', () => {
  const View = () => null
  const e = editor('Plan', 'markdown', { plugins: [new R.RichEditorPlugin('refs')] })
  const list = () => (coreOf(e).state.plugins.find((x) => x.spec.hooks === 'refs')!.getState(coreOf(e).state) as any).list
  e.setDecorations('refs', [{ from: 5, kind: 'view', side: 1, view: View, spec: { key: 'r' } }, { from: 1, to: 3, attrs: { style: 'color: #f00; text-decoration: underline wavy red' } }])
  const { id } = list()[1]
  e.run(R.chain([R.setTextSelection(1), R.insertText('Go ')]))
  assert.deepEqual([list()[1].from, list()[1].id], [8, id])
  const { node } = coreOf(e).state.doc.childCount ? { node: coreOf(e).state.doc.firstChild! } : null!
  const pieces: any[] = piecesOf(node, 1, list(), [], () => false)
  assert.deepEqual(pieces.map((x) => x.text ?? x.kind), ['Go ', 'Pl', 'an', 'widget'])
  assert.deepEqual(pieces[1].styles, [{ color: '#f00', textDecorationLine: 'underline', textDecorationStyle: 'wavy', textDecorationColor: 'red' }])
  assert.throws(() => e.setDecorations('refs', [{ from: 1, kind: 'view' }]), TypeError)
})

test('HTML：white-space: pre-wrap 的块保留空白，不漏到旁边', () => {
  const lines = (html: string) => {
    const e = R.createRichEditor({ extensions: [R.StarterKit.configure({ trailingNode: false }), R.TableKit], content: html, format: 'html' })
    const out: string[] = []
    const visit = (n: any) => (n.type === 'paragraph' ? out.push((n.content || []).map((c: any) => c.text ?? '⏎').join('')) : n.content?.forEach(visit))
    visit(e.doc)
    return out
  }
  assert.deepEqual(lines('<p style="white-space: pre-wrap">   </p>'), ['   '])
  assert.deepEqual(lines('<p style="white-space: pre-wrap">\t</p>'), ['\t'])
  assert.deepEqual(lines('<p style="white-space: pre-wrap">  a  \n  b  </p>'), ['  a  ⏎  b  '])
  assert.deepEqual(lines('<div style="white-space: pre-wrap"><p>trail  </p></div>'), ['trail  '])
  assert.deepEqual(lines('<div style="white-space: pre-wrap"><p>   </p></div><p>  after  </p>'), ['   ', 'after'])
  assert.deepEqual(lines('<ul><li><span style="white-space: pre-wrap">Hello</span>\n      world</li></ul>'), ['Hello world'])
  for (const html of ['<div><span style="white-space: pre-wrap">  a  </span>\n    b</div>', '<span style="white-space: pre-wrap">  a  </span>\n    b', '<table><tbody><tr><td><span style="white-space: pre-wrap">  a  </span>\n    b</td></tr></tbody></table>']) assert.deepEqual(lines(html), ['  a  b'])
  assert.deepEqual(lines('<table style="white-space: pre-wrap;"><tbody><tr><td></td><td>   </td><td><p>   </p></td><td><p><span>   <br>   </span></p></td><td>  lead  </td></tr></tbody></table>'), ['', '', '   ', '   ⏎   ', '  lead  '])
})

// 跟进官方 0.12.0：下面的输入和期望值来自官方的测试，或者拿同一批内容在官方的程序上跑出来的结果 ------

const mdOf = (content: any, format: any = 'json') => editor(content, format).getMarkdown()
const one = (...content: any[]): any => ({ type: 'doc', content: [p(...content)] })
const bold = (text: string) => ({ type: 'text', text, marks: [{ type: 'bold' }] })

test('Markdown：格式边上有空格、标点、换行，写出去再读回来还是原样', () => {
  const same = (doc: any, markdown: string) => {
    assert.equal(mdOf(doc), markdown)
    assert.equal(mdOf(markdown, 'markdown'), markdown)
  }
  // 写在两头的特殊空格留在格式外面。
  assert.equal(mdOf('**&#160;Plan&#12288;**', 'markdown'), '\u00a0**Plan**\u3000\n')
  assert.equal(mdOf('pla&#110;**&#160;A**', 'markdown'), 'plan\u00a0**A**\n')
  // 粗体以标点结尾，后面紧跟着字。
  same(one(bold('计划。'), '明天'), '**计划。**&#26126;天\n')
  // 格式里的换行、空行。
  const lines = one(bold('Plan'), { type: 'hardBreak', marks: [{ type: 'bold' }] }, bold('Next'))
  assert.deepEqual(editor(mdOf(lines)).doc, editor(lines, 'json').doc)
  same(one(bold('Plan\nNext'), ' x'), '**Plan\nNext** x\n')
  same(one(bold('Plan\n\nNext')), '**Plan\n&#10;Next**\n')
})

test('Markdown：中文标点旁边的粗体，单个波浪号，后面是中文标点的网址', () => {
  const html = (markdown: string) => editor(markdown).getHTML()
  assert.equal(html('**注意：**请看'), '<p><strong>注意：</strong>请看</p>')
  assert.equal(html('**计划。**😀'), '<p><strong>计划。</strong>😀</p>')
  assert.equal(html('1~3天或5~7天'), '<p>1~3天或5~7天</p>')
  assert.equal(html('~~旧~~'), '<p><s>旧</s></p>')
  assert.ok(html('见 https://example.com。下一句').includes('href="https://example.com"'))
})

test('Markdown：折叠块写成 `<details>`，读回来一样', () => {
  const details = (content: string) => R.createRichEditor({ extensions: [R.StarterKit, R.TableKit, R.Details], content, format: 'markdown' })
  const source = '<details>\n<summary>Build logs</summary>\n\n- Build succeeded\n- Tests passed\n\n</details>\n'
  const e = details(source)
  assert.equal(brief(e.doc), 'doc(details(detailsSummary(Build logs),detailsContent(bulletList(listItem(paragraph(Build succeeded)),listItem(paragraph(Tests passed))))))')
  assert.equal(e.getMarkdown(), source)
  assert.equal(details(source.replace('<details>', '<details open>')).getMarkdown(), source.replace('<details>', '<details open>'))
  // 没有折叠块的编辑器照旧，套着的也能读。
  assert.ok(!JSON.stringify(editor(source).doc).includes('details"'))
  const nested = '<details>\n<summary>a</summary>\n\n<details>\n<summary>b</summary>\n\nx\n\n</details>\n\n</details>\n'
  assert.equal(details(nested).getMarkdown(), nested)
  const start = performance.now()
  for (const text of ['<details>'.repeat(20_000), '<details>\n\n'.repeat(5000) + 'x']) details(text)
  assert.ok(performance.now() - start < 2000)
})

test('表格：列宽写到跨列的格子上，太宽、太细的数字收一收', () => {
  const widths = (html: string) => {
    const out: any[] = []
    coreOf(editor(html, 'html')).state.doc.descendants((n) => void (n.type.name.startsWith('table') && 'colwidth' in n.attrs && out.push(n.attrs.colwidth)))
    return out
  }
  assert.deepEqual(widths('<table><colgroup><col width="100"><col width="200"><col width="300"></colgroup><tr><td colspan="2">a</td><td>b</td></tr></table>'), [[100, 200], [300]])
  assert.deepEqual(widths('<table><colgroup><col><col width="200"></colgroup><tr><td colspan="3">a</td><td>b</td></tr></table>'), [[0, 200, 0], null])
  assert.deepEqual(widths('<table><colgroup><col width="1e308"><col width="1e-308"><col width="33.333333333333336"><col width="50%"></colgroup><tr><td>a</td><td>b</td><td>c</td><td>d</td></tr></table>'), [[1_000_000], null, [33.33], null])
})

test('表格：几个字就要出几十亿格的内容，不会卡死，内容还在', () => {
  const start = performance.now()
  for (const e of [
    editor(`<table>${'<tr><td colspan="1000">x</td><td colspan="1000">y</td></tr>'.repeat(2000)}</table>`, 'html'),
    editor(`|${'a|'.repeat(1000)}\n|${'-|'.repeat(1000)}\n${'|b|\n'.repeat(3000)}`),
    table([cell('a', 1e300, 1e300)], [cell('b')]),
  ]) {
    const { pos } = tableOf(e)
    e.run(R.setTextSelection(pos + 4))
    for (const command of ['addRowAfter', 'addColumnAfter', 'deleteRow', 'deleteColumn', 'splitCell', 'fixTables']) assert.equal(e.run({ command }), false, command)
    assert.ok(e.run(R.insertText('z')))
    assert.ok(e.getText().includes('z'))
  }
  const e = table([cell('a'), cell('b')])
  assert.equal(e.run(R.insertTable({ rows: 2000, cols: 2000 })), false)
  // 要多出几千行的格子当普通内容贴进来，几行的照样加行。
  caretIn(e, 0, 0)
  pasteHtml(e, '<table><tr><td rowspan="3000">P</td></tr></table>')
  assert.equal(tableOf(e).node.childCount, 1)
  e.run(R.undo())
  caretIn(e, 0, 0)
  pasteHtml(e, '<table><tr><td rowspan="3">P</td></tr></table>')
  assert.equal(grid(e), 'P|b/P|/P|')
  // 剪贴板里写着套了几万层。
  const deep = editor('a')
  pasteHtml(deep, `<p data-pm-slice="1 1 ${JSON.stringify(Array(20_000).fill(['blockquote', null]).flat()).replace(/"/g, '&quot;')}">x</p>`)
  assert.ok(performance.now() - start < 4000)
})

test('表格：贴到合并的格子中间，每一格都切对', () => {
  const square = '<table><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></table>'
  const e = table([cell('a'), cell('b'), cell('c')], [cell('A', 2, 2), cell('B', 1, 2)], [])
  caretIn(e, 1, 0)
  assert.ok(pasteHtml(e, square))
  assert.equal(grid(e), 'a|1|2/A|3|4/||')
  assert.equal(TableMap.get(tableOf(e).node).problems, null)
})

test('列表：选中一整条再关掉列表，只提出这一条；选中的分隔线照样提出来', () => {
  const li = (...content: any[]) => ({ type: 'listItem', content })
  const ul = (...content: any[]) => ({ type: 'bulletList', content })
  const toggled = (content: any, pos: number) => {
    const e = editor({ type: 'doc', content: [content] } as any, 'json')
    e.run(R.setNodeSelection(pos))
    assert.ok(e.run(R.toggleList('bulletList', 'listItem')))
    return [brief(e.doc), e.selection.type]
  }
  const three = ul(li(p('ab')), li(p('c')), li(p('d')))
  assert.deepEqual(toggled(three, 1), ['doc(paragraph(ab),bulletList(listItem(paragraph(c)),listItem(paragraph(d))),paragraph())', 'text'])
  assert.deepEqual(toggled(three, 7), ['doc(bulletList(listItem(paragraph(ab))),paragraph(c),bulletList(listItem(paragraph(d))),paragraph())', 'text'])
  assert.deepEqual(toggled(ul(li(p('x'), ul(li(p('a'), { type: 'horizontalRule' })))), 10), ['doc(bulletList(listItem(paragraph(x))),paragraph(a),horizontalRule(),paragraph())', 'node'])
})

test('列表：条目直接放在文档下面、前面是分隔线时，命令不做也不出错', () => {
  const make = (nodes: any[], content: any[]) => R.createRichEditor({ schema: R.defineSchema({ nodes: [...nodes, ['paragraph', { content: 'text*' }], ['text', {}]], marks: [] }), content: { type: 'doc', content } })
  const li = (text: string) => ({ type: 'listItem', content: [text ? p(text) : { type: 'paragraph' }] })
  for (const [items, at] of [[[li('')], 2], [[li('a'), li('')], 7], [[li('a'), li('b')], 7]] as [any[], number][]) {
    const e = make([['doc', { content: 'listItem+' }], ['listItem', { content: 'paragraph+' }]], items)
    e.run(R.setTextSelection(at))
    for (const command of [R.liftListItem('listItem'), R.sinkListItem('listItem'), ...(items.at(-1).content[0].content ? [] : [R.splitListItem('listItem')])]) assert.deepEqual([e.can(command), e.run(command)], [false, false], command.command)
  }
  const nodes = [['doc', { content: 'list+' }], ['list', { content: '(hr | item)+' }], ['item', { content: '(paragraph | list)+' }], ['hr', {}]]
  const item = (text: string) => ({ type: 'item', content: [p(text)] })
  const wrapped = (before: any, at: number) => {
    const e = make(nodes, [{ type: 'list', content: [before, item('p')] }])
    e.run(R.setTextSelection(at))
    return [e.can(R.wrapInList('list')), e.run(R.wrapInList('list')), brief(e.doc)]
  }
  assert.deepEqual(wrapped({ type: 'hr' }, 4), [false, false, 'doc(list(hr(),item(paragraph(p))))'])
  assert.deepEqual(wrapped(item('a'), 8), [true, true, 'doc(list(item(paragraph(a),list(item(paragraph(p))))))'])
})

test('输入规则：一次提交一长串、盖掉选中的字，后面的字都还在', () => {
  const typed = (text: string, from: number, to: number, input: string) => {
    const e = R.createRichEditor({ extensions: [R.StarterKit.configure({ image: { inline: true } })], content: text, format: 'text' })
    assert.ok(coreOf(e).prop('handleTextInput', (f) => f(coreOf(e).view, from, to, input)))
    return coreOf(e).state.doc.textBetween(0, coreOf(e).state.doc.content.size, '', '*')
  }
  assert.equal(typed('hello world', 1, 1, '![a](b)'), '*hello world')
  assert.equal(typed('x hello', 3, 3, '![😀](b)'), 'x *hello')
  assert.equal(typed('![a hello', 4, 4, '](b)'), '* hello')
  assert.equal(typed('![a](bxyz after', 7, 10, ')'), '* after')
  assert.equal(typed('x xyz after', 3, 6, '![a](b)'), 'x * after')
})

test('字数上限：粘贴的内容不从表情中间断开', () => {
  const pasted = (limit: number, html: string) => {
    const e = editor('', 'markdown', { plugins: [R.characterCount({ limit })] })
    e.pasteHTML(html)
    return e.getText()
  }
  assert.equal(pasted(2, '<p>a😀b</p>'), 'a')
  assert.equal(pasted(3, '<p>a😀b</p>'), 'a😀')
  assert.equal(pasted(2, '<p>a</p><p>😀</p>').trim(), 'a')
})

test('位置：越界的选区收进文字里，倒过来的范围不做', () => {
  const e = editor('Hello')
  const selected = (...at: [number, number?]) => (assert.equal(e.run(R.setTextSelection(...at)), true), [e.selection.anchor, e.selection.head])
  assert.deepEqual([selected(0, 99), selected(99, 2), selected(99)], [[1, 6], [6, 2], [6, 6]])
  e.run(R.insertText('!'))
  assert.equal(e.getText(), 'Hello!')
  for (const command of [R.cut({ from: 5, to: 2 }, 6), R.deleteRange({ from: 5, to: 2 }), R.insertContentAt({ from: 5, to: 2 }, 'X')]) assert.equal(e.run(command), false)
  for (const step of [{ stepType: 'replace', from: 5, to: 2 }, { stepType: 'addMark', mark: { type: 'bold' }, from: 5, to: 2 }, { stepType: 'replaceAround', from: 0, to: 8, gapFrom: 6, gapTo: 1, insert: 0 }]) assert.throws(() => e.dispatch({ steps: [step] }), RangeError)
  assert.equal(e.getText(), 'Hello!')
})

test('查找：只替换范围里的，倒过来的范围什么都找不到', () => {
  const make = (range: [number, number] | null) => {
    const e = editor('cat cat cat', 'markdown', { plugins: [R.search()] })
    e.run(R.setTextSelection(1, 4))
    e.run(R.setSearchState({ search: 'cat', replace: 'dog' }, range && { from: range[0], to: range[1] }))
    return e
  }
  const e = make([5, 8])
  assert.equal(e.run(R.replaceCurrent()), false)
  assert.ok(e.run(R.replaceNextNoWrap()))
  assert.deepEqual([e.getText(), e.selection.anchor, e.selection.head], ['cat cat cat', 5, 8])
  assert.ok(e.run(R.replaceCurrent()))
  assert.equal(e.getText(), 'cat dog cat')
  const back = make([8, 5])
  for (const command of [R.findNext(), R.findPrev(), R.replaceNext(), R.replaceAll()]) assert.equal(back.run(command), false)
})

test('撤销：`depth` 很小时，丢掉的步骤不再留着', () => {
  for (const depth of [0, 1, 2]) {
    const e = R.createRichEditor({ extensions: [R.StarterKit.configure({ undoRedo: { depth } })], content: 'x\n\ny', format: 'markdown' })
    // 两段轮着写，每次都单独算一步。
    for (let i = 0; i < 100; i++) {
      e.run(R.insertContentAt(i % 2 ? e.doc.content[0].content[0].text.length + 3 : 1, 'a'))
      let events = 0
      ;(coreOf(e).state as any).history$.done.items.forEach((item: any) => void (item.selection && events++))
      assert.equal(events, e.undoDepth)
      assert.ok(e.undoDepth <= depth + 20)
    }
    const kept = e.undoDepth
    let undone = 0
    while (e.run(R.undo())) undone++
    assert.equal(undone, kept)
  }
})

test('图片：宽高写进 HTML', () => {
  for (const html of ['<img src="a.png" width="120">', '<img src="a.png" alt="A" title="T" width="120" height="50%">', '<img src="a.png">']) assert.equal(editor(html, 'html').getHTML(), html)
  assert.equal(editor({ type: 'doc', content: [{ type: 'image', attrs: { src: 'a.png', width: 120, height: 80.5 } }] } as any, 'json').getHTML(), '<img src="a.png" width="120" height="80.5">')
})

/** 挂上编辑器；`back` 是按一次退格。 */
const mounted = (t: any, session: any) => {
  const node: any = root((dispose) => (t.after(dispose), batch(() => RichEditor({ editor: session }))))
  const nodes: Node[] = []
  walk(typeof node === 'function' ? (node as any)() : node, (n: Node) => void nodes.push(n))
  const field: any = nodes.find((n) => n.tag === 'input')
  field.own ??= { typed: String(field.props.value), shown: String(field.props.value), focus: true, selection: null, caret: null }
  emit(field, 'onFocus', {})
  const put = (value: string) => fields.input(field, { value, cursor: value.length })
  return { type: (text: string) => put(field.own.typed + text), back: () => put(field.own.typed.slice(0, -1)) }
}
const concealed = (markdown: string, ranges: [number, number][]) => {
  const e = editor(markdown, 'text', { plugins: [new R.RichEditorPlugin('syntax')] })
  e.setDecorations('syntax', ranges.map(([from, to]) => ({ kind: 'inline', from, to, attrs: { style: 'color: #f00; Display: none' } })))
  return e
}

test('装饰：`display: none` 藏起来的字不画，光标一步跨过去', () => {
  const e = concealed('**Plan**', [[1, 3], [7, 9]])
  const { state } = coreOf(e)
  const list = state.plugins.flatMap((x: any) => (x.props.decorations?.call(x, state)?.list || []))
  const pieces: any[] = piecesOf(state.doc.firstChild!, 1, list, [], () => false)
  assert.deepEqual(pieces.map((x) => [x.kind, x.doc, x.text ?? x.size]), [['hidden', 0, 2], ['text', 2, 'Plan'], ['hidden', 6, 2]])
  const face: Face = { size: 10, family: null, weight: null, spacing: 0, lineHeight: 20, align: 'left', transform: null }
  const flow = new Flow(pieces.map((x): Run => ({ doc: x.doc, docSize: x.size ?? x.text.length, text: x.text ?? '', face, before: 0, after: 0, width: 0, height: 0 })), face, 200)
  assert.deepEqual([flow.caret(0).x, flow.caret(2).x], [0, 0])
  assert.equal(flow.caret(6).x, flow.caret(8).x)
  assert.equal(flow.hit(0, 5).pos, 2)
  // 后写的 `display` 说了算；整段都藏起来时还有放光标的地方；不把表情切成两半。
  const shown = (style: string, from = 0, to = 2, text = 'ab') => piecesOf(coreOf(editor(text)).state.doc.firstChild!, 0, [{ kind: 'inline', from, to, attrs: { style } } as any], [], () => false).map((x) => x.kind).join()
  assert.equal(shown(' DISPLAY : None !important ; color: #f00'), 'hidden,fill')
  assert.equal(shown('display: none; display: flex'), 'text')
  assert.equal(shown('x-display: none'), 'text')
  assert.equal(shown('display: none', 0, 1, '😀'), 'text')
})

test('装饰：退格删的是看得见的字，藏起来的字挡不住两段接起来', (t) => {
  const e = concealed('**Plan**', [[1, 3], [7, 9]])
  const view = mounted(t, e)
  e.run(R.setTextSelection(9))
  view.back()
  assert.equal(e.getText(), '**Pla**')
  e.run(R.setTextSelection(3))
  view.back()
  assert.equal(e.getText(), '**Pla**')
  const two = concealed('ab\n**cd** e', [[5, 7], [9, 11]])
  const other = mounted(t, two)
  two.run(R.setTextSelection(7))
  other.back()
  assert.equal(two.getText(), 'ab**cd** e')
})
