// `url`。

import * as url from '../realm/url.ts'
import { resolve } from './path.ts'

export const { URL, URLSearchParams } = url
export function fileURLToPath(value: any) {
  const u = typeof value === 'string' ? new URL(value) : value
  if (u.protocol !== 'file:') throw Object.assign(new TypeError('The URL must be of scheme file'), { code: 'ERR_INVALID_URL_SCHEME' })
  if (/%2f/i.test(u.pathname)) throw Object.assign(new TypeError('File URL path must not include encoded / characters'), { code: 'ERR_INVALID_FILE_URL_PATH' })
  return decodeURIComponent(u.pathname)
}
export function pathToFileURL(path: string) {
  const full = resolve(path) + (path.endsWith('/') && path.length > 1 ? '/' : '')
  return new URL('file://' + encodeURI(full).replace(/[?#]/g, encodeURIComponent))
}
export function format(value: any, options: any = {}) {
  if (!(value instanceof URL)) {
    const { protocol = '', host, hostname = '', port, pathname = '', search = '', hash = '' } = value
    return `${protocol}${protocol && !protocol.endsWith(':') ? ':' : ''}${host || hostname ? `//${host || hostname + (port ? `:${port}` : '')}` : ''}${pathname}${search}${hash}`
  }
  const u: any = new URL(value.href)
  if (options.auth === false) u.username = u.password = ''
  if (options.fragment === false) u.hash = ''
  if (options.search === false) u.search = ''
  return u.href
}
export function urlToHttpOptions(u: any) {
  return { protocol: u.protocol, hostname: u.hostname, hash: u.hash, search: u.search, pathname: u.pathname, path: u.pathname + u.search, href: u.href, ...(u.port ? { port: Number(u.port) } : {}), ...(u.username ? { auth: `${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}` } : {}) }
}
/** 不合法的域名是空字符串，和 Node 一样。 */
export const domainToASCII = (domain: string) => url.hostOf(domain) ?? ''
export const domainToUnicode = (domain: string) => domainToASCII(domain).split('.').map((label) => (label.startsWith('xn--') ? decodeLabel(label.slice(4)) : label)).join('.')
/** Punycode 的一段 → 原来的字（RFC 3492）。 */
function decodeLabel(text: string): string {
  const cut = text.lastIndexOf('-')
  const out = cut > 0 ? [...text.slice(0, cut)] : []
  let [n, i, bias] = [128, 0, 72]
  for (let at = cut > 0 ? cut + 1 : 0; at < text.length; ) {
    const from = i
    for (let w = 1, k = 36; ; k += 36) {
      const c = text.charCodeAt(at++)
      const d = c >= 97 ? c - 97 : c - 22
      if (!(d >= 0 && d < 36)) return `xn--${text}`
      i += d * w
      const t = Math.min(26, Math.max(1, k - bias))
      if (d < t) break
      w *= 36 - t
    }
    let delta = Math.floor((i - from) / (from === 0 ? 700 : 2))
    delta += Math.floor(delta / (out.length + 1))
    let k = 0
    for (; delta > 455; k += 36) delta = Math.floor(delta / 35)
    bias = k + Math.floor((36 * delta) / (delta + 38))
    n += Math.floor(i / (out.length + 1))
    i %= out.length + 1
    out.splice(i++, 0, String.fromCodePoint(n))
  }
  return out.join('')
}
export default { URL, URLSearchParams, domainToASCII, domainToUnicode, fileURLToPath, format, pathToFileURL, urlToHttpOptions }
