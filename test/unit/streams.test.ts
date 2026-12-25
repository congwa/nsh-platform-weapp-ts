// 流：同一段代码用自己的实现和 Node 的各跑一遍，结果要一样。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import * as own from '../../src/runtime/realm/index.ts'

const collect = async (stream: any) => {
  const out: any[] = []
  for await (const chunk of stream) out.push(chunk)
  return out
}
const settled = (promise: Promise<any>) => promise.then((value) => ['好', value], (error) => ['错', error?.message ?? error])
const wait = (ms = 0) => new Promise((done) => setTimeout(done, ms))
const upper = (s: any) => new s.TransformStream({ transform: (x: string, c: any) => c.enqueue(x.toUpperCase()), flush: (c: any) => c.enqueue('完') })

const cases: Record<string, (s: any) => Promise<any>> = {
  '放入、关闭、逐块读': async (s) => {
    const stream = new s.ReadableStream({ start: (c: any) => (c.enqueue(1), c.enqueue(2), c.close()) })
    const reader = stream.getReader()
    return [stream.locked, await reader.read(), await reader.read(), await reader.read(), await settled(reader.closed)]
  },
  '要的时候才取': async (s) => {
    const log: any[] = []
    let n = 0
    const stream = new s.ReadableStream({ pull: (c: any) => void (log.push(`取 ${++n}`), n > 3 ? c.close() : c.enqueue(n)) }, { highWaterMark: 2 })
    await wait()
    log.push('开始读')
    log.push(await collect(stream))
    return log
  },
  '出错：等着的读和以后的读都失败': async (s) => {
    let control: any
    const reader = new s.ReadableStream({ start: (c: any) => void (control = c) }).getReader()
    const waiting = settled(reader.read())
    control.error(new Error('断了'))
    return [await waiting, await settled(reader.read()), await settled(reader.closed), control.desiredSize]
  },
  '取消：提前离开循环时通知源头': async (s) => {
    const log: any[] = []
    const stream = new s.ReadableStream({ pull: (c: any) => c.enqueue('x'), cancel: () => void log.push('取消') })
    for await (const x of stream) {
      log.push(x)
      break
    }
    return [...log, stream.locked, await stream.getReader().read()]
  },
  '占用：不能同时有两个读者，放开以后可以': async (s) => {
    const stream = new s.ReadableStream({ start: (c: any) => (c.enqueue(1), c.close()) })
    const reader = stream.getReader()
    assert.throws(() => stream.getReader(), TypeError)
    reader.releaseLock()
    return [stream.locked, (await settled(reader.read()))[0], await collect(stream)]
  },
  '分成两份': async (s) => {
    const [a, b] = new s.ReadableStream({ start: (c: any) => (c.enqueue(1), c.enqueue(2), c.close()) }).tee()
    return [await collect(a), await collect(b)]
  },
  '分成两份：都取消才通知源头': async (s) => {
    const log: any[] = []
    const [a, b] = new s.ReadableStream({ cancel: (why: any) => void log.push(why) }).tee()
    void a.cancel('甲')
    await wait()
    log.push('只有一个')
    await b.cancel('乙')
    return log
  },
  '字节流：读进给的缓冲区，剩下的留着': async (s) => {
    const stream = new s.ReadableStream({ type: 'bytes', start: (c: any) => (c.enqueue(Uint8Array.of(1, 2, 3, 4, 5)), c.close()) })
    const reader = stream.getReader({ mode: 'byob' })
    const out: any[] = []
    for (;;) {
      const { value, done } = await reader.read(new Uint8Array(2))
      if (done) return out
      out.push([...value])
    }
  },
  '从迭代器': async (s) => collect(s.ReadableStream.from((async function* () { yield 1; yield 2 })())),
  '写入：按次序，前一块写完才写下一块；关闭': async (s) => {
    const log: any[] = []
    const stream = new s.WritableStream({ async write(x: any) { log.push(`写 ${x}`); await wait(5); log.push(`完 ${x}`) }, close: () => void log.push('关') }, { highWaterMark: 2 })
    const writer = stream.getWriter()
    log.push(writer.desiredSize)
    void writer.write(1)
    void writer.write(2)
    log.push(writer.desiredSize)
    await writer.ready
    const midway = log.includes('完 1') && !log.includes('完 2')
    await writer.close()
    return [...log, midway, await settled(writer.closed), (await settled(writer.write(3)))[0]]
  },
  '写入失败：后面的都失败，不再调用': async (s) => {
    const log: any[] = []
    const writer = new s.WritableStream({ write: (x: any) => { log.push(x); if (x === 2) throw new Error('满了') } }).getWriter()
    const all = [1, 2, 3].map((x) => settled(writer.write(x)))
    return [await Promise.all(all), log, await settled(writer.closed), await settled(writer.ready), writer.desiredSize]
  },
  '中止写入': async (s) => {
    const log: any[] = []
    const writer = new s.WritableStream({ abort: (why: any) => void log.push(why) }).getWriter()
    await writer.abort('不要了')
    return [log, await settled(writer.write(1)), await settled(writer.closed)]
  },
  '转换': async (s) => collect(new s.ReadableStream({ start: (c: any) => (c.enqueue('a'), c.enqueue('b'), c.close()) }).pipeThrough(upper(s))),
  '转换出错：读的一侧失败，源头被取消': async (s) => {
    const log: any[] = []
    const source = new s.ReadableStream({ pull: (c: any) => c.enqueue('x'), cancel: (why: any) => void log.push(why.message) })
    const out = source.pipeThrough(new s.TransformStream({ transform() { throw new Error('坏了') } }))
    log.push(await settled(collect(out)))
    await wait(5)
    return log
  },
  '背压：下游没有读，源头不会一直取': async (s) => {
    let n = 0
    const out = new s.ReadableStream({ pull: (c: any) => c.enqueue(`${n++}`) }).pipeThrough(upper(s))
    await wait(20)
    const reader = out.getReader()
    const first = await reader.read()
    await wait(20)
    return [first, n < 8]
  },
  '接到目标：源头出错时中止目标': async (s) => {
    const log: any[] = []
    const source = new s.ReadableStream({ start: (c: any) => c.enqueue(1), pull: (c: any) => c.error(new Error('源头坏了')) }, { highWaterMark: 0 })
    const result = await settled(source.pipeTo(new s.WritableStream({ write: (x: any) => void log.push(x), abort: (why: any) => void log.push(why.message) })))
    return [result, log]
  },
  '接到目标：用 signal 停下': async (s) => {
    const log: any[] = []
    const control = new s.AbortController()
    const source = new s.ReadableStream({ cancel: (why: any) => void log.push(`源 ${why}`) })
    const done = settled(source.pipeTo(new s.WritableStream({ abort: (why: any) => void log.push(`目标 ${why}`) }), { signal: control.signal }))
    await wait()
    control.abort('停')
    return [await done, log.sort(), source.locked]
  },
  '文字编解码：断开的字符接得上': async (s) => {
    const bytes = new TextEncoder().encode('中😀文')
    const stream = new s.ReadableStream({ start(c: any) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close() } })
    const text = await collect(stream.pipeThrough(new s.TextDecoderStream()))
    const back = await collect(new s.ReadableStream({ start: (c: any) => (c.enqueue('a\ud83d'), c.enqueue('\ude00b'), c.close()) }).pipeThrough(new s.TextEncoderStream()))
    return [text.join(''), Buffer.concat(back).toString()]
  },
  '按字节数算队列': async (s) => {
    let control: any
    new s.ReadableStream({ start: (c: any) => void (control = c) }, new s.ByteLengthQueuingStrategy({ highWaterMark: 10 }))
    control.enqueue(new Uint8Array(4))
    return [control.desiredSize, new s.CountQueuingStrategy({ highWaterMark: 3 }).size()]
  },
}
for (const [name, run] of Object.entries(cases)) test(name, async () => assert.deepEqual(await run(own), await run(globalThis)))
