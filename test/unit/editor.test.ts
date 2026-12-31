// 代码编辑器的文字操作：输入、缩进、注释、多光标、移动、查找、片段。
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import './setup.ts'
import { fenceLanguage, highlight, loadLanguage, tokenStyle } from '../../src/runtime/base/code/index.ts'
import { EditLog, merge, type TextEdit } from '../../src/runtime/base/editor/edit-log.ts'
import { Editor } from '../../src/runtime/base/editor/index.ts'
import { Model, addFolds, clusters, foldsOf, findAll, fuzzy, replacement } from '../../src/runtime/base/editor/model.ts'
import { snippet, stopsOf, Walk } from '../../src/runtime/base/editor/snippet.ts'
import { indentsAfter, outdents, rulesOf } from '../../src/runtime/base/editor/rules.ts'
import { emit, walk, type Node } from '../../src/runtime/core/node.ts'
import { batch, root, signal } from '../../src/runtime/core/reactive.ts'
import { setTheme } from '../../src/runtime/style/theme.ts'
import { fields } from '../../src/runtime/elements/input.ts'
import '../../src/runtime/elements/scroll.ts'
import '../../src/runtime/elements/surfaces.ts'
import '../../src/runtime/elements/view.ts'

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
      { n: 2, from: 9, to: 10, choices: ['a', 'b'] },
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

/** 依次做 `edits`，像应用更新自己那份文本一样。 */
const applied = (text: string, edits: TextEdit[]) => {
  for (const { range, text: next } of edits) {
    const at = (p: { line: number; column: number }) => text.split('\n').slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.column
    text = text.slice(0, at(range.start)) + next + text.slice(at(range.end))
  }
  return text
}

test('改动报告：合成原文里互不重叠的范围，靠后的在前', () => {
  const changed = (...list: [number, number, number][]) => merge(list.map(([from, to, len]) => ({ from, to, len }))).map((h) => [h.from, h.to, h.start, h.end])
  // 两个光标打 `ab`，每个字在两处各一次；撤销从后往前。
  assert.deepEqual(changed([2, 2, 1], [11, 11, 1], [3, 3, 1], [13, 13, 1]), [[2, 2, 2, 4], [10, 10, 12, 14]])
  assert.deepEqual(changed([13, 14, 0], [3, 4, 0], [11, 12, 0], [2, 3, 0]), [[2, 4, 2, 2], [12, 14, 10, 10]])
  assert.deepEqual(changed([2, 3, 2], [6, 6, 1], [1, 9, 1]), [[1, 7, 1, 2]])
  assert.deepEqual(changed([4, 4, 6], [6, 8, 1]), [[4, 4, 4, 9]])
  assert.deepEqual(changed([4, 5, 1], [2, 4, 0]), [[2, 5, 2, 3]])
  assert.deepEqual(changed([0, 2, 0], [1, 2, 0], [0, 1, 0]), [[0, 4, 0, 0]])
  assert.deepEqual(changed(), [])

  // 随便怎么改、撤销、重做，报告的改动都能从旧的拼出新的，互不挨着。
  let seed = 7
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const m = model('fn main() {\n    let 名 = "😀";\n}\n', [0, 0])
  const log = new EditLog(m)
  m.onEdit = (edits) => {
    let shift = 0
    for (const e of edits) {
      log.changes.push({ from: e.from + shift, to: e.to + shift, len: e.text.length })
      shift += e.text.length - (e.to - e.from)
    }
  }
  const texts = ['', 'x', 'yz', '\n', 'é', '😀\n', 'long text']
  for (let round = 0; round < 1500; round++) {
    const old = m.text
    for (let i = rnd(5); i > 0; i--) {
      const what = rnd(6)
      if (what === 0) m.undo()
      else if (what === 1) m.redo()
      else m.apply(Array.from({ length: 1 + rnd(4) }, () => {
        const from = rnd(m.text.length + 1)
        return { from, to: Math.min(m.text.length, from + rnd(5)), text: texts[rnd(texts.length)] }
      }))
    }
    const edits = log.take(m)
    assert.equal(applied(old, edits), m.text)
    const before = (a: any, b: any) => a.line < b.line || (a.line === b.line && a.column < b.column)
    edits.slice(1).forEach((e, i) => assert.ok(before(e.range.end, edits[i].range.start)))
  }
})

test('换掉整段文本：选区跟着自己的文字，不停在代理对中间', () => {
  const after = (old: string, next: string, a: number, h: number) => {
    const m = model(old, [a, h])
    m.replaceAll(next)
    assert.equal(m.text, next)
    return [m.main.a, m.main.h]
  }
  assert.deepEqual(after('abcd', 'abcdef', 1, 4), [1, 4])
  assert.deepEqual(after('abcd', 'new\nabcd', 1, 3), [5, 7])
  assert.deepEqual(after('new\nabcd', 'abcd', 7, 5), [3, 1])
  // 正好在插入的地方：光标在前面，选区在后面。
  assert.deepEqual(after('abcd', 'new\nabcd', 0, 0), [0, 0])
  assert.deepEqual(after('abcd', 'new\nabcd', 0, 2), [4, 6])
  assert.deepEqual(after('abcd', 'new\nabcd', 2, 0), [6, 4])
  assert.deepEqual(after('abcd', 'abXcd', 0, 2), [0, 2])
  assert.deepEqual(after('abcd', 'abcdef', 4, 4), [4, 4])
  assert.deepEqual(after('abcd', 'a---cd', 2, 2), [4, 4])
  assert.deepEqual(after('ab', 'other', 2, 2), [5, 5])
  // 选区落在换掉的内容里：按字节数对应，和官方一样，一个汉字算三个。
  assert.deepEqual(after('abcd', 'a中a', 0, 2), [0, 1])
  assert.deepEqual(after('ab', 'other', 0, 2), [0, 5])
  assert.deepEqual(after('a->', 'a→', 3, 3), [2, 2])
  assert.deepEqual(after('hello', 'HELLO', 1, 3), [1, 3])
  assert.deepEqual(after('hello', 'HE', 1, 4), [1, 2])
  assert.deepEqual(after('abcd', 'a😀d', 0, 2), [0, 1])

  const m = model('ab\ncd', [1, 1], [3, 3], [5, 5])
  m.replaceAll('ab\nnew\ncd')
  assert.deepEqual(m.sels.map((s) => s.h), [1, 3, 9])
  m.undo()
  assert.deepEqual(m.sels.map((s) => s.h), [1, 3, 5])
  m.redo()
  assert.deepEqual(m.sels.map((s) => s.h), [1, 3, 9])
  m.replaceAll('')
  assert.deepEqual(m.sels, [{ a: 0, h: 0 }])

  // 😀 和 🙀 的前一半相同：整个字一起换。
  const pair = model('x😀y', [0, 0])
  pair.onEdit = (edits) => assert.deepEqual(edits, [{ from: 1, to: 3, text: '🙀' }])
  pair.replaceAll('x🙀y')
  assert.equal(pair.text, 'x🙀y')
})

test('加选下一处：不和选中的重叠，光标可以在里面', () => {
  const next = (text: string, by: string, ...sels: [number, number][]) => {
    const m = model(text, ...sels)
    m.run(by)
    return m.sels.map((s) => [s.a, s.h])
  }
  const [forward, back] = ['selectNextOccurrence', 'selectPreviousOccurrence']
  assert.deepEqual(next('banana', forward, [3, 6]), [[3, 6]])
  assert.deepEqual(next('aaaa', forward, [0, 2]), [[0, 2], [2, 4]])
  assert.deepEqual(next('anana ana', forward, [0, 2], [6, 9]), [[0, 2], [6, 9], [2, 5]])
  assert.deepEqual(next('anana ana', back, [3, 5], [6, 9]), [[3, 5], [6, 9], [0, 3]])
  for (const by of [forward, back]) {
    const m = model('foo b foo', [2, 2], [8, 8])
    m.run(by)
    m.run(by)
    assert.deepEqual(m.sels, [{ a: 6, h: 9 }, { a: 0, h: 3 }])
  }
})

test('折起全部：自己折的留着，和它交叉的不折', () => {
  const pairs = (folded: [number, number][], more: [number, number][]) => {
    const list = (all: [number, number][]) => all.map(([startLine, endLine]) => ({ startLine, endLine }))
    return addFolds(list(folded), list(more)).map((f) => [f.startLine, f.endLine])
  }
  assert.deepEqual(pairs([[1, 2]], [[0, 4], [1, 2]]), [[0, 4], [1, 2]])
  assert.deepEqual(pairs([[1, 3]], [[0, 4], [1, 2]]), [[0, 4], [1, 3]])
  assert.deepEqual(pairs([[0, 4], [1, 3]], [[2, 4], [5, 6]]), [[0, 4], [1, 3], [5, 6]])
})

test('补全：土耳其语的 i 不分点，打的那种大小写在前', () => {
  const rank = (query: string, ...labels: string[]) => labels.flatMap((label) => {
    const f = fuzzy(query, label)
    return f ? [{ label, key: [+(f.first + f.gaps > 0), f.gaps, f.first, f.misses] }] : []
  }).sort((a, b) => a.key.map((n, i) => n - b.key[i]).find(Boolean) || (a.label.toLowerCase() < b.label.toLowerCase() ? -1 : 1)).map((x) => x.label)
  assert.deepEqual(rank('is', 'İstanbul', 'Isparta', 'ılık'), ['Isparta', 'İstanbul'])
  assert.deepEqual(rank('İs', 'İstanbul', 'Isparta'), ['İstanbul', 'Isparta'])
  assert.deepEqual(rank('ı', 'İstanbul', 'Isparta', 'ılık').sort(), ['ılık', 'Isparta', 'İstanbul'].sort())
  assert.equal(rank('ı', 'İstanbul', 'Isparta', 'ılık')[0], 'ılık')
  assert.deepEqual(rank('ışık', 'IŞIK'), ['IŞIK'])
  assert.deepEqual(fuzzy('is', 'İstanbul').at, [0, 1])
  assert.deepEqual(fuzzy('好世', '你好世界').at, [1, 2])
})

test('代码片段：选项里的转义，没有写完的照原样留着', () => {
  const text = (source: string) => snippet(source).text
  assert.deepEqual(snippet('${1|甲\\|乙\\,丙,丁|}'), { text: '甲|乙,丙', stops: [{ n: 1, from: 0, to: 5, choices: ['甲|乙,丙', '丁'] }] })
  assert.deepEqual(snippet('${1|a\\\\,b\\|c|} end'), { text: 'a\\ end', stops: [{ n: 1, from: 0, to: 2, choices: ['a\\', 'b|c'] }] })
  assert.equal(text('\\,\\| ${1:\\,\\|}'), '\\,\\| \\,\\|')
  for (const source of ['${1:unfinished', '${VAR:unfinished', '${1|one,two', '${1|one|', '${1|one,two| tail', '${', '${}', '$']) assert.deepEqual(snippet(source), { text: source, stops: [] })
  assert.deepEqual(snippet('${1:bar${2:foobar}'), { text: '${1:barfoobar', stops: [{ n: 2, from: 7, to: 13 }] })
  assert.deepEqual(snippet('${1:bar${2|a,b|}'), { text: '${1:bara', stops: [{ n: 2, from: 7, to: 8, choices: ['a', 'b'] }] })
  assert.deepEqual(snippet('${1:ok} ${2:甲 ${3:乙}'), { text: 'ok ${2:甲 乙', stops: [{ n: 1, from: 0, to: 2 }, { n: 3, from: 9, to: 10 }] })
  assert.equal(text('${VAR:a ${1:b}$0'), '${VAR:a b')

  const stops = (source: string) => stopsOf(snippet(source)).map((s) => [s.ranges, s.choices])
  assert.deepEqual(stops('${1|one,two|} ${VAR:seen} $VAR ${2:outer ${3:inner}}'), [[[[0, 3]], ['one', 'two']], [[[10, 21]], []], [[[16, 21]], []], [[[21, 21]], []]])
  assert.deepEqual(stops('${1|a,|} ${1|b,c|} $1'), [[[[0, 1], [2, 3], [4, 4]], ['a', '']], [[[4, 4]], []]])
  assert.deepEqual(stops('${1:a} ${1|b,c|}'), [[[[0, 1], [2, 3]], ['b', 'c']], [[[3, 3]], []]])
  assert.deepEqual(stops('$2 ${1:a} ${1:b}'), [[[[1, 2], [3, 4]], []], [[[0, 0]], []], [[[4, 4]], []]])
  assert.deepEqual(stops('${1||}'), [[[[0, 0]], ['']], [[[0, 0]], []]])
})

test('代码片段：打的字只算进正在的那一处，改到外面就结束', () => {
  const walked = (source: string, ...changes: [number, number, number][]) => {
    const w = new Walk(snippet(source), 0)
    return changes.every(([from, to, len]) => w.apply([{ from, to, len }], false)) && w.stops
  }
  assert.deepEqual(walked('let ${1:name}$0', [4, 8, 1], [5, 5, 1], [6, 6, 1]), [[[4, 7]], [[7, 7]]])
  assert.deepEqual(walked('f($1$2)$0', [2, 2, 1], [3, 3, 1]), [[[2, 4]], [[4, 4]], [[5, 5]]])
  assert.equal(walked('let ${1:name}$0', [0, 0, 1]), false)
  // 没有 `$0`：到了末尾再打字就结束；撤销前面的改动不算。
  const w = new Walk(snippet('let ${1:name}'), 0)
  w.at = 1
  assert.equal(new Walk(snippet('let ${1:name}'), 0).apply([{ from: 8, to: 8, len: 1 }], false), true)
  assert.equal(w.apply([{ from: 4, to: 8, len: 2 }], true), true)
  assert.deepEqual(w.stops, [[[4, 6]], [[6, 6]]])
  assert.equal(w.apply([{ from: 5, to: 6, len: 0 }], false), false)
})

test('LaTeX 和 BibTeX：缩进、注释、引号、着色', async () => {
  const after = (language: string, line: string) => indentsAfter(rulesOf(language), line)
  for (const line of ['\\begin{itemize}', '\\begin{align*}', '\\begin{tabular}{lcc}', '\\begin{itemize} % list', '95\\% \\begin{itemize}', '\\begin{itemize}\\end{itemize2}', '\\newcommand{\\foo}{']) assert.ok(after('paper.tex', line), line)
  for (const line of ['line \\\\% \\begin{itemize}', '% \\begin{itemize}', '95\\% accuracy', '\\begin{document}', '\\begin{math}x\\end{math}', '\\begin{}']) assert.ok(!after('latex', line), line)
  for (const line of ['  \\end{itemize}', '\\end{align*}', '  \\end{itemize} % end list']) assert.ok(outdents(rulesOf('tex'), line), line)
  for (const line of ['\\end{document}', '\\end{}', '\\end{itemize', '\\ender{itemize}']) assert.ok(!outdents(rulesOf('tex'), line), line)
  for (const line of ['@article{knuth1984,', '@InProceedings(smith2020, % conf', 'note = {95\\%}, {']) assert.ok(after('refs.bib', line), line)
  for (const line of ['@string{acm = "CACM"}', '  author = {Donald E. Knuth},', '% @article{knuth1984,', 'title = "100%",', 'note = {95\\%}, % {']) assert.ok(!after('bibtex', line), line)
  for (const [file, typed] of [['a.tex', 'G\\"odel'], ['a.tex', 'G{\\"o}del'], ['a.bib', 'author = {G{\\"o}del},'], ['a.bib', 'title = "A",']]) {
    const m = new Model('', rulesOf(file))
    for (const c of typed) m.type(c)
    assert.equal(m.text, typed)
  }
  await loadLanguage('latex')
  assert.deepEqual(highlight('latex', '\\begin{a} % c')[0].map(([a, b, t]) => [a, b, t]), [[0, 6, 'keyword'], [10, 13, 'comment']])
  assert.deepEqual(highlight('bibtex', '@article{k1,\n  title = {A {B} 1},\n  year = 1984\n}'), [[[0, 8, 'keyword'], [9, 11, 'title']], [[2, 7, 'attr'], [10, 19, 'string']], [[2, 6, 'attr'], [9, 13, 'number']], []])
  for (const [info, id] of [['ts{1,3-5}', 'script/ts'], ['python{exec}', 'python'], ['{python}', 'python'], ['{r, echo=FALSE}', 'r'], ['{.python .numberLines}', 'python'], ['{.latex}', 'latex'], ['bib', 'bibtex'], ['{}', ''], ['{.}', ''], ['{1,3}', ''], ['1,3', ''], ['{text}', '']]) assert.equal(fenceLanguage(info), id, info)
})

const mounted: (() => void)[] = []
afterEach(() => mounted.splice(0).forEach((dispose) => dispose()))
/** 装上一个编辑器：打字、点文字，记下 `onChange` 的改动。 */
function editor(props: Record<string, any>) {
  let ref: any
  const edits: string[] = []
  let value = props.defaultValue ?? ''
  const spot = (p: any) => `${p.line}:${p.column}`
  const own = Object.defineProperties({}, {
    ...Object.getOwnPropertyDescriptors(props),
    ref: { value: (r: any) => (ref = r) },
    onChange: {
      value(e: any) {
        edits.push(e.edits.map((x: any) => `${spot(x.range.start)}-${spot(x.range.end)}=${x.text || '-'}`).join(' '))
        value = applied(value, e.edits)
        assert.equal(value, e.value)
        props.onChange?.(e)
      },
    },
  })
  // 闪烁的光标一直有计时器，测试完要拆掉。
  const node: any = root((dispose) => {
    mounted.push(dispose)
    return batch(() => Editor(own))
  })
  const all = () => {
    const out: Node[] = []
    walk(node, (n: Node) => void out.push(n))
    return out
  }
  const field: any = all().find((n) => n.tag === 'input')
  emit(field, 'onFocus', {})
  const shows = (text: string) => all().find((n) => n.tag === 'raw' && n.props.text === text)
  return {
    get ref() { return ref },
    get value() { return value },
    /** 应用自己那份文本换成 `text`。 */
    reset: (text: string) => void (value = text),
    edits, shows,
    caret: (...list: [number, number][]) => ref.setSelections(list.map(([line, column]) => ({ anchor: { line, column }, head: { line, column } }))),
    type(text: string) {
      const base = String(field.props.value)
      field.own ??= { typed: base, shown: base, focus: true, selection: null, caret: null }
      fields.input(field, { value: base + text, cursor: base.length + text.length })
    },
    tap(text: string) {
      for (let n: any = shows(text); n; n = n.parent) if (n.hears('onPress')) return void emit(n, 'onPress', {})
      assert.fail(`没有 ${text}`)
    },
    blur: () => fields.blurred(field),
    selected: async () => (await ref.selections()).map((s: any) => (spot(s.anchor) === spot(s.head) ? spot(s.head) : `${spot(s.anchor)}-${spot(s.head)}`)).join(' '),
  }
}
const rest = (ms = 20) => new Promise((done) => setTimeout(done, ms))

test('代码编辑器：onChange 给出每处改动', () => {
  const e = editor({ defaultValue: 'foo\nbar\nfoo', search: { query: 'foo' } })
  e.caret([0, 3], [2, 3])
  e.ref.insert('!')
  assert.equal(e.edits.at(-1), '2:3-2:3=! 0:3-0:3=!')
  e.ref.run('undo')
  assert.equal(e.edits.at(-1), '2:3-2:4=- 0:3-0:4=-')
  e.ref.replaceAll('quux')
  assert.equal(e.edits.at(-1), '2:0-2:3=quux 0:0-0:3=quux')
  // 一串打的字撤销一次：一处。
  e.caret([1, 3])
  for (const c of 'ab') e.type(c)
  e.ref.run('undo')
  assert.equal(e.edits.at(-1), '1:3-1:5=-')
  e.ref.setValue('quux\nba\nquux')
  assert.equal(e.edits.at(-1), '1:2-1:3=-')
})

test('代码编辑器：应用自己换上的文本不报告，之后的改动从那份文本算起', () => {
  const value = signal('abc')
  const e = editor({ defaultValue: 'abc', get value() { return value() } })
  value.set('reset')
  assert.deepEqual(e.edits, [])
  e.reset('reset')
  e.caret([0, 5])
  e.type('x')
  assert.deepEqual(e.edits, ['0:5-0:5=x'])
})

test('替换当前：空的匹配往前走，不停在同一处', async () => {
  const run = async (text: string, query: string, ...steps: string[]) => {
    const e = editor({ defaultValue: text, search: { query, regex: true } })
    const out: string[] = []
    for (const step of steps) {
      if (step === 'next') e.ref.run('findNext')
      else e.ref.replace(step === 'empty' ? '' : '!')
      await rest(0)
      out.push(await e.selected())
    }
    return [e.value, ...out]
  }
  assert.deepEqual(await run('one\n二', '$', 'next', '!', '!', 'empty'), ['one!\n二!', '0:3', '1:1', '0:4', '1:2'])
  assert.deepEqual(await run('x\nx', '^|x', '!'), ['!x\nx', '0:1-0:2'])
  assert.deepEqual(await run('one  \n二', '[ ]*$', 'next', '!', '!'), ['one!\n二!', '0:3-0:5', '1:1', '0:4'])
  assert.deepEqual(await run('one  \n二 ', '[ ]*$', 'next', 'empty'), ['one\n二 ', '0:3-0:5', '1:1-1:2'])
  assert.deepEqual(await run('xxx', 'x', 'next', '!'), ['!xx', '0:0-0:1', '0:1-0:2'])
})

/** 打一个 `.`，接受代码片段 `source`。 */
async function inserted(source: string, more: any = {}) {
  const accepted: any[] = []
  const e = editor({
    defaultValue: 'x ', completion: true, completionTriggerCharacters: ['.'], onCompletionAccept: (a: any) => accepted.push(a.item.label), ...more,
    onCompletionRequest: (r: any) => setTimeout(() => e.ref.presentCompletions(r.id, [{ label: 'item', kind: 'snippet', insertText: source }])),
  })
  e.caret([0, 2])
  e.type('.')
  await rest()
  e.tap('item')
  await rest()
  return Object.assign(e, { accepted })
}

test('代码片段的选项：列出来，点一个就换上并到下一处，撤销一次回来', async () => {
  const e = await inserted('fetch(${1:url}, { method: "${2|GET,POST,PATCH|}" })$0')
  assert.equal(e.value, 'x .fetch(url, { method: "GET" })')
  assert.equal(await e.selected(), '0:9-0:12')
  assert.ok(!e.shows('POST'))
  e.type('\t')
  await rest()
  assert.equal(await e.selected(), '0:25-0:28')
  assert.ok(e.shows('PATCH'))
  e.tap('POST')
  await rest()
  assert.equal(e.value, 'x .fetch(url, { method: "POST" })')
  assert.equal(await e.selected(), '0:33')
  assert.ok(!e.shows('PATCH'))
  assert.deepEqual(e.accepted, ['item'])

  // 编号相同的一起换；撤销以后从那一处接着跳。
  const linked = await inserted('${1|let,const|} a = 1; $1 b = 2; ${2:ok}')
  assert.equal(await linked.selected(), '0:14 0:3-0:6')
  linked.tap('const')
  assert.equal(linked.value, 'x .const a = 1; const b = 2; ok')
  assert.equal(await linked.selected(), '0:29-0:31')
  linked.ref.run('undo')
  assert.equal(linked.value, 'x .let a = 1;  b = 2; ok')
  linked.type('\t')
  assert.equal(await linked.selected(), '0:22-0:24')
})

test('代码片段的选项：打字、失去焦点就收起来，自己打的字不会被盖掉', async () => {
  const typed = await inserted('${1|GET,POST|} ${2:url}')
  assert.ok(typed.shows('POST'))
  typed.type('P')
  assert.ok(!typed.shows('POST'))
  typed.type('UT')
  typed.type('\t')
  assert.equal(typed.value, 'x .PUT url')
  assert.equal(await typed.selected(), '0:7-0:10')

  const last = await inserted('${1|GET,POST|}$0')
  last.tap('POST')
  last.type(';')
  assert.equal(last.value, 'x .POST;')

  const left = await inserted('${1|GET,POST|} ${2:url}')
  left.blur()
  assert.ok(!left.shows('POST'))
  assert.equal(left.value, 'x .GET url')
})

test('补全：几个光标同一行，应用给的范围只跟着自己那个光标变长', async () => {
  const run = async (text: string, carets: [number, number][], range: any, first: string) => {
    let id = 0
    const e = editor({ defaultValue: text, completion: true, onCompletionRequest: (r: any) => (id = r.id) })
    e.caret(...carets)
    e.type(first)
    e.ref.presentCompletions(id, [{ label: 'print', range }])
    await rest()
    e.type('r')
    await rest()
    e.type('\t')
    return e.value
  }
  const columns = (a: number, b: number) => ({ start: { line: 0, column: a }, end: { line: 0, column: b } })
  // 主光标是最后一个：左边那个。
  assert.equal(await run(', ;', [[0, 2], [0, 0]], columns(0, 1), 'p'), 'print, print;')
  assert.equal(await run('😀', [[0, 2]], columns(99, 2), 'p'), '😀print')
})

test('行内补全：应用答复空的就清掉', async () => {
  const asked: number[] = []
  const e = editor({ completion: true, inlineCompletionDelay: 1, onInlineCompletionRequest: (r: any) => asked.push(r.id) })
  e.type('p')
  await rest()
  e.ref.presentInlineCompletion(asked[0], 'ln\r\n!')
  assert.ok(e.shows('ln\n!'))
  e.ref.presentInlineCompletion(asked[0], '')
  assert.ok(!e.shows('ln\n!'))
  e.ref.presentInlineCompletion(asked[0], 'late')
  assert.ok(!e.shows('late'))
})

test('运算符的颜色：主题没有写时和关键字一样', async () => {
  await loadLanguage('rust')
  const kinds = (id: string, code: string) => highlight(id, code)![0].filter(([, , t]) => t === 'keyword' || t === 'operator').map(([a, b, t]) => [code.slice(a, b), t])
  assert.deepEqual(kinds('script/ts', 'const a = typeof b'), [['const', 'keyword'], ['typeof', 'operator']])
  assert.deepEqual(kinds('rust', 'let a = b as u8;'), [['let', 'keyword'], ['as', 'operator']])
  assert.equal(tokenStyle('operator').color, tokenStyle('keyword').color)
  setTheme({ cssVars: { theme: { syntax: { keyword: { color: '#d73a49' } } } } } as any)
  assert.equal(tokenStyle('operator').color, '#d73a49')
  setTheme({ cssVars: { theme: { syntax: { keyword: { color: '#d73a49' }, operator: { color: '#123456' } } } } } as any)
  assert.equal(tokenStyle('operator').color, '#123456')
  setTheme(null)
  assert.deepEqual([tokenStyle('bold'), tokenStyle('italic')], [{ fontWeight: 'bold' }, { fontStyle: 'italic' }])
})
