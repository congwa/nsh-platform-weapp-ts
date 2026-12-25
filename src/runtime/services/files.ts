// 应用自己的文件：应用看到 `/data`、`/cache`，实际在 `wx.env.USER_DATA_PATH` 下，微信给的上限是 200 MB。

import { utf8Decode, percentDecode } from '../realm/encoding.ts'
import { config } from './config.ts'

export const dataDir = '/data'
export const cacheDir = '/cache'
export const filesRoot = () => `${wx.env.USER_DATA_PATH}/nsh-files`

const expand = (text: string) => text.replace(/^\$\{dataDir\}/, dataDir).replace(/^\$\{cacheDir\}/, cacheDir)
/** 去掉 `.`，解析 `..`；到根为止，出不了应用的目录。 */
function clean(path: string) {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return `/${out.join('/')}`
}
/** `file:` 地址 → 路径。 */
export const pathOfFile = (uri: string) => (/^file:/i.test(uri) ? utf8Decode(percentDecode(uri.replace(/^file:(\/\/[^/]*)?/i, '').replace(/[?#].*$/, ''))) : uri)

/** `capabilities.fs` 里有哪个目录包含 `path`：返回完整的路径，没有时返回 null。相对路径从那个目录算起。 */
export function grantedFile(path: string, write: boolean): string | null {
  for (const raw of config.capabilities?.fs?.[write ? 'write' : 'read'] || []) {
    // `${homeDir}`、`${pluginDir}` 和相对应用目录的路径在小程序里没有对应的地方。
    if (!expand(raw).startsWith('/')) continue
    const root = clean(expand(raw))
    const full = clean(expand(path).startsWith('/') ? expand(path) : `${root}/${path}`)
    if (root === '/' || full === root || full.startsWith(`${root}/`)) return full
  }
  return null
}
/** 图片、声音的地址指到应用自己的文件时，那个文件的路径。 */
export const localFile = (uri: string): string | null => (/^file:|^\/(data|cache)\//i.test(uri) ? clean(pathOfFile(uri)) : null)
