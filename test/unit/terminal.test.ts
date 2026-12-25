// 终端的控制序列。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import { batch, root } from '../../src/runtime/core/reactive.ts'
import { emit, walk, type Node } from '../../src/runtime/core/node.ts'
import { Terminal } from '../../src/runtime/base/terminal/index.ts'
import { Vt } from '../../src/runtime/base/terminal/vt.ts'

const T = (columns: number, rows: number, text: string, history = 100) => {
  const vt = new Vt(columns, rows, history)
  vt.feed(text)
  return vt
}
const scr = (t: Vt) =>
  t.screen.map((row) =>
    row
      .map((cell) => cell.ch)
      .join('')
      .trimEnd(),
  )

test('折行、光标、清除、备用屏、颜色、标题、滚动区、改大小', () => {
  assert.deepEqual(scr(T(5, 2, 'helloworld\r\nx')), ['world', 'x'])
  assert.equal(T(5, 2, 'helloworld\r\nx').text(), 'hello\nworld\nx')
  assert.deepEqual(scr(T(10, 3, 'a\r\nb\r\nc\x1b[H\x1b[2K')), ['', 'b', 'c'])
  assert.deepEqual(scr(T(4, 2, 'abc中')), ['abc', '中'])
  assert.deepEqual(scr(T(10, 3, 'main\x1b[?1049halt\x1b[?1049l!')), ['main!', '', ''])
  assert.deepEqual(
    T(20, 2, '\x1b[38;5;196mA\x1b[48;2;1;2;3mB\x1b[0mC')
      .runs(0)
      .map((r) => [r.text, r.style]),
    [
      ['A', { fg: 196 }],
      ['B', { fg: 196, bg: [1, 2, 3] }],
      ['C', {}],
    ],
  )
  const p = new Vt(10, 2, 9)
  for (const c of '\x1b[31mhi\x1b]2;ti\x07\x1b[6n') p.feed(c)
  assert.deepEqual(p.take(), [
    { type: 'title', title: 'ti' },
    { type: 'reply', data: '\x1b[1;3R' },
  ])
  assert.equal(p.runs(0)[0].text, 'hi')
  const r = T(10, 4, '1\r\n2\r\n3\r\n4\x1b[2;3r\x1b[3;1H\n')
  assert.deepEqual(scr(r), ['1', '3', '', '4'])
  const z = T(10, 4, '1\r\n2\r\n3\r\n4')
  z.resize(10, 2)
  assert.deepEqual(scr(z), ['3', '4'])
  assert.equal(z.history.length, 2)
  assert.deepEqual(scr(T(8, 1, 'abcdef\x1b[2G\x1b[2P\x1b[1@')), ['a def'])
})

test('很长、没收全、没结束的控制序列不当文字打出来', () => {
  const long = new Vt(20, 2, 9)
  // iTerm2 的图片：几万字的 OSC，分几次到。
  for (const part of ['a\x1b]1337;File=', ...Array(20).fill('A'.repeat(1000)), '\x1b', '\\b']) long.feed(part)
  assert.deepEqual(scr(long), ['ab', ''])
  // 标题没有结束就来了别的控制序列，或者收到 CAN。
  assert.deepEqual(scr(T(20, 1, 'a\x1b]2;x\x1b[31mb')), ['ab'])
  assert.deepEqual(scr(T(20, 1, 'a\x1bPxx\x18b')), ['ab'])
  // DCS 里的响铃是内容。
  assert.deepEqual(scr(T(20, 1, 'a\x1bPx\x07y\x1b\\b')), ['ab'])
})

test('线框字符集', () => {
  assert.deepEqual(scr(T(20, 1, '\x1b(0lqqk\x1b(Blq')), ['┌──┐lq'])
  assert.deepEqual(scr(T(20, 1, '\x1b)0q\x0eqx\x0fx')), ['q─│x'])
  assert.deepEqual(scr(T(20, 1, '\x1b(0q\x1bcq')), ['q'])
})

test('第一次量出大小时重排先到的内容，事件不重发', () => {
  const early = 'x'.repeat(30) + '\x07\r\n中文'
  const vt = T(80, 24, early)
  assert.equal(vt.take().length, 1)
  vt.resize(10, 5)
  vt.replay(early)
  assert.deepEqual(scr(vt), ['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(10), '中文', ''])
  assert.deepEqual(vt.take(), [])
})

test('终端：刚挂上就写进去的长行，量出大小后照样完整', async () => {
  let ref: any
  const resized: any[] = []
  const node: Node = root(() => batch(() => Terminal({ ref: (r: any) => (ref = r), fontSize: 10, lineHeight: 10, onResize: (e: any) => resized.push(e) })))
  ref.write('x'.repeat(100))
  // 汉字以外的字宽是字号的一半：一行 20 个。
  walk(node, (n: Node) => void emit(n, 'onLayout', { bounds: { origin: { x: 0, y: 0 }, size: { width: 100, height: 60 } } }))
  assert.deepEqual(resized, [{ cols: 20, rows: 6 }])
  assert.deepEqual((await ref.text()).trimEnd().split('\n'), Array(5).fill('x'.repeat(20)))
})
