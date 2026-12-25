// `nsh/extensions`：小程序不能加载外来的代码，扩展包一个也没有；装和卸都报“平台不支持”。

import { unavailable } from '../services/config.ts'

const LIMIT = 64 * 1024 * 1024
const isId = (id: string) => !!id && !id.startsWith('.') && !/[\p{Cc}/\\:?#%]/u.test(id)
const checkId = (id: string) => {
  if (!isId(id)) throw new TypeError(`${JSON.stringify(id)} is no extension id`)
}

let activation: Promise<any[]> | null = null

export const Extensions = {
  list: (): any[] => [],
  /** 每次都是同一个 Promise。 */
  activate: (_api: unknown) => (activation ??= Promise.resolve([])),
  async install(source: unknown) {
    if (typeof source === 'string') checkId(source)
    else {
      const bytes = source instanceof ArrayBuffer || ArrayBuffer.isView(source) ? source.byteLength : -1
      if (bytes < 0) throw new TypeError('Extensions.install expects a Uint8Array, ArrayBuffer, or extension id')
      if (!bytes) throw new TypeError('Extensions.install: package bytes are empty')
      if (bytes > LIMIT) throw new Error(`Extensions.install: package size ${bytes} exceeds limit of ${LIMIT} bytes`)
    }
    throw unavailable('安装扩展包')
  },
  async uninstall(id: unknown) {
    if (typeof id !== 'string') throw new TypeError('Extensions.uninstall expects an extension id string')
    checkId(id)
    throw unavailable('卸载扩展包')
  },
}
