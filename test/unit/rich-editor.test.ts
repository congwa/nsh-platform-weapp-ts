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
