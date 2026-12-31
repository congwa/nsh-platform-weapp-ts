// crypto.getRandomValues 是同步接口，微信的 wx.getRandomValues 是异步接口。
// 启动时先取一小池，不耽误打开；接着在后台补到 1 MB（微信一次最多给这么多），用掉一半再补。
// 池空时报错，不退回 Math.random。

import { DOMException } from './events.ts'

const FIRST = 65536
const POOL = 1048576

function createCrypto(wx) {
  let pool = []
  let size = 0
  let filling = null
  let want = POOL
  const fill = (length = want) => {
    if (filling || typeof wx.getRandomValues !== 'function') return filling || Promise.resolve()
    filling = new Promise<void>((resolve) => {
      wx.getRandomValues({
        length,
        success(res) {
          const bytes = new Uint8Array(res.randomValues)
          pool.push(bytes)
          size += bytes.length
        },
        // 这个基础库一次给不了这么多：以后每次少取一些。
        fail: () => void (want = FIRST),
        complete() {
          filling = null
          resolve()
        },
      })
    })
    return filling
  }
  const take = (out) => {
    if (size < out.length) {
      fill()
      throw Object.assign(new Error('crypto: 随机字节暂时用完，稍后再试'), { name: 'QuotaExceededError' })
    }
    let at = 0
    while (at < out.length) {
      const head = pool[0]
      const part = head.subarray(0, out.length - at)
      out.set(part, at)
      at += part.length
      if (part.length === head.length) pool.shift()
      else pool[0] = head.subarray(part.length)
    }
    size -= out.length
    if (size < POOL / 2) fill()
  }
  return {
    /** 第一池到了就完成。 */
    ready: () => (size ? Promise.resolve() : fill(FIRST).then(() => void (size && fill()))),
    crypto: {
      getRandomValues(target) {
        take(new Uint8Array(target.buffer, target.byteOffset, target.byteLength))
        return target
      },
    },
  }
}

const random = /* @__PURE__ */ createCrypto(wx)
/** 按字节填满，不限一次 64 KB。 */
export const fillRandom = (target: any) => random.crypto.getRandomValues(target)
/** 标准的限制：只收整数的数组，一次最多 64 KB。 */
export function getRandomValues(target: any) {
  if (!ArrayBuffer.isView(target) || /^(DataView|Float\d+Array)$/.test(Object.prototype.toString.call(target).slice(8, -1))) throw new DOMException('getRandomValues requires an integer TypedArray', 'TypeMismatchError')
  if (target.byteLength > 65536) throw new DOMException('The requested length exceeds 65,536 bytes', 'QuotaExceededError')
  return fillRandom(target)
}
export const prepareRandom = () => random.ready()

export { createCrypto }
