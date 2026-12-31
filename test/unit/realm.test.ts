// 逻辑层没有的标准对象：自己的实现和 Node 的逐项对照。
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import * as node from 'node:url'
import { gunzipSync as nodeGunzip, gzipSync } from 'node:zlib'
import './setup.ts'
import * as r from '../../src/runtime/realm/index.ts'
import { createCrypto } from '../../src/runtime/realm/random.ts'
import { createFetch } from '../../src/runtime/realm/fetch.ts'
import { domainToASCII, domainToUnicode } from '../../src/runtime/node/url.ts'
import { gunzipSync } from '../../src/runtime/node/zlib.ts'
import { config } from '../../src/runtime/services/config.ts'

const wait = (ms = 0) => new Promise((done) => setTimeout(done, ms))

test('UTF-8', () => {
  for (const s of ['', 'abc', '中文😀é', '\ud800x']) {
    const bytes = new TextEncoder().encode(s)
    assert.deepEqual([...new r.TextEncoder().encode(s)], [...bytes])
    assert.equal(new r.TextDecoder().decode(bytes), new TextDecoder().decode(bytes))
  }
})

test('base64', () => {
  for (const n of [0, 1, 2, 3, 50]) {
    const bytes = randomBytes(n)
    assert.equal(r.btoa(bytes.toString('latin1')), bytes.toString('base64'))
    assert.equal(r.atob(bytes.toString('base64')), bytes.toString('latin1'))
  }
})

test('URL', () => {
  for (const [url, base] of [
    ['http://a.com'], ['http://A.com:80/x/../y?q=1 2#h k'], ['../z?a', 'http://a.com/b/c/d'], ['//h/p', 'https://a.com'], ['?x=1', 'https://a.com/p?y'],
    ['#q', 'https://a.com/p?y'], ['myapp:foo/bar'], ['myapp://host/p?q'], ['http://u:p@h.com:8080/中文?键=值'], ['file:///a/b'], ['/x', 'http://a.com/b?c#d'],
    ['http://a.com/./b/%2e%2e/c/'], ['mailto:a@b.c'],
  ]) {
    assert.equal(new r.URL(url, base).href, new URL(url, base).href)
    assert.equal(new r.URL(url, base).origin, new URL(url, base).origin)
  }
  for (const url of ['', 'abc', 'http://', 'http://a b']) assert.throws(() => new r.URL(url), TypeError)
  const query = 'a=1&b=2+3&c=%E4%B8%AD&a=4&d'
  assert.equal(new r.URLSearchParams(query).toString(), new URLSearchParams(query).toString())
})

test('取消、克隆', () => {
  const control = new r.AbortController()
  let heard = 0
  control.signal.addEventListener('abort', () => heard++)
  control.abort()
  control.abort()
  assert.equal(heard, 1)
  assert.equal(control.signal.reason.name, 'AbortError')
  const date = new Date(5)
  assert.deepEqual(r.structuredClone({ a: [1, { date }] }), { a: [1, { date }] })
})

test('URL：密码里的 @、中文域名、IPv4 简写、file 地址', () => {
  for (const url of [
    'http://a:b@c:d@h.com/x', 'http://中文.com/路径?问=答', 'https://münchen.de:8080', 'http://EXAMPLE。com/', 'http://1.1/', 'http://0x7f.1/', 'http://a%41b.com/',
    'file://localhost/a', 'file:/a/b', ' http://a.com/x \u0001', 'http://[::1]:80/x',
  ]) assert.equal(new r.URL(url).href, new URL(url).href)
  for (const url of ['http://256.1.1.1/', 'http://1.2.3.4.5/', 'http://a.com:99999/', 'http://a^b/']) assert.throws(() => new r.URL(url), TypeError, url)
  for (const domain of ['中文.com', 'bücher.example', '😀.la', 'a.com', 'xn--fiq228c.com']) {
    assert.equal(domainToASCII(domain), node.domainToASCII(domain))
    assert.equal(domainToUnicode(domain), node.domainToUnicode(domain))
  }
})

test('URL：改主机时没有写端口就留着原来的，不合法的不变', () => {
  for (const [key, value] of [['host', 'b.com'], ['host', 'b.com:81'], ['host', 'b.com:80'], ['host', ''], ['host', 'a@b'], ['host', 'b.com/x'], ['hostname', '中.com'], ['hostname', 'c.com:9'], ['hostname', 'x y']]) {
    const [own, real]: any[] = [new r.URL('http://a.com:8080/p'), new URL('http://a.com:8080/p')]
    own[key] = real[key] = value
    assert.equal(own.href, real.href, `${key} = ${value}`)
  }
})

test('TextDecoder：四种编码、断开的字符、BOM、不合法的字节', () => {
  const samples = ['e4b8ade69687', 'eda080', 'efbbbf61', 'f09f9880ff', 'c3', 'fffe2d4e', '3dd800de', '2d4e87', '4e2d', '80a9ff', 'e282', 'f4908080']
  for (const label of ['utf-8', 'utf-16le', 'utf-16be', 'latin1']) {
    for (const hex of samples) {
      const bytes = Buffer.from(hex, 'hex')
      for (const options of [{}, { fatal: true }, { ignoreBOM: true }]) {
        for (let cut = 0; cut <= bytes.length; cut++) {
          const run = (Decoder: any) => {
            const decoder = new Decoder(label, options)
            try {
              return [decoder.encoding, decoder.decode(bytes.subarray(0, cut), { stream: true }) + decoder.decode(bytes.subarray(cut))]
            } catch (error: any) {
              return error.name
            }
          }
          assert.deepEqual(run(r.TextDecoder), run(TextDecoder), `${label} ${hex} ${cut} ${JSON.stringify(options)}`)
        }
      }
    }
  }
  assert.throws(() => new r.TextDecoder('nope'), RangeError)
})

test('监听可以用 signal 去掉', () => {
  const control = new r.AbortController()
  const target = new r.EventTarget()
  let heard = 0
  target.addEventListener('x', () => heard++, { signal: control.signal })
  target.dispatchEvent(new r.Event('x'))
  control.abort()
  target.dispatchEvent(new r.Event('x'))
  target.addEventListener('x', () => heard++, { signal: control.signal })
  target.dispatchEvent(new r.Event('x'))
  assert.equal(heard, 1)
})

test('随机字节：先取一小池就能用，后台补到 1 MB；一次要很多也够', async () => {
  const asked: number[] = []
  const { ready, crypto } = createCrypto({
    getRandomValues({ length, success, complete }) {
      asked.push(length)
      setTimeout(() => (success({ randomValues: randomBytes(length).buffer.slice(0) }), complete()))
    },
  })
  await ready()
  assert.deepEqual(asked, [65536, 1048576])
  await wait(5)
  crypto.getRandomValues(new Uint8Array(100000))
  crypto.getRandomValues(new Uint8Array(400000))
  assert.throws(() => crypto.getRandomValues(new Uint8Array(1 << 21)), { name: 'QuotaExceededError' })
})
test('随机字节：旧基础库一次给不了 1 MB 时，每次少取', async () => {
  const { ready, crypto } = createCrypto({
    getRandomValues: ({ length, success, fail, complete }) => setTimeout(() => (length > 65536 ? fail({}) : success({ randomValues: new ArrayBuffer(length) }), complete())),
  })
  await ready()
  await wait(5)
  crypto.getRandomValues(new Uint8Array(60000))
  await wait(5)
  crypto.getRandomValues(new Uint8Array(60000))
})

// fetch ---------------------------------------------------------------------

/** 假的 `wx.request`：`run` 决定怎么答。 */
function network(run: (o: any, on: any) => void) {
  const log: any[] = []
  const fetch = createFetch({
    request(o: any) {
      const on: any = {}
      log.push(o)
      setTimeout(() => run(o, on))
      return { abort: () => log.push('abort'), onChunkReceived: (f: any) => (on.chunk = f), onHeadersReceived: (f: any) => (on.head = f) }
    },
  }, () => null)
  return { fetch, log }
}
const bytes = (text: string) => new TextEncoder().encode(text).buffer

test('fetch：读过 body 的应用分块接收，每一块到了就能读', async (t) => {
  t.after(() => void (config.streams = false))
  let on: any
  const { fetch, log } = network((_, given) => (on = given).head({ statusCode: 200, header: { 'Content-Type': 'text/plain' } }))
  config.streams = true
  const response = await fetch('https://a.com/')
  assert.equal(log[0].enableChunked, true)
  const reader = response.body.getReader()
  const read = async () => new TextDecoder().decode((await reader.read()).value)
  on.chunk({ data: bytes('一') })
  assert.equal(await read(), '一')
  on.chunk({ data: bytes('二') })
  assert.equal(await read(), '二')
  log[0].success({ statusCode: 200, header: {}, data: new ArrayBuffer(0) })
  assert.equal((await reader.read()).done, true)
  assert.equal(response.bodyUsed, true)
  await assert.rejects(response.text(), TypeError)
})

test('fetch：没有读 body 的应用不分块；事件流例外；微信不支持分块时 body 是一整块', async () => {
  const { fetch, log } = network((o) => o.success({ statusCode: 200, header: {}, data: bytes('整段') }))
  const response = await fetch('https://a.com/')
  assert.equal(log[0].enableChunked, false)
  const chunks: any[] = []
  for await (const chunk of response.body) chunks.push(new TextDecoder().decode(chunk))
  assert.deepEqual(chunks, ['整段'])
  const events = await fetch('https://a.com/', { headers: { Accept: 'text/event-stream' } })
  assert.equal(log[1].enableChunked, true)
  assert.equal(await events.text(), '整段')
})

test('fetch：不想读了，请求停下；读的途中断开，流报错', async (t) => {
  t.after(() => void (config.streams = false))
  config.streams = true
  const { fetch, log } = network((_, on) => (on.head({ statusCode: 200, header: {} }), on.chunk({ data: bytes('x') })))
  for await (const _ of (await fetch('https://a.com/')).body) break
  assert.equal(log[1], 'abort')
  const response = await fetch('https://a.com/')
  log[2].fail({ errMsg: 'request:fail 断开' })
  await assert.rejects(response.text(), /断开/)
})

test('fetch：跳转报错、PATCH 说明原因、取消、流式请求体', async () => {
  const { fetch, log } = network((o) => o.success(o.url.endsWith('/go') ? { statusCode: 302, header: { Location: '/x' } } : { statusCode: 200, header: { 'Set-Cookie': 'a=1,b=2' }, cookies: ['a=1', 'b=2'], data: o.data || bytes('') }))
  await assert.rejects(fetch('https://a.com/go', { redirect: 'error' }), /redirect is "error"/)
  assert.equal((await fetch('https://a.com/go', { redirect: 'manual' })).status, 302)
  await assert.rejects(fetch('https://a.com/', { method: 'PATCH', body: '1' }), /wx\.request 不能发 PATCH/)
  const body = new r.ReadableStream({ start: (c: any) => (c.enqueue(new Uint8Array([65])), c.enqueue(new Uint8Array([66])), c.close()) })
  const response = await fetch('https://a.com/', { method: 'POST', body })
  assert.deepEqual([await response.clone().text(), await response.text(), response.headers.getSetCookie()], ['AB', 'AB', ['a=1', 'b=2']])
  // 请求结束后不再留着监听：同一个 signal 用很多次也不会越积越多。
  const control = new r.AbortController()
  for (let i = 0; i < 5; i++) await fetch('https://a.com/', { signal: control.signal })
  assert.equal(control.signal._listeners.get('abort').length, 0)
  const slow = fetch('https://a.com/', { signal: control.signal })
  control.abort()
  await assert.rejects(slow, { name: 'AbortError' })
  await assert.rejects(fetch('https://a.com/', { signal: control.signal }), { name: 'AbortError' })
  assert.equal(log.at(-1), 'abort')
})

test('Blob 的地址：fetch 读得到，作废以后读不到', async () => {
  const url = r.URL.createObjectURL(new r.Blob(['内容'], { type: 'text/plain' }))
  assert.match(url, /^blob:/)
  const response = await r.fetch(url)
  assert.deepEqual([response.headers.get('content-type'), await response.text()], ['text/plain', '内容'])
  r.URL.revokeObjectURL(url)
  await assert.rejects(r.fetch(url), TypeError)
  assert.throws(() => r.URL.createObjectURL('x'), TypeError)
})

test('formData()：两种表单；Blob.stream()；data: 地址', async () => {
  const form = new r.FormData()
  form.append('名字', '值\r\n--x')
  form.append('文件', new r.File([Uint8Array.of(0, 255, 13, 10, 13, 10)], 'a "1".bin', { type: 'image/png' }))
  const back = await new r.Response(form).formData()
  const file = back.get('文件')
  assert.deepEqual([back.get('名字'), file.name, file.type, [...(await file.bytes())]], ['值\r\n--x', 'a "1".bin', 'image/png', [0, 255, 13, 10, 13, 10]])
  assert.equal((await new r.Response(new r.URLSearchParams({ a: '1 2' })).formData()).get('a'), '1 2')
  await assert.rejects(new r.Response('x').formData(), TypeError)
  const chunks: any[] = []
  for await (const chunk of new r.Blob(['ab']).stream()) chunks.push(...chunk)
  assert.deepEqual(chunks, [97, 98])
  assert.deepEqual([...(await (await r.fetch('data:,%ff%41')).bytes())], [255, 65])
})

test('gunzip：接在一起的几段都解开', () => {
  const parts = [gzipSync('甲'), gzipSync(Buffer.alloc(70000, 5)), gzipSync('')]
  assert.deepEqual(Buffer.from(gunzipSync(Buffer.concat(parts))), nodeGunzip(Buffer.concat(parts)))
  assert.deepEqual(Buffer.from(gunzipSync(Buffer.concat([...parts, Buffer.alloc(3)]))), nodeGunzip(Buffer.concat(parts)))
  assert.throws(() => gunzipSync(Buffer.concat(parts).subarray(0, -4)))
})

test('事件：派发中去掉的监听不再调用，一个出错不影响其余的，捕获的先调用', (t) => {
  const { Event, EventTarget } = r as any
  const target = new EventTarget()
  const log: string[] = []
  const gone = () => log.push('去掉的')
  const reported: any[] = []
  t.mock.method(globalThis, 'setTimeout', (f: any) => void reported.push(f))
  target.addEventListener('x', () => {
    log.push('一')
    target.removeEventListener('x', gone)
    throw new Error('监听里的错误')
  })
  target.addEventListener('x', gone)
  target.addEventListener('x', (e: any) => (log.push('二'), e.preventDefault()))
  target.addEventListener('x', () => log.push('捕获'), true)
  target.addEventListener('x', (e: any) => e.preventDefault(), { passive: true })
  const event = new Event('x', { cancelable: true })
  assert.equal(target.dispatchEvent(event), false)
  assert.deepEqual(log, ['捕获', '一', '二'])
  assert.deepEqual([event.currentTarget, event.eventPhase], [null, 0])
  // 错误单独报出来。
  assert.equal(reported.length, 1)
  assert.throws(reported[0], /监听里的错误/)
})

test('取消：`onabort` 按设置的先后，`any` 在来源自己的监听之后', () => {
  const { AbortController, AbortSignal } = r as any
  const log: string[] = []
  const c = new AbortController()
  const any = AbortSignal.any([c.signal])
  any.addEventListener('abort', () => log.push('any'))
  c.signal.addEventListener('abort', () => log.push('监听'))
  c.signal.onabort = () => log.push('onabort')
  c.abort()
  assert.deepEqual(log, ['监听', 'onabort', 'any'])
  assert.deepEqual([any.reason.name, any.reason.code], ['AbortError', 20])
})

test('URL：同一种 scheme 的相对写法、IPv6、空的 ? 和 #、不能改的部分', () => {
  const { URL } = r as any
  assert.equal(new URL('http:x?q', 'http://a.com/b/c').href, 'http://a.com/b/x?q')
  assert.equal(new URL('http://[1:0:0:2::]/').host, '[1:0:0:2::]')
  assert.equal(new URL('http://[::ffff:1.2.3.4]/').host, '[::ffff:102:304]')
  assert.equal(URL.canParse('http://[1::2::3]/'), false)
  const u = new URL('https://a.com/p?#')
  assert.deepEqual([u.href, u.search, u.hash], ['https://a.com/p?#', '', ''])
  u.port = '90x'
  u.port = '70000'
  assert.equal(u.host, 'a.com:90')
  const mail = new URL('mailto:a b')
  mail.host = 'c'
  mail.pathname = 'd'
  assert.equal(mail.href, 'mailto:a b')
  assert.equal(new URL('blob:https://a.com/1').origin, 'https://a.com')
})

test('Request、Response、Headers：不合规定的值报错，和浏览器一样', async () => {
  const { Blob, Headers, Request, Response } = r as any
  for (const make of [
    () => new Headers([['a', '中']]), () => new Headers([['a']]), () => new Response('', { status: 99 }), () => new Response('x', { status: 204 }), () => Response.json(undefined),
    () => new Request('相对地址'), () => new Request('http://a.com', { method: 'trace' }), () => new Request('http://u:p@a.com'), () => new Blob('文字' as any),
  ]) assert.throws(make)
  const first = new Request('http://A.com/中', { method: 'post', body: 'x' })
  assert.deepEqual([first.url, first.method, first.signal.aborted], ['http://a.com/%E4%B8%AD', 'POST', false])
  // 交给新的请求以后，原来的算读过了；`clone()` 不算。
  assert.equal(await first.clone().text(), 'x')
  assert.equal(first.bodyUsed, false)
  assert.equal(await new Request(first).text(), 'x')
  assert.equal(first.bodyUsed, true)
})

test('fetch：服务器的响应头里有没编码的中文、状态码少见时照收；# 后面的不发出去', async () => {
  let sent = ''
  const request = createFetch({ request(o: any) {
    sent = o.url
    setTimeout(() => o.success({ statusCode: 999, header: { 'X-Name': '文件', '坏 名字': '1' }, data: new Uint8Array([97]).buffer }))
  } } as any, () => null)
  const answer = await request('https://a.com/x#frag')
  assert.deepEqual([sent, answer.status, answer.headers.get('x-name'), await answer.text()], ['https://a.com/x', 999, '文件', 'a'])
  assert.equal(answer.url, 'https://a.com/x')
})

test('Buffer：各种编码和 Node 一致，官方认的别名都认', async () => {
  const { Buffer: Own } = (await import('../../src/runtime/node/buffer.ts')) as any
  const all = Uint8Array.from({ length: 256 }, (_, i) => i)
  for (const name of ['utf8', 'utf16le', 'ucs-2', 'latin1', 'ascii', 'base64', 'base64url'] as any[]) {
    for (const text of ['hello', '你好', 'é\u0080ÿ€', '😀']) {
      const bytes = Buffer.from(text, name)
      assert.deepEqual([...Own.from(text, name)], [...bytes], `${name} ${text}`)
      if (!name.startsWith('base64')) assert.equal(Own.byteLength(text, name), bytes.length, `${name} ${text}`)
    }
    assert.equal(Own.from(all).toString(name), Buffer.from(all).toString(name), name)
  }
  assert.deepEqual([...Own.from('a€', 'cp1252')], [97, 0x80])
  // 不和 `TextDecoder` 比：Node 22.18 的把 0x80–0x9f 原样输出。
  assert.equal(Own.from(all.subarray(0x7f, 0xa1)).toString('windows-1252'), '\x7f€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ\xa0')
  assert.deepEqual([...Own.from('你', 'utf16be')], [0x4f, 0x60])
  assert.equal(Own.from('你', 'utf16be').toString('utf-16be'), '你')
  assert.deepEqual([Own.isEncoding('ISO-8859-1'), Own.isEncoding('gbk')], [true, false])
  assert.throws(() => Own.from('a', 'gbk'), /Unknown encoding/)
})

test('流：控制器的类、直接写进应用给的缓冲区', async () => {
  const S = await import('../../src/runtime/realm/streams.ts')
  let kind: boolean[] = []
  let kept: any
  const bytes = new S.ReadableStream({
    type: 'bytes',
    pull(c: any) {
      kept = c.byobRequest
      kind = [c instanceof S.ReadableByteStreamController, kept instanceof S.ReadableStreamBYOBRequest]
      kept.view[0] = 7
      kept.respond(1)
    },
  })
  const reader = bytes.getReader({ mode: 'byob' })
  assert.deepEqual([...(await reader.read(new Uint8Array(4))).value], [7])
  assert.deepEqual([kind, kept.view], [[true, true], null])
  assert.throws(() => kept.respond(1), TypeError)
  // 一次写不满要求的长度时接着要。
  assert.deepEqual([...(await reader.read(new Uint8Array(4), { min: 3 })).value], [7, 7, 7])
  const given = new S.ReadableStream({
    type: 'bytes', autoAllocateChunkSize: 8,
    pull(c: any) {
      const { view } = c.byobRequest
      view[0] = 1
      c.byobRequest.respondWithNewView(new Uint8Array(view.buffer, 0, 1))
      c.close()
    },
  })
  const plain = given.getReader()
  assert.deepEqual([...(await plain.read()).value], [1])
  assert.equal((await plain.read()).done, true)
  let made: any[] = []
  new S.ReadableStream({ start: (c: any) => void made.push(c instanceof S.ReadableStreamDefaultController) })
  new S.WritableStream({ start: (c: any) => void made.push(c instanceof S.WritableStreamDefaultController) })
  new S.TransformStream({ start: (c: any) => void made.push(c instanceof S.TransformStreamDefaultController) })
  assert.deepEqual(made, [true, true, true])
})

test('fetch：包里的文件带类型和长度，地址里的大小写、参数、片段不影响', async () => {
  const fetch = createFetch({}, (path: string) => (path === 'images/a.png' ? Uint8Array.of(1, 2) : null), () => 'image/png')
  const answer = await fetch('ASSET:/images/a.png?v=2#top')
  assert.deepEqual([answer.url, answer.headers.get('content-type'), answer.headers.get('content-length')], ['asset:/images/a.png?v=2', 'image/png', '2'])
  await assert.rejects(fetch('asset:/images/b.png'), TypeError)
})
