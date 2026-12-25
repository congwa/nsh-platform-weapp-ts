// `response.body`：应用读过它，请求才分块。
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { readApp } from '../../src/cli/config.ts'
import { writeProject } from '../../src/cli/project.ts'
import type { Opened } from '../harness/run.ts'
import { openKit, result, skip } from './kit.ts'

let p: Opened
let send: ((text: string | null) => void) | null = null
const api = (req, res, url) => {
  if (url.pathname !== '/api/stream') return res.end('{}')
  res.writeHead(200, { 'content-type': 'text/plain' })
  send = (text) => (text === null ? res.end() : res.write(text))
  send('一')
}
before(async () => (p = await openKit({ api })), { timeout: 60000 })
after(() => p && p.close())

test('读 response.body 的应用：每一块到了就能读，不等请求结束', skip, async () => {
  await p.tap('流式')
  await result(p, '[一]')
  send('二')
  await result(p, '[一][二]')
  send(null)
  await result(p, '[一][二] 完')
  assert.deepEqual((await p.calls()).filter((c) => c[0] === 'request').at(-1).slice(-1), [true])
  assert.deepEqual(await p.errors(), [])
})

test('没有读过 body 的应用不分块', async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), 'weapp-ts-streams-'))
  try {
    const streams = async (name: string) => {
      await writeProject(readApp(path.join(import.meta.dirname, '../apps', name)), { out: path.join(out, name), development: true })
      return /\bstreams"?: ?(true|false)/.exec(await readFile(path.join(out, name, 'nsh/app.js'), 'utf8'))[1]
    }
    assert.deepEqual([await streams('tasks'), await streams('kit')], ['false', 'true'])
  } finally {
    await rm(out, { recursive: true, force: true })
  }
})
