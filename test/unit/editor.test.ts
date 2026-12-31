// 代码编辑器的文字操作：输入、缩进、注释、多光标、移动、查找、片段。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import { Model, clusters, foldsOf, findAll, fuzzy, snippet, replacement } from '../../src/runtime/base/editor/model.ts'
import { rulesOf } from '../../src/runtime/base/editor/rules.ts'

test('编辑命令', () => {
  // `|` 光标，`[` … 用 ‹ › 表示选区（› 是 head）
  const mk = (s: string, lang = 'ts') => {
    const sels: any[] = []
    let t = ''
    let a = -1
    for (const c of s) {
      if (c === '|') sels.push({ a: t.length, h: t.length })
      else if (c === '‹') a = t.length
      else if (c === '›') sels.push({ a, h: t.length })
      else t += c
    }
    const m = new Model(t, rulesOf(lang))
    m.tab = m.rules.size
    m.hard = m.rules.hard
    m.select(sels.length ? sels : [{ a: 0, h: 0 }])
    return m
  }
  const show = (m: Model) => {
    const p: [number, number, string][] = []
    m.sels.forEach((s) => (s.a === s.h ? p.push([s.h, 0, '|']) : s.a < s.h ? p.push([s.a, 1, '‹'], [s.h, -1, '›']) : p.push([s.h, 1, '«'], [s.a, -1, '»'])))
    p.sort((x, y) => y[0] - x[0] || y[1] - x[1])
    let t = m.text
    for (const [i, , c] of p) t = t.slice(0, i) + c + t.slice(i)
    return t
  }
  const t = (from: string, f: (m: Model) => any, to: string, lang = 'ts') => {
    const m = mk(from, lang)
    f(m)
    assert.equal(show(m), to, from + ' → ' + f)
  }
  const r = (n: string) => (m: Model) => m.run(n),
    ty = (s: string) => (m: Model) => {
      for (const c of s) m.type(c)
    }
  t('a|', ty('('), ' a(|)'.trim())
  t('foo(|)', ty(')'), 'foo()|')
  t('|x', ty('('), '(|x')
  t('don|', ty("'"), "don'|")
  t('‹ab›', ty('"'), '"‹ab›"')
  t('if (x) {|}', ty('\n'), 'if (x) {\n  |\n}')
  t('  a|b', ty('\n'), '  a\n  |b')
  t('def f():|', ty('\n'), 'def f():\n    |', 'py')
  t('  a\n  |', ty('}'), '  a\n|}'.replace('|}', '}|'))
  t('if x:\n    a\n    els|', ty('e:'), 'if x:\n    a\nelse:|', 'py')
  t('(|)', r('deleteBackward'), '|')
  t('      |x', r('deleteBackward'), '    |x')
  t('a👨‍👩‍👧|', r('deleteBackward'), 'a|')
  t('  a|\n\n  b', r('toggleComment'), '  // a|\n\n  b')
  t('‹  a\n    b›', r('toggleComment'), '‹  // a\n  //   b›')
  t('  // a|', r('toggleComment'), '  a|')
  t('a|bc', r('toggleBlockComment'), '/* ‹abc› */')
  t('a|b', r('toggleComment'), '<!-- ‹ab› -->', 'html')
  t('a\nb|\nc', r('moveLinesUp'), 'b|\na\nc')
  t('a\nb|', r('moveLinesUp'), 'b|\na')
  t('a|\nb', r('moveLinesDown'), 'b\na|')
  t('a|\nb', r('duplicateLinesDown'), 'a\na|\nb')
  t('a|\nb', r('duplicateLinesUp'), 'a|\na\nb')
  t('a\nb|\nc', r('deleteLine'), 'a\n|c')
  t('a\nb|', r('deleteLine'), 'a|')
  t('a|\n  b', r('joinLines'), 'a| b')
  t('ab|c', r('transposeCharacters'), 'acb|')
  t('foo b|ar', r('selectWord'), 'foo ‹bar›')
  t(
    'x a|b ab',
    (m) => {
      m.run('selectNextOccurrence')
      m.run('selectNextOccurrence')
    },
    'x ‹ab› ‹ab›',
  )
  t('ab| ab ab', r('selectAllOccurrences'), '‹ab› ‹ab› ‹ab›')
  t('a|\nb|', ty('x'), 'ax|\nbx|')
  t('ab|cd', r('moveWordRight'), 'abcd|')
  t('foo.bar|', r('moveWordLeft'), 'foo.|bar')
  t('fooBar|Baz', r('moveSubwordLeft'), 'foo|BarBaz')
  t('c\nb\na|', r('sortLinesAscending'), 'a|\nb\nc'.replace('a|\nb\nc', 'a\nb\nc|'))
  t('foo b|ar', r('transformToUppercase'), 'foo B|AR')
  t(
    'f(a, |b)',
    (m) => {
      m.run('expandSelection')
      m.run('expandSelection')
    },
    'f(‹a, b›)',
  )
  t('  ab|', r('moveLineStart'), '  |ab')
  t('  |ab', r('moveLineStart'), '|  ab')
  t('a  \nb |', r('trimTrailingWhitespace'), 'a\nb|')
  t('‹a\nb›', r('indent'), '‹  a\n  b›')
  t('    a|', r('outdent'), '  a|')
  t('ab|\ncd', r('newlineAbove'), '|\nab\ncd')
  t('a|b\ncd', r('newlineBelow'), 'ab\n|\ncd')
  t(
    'abcd\nx\nabc|d',
    (m) => {
      m.run('moveUp')
      m.run('moveUp')
    },
    'abc|d\nx\nabcd',
  )
  t(
    '|ab',
    (m) => {
      m.paste('x\n', true)
    },
    'x\n|ab',
  )
  {
    const m = mk('|')
    for (const c of 'hello wor') m.type(c)
    m.run('undo')
    assert.equal(m.text, 'hello')
    m.run('undo')
    assert.equal(m.text, '')
    m.run('redo')
    m.run('redo')
    assert.equal(m.text, 'hello wor')
  }
  // 随机编辑后全部撤销、重做
  let seed = 1
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const cmds =
    'indent outdent toggleComment toggleBlockComment moveLinesUp moveLinesDown duplicateLinesUp duplicateLinesDown joinLines transposeCharacters deleteLine deleteWordLeft deleteWordRight deleteToLineEnd deleteToLineStart newline newlineAbove newlineBelow sortLinesAscending transformToTitleCase deleteBackward deleteForward trimTrailingWhitespace'.split(
      ' ',
    )
  for (let k = 0; k < 400; k++) {
    const m = mk('fn a() {\n  let x = (1 + 2);\n\n  // hi\n}\nlast')
    const start = m.text
    m.onEdit = (e, b) => {
      let out = '',
        at = 0
      for (const x of e) {
        assert(x.from >= at && x.to <= b.text.length)
        out += b.text.slice(at, x.from) + x.text
        at = x.to
      }
      assert.equal(out + b.text.slice(at), m.text)
    }
    for (let i = 0; i < 25; i++) {
      m.select(Array.from({ length: 1 + rnd(3) }, () => ({ a: rnd(m.text.length + 1), h: rnd(m.text.length + 1) })))
      if (rnd(2)) m.type('a({"\'}) \n;'[rnd(11)] || 'q')
      else m.run(cmds[rnd(cmds.length)])
      assert.equal(m.starts.length, m.text.split('\n').length)
      for (const s of m.sels) assert(s.a >= 0 && s.h <= m.text.length)
    }
    const end = m.text
    while (m.undo());
    assert.equal(m.text, start)
    while (m.redo());
    assert.equal(m.text, end)
  }
  assert.deepEqual(foldsOf(mk('a\n  b\n    c\n\nd\n  e')), [
    { startLine: 0, endLine: 2 },
    { startLine: 1, endLine: 2 },
    { startLine: 4, endLine: 5 },
  ])
  assert.equal(findAll('Foo foo food', { query: 'foo', wholeWord: true }, null).matches.length, 2)
  assert(findAll('a', { query: '(', regex: true }, null).error)
  const m1 = findAll('ab12', { query: '([a-z]+)(\\d+)', regex: true }, null).matches[0]
  assert.equal(replacement(m1, '$2-${1}$$', true), '12-ab$')
  assert.deepEqual(snippet('for ${1:i} in ${2|a,b|} {$0}\\$'), {
    text: 'for i in a {}$',
    stops: [
      { n: 1, from: 4, to: 5 },
      { n: 2, from: 9, to: 10 },
      { n: 0, from: 12, to: 12 },
    ],
  })
  assert(fuzzy('gb', 'getBounds'))
  assert.equal(fuzzy('zz', 'getBounds'), null)
})

const model = (text: string, ...sels: [number, number][]) => {
  const m = new Model(text, rulesOf('ts'))
  m.select(sels.map(([a, h]) => ({ a, h })))
  return m
}

test('查找：空匹配不会停在原地，也算结果', () => {
  const found = (text: string, query: string, more = {}) => findAll(text, { query, regex: true, ...more }, null).matches.map((r) => [r.from, r.to])
  assert.deepEqual(found('a😀b', 'x*'), [[0, 0], [1, 1], [3, 3], [4, 4]])
  assert.deepEqual(found('a\n\nb', '^'), [[0, 0], [2, 2], [3, 3]])
  assert.deepEqual(found('aab', 'a*'), [[0, 2], [3, 3]])
  assert.deepEqual(found('foo foobar', 'foo', { wholeWord: true }), [[0, 3]])
})

test('查找：只在给的范围里找，伸到外面的截短，重叠的范围不重复', () => {
  const found = (text: string, query: string, ranges: [number, number][], regex = true) => findAll(text, { query, regex }, ranges).matches.map((r) => [r.from, r.to])
  assert.deepEqual(found('aaaa', 'a+', [[1, 3]]), [[1, 3]])
  assert.deepEqual(found('foo foo foo', 'foo', [[4, 7]], false), [[4, 7]])
  assert.deepEqual(found('foo foo', 'foo', [[0, 5], [2, 7]], false), [[0, 3], [4, 7]])
  // 挨着的两段不并在一起，匹配不能跨过去。
  assert.deepEqual(found('abcd', 'bc', [[0, 2], [2, 4]], false), [])
})

test('块注释：前后各有一处注释时不当成一处', () => {
  const toggled = (text: string) => {
    const m = new Model(text, rulesOf('ts'))
    m.select([{ a: 0, h: text.length }])
    m.run('toggleBlockComment')
    return m.text
  }
  assert.equal(toggled('/* a */'), 'a')
  assert.notEqual(toggled('/* a */ x /* b */'), 'a */ x /* b')
  assert.equal(toggled('/* "*/" */'), '"*/"')
})

test('输入法：拼音换成汉字以后，一次撤销就回到打字之前', () => {
  const m = model('ab', [2, 2])
  for (const c of 'ni') m.type(c)
  m.replaceBefore(2, '你')
  for (const c of 'hao') m.type(c)
  m.replaceBefore(3, '好')
  const text = (): string => m.text
  assert.equal(text(), 'ab你好')
  const seen: string[] = []
  while (text() !== 'ab') {
    m.run('undo')
    seen.push(text())
    assert.ok(seen.length < 5, seen.join('|'))
  }
  assert.ok(seen.every((t) => !/[a-z]$/.test(t.slice(2))), seen.join('|'))
  while (text() !== 'ab你好') {
    m.run('redo')
    assert.ok(!/[a-z]$/.test(text().slice(2)), text())
  }
})

test('多光标：几个光标改的是同一处时只改一次', () => {
  const run = (text: string, name: string, ...sels: [number, number][]) => {
    const m = model(text, ...sels)
    m.run(name)
    assert.ok(m.sels.every((s) => s.a <= m.text.length && s.h <= m.text.length))
    const { text: out } = m
    m.run('undo')
    assert.equal(m.text, text, name)
    return out
  }
  assert.equal(run('l1\nl2\nl3\nl4', 'joinLines', [1, 1], [4, 4]), 'l1 l2\nl3\nl4')
  assert.equal(run('foobar', 'transformToUppercase', [1, 1], [4, 4]), 'FOOBAR')
  assert.equal(run('foo bar', 'toggleBlockComment', [1, 1], [5, 5]), '/* foo bar */')
  assert.equal(run('abcd', 'transposeCharacters', [1, 1], [2, 2]).split('').sort().join(''), 'abcd')
  assert.equal(run('a\n\n  b', 'joinLines', [0, 0]), 'a\n  b')
  // 随机几个光标：字只会挪动、变大小写，不会多也不会少。
  let seed = 3
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const text = "ab cd\n  don't\n\nxyz w\nq"
  const letters = (t: string) => t.toLowerCase().replace(/\s/g, '').split('').sort().join('')
  for (let i = 0; i < 2000; i++) {
    const name = ['joinLines', 'transformToTitleCase', 'transformToUppercase', 'transposeCharacters'][rnd(4)]
    const sels = Array.from({ length: 1 + rnd(4) }, () => [rnd(text.length + 1), rnd(text.length + 1)] as [number, number])
    assert.equal(letters(run(text, name, ...sels)), letters(text), `${name} ${JSON.stringify(sels)}`)
  }
})

test('国旗、带肤色和连接符的表情是一个字', () => {
  assert.deepEqual(clusters('🇨🇳🇺🇸a👨‍👩‍👧é👍🏽'), ['🇨🇳', '🇺🇸', 'a', '👨‍👩‍👧', 'é', '👍🏽'])
  const m = model('a🇨🇳', [5, 5])
  m.run('deleteBackward')
  assert.equal(m.text, 'a')
})
