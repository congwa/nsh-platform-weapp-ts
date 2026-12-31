// `net`（TCP）和 `websocket`。

import { bytesOf, utf8Encode } from '../realm/encoding.ts'
import { bufferOf } from '../realm/fetch.ts'
import { tcpDenied } from '../services/access.ts'

/** 应用没读走的最多留这么多：微信不能让对方停下，再多就断开。 */
const HELD = 64 * 1024 * 1024
const sizeOf = (item: any) => 256 + (typeof item === 'string' ? 2 * item.length : item.byteLength)

/** 按到达的先后读；没有数据时等着，结束后读到 null。 */
class Queue<T> {
  private items: (T | null)[] = []
  private waits: { resolve(v: T | null): void; reject(e: any): void }[] = []
  private error: any = null
  private held = 0
  ended = false
  /** 留得太多时返回 false，读完已有的之后报错；连接由调用的人关。 */
  push(item: T): boolean {
    if (this.ended) return true
    if (this.waits.length) {
      this.waits.shift().resolve(item)
      return true
    }
    this.held += sizeOf(item)
    if (this.held > HELD) {
      this.end(failed('ERR_NSH_QUOTA_EXCEEDED', '没有读走的数据太多，连接已经断开'))
      return false
    }
    this.items.push(item)
    return true
  }
  end(error?: any) {
    if (this.ended) return
    this.ended = true
    this.error = error || null
    for (const wait of this.waits.splice(0)) error ? wait.reject(error) : wait.resolve(null)
  }
  read(): Promise<T | null> {
    if (this.items.length) {
      const item = this.items.shift()
      this.held -= sizeOf(item)
      return Promise.resolve(item)
    }
    if (this.error) return Promise.reject(this.error)
    if (this.ended) return Promise.resolve(null)
    return new Promise((resolve, reject) => this.waits.push({ resolve, reject }))
  }
}
const toBuffer = (data: any) => bufferOf(typeof data === 'string' ? utf8Encode(data) : bytesOf(data))
const failed = (code: string, message: string) => Object.assign(new Error(message), { code })
const CONNECT_MS = 30000

export class Socket {
  private queue = new Queue<Uint8Array>()
  private socket: any
  constructor(socket: any) {
    this.socket = socket
    socket.onMessage(({ message }: any) => void (this.queue.push(bytesOf(message)) || socket.close()))
    socket.onClose(() => this.queue.end())
    socket.onError((e: any) => this.queue.end(failed('EIO', e?.errMsg || 'TCP 连接出错')))
  }
  read() { return this.queue.read() }
  async write(data: any) {
    if (this.queue.ended) throw failed('ERR_SOCKET_CLOSED', '连接已经关闭')
    this.socket.write(toBuffer(data))
  }
  async close() {
    this.socket.close()
    this.queue.end()
  }
}
/** 微信限制：域名要登记，不能连局域网以外的内网地址。 */
export function connect(options: { host: string; port: number }): Promise<Socket> {
  const refused = tcpDenied(String(options.host), options.port)
  if (refused) return Promise.reject(refused)
  return new Promise((resolve, reject) => {
    if (typeof wx.createTCPSocket !== 'function') {
      reject(failed('ERR_FEATURE_UNAVAILABLE_ON_PLATFORM', '这个基础库没有 TCP 连接'))
      return
    }
    const socket = wx.createTCPSocket()
    const timer = setTimeout(() => {
      socket.close()
      reject(failed('ETIMEDOUT', '连接超时'))
    }, CONNECT_MS)
    socket.onConnect(() => {
      clearTimeout(timer)
      resolve(new Socket(socket))
    })
    socket.onError((e: any) => {
      clearTimeout(timer)
      reject(failed('ECONNREFUSED', e?.errMsg || '连接失败'))
    })
    socket.connect({ address: options.host, port: options.port })
  })
}
export { Queue, failed, toBuffer, CONNECT_MS }
export default { connect, Socket }
