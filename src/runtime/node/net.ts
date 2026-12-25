// `net`（TCP）和 `websocket`。

import { bytesOf, utf8Encode } from '../realm/encoding.ts'
import { bufferOf } from '../realm/fetch.ts'
import { tcpDenied } from '../services/access.ts'

/** 按到达的先后读；没有数据时等着，结束后读到 null。 */
class Queue<T> {
  private items: (T | null)[] = []
  private waits: { resolve(v: T | null): void; reject(e: any): void }[] = []
  private error: any = null
  ended = false
  push(item: T) {
    if (this.waits.length) this.waits.shift().resolve(item)
    else this.items.push(item)
  }
  end(error?: any) {
    if (this.ended) return
    this.ended = true
    this.error = error || null
    for (const wait of this.waits.splice(0)) error ? wait.reject(error) : wait.resolve(null)
  }
  read(): Promise<T | null> {
    if (this.items.length) return Promise.resolve(this.items.shift())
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
    socket.onMessage(({ message }: any) => this.queue.push(bytesOf(message)))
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
