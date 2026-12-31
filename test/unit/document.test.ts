// 文档：流式补全、层数和表格的上限、中文旁边的强调和网址、图片怎么排。输入和结果多数取自官方的测试。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import { highlight, languageOf, loadLanguage } from '../../src/runtime/base/code/index.ts'
import { besideCjk } from '../../src/runtime/base/document/cjk.ts'
import { parseHtml, parseMarkdown, spanOf } from '../../src/runtime/base/document/index.ts'
import { gfmTree } from '../../src/runtime/base/document/markdown.ts'
import { repairStreaming } from '../../src/runtime/base/document/streaming.ts'
import { TextView } from '../../src/runtime/base/text-view/index.ts'
import { emit, walk, type Node } from '../../src/runtime/core/node.ts'
import { batch, root } from '../../src/runtime/core/reactive.ts'
import { sheetOf } from '../../src/runtime/core/tree.ts'
import { part } from '../../src/runtime/base/parts.ts'

test('流式：围栏那一行先不显示时，前面写完的行原样留着', () => {
  for (const [source, expected] of [
    ['#\n```py', '#\n'], ['Title\n---\n```py', 'Title\n---\n'], ['Intro **bold\n```py', 'Intro **bold**'],
    ['```py\nx\n``', '```py\nx\n'], ['````\nx\n```', '````\nx\n'], ['~~~\nx\n~', '~~~\nx\n'], ['```py\nx\n``\n', '```py\nx\n``\n'],
  ]) assert.equal(repairStreaming(source), expected, JSON.stringify(source))
  for (const [ended, held] of [
    ['```\n`\n', '`'], ['```\nx\n``\n`\n', '``'], ['~~~~\n~\n~~~\n', '~~'], ['> ```\n> `\n', '> `'], ['```py\n', '`'],
    ['Intro\n\n```py\n', '``'], ['```\nx  \n\n\n', '`'], ['**a\n\n', '```py'], ['> **a\n>\n', '```py'], ['**a\n', '```py'],
  ]) {
    assert.equal(repairStreaming(ended + held), repairStreaming(ended), JSON.stringify(ended + held))
    assert.deepEqual(parseMarkdown(ended + held, { streaming: true } as any), parseMarkdown(ended, { streaming: true } as any))
  }
  const kept = '```' + '\n`'.repeat(20_000) + '\n'
  assert.equal(repairStreaming(kept + '`'), kept)
})

const depth = (blocks: any[]): number => Math.max(0, ...blocks.map((b) => (b.type === 'custom' ? 1 + depth(b.children || []) : 0)))
test('Markdown：套得太深的容器、不认识的标签当文字', () => {
  const note = [{ name: 'note', container: 'note' }] as any
  const nested = (n: number) => {
    const fences = Array.from({ length: n }, (_, i) => ':'.repeat(3 + n - i))
    return `${fences.map((f) => `${f}note\n`).join('')}deep\n${fences.reverse().map((f) => `${f}\n`).join('')}after\n`
  }
  for (const [n, read] of [[3, 3], [32, 32], [40, 32]]) {
    const { blocks } = parseMarkdown(nested(n), null, note)
    assert.equal(depth(blocks), read)
    assert.ok(JSON.stringify(blocks).includes('deep'))
    assert.deepEqual(blocks[blocks.length - 1], { type: 'paragraph', content: [{ type: 'text', text: 'after' }] })
  }
  assert.equal(depth(parseMarkdown(':::note\n'.repeat(5000), null, note).blocks), 32)
  assert.ok(depth(parseMarkdown((':::note\n'.repeat(20) + '<x>\n').repeat(20), null, note).blocks) <= 32)
  const headings = (n: number) => {
    const { blocks } = parseMarkdown('<x>\n# a\n'.repeat(n))
    return [blocks.filter((b) => b.type === 'heading').length, blocks.length]
  }
  assert.deepEqual(headings(10), [10, 20])
  const [read, all] = headings(500)
  assert.ok(read >= 20 && read <= 32, String(read))
  // 剩下的是一段，原样。
  assert.equal(all, 2 * read + 1)
})

test('表格：有一行很宽时，短的行不补到一样宽', () => {
  const markdown = (columns: number, rows: number): any => parseMarkdown(`${'|a'.repeat(columns)}\n${'|-'.repeat(columns)}\n${'|b|\n'.repeat(rows)}`).blocks[0]
  assert.equal(markdown(3, 1).rows[0].length, 3)
  assert.equal(markdown(65, 1).rows[0].length, 65)
  const wide = markdown(1000, 1000)
  assert.equal(wide.head.length, 1000)
  assert.ok(wide.rows.every((r: any) => r.length === 1))
  const html = (n: number) => (parseHtml(`<table><tr>${'<td colspan="64"></td>'.repeat(n)}</tr><tr><td>a</td><td>b</td></tr></table>`).blocks[0] as any).rows.map((r: any) => r.map(spanOf))
  assert.deepEqual(html(1), [[64], Array(64).fill(1)])
  assert.deepEqual(html(2), [[64, 64], [1, 1]])
  const shown = spans(parseMarkdown(`${'|a'.repeat(100)}\n${'|-'.repeat(100)}\n|b|`))
  assert.deepEqual(shown.slice(100), ['1 / span 1', '2 / span 99'])
})

/** 树里每一段：格式名和文字。 */
const reads = (source: string): string[] => {
  const out: string[] = []
  const visit = (nodes: any[], within: string) => nodes.forEach((n) => (n.children ? visit(n.children, `${within}${/^(root|paragraph|table.*)$/.test(n.type) ? '' : `${n.type}:`}`) : out.push(within + (n.value ?? n.url))))
  visit([gfmTree(source)], '')
  return out
}
test('中文旁边的强调：网址、代码、链接后面的也认得出', () => {
  const url = 'https://a.dev/文档'
  for (const [source, expected] of [
    ['**注意：**请看', ['strong:注意：', '请看']],
    ['这是*「重点」*吗', ['这是', 'emphasis:「重点」', '吗']],
    ['~~删除：~~了', ['delete:删除：', '了']],
    [`见 **${url}**, ok`, ['见 ', `strong:link:${url}`, ', ok']],
    [`见 ~~${url}~~, ok`, ['见 ', `delete:link:${url}`, ', ok']],
    [`[**${url}**](${url})`, [`link:strong:${url}`]],
    ['`https://a.dev`**重点**', ['https://a.dev', 'strong:重点']],
    ['`https://a.dev`**「重点」**', ['https://a.dev', 'strong:「重点」']],
    ['[https://a.dev](https://a.dev)**「重点」**', ['link:https://a.dev', 'strong:「重点」']],
    ['[**https://a.dev**](https://a.dev)**，请看**', ['link:strong:https://a.dev', 'strong:，请看']],
    ['[跳转](/go?to=https://a.dev)**「重点」**', ['link:跳转', 'strong:「重点」']],
    ['![图](/img?src=https://a.dev/b.png)**「重点」**', ['/img?src=https://a.dev/b.png', 'strong:「重点」']],
    ['[跳转](/go "见 https://a.dev")**「重点」**', ['link:跳转', 'strong:「重点」']],
    ['`a\nb`**注意：**请看`c`', ['a\nb', 'strong:注意：', '请看', 'c']],
    ['`a\nb` 和 `https://a.dev`**「重点」**', ['a\nb', ' 和 ', 'https://a.dev', 'strong:「重点」']],
    ['| https://a.dev | **「重点」** |\n| --- | --- |\n', ['link:https://a.dev', 'strong:「重点」']],
    ['| a | b |\n| --- | --- |\n| https://a.dev | **「重点」** |', ['a', 'b', 'link:https://a.dev', 'strong:「重点」']],
    ['以**https://**开头，见**http://a_b/**这里', ['以', 'strong:https://', '开头，见', 'strong:http://a_b/', '这里']],
    ['链接以https://**（不是http）**开头', ['链接以https://', 'strong:（不是http）', '开头']],
    ['1~3天或5~7天', ['1~3天或5~7天']],
    ['见 https://example.com。下一句', ['见 ', 'link:https://example.com', '。下一句']],
    ['中_“x”_中', ['中_“x”_中']],
  ] as [string, string[]][]) assert.deepEqual(reads(source), expected, source)
  // 地址里的标点留着，不确定是不是链接时也一样。
  assert.deepEqual((parseMarkdown('$a$ [x](https://a.dev/文档，后)') as any).blocks[0].content.at(-1).url, 'https://a.dev/文档，后')
  assert.deepEqual((parseMarkdown('[x]\n\n[x]: https://a.dev/文档，后') as any).blocks[0].content[0].url, 'https://a.dev/文档，后')
})

test('裸网址到中文结束，出了代码、链接、标签、格子就不算它的', () => {
  /** `|` 是网址结束的位置。 */
  const check = (source: string, expected = source, mark = '|') => assert.equal(besideCjk(source).replaceAll('\uFDD0', '').replaceAll('\u1680', mark), expected)
  check('https://a.dev中https://b.dev。', 'https://a.dev|中https://b.dev|。')
  check('来源：https://x.dev**。', '来源：https://x.dev**|。')
  check('以 https://开头', '以 https://|开头')
  check('https://zh.wikipedia.org/wiki/中文，然后', 'https://zh.wikipedia.org/wiki/中文|，然后')
  for (const same of [
    '[存档](https://b.dev/2020/https://a.dev)，请看', '![[图](/a)](https://a.dev/b.png)**「重点」**', '<a href=\'https://a.dev\'>请看</a>', '<img src="https://a.dev/b.png"/>请看',
    'https://a.dev/a[0](b)，请看', '$5 https://a.dev/`中文', '<https://a.dev/中文>', '[a]: https://a.dev/中文', 'xhttps://a.dev中', '中www.a.dev很好',
  ]) check(same)
  check('[https://a.dev/a[0]](https://a.dev/a[0])，请看', '[https://a.dev/a[0]](https://a.dev/a[0])|，请看')
  check('`a\nb` 和 `https://a.dev`**「重点」**', '`a\nb` 和 `https://a.dev|`**「重点」**')
  check('[a](/`b) https://a.dev，见 `c`', '[a](/`b) https://a.dev|，见 `c`')
  check('|https://a.dev|重点，|\n|---|---|', '|https://a.dev@|重点，|\n|---|---|', '@')
  check('> |a|b|\r\n> |---|:-:|\r\n> |https://a.dev|重点，|', '> |a|b|\r\n> |---|:-:|\r\n> |https://a.dev@|重点，|', '@')
  check('-|-\nhttps://a.dev/|。下一句', '-|-\nhttps://a.dev/@|。下一句', '@')
  check('|[a\\|b](/c?d=https://a.dev)，|\n|---|')
  check('https://a.dev/|，', 'https://a.dev/|@，', '@')
})

test('标题后面的列表：里面没有写完的块到这一项为止', () => {
  const kinds = (source: string) => parseMarkdown(source).blocks.map((b: any) => (b.type === 'list' ? (b.ordered ? 'ordered' : 'bullets') : b.type))
  for (const [before, first] of [['# a\n', 'heading'], ['a\n# b\n', 'heading'], ['- a\n# b\n', 'heading'], ['- a\n```\nx\n```\n', 'codeBlock']]) {
    assert.deepEqual(kinds(`${before}2. \`\`\`\n- z`).slice(-3), [first, 'ordered', 'bullets'], before)
  }
  for (const line of ['<b>Note</b>', '<https://x.y> b', '<a href="u">b</a> c', '< b', '<!-- c -->', '<pre>a</pre>']) {
    assert.deepEqual(kinds(`a\n\n${line}\n\`\`\`\nx\n\`\`\`\n- \`\`\`\n1. z`).slice(-3), ['codeBlock', 'bullets', 'ordered'], line)
  }
  // 没有关的 HTML 一直到空行。
  assert.notEqual(kinds('- a\n<div>\n```\n```\n- ```\n1. z').at(-1), 'ordered')
})

test('代码：JSON 的键和文字的值分得开', async () => {
  await loadLanguage(languageOf('json'))
  const source = '{"name": "value", "a\\nb": {"in": ["item", {"deep": "end"}]}, "n": 1}'
  const tokens = new Map(highlight(languageOf('json'), source)[0].map(([from, to, name]) => [source.slice(from, to), name]))
  for (const key of ['name', 'in', 'deep', 'n']) assert.equal(tokens.get(`"${key}"`), 'attr', key)
  for (const value of ['value', 'item', 'end']) assert.equal(tokens.get(`"${value}"`), 'string', value)
  assert.equal(tokens.get('1'), 'number')
})

const nodesOf = (props: any): Node[] => {
  const nodes: Node[] = []
  walk(root(() => batch(() => TextView(props))) as any, (n: Node) => void nodes.push(n))
  return nodes
}
const spans = (document: any) => nodesOf({ document }).map((n) => sheetOf(n).gridColumn).filter((c) => c && c !== '1 / -1')
const imagesOf = (props: any) => nodesOf(props).filter((n) => n.tag === 'image')

test('图片：一张单独占一块，几张排在一行里', () => {
  const pair = imagesOf({ html: '<p><img src="https://x.y/a.png" width="21" height="21"><a href="https://x.y"><img src="https://x.y/b.png" width="40" height="10"></a></p>' })
  assert.equal(pair.length, 2)
  for (const image of pair) {
    assert.equal(image.parent.parent.tag, 'text')
    assert.equal(sheetOf(image.parent).display, 'inline-flex')
  }
  assert.deepEqual(pair.map((n) => [sheetOf(n).width, sheetOf(n).aspectRatio, sheetOf(n).maxWidth]), [[21, 1, '100%'], [40, 4, '100%']])
  const [alone] = imagesOf({ markdown: '[![a](https://x.y/a.png)](https://x.y)' })
  assert.notEqual(alone.parent.parent.tag, 'text')
  assert.equal(sheetOf(alone.parent.parent).alignItems, 'flex-start')
  const cell = imagesOf({ html: '<table><tr><td><img src="https://x.y/a.png" width="20" height="20"><img src="https://x.y/b.png" width="20" height="20"></td></tr></table>' })
  assert.ok(cell.every((n) => n.parent.parent.tag === 'text'))
})

test('图片：在文字里按写的大小，没写时按自己的，最宽和文字一样宽', () => {
  const at = (attributes: string, natural?: { width: number; height: number }) => {
    const [image] = imagesOf({ html: `<p>字 <img src="https://x.y/a.png" ${attributes}></p>` })
    if (natural) emit(image, 'onLoad', { size: natural })
    const { width, height, aspectRatio } = sheetOf(image)
    return { width, height, aspectRatio, box: sheetOf(image.parent).width }
  }
  const natural = { width: 120, height: 60 }
  assert.deepEqual(at('', natural), { width: 120, height: undefined, aspectRatio: 2, box: undefined })
  assert.deepEqual(at('height="30"', natural), { width: 60, height: undefined, aspectRatio: 2, box: undefined })
  assert.deepEqual(at('width="40%"', natural), { width: '100%', height: undefined, aspectRatio: 2, box: '40%' })
  assert.deepEqual(at('width="40%" height="200"'), { width: '100%', height: 200, aspectRatio: undefined, box: '40%' })
  assert.deepEqual(at('width="0" height="10"'), { width: 0, height: 10, aspectRatio: undefined, box: undefined })
  assert.deepEqual(at('width="10" height="0"'), { width: 10, height: 0, aspectRatio: undefined, box: undefined })
})

test('图片：renderImage 在文字里的大小和对齐听自己的样式', () => {
  const make = (image: any) => part({ testID: image.alt, __base: { width: '50%', height: 20, verticalAlign: 'middle' } })
  const pressed: any[] = []
  const nodes = nodesOf({ markdown: '字 ![a](https://x.y/a.png)\n\n![b](https://x.y/b.png)', renderImage: make, onImagePress: (e: any) => pressed.push(e.image.alt) })
  const [a, b] = ['a', 'b'].map((id) => nodes.find((n) => n.props.testID === id))
  assert.equal(sheetOf(a.parent).display, 'contents')
  const { display, width, verticalAlign } = sheetOf(a)
  assert.deepEqual({ display, width, verticalAlign }, { display: 'inline-flex', width: '50%', verticalAlign: 'middle' })
  emit(a.parent, 'onPress', {})
  assert.deepEqual(pressed, ['a'])
  assert.equal(sheetOf(b.parent).width, '100%')
  assert.notEqual(sheetOf(b).display, 'inline-flex')
})
