// `buffer`、`crypto`、`zlib`：范围、填充和出错的写法照官方；输入和期望值取自官方的测试。
import assert from 'node:assert/strict'
import { randomBytes as nodeRandom } from 'node:crypto'
import { test } from 'node:test'
import { gzipSync as nodeGzip } from 'node:zlib'
import './setup.ts'

;(globalThis as any).wx = Object.assign(Object.create((globalThis as any).wx), {
  getRandomValues({ length, success, complete }: any) {
    setTimeout(() => (success({ randomValues: nodeRandom(length).buffer.slice(0) }), complete()))
  },
})
const { Buffer: Own } = (await import('../../src/runtime/node/buffer.ts')) as any
const own = (await import('../../src/runtime/node/crypto.ts')) as any
const { prepareRandom } = await import('../../src/runtime/realm/random.ts')
const { gunzipSync, inflateRawSync, deflateRawSync, gunzip } = await import('../../src/runtime/node/zlib.ts')
const { structuredClone } = await import('../../src/runtime/realm/index.ts')
await prepareRandom()
await new Promise((resolve) => setTimeout(resolve, 20))

const tried = (f: () => any) => {
  try {
    return String(f())
  } catch (error: any) {
    return `${error.name}:${error.code}`
  }
}
const hex = (f: () => any) => {
  try {
    return f().toString('hex')
  } catch (error: any) {
    return error.name
  }
}

test('Buffer.alloc：按字节重复填充物，没有字节的填充物得到全 0', () => {
  const bytes = Uint8Array.of(9, 1, 2)
  for (const make of [() => Own.alloc(2, ''), () => Own.alloc(2, '', 'hex'), () => Own.alloc(2, ' \n', 'base64'), () => Own.alloc(2, new Uint8Array(0)), () => Own.alloc(2, new ArrayBuffer(0)), () => Own.alloc(2, new Float32Array(0)), () => Own.alloc(2, {})]) assert.equal(hex(make), '0000', String(make))
  const cases: [() => any, string][] = [
    [() => Own.alloc(7, 'abc'), '61626361626361'], [() => Own.alloc(2, 'abc'), '6162'], [() => Own.alloc(0, 'abc'), ''],
    [() => Own.alloc(3, 'ff01', 'hex'), 'ff01ff'], [() => Own.alloc(3, '_-8=', 'base64'), 'ffefff'],
    [() => Own.alloc(3, 'a', 'utf16be'), '006100'], [() => Own.alloc(3, 'a', ' UTF-16LE '), '610061'],
    [() => Own.alloc(3, bytes.subarray(1)), '010201'], [() => Own.alloc(5, new Uint16Array([0x201])), '0102010201'],
    [() => Own.alloc(3, new DataView(bytes.buffer, 1)), '010201'], [() => Own.alloc(2, 7), '0707'],
    [() => Own.alloc(2, 'a', 1), 'TypeError'], [() => Own.alloc(2 ** 45, 'a'), 'RangeError'],
  ]
  for (const [make, expected] of cases) assert.equal(hex(make), expected, String(make))
})

test('Buffer：范围不超出自己的字节', () => {
  const text = Own.from('hello world')
  const letters = () => Own.from('abcdef')
  const three = Uint8Array.of(1, 2, 3).buffer
  const cases: [() => any, string][] = [
    [() => text.toString('utf8', 5, 2), ''], [() => text.toString('hex', 20, 2), ''], [() => text.toString('utf8', 6, 99), 'world'],
    [() => text.toString('utf8', 2, 2), ''], [() => text.toString('utf8', -3, 5), 'hello'],
    [() => Own.from(three, 1, 2 ** 32 - 1).join(), '2,3'], [() => Own.from(three, 1, 2 ** 64).join(), '2,3'], [() => Own.from(three, 1, 1).join(), '2'], [() => Own.from(three, 1).join(), '2,3'],
    [() => { const b = letters(); return [b.copy(b, 2, 0, 4), b] }, '4,ababcd'], [() => { const b = letters(); return [b.copy(b, 0, 2), b] }, '4,cdefef'],
    [() => { const b = letters(); return [b.copy(b), b] }, '6,abcdef'], [() => { const b = letters(); return [letters().copy(b, 5), b] }, '1,abcdea'],
    [() => letters().copy(letters(), 7), '0'], [() => letters().copy(letters(), 0, 4, 2), '0'], [() => letters().copy(letters(), 0, 7), 'RangeError:undefined'],
    [() => Own.prototype.copy.length, '1'],
    // 按字节写进别的数组。
    [() => { const u = new Uint16Array(2); return [Own.from([1, 2, 3]).copy(u, 1), new Uint8Array(u.buffer)] }, '3,0,1,2,3'],
  ]
  for (const [run, expected] of cases) assert.equal(tried(run), expected, String(run))
})

test('randomInt：空的范围报错，大的范围也取得到', () => {
  const range = 'RangeError:ERR_OUT_OF_RANGE'
  const { randomInt } = own
  const cases: [() => any, string][] = [
    [() => randomInt([].length), range], [() => randomInt(5, 5), range], [() => randomInt(0.5), range], [() => randomInt(NaN), range], [() => randomInt(3, 1), range],
    [() => randomInt(1), '0'], [() => randomInt(-3, -2), '-3'], [() => randomInt(2 ** 48) !== randomInt(-(2 ** 48), 0), 'true'],
  ]
  for (const [run, expected] of cases) assert.equal(tried(run), expected, String(run))
  const seen = new Set<number>()
  for (let i = 0; i < 2000; i++) seen.add(randomInt(-2, 3))
  assert.deepEqual([...seen].sort((a, b) => a - b), [-2, -1, 0, 1, 2])
  assert.ok(Array.from({ length: 60 }, () => randomInt(2 ** 48)).some((n) => n >= 2 ** 32))
})

test('randomFill：只写给的那一段，超出时报错', async () => {
  const { randomFill, randomFillSync, getRandomValues } = own
  /** 每 32 字节一格，写过的是 1。 */
  const written = (buffer: ArrayBuffer) => Array.from({ length: buffer.byteLength / 32 }, (_, i) => (new Uint8Array(buffer, i * 32, 32).some((x) => x) ? 1 : 0)).join('')
  const refused = 'RangeError:ERR_OUT_OF_RANGE'
  const cases: [() => any, string][] = [
    [() => { const d = new DataView(new ArrayBuffer(96), 32); randomFillSync(d); return written(d.buffer as ArrayBuffer) }, '011'],
    [() => { const b = new ArrayBuffer(64); return randomFillSync(b) === b && written(b) }, '11'],
    [() => { const u = new Uint16Array(64); randomFillSync(u.subarray(16), 32, 32); return written(u.buffer) }, '0010'],
    [() => randomFillSync(new Uint8Array(8), 9), refused], [() => randomFillSync(new Uint8Array(8), 4, 5), refused],
    [() => randomFillSync(new Uint8Array(new ArrayBuffer(8), 0, 4), 2, 3), refused], [() => randomFillSync(new Uint8Array(8), 8, 0).length, '8'],
    [() => typeof randomFillSync({}), 'object'],
    [() => getRandomValues(new Uint8Array(65536)).length, '65536'], [() => getRandomValues(new Uint8Array(65537)), 'QuotaExceededError:22'],
    [() => getRandomValues(new Float32Array(4)), 'TypeMismatchError:17'], [() => getRandomValues(new DataView(new ArrayBuffer(4))), 'TypeMismatchError:17'],
    [() => randomFill(new Uint8Array(8)), 'Error:undefined'],
    [() => own.randomBytes(100000).length, '100000'],
  ]
  for (const [run, expected] of cases) assert.equal(tried(run), expected, String(run))
  const answer = (target: any, ...rest: any[]) => new Promise<any>((resolve) => randomFill(target, ...rest, (error: any, done: any) => resolve(error ?? done)))
  assert.equal((await answer(new Uint8Array(8), 9, 1)).code, 'ERR_OUT_OF_RANGE')
  // 只给一个数时是长度。
  const one = await answer(new Uint8Array(96), 32)
  assert.equal(written(one.buffer), '100')
})

test('zlib：应用自己的 maxOutputLength 可以定得更低', async () => {
  const small = nodeGzip(new Uint8Array(4096))
  assert.equal(gunzipSync(small, { maxOutputLength: 4096 }).length, 4096)
  assert.throws(() => gunzipSync(small, { maxOutputLength: 64 }), RangeError)
  assert.throws(() => gunzipSync(small, { maxOutputLength: -1 }), RangeError)
  assert.throws(() => gunzipSync(small, { maxOutputLength: '64' }), TypeError)
  assert.throws(() => inflateRawSync(deflateRawSync(new Uint8Array(4096)), { maxOutputLength: 999 }), RangeError)
  // 几段接在一起时算总数。
  assert.throws(() => gunzipSync(Buffer.concat([small, small]), { maxOutputLength: 5000 }), RangeError)
  // 自有的 `__proto__` 只是普通属性；取值函数只读一次。
  assert.equal(gunzipSync(small, JSON.parse('{"__proto__":{"maxOutputLength":1}}')).length, 4096)
  let reads = 0
  assert.throws(() => gunzipSync(small, { get maxOutputLength() { return reads++ ? undefined : 64 } }), RangeError)
  assert.ok((await new Promise<any>((resolve) => gunzip(small, { maxOutputLength: 64 }, resolve))) instanceof RangeError)
})

test('structuredClone：自有的 `__proto__` 照样是属性', () => {
  const copy = structuredClone(JSON.parse('{"__proto__":{"a":1},"b":2}'))
  assert.equal(JSON.stringify(copy), '{"__proto__":{"a":1},"b":2}')
  assert.equal(Object.getPrototypeOf(copy), Object.prototype)
  assert.equal(copy.a, undefined)
})

test('WebSocket：对方一直发、应用一直不读，到上限就断开；已经到的读得完，再读报错', async () => {
  const on: any = {}
  let closed = 0
  const task = { onOpen: (f: any) => (on.open = f), onMessage: (f: any) => (on.message = f), onClose: (f: any) => (on.close = f), onError() {}, close: () => void (closed++, setTimeout(() => on.close({ code: 1000 }))) }
  ;(globalThis as any).wx.connectSocket = () => task
  const { connect } = await import('../../src/runtime/node/websocket.ts')
  const opened = connect('wss://a.com')
  on.open()
  const socket = await opened
  const chunk = new ArrayBuffer(1 << 20)
  // 边收边读不算。
  for (let i = 0; i < 100; i++) {
    on.message({ data: chunk })
    await socket.read()
  }
  assert.equal(closed, 0)
  for (let i = 0; i < 70; i++) on.message({ data: chunk })
  assert.equal(closed, 1)
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(socket.closeCode, 1008)
  for (let i = 0; i < 63; i++) assert.equal(((await socket.read()) as Uint8Array).length, 1 << 20)
  await assert.rejects(socket.read(), { code: 'ERR_NSH_QUOTA_EXCEEDED' })
})
