// 差异视图：读补丁、补丁里的文件、更新时留住的行。用例取自官方 `diff/patch.rs`、`diff/files.rs`、`diff/model.rs`。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import { batch, root, signal } from '../../src/runtime/core/reactive.ts'
import { walk, type Node } from '../../src/runtime/core/node.ts'
import { fileRows } from '../../src/runtime/base/diff/layout.ts'
import { DiffModel } from '../../src/runtime/base/diff/model.ts'
import { parsePatch } from '../../src/runtime/base/diff/patch.ts'
import { fromPatch } from '../../src/runtime/base/diff/source.ts'
import { DiffView } from '../../src/runtime/base/diff/view.ts'

const HUNK = '@@ -1 +1 @@\n-old\n+new\n'
const MAIL = 'From 1234 Mon Sep 17 00:00:00 2001\n'
const listed = (patch: string) => parsePatch(patch).map((f) => [f.oldPath, f.newPath, f.hunks.length])
const modified = (path: string) => [path, path, 1]
const file = (old: string, fresh = old) => `diff --git ${old} ${fresh}\n--- ${old}\n+++ ${fresh}\n${HUNK}`

test('补丁：没有前缀的（--no-prefix）留着 a/、b/ 目录', () => {
  const patch = `diff --git a/old file a/old file
deleted file mode 100644
--- a/old file
+++ /dev/null
@@ -1 +0,0 @@
-old
diff --git "b/\\346\\226\\207.txt" "b/\\346\\226\\207.txt"
--- "b/\\346\\226\\207.txt"
+++ "b/\\346\\226\\207.txt"
${HUNK}diff --git b/data.bin b/data.bin
Binary files b/data.bin and b/data.bin differ
diff --git a/old b/new
similarity index 80%
rename from a/old
rename to b/new
--- a/old
+++ b/new
${HUNK}diff --git a/source b/copy
similarity index 80%
copy from a/source
copy to b/copy
--- a/source
+++ b/copy
${HUNK}`
  assert.deepEqual(parsePatch(patch).map((f) => [f.oldPath, f.newPath]), [
    ['a/old file', null], ['b/文.txt', 'b/文.txt'], ['b/data.bin', 'b/data.bin'], ['a/old', 'b/new'], ['a/source', 'b/copy'],
  ])
})

test('补丁：路径和 git 改的一样', () => {
  // `git apply` 对每条路径都去掉第一层目录。
  assert.deepEqual(listed([file('a/a/x', 'b/a/x'), file('a/config'), file('src/y'), `--- a/plain\n+++ b/plain\n${HUNK}`].join('')), ['a/x', 'config', 'y', 'plain'].map(modified))
  for (const names of ['a/x b/y', 'i/x w/y']) assert.deepEqual(listed(`diff --git ${names}\nrename from x\nrename to y\n${file('a/z')}`), [['x', 'y', 0], modified('z')])
  // 只有 `---`、`+++` 带前缀。
  assert.deepEqual(listed(`diff --git src/x src/x\n--- a/src/x\n+++ b/src/x\n${HUNK}${file('a/z')}`), ['src/x', 'z'].map(modified))
  // `diff.mnemonicPrefix`。
  assert.deepEqual(listed(file('i/src/x', 'w/src/x')), [modified('src/x')])
  assert.deepEqual(listed('diff --git i/run.sh w/run.sh\nold mode 100644\nnew mode 100755\n'), [['run.sh', 'run.sh', 0]])
  assert.deepEqual(listed('--- config\n+++ /dev/null 1970-01-01 00:00:00 +0000\n@@ -1 +0,0 @@\n-old\n'), [['config', null, 1]])
  assert.deepEqual(listed(file('a/x') + file('src/y')), ['a/x', 'src/y'].map(modified))
  assert.deepEqual(listed(`--- old/n.txt\t2024-01-02\n+++ new/n.txt\t2024-01-02\n${HUNK}`), [['old/n.txt', 'new/n.txt', 1]])
  assert.deepEqual(listed('diff --git "a/\\346\\226\\207 \\"q\\".txt" b/x y\nold mode 1\n'), [['文 "q".txt', 'x y', 0]])
  assert.deepEqual(listed('diff --git a/x "b/y\\tz"\nold mode 1\ndiff --git a/a b c b/a b c\nold mode 1\n'), [['x', 'y\tz', 0], ['a b c', 'a b c', 0]])
})

test('补丁：文件名末尾的空格是名字的一部分', () => {
  const patch = `diff --git a/notes b/notes\n--- a/notes\n+++ b/notes\n${HUNK}diff --git a/notes  b/notes \n--- a/notes \t\n+++ b/notes \t\n${HUNK}`
  assert.deepEqual(listed(patch), ['notes', 'notes '].map(modified))
})

test('补丁：提交信息里写完整的差异算一个文件，不完整的不算', () => {
  const mail = `${MAIL}Subject: [PATCH] x\n\nThe earlier change was:\n\n--- a/config\n+++ b/config\n${HUNK}---\n file | 2 +-\n\n${file('a/file', 'b/file')}-- \n2.50.0\n\n`
  const expected = [modified('config'), modified('file')]
  assert.deepEqual(listed(mail), expected)
  assert.deepEqual(listed(mail.replace(/\n/g, '\r\n')), expected)
  assert.deepEqual(listed(mail.repeat(2)), [...expected, ...expected])
  assert.deepEqual(listed(`${file('a/file', 'b/file')}${MAIL}--- a/config\n+++ b/config\n${HUNK}${file('a/other', 'b/other')}`), ['file', 'config', 'other'].map(modified))
  for (const quote of [
    '--- before\n+++ after\n', HUNK, '@@ something @@\n', '--- before\n+++ after\n@@ ... @@\n-old\n+new\n', 'diff --git a/quoted b/quoted\n',
    // git 读不了的改动。
    '--- before\n+++ after\n@@ -1,9 +1,9 @@\n-old\n+new\n...\n', '--- before\n+++ after\n@@ -... @@\n-old\n+new\n',
  ]) assert.deepEqual(listed(`${MAIL}Subject: [PATCH] x\n\n${quote}\n---\n${file('a/file', 'b/file')}`), [modified('file')], quote)
  assert.deepEqual(listed(`${MAIL}Subject: [PATCH] x\n\n--- before\n+++ after\n${HUNK}`), [['before', 'after', 1]])
})

test('补丁：git 的文件开头到不认识的一行为止；写坏的改动报错', () => {
  for (const between of ['\n', `${MAIL}rename to message\n\n`]) {
    const files = parsePatch(`diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n${between}--- a/config\n+++ b/config\n${HUNK}`)
    assert.deepEqual(files.map((f) => [f.newPath, f.newMode, f.hunks.length]), [['run.sh', '100755', 0], ['config', null, 1]])
  }
  assert.deepEqual(listed(`diff --git a/none b/none\ndiff --git a/logo b/logo\nindex 1..2 100644\nBinary files a/logo and b/logo differ\n--- a/config\n+++ b/config\n${HUNK}`), [['none', 'none', 0], ['logo', 'logo', 0], modified('config')])
  assert.deepEqual(listed(`diff --git a/x b/x\n\n--- a/x\n+++ b/x\n${HUNK}`), [modified('x')])
  const [mixed] = parsePatch(`diff --git a/x b/x\n--- a/config\nold mode 100644\n+++ b/config\nnew mode 100755\n${HUNK}`)
  assert.deepEqual([mixed.oldPath, mixed.newPath, mixed.newMode], ['config', 'config', '100755'])
  assert.throws(() => parsePatch(`${MAIL}\ndiff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -bad\n`), /第 6 行/)
  assert.throws(() => parsePatch(`${MAIL}\n--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n a\n`), /没有写完/)
  assert.throws(() => parsePatch('--- a\n+++ b\n@@ -1 +1 @@\n-a\n-b\n+c\n'), /第 5 行/)
  assert.deepEqual(parsePatch('just some text\n'), [])
  // 改动里的 `---`、`+++` 是内容；行尾的 `\r` 留着。
  const [odd] = parsePatch('--- a/f\r\n+++ b/f\r\n@@ -1,3 +1,3 @@\r\n --- x\r\n--- y\r\n+++ z\r\n\r\n')
  assert.deepEqual(odd.hunks[0].lines, [[' ', '--- x\r'], ['-', '-- y\r'], ['+', '++ z\r'], [' ', '\r']])
})

const PATCH = `diff --git a/a.rs b/a.rs
--- a/a.rs
+++ b/a.rs
@@ -11,3 +11,3 @@ fn a
 one
-two
+TWO
 three
@@ -21,2 +21,3 @@
 x
+y
 z
diff --git a/b.txt b/c.txt
rename from b.txt
rename to c.txt
--- a/b.txt
+++ b/c.txt
@@ -1,2 +1 @@
-gone
 kept
diff --git a/logo.png b/logo.png
Binary files a/logo.png and b/logo.png differ
`

test('补丁：没有改动行的文件说明改了什么', () => {
  const summaries = (patch: string) => fromPatch(patch, null, true).sections.map((f) => f.summary)
  const patch = `diff --git a/a b/b\ncopy from a\ncopy to b\ndiff --git a/c b/c\ndeleted file mode 100755\ndiff --git a/image b/image\nnew file mode 100644\nGIT binary patch
diff --git a/d b/e\nsimilarity index 90%\nrename from d\nrename to e\n--- a/d\n+++ b/e\n@@ -1 +1 @@\n-old\n+ old\n`
  assert.deepEqual(summaries(patch), ['Copied', 'Deleted · Mode 100755', 'Added · Binary file · Mode 100644', null])
  const rows = (source: string, custom: boolean, collapsed: string[] = []) => fileRows(fromPatch(source, null, false), false, custom, new Set(collapsed))
  const all = rows(PATCH, false)
  assert.equal(all.length, 16)
  assert.deepEqual([all[0], all[10], all[14], all[15]], [{ type: 'file', file: 0 }, { type: 'file', file: 1 }, { type: 'file', file: 2 }, { type: 'summary', text: 'Binary file' }])
  // 应用自己画文件头：由它说明。
  assert.deepEqual(rows(PATCH, true), all.slice(0, 15))
  assert.equal(rows(PATCH, false, ['a.rs']).length, 7)
  assert.equal(rows(PATCH, false, ['logo.png']).length, 15)
  // 只有一个文件时没有文件头，连名字一起写。
  assert.deepEqual(rows('diff --git a/old.ts b/new.ts\nsimilarity index 100%\nrename from old.ts\nrename to new.ts\n', false), [{ type: 'summary', text: 'Renamed (100%)  old.ts → new.ts' }])
  assert.deepEqual(rows('diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n', false), [{ type: 'summary', text: 'Mode 100644 → 100755  run.sh' }])
})

test('差异视图：前面的文件变了，后面的文件头、分隔行只挪位置', () => {
  const patch = signal(PATCH)
  const made: string[] = []
  const texts = (node: Node) => {
    const out = new Map<string, Node>()
    walk(node, (n: Node) => void (n.tag === 'raw' && out.set(String(n.props.text), n)))
    return out
  }
  const node: Node = root(() => batch(() => DiffView({ layout: 'unified', get patch() { return patch() } } as any)))
  const custom: Node = root(() => batch(() => DiffView({ layout: 'unified', get patch() { return patch() }, renderSeparator: (s: any) => (made.push(`${s.gap}:${s.header}`), null) } as any)))
  const before = texts(node)
  assert.ok(before.has('b.txt → c.txt') && before.has('Binary file'), [...before.keys()].join('|'))
  assert.deepEqual(made.splice(0), ['0:fn a', '1:', '2:'])
  patch.set(PATCH.replace('@@ -11,3 +11,3 @@ fn a', '@@ -10,4 +10,5 @@ fn a\n zero\n+more'))
  const after = texts(node)
  for (const text of ['b.txt → c.txt', 'logo.png', 'Binary file', 'fn a', '−1']) assert.equal(after.get(text), before.get(text), text)
  assert.notEqual(after.get('a.rs'), before.get('a.rs'))
  assert.ok(after.has('+3') && !after.has('+2'))
  assert.deepEqual(made, [])
  void custom
})

test('差异：改掉的行按共有的词配对，重复的词只算共有的次数', () => {
  const text = (lines: string[]) => lines.map((l) => l + '\n').join('')
  const model = new DiffModel(text(['one two', 'red red blue', '甲乙丙']), text(['unrelated words', 'two one', 'blue red red', '丙乙甲']), [{ old: [0, 3], new: [0, 4] }])
  assert.deepEqual(model.pairs(0), [{ new: 0 }, { old: 0, new: 1 }, { old: 1, new: 2 }, { old: 2, new: 3 }])
})
