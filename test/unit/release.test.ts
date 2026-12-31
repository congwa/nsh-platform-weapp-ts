// 发布脚本：标签、版本、更新说明。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { mismatches, notes, parseTag, versions } from '../../scripts/release.ts'

const ROOT = path.join(import.meta.dirname, '../..')

test('标签：beta 用 beta 的 dist-tag，写法不对的不收', () => {
  assert.deepEqual(parseTag('v0.12.0'), { version: '0.12.0', distTag: 'latest', prerelease: false })
  assert.deepEqual(parseTag('v1.0.0-beta.12'), { version: '1.0.0-beta.12', distTag: 'beta', prerelease: true })
  for (const bad of ['0.12.0', 'v0.12', 'v0.12.0-rc.1', 'v0.12.0-beta', 'v0.12.0; ls', 'v0.12.0\n', '']) assert.throws(() => parseTag(bad), /不对/, bad)
})

test('版本：三处要和标签一致', () => {
  const found = versions()
  assert.deepEqual(Object.keys(found), ['package.json', 'nsh.json', 'src/cli/main.ts'])
  assert.deepEqual(mismatches(found['package.json'], found), [])
  assert.deepEqual(mismatches('1.0.0', { 'package.json': '1.0.0', 'nsh.json': '0.9.0', 'src/cli/main.ts': undefined }), ['nsh.json 里是 0.9.0，标签是 1.0.0', 'src/cli/main.ts 里是 （没有找到），标签是 1.0.0'])
})

test('更新说明：取对应版本的一节；beta 没有自己的一节时用正式版的', () => {
  const text = '# 记录\n\n说明\n\n## 0.2.0-beta.1\n\n试用\n\n## 0.2.0（2026-01-01）\n\n### 新增\n\n- 甲\n\n---\n\nEnglish\n\n## 0.1.0\n\n第一版\n'
  assert.equal(notes(text, '0.1.0'), '第一版')
  assert.equal(notes(text, '0.2.0'), '### 新增\n\n- 甲\n\n---\n\nEnglish')
  assert.equal(notes(text, '0.2.0-beta.1'), '试用')
  assert.equal(notes(text, '0.2.0-beta.2'), notes(text, '0.2.0'))
  assert.throws(() => notes(text, '0.3.0'), /没有 0\.3\.0 的说明/)
  assert.throws(() => notes('## 1.0.0\n\n## 0.9.0\n\nx', '1.0.0'), /没有/)
  assert.ok(notes(readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'), versions()['package.json']).length > 0)
})
