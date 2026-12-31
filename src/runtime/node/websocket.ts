// `websocket`：按次序读写的 WebSocket。

import { bytesOf } from '../realm/encoding.ts'
import { socketDenied } from '../services/access.ts'
import { CONNECT_MS, failed, Queue, toBuffer } from './net.ts'

export class WebSocketConnection {
  closeCode: number | null = null
  closeReason: string | null = null
  private queue = new Queue<string | Uint8Array>()
  private task: any
  private closing: ((v: void) => void)[] = []
  constructor(task: any) {
    this.task = task
    task.onMessage(({ data }: any) => {
      if (this.queue.push(typeof data === 'string' ? data : bytesOf(data))) return
      this.closeCode = 1008
      this.closeReason = 'too many messages wait unread'
      task.close({})
    })
    task.onClose(({ code, reason }: any) => {
      this.closeCode ??= code ?? 1005
      this.closeReason ??= reason || ''
      this.queue.end()
      this.closing.splice(0).forEach((done) => done())
    })
    task.onError((e: any) => this.queue.end(failed('EIO', e?.errMsg || 'WebSocket 出错')))
  }
  read() { return this.queue.read() }
  write(data: any): Promise<void> {
    if (this.queue.ended) return Promise.reject(failed('ERR_SOCKET_CLOSED', '连接已经关闭'))
    return new Promise((resolve, reject) => this.task.send({ data: typeof data === 'string' ? data : toBuffer(data), success: () => resolve(), fail: (e: any) => reject(failed('EIO', e?.errMsg || '没有发出去')) }))
  }
  close(code = 1000, reason = ''): Promise<void> {
    if (this.queue.ended) return Promise.resolve()
    return new Promise((resolve) => {
      this.closing.push(resolve)
      this.task.close({ code, reason })
      setTimeout(() => {
        this.queue.end()
        resolve()
      }, 5000)
    })
  }
}
export function connect(url: string, options: { headers?: Record<string, string>; protocols?: string[] } = {}): Promise<WebSocketConnection> {
  const refused = socketDenied(String(url))
  if (refused) return Promise.reject(refused)
  return new Promise((resolve, reject) => {
    const task = wx.connectSocket({ url: String(url), header: options.headers || {}, protocols: options.protocols || [], fail: (e: any) => reject(failed('ECONNREFUSED', e?.errMsg || '连接失败')) })
    if (!task) return
    const timer = setTimeout(() => {
      task.close({})
      reject(failed('ETIMEDOUT', '连接超时'))
    }, CONNECT_MS)
    let made: WebSocketConnection
    task.onOpen(() => {
      clearTimeout(timer)
      resolve((made = new WebSocketConnection(task)))
    })
    task.onError((e: any) => {
      clearTimeout(timer)
      if (!made) reject(failed('ECONNREFUSED', e?.errMsg || '连接失败'))
    })
  })
}
export default { connect, WebSocketConnection }
