// 应用能用哪些能力：nsh.json 的 `capabilities`，规则和错误照 `nsh-core/src/access.rs`。
// 没有写这一项时，除了宿主方法、TCP、文件和退出，其余都允许；写了就只允许登记过的。
// 只管应用自己的调用，平台内部用微信接口不经过这里。

import { hostOf, pathOf } from '../realm/url.ts'
import { config } from './config.ts'
import { grantedFile, pathOfFile } from './files.ts'

export const denied = (message: string, permission: string, resource = '', Kind: any = Error) => Object.assign(new Kind(message), { code: 'ERR_ACCESS_DENIED', permission, resource })

// 开关 ----------------------------------------------------------------------

const SWITCHES = {
  clipboard: 'the clipboard is', picker: 'the picker is', audio: 'sound is', notifications: 'notifications are', mediaSession: 'media session is',
  application: 'the application (its main window, menu, tray, global shortcuts, quitting and restarting) is', homeDir: 'os.homedir() is',
}
export type Switch = keyof typeof SWITCHES
export const allows = (name: Switch) => !config.capabilities || config.capabilities[name] === true
export const refused = (name: Switch, resource = '') => denied(`${SWITCHES[name]} not granted: add \`"${name}": true\` to capabilities in nsh.json`, name, resource)
export function need(name: Switch, resource?: string) {
  if (!allows(name)) throw refused(name, resource)
}
/** 一组返回 Promise 的接口：没有登记时每个都拒绝。 */
export const guard = <T extends object>(name: Switch, api: T): T =>
  Object.fromEntries(Object.entries(api).map(([key, run]) => [key, (...args: any[]) => (allows(name) ? run(...args) : Promise.reject(refused(name)))])) as T

export const allowsHost = (name: string) => !!config.capabilities?.host?.some((g) => (g.endsWith('*') ? name.startsWith(g.slice(0, -1)) : g === name))

// 网络 ----------------------------------------------------------------------

interface Target { scheme: string; host: string; port: number; path: string; odd: boolean }
/** `odd`：各处对它的理解可能不同（反斜杠、控制字符、编码过的主机），只有放行一切主机的规则管得到。 */
function read(url: string): Target | null {
  const m = /^([a-z\d+.-]+):\/\/([^/?#]*)([^?#]*)/i.exec(url)
  if (!m) return null
  const scheme = m[1].toLowerCase()
  const at = /^(?:[^]*@)?(\[[^\]]+\]|[^:[\]]+)(?::(\d*))?$/.exec(m[2])
  const odd = /\\/.test(url.split(/[?#]/)[0]) || /[\0-\x1f\x7f]/.test(url) || (!!at && /[% <>^|]/.test(at[1]))
  if (odd) return { scheme, host: '', port: 0, path: '', odd }
  const host = at && hostOf(at[1])
  return host ? { scheme, host: host.replace(/\.+$/, ''), port: Number(at[2]) || (/^(https|wss)$/.test(scheme) ? 443 : 80), path: pathOf(m[3]), odd } : null
}
const matches = (pattern: string, target: Target) => pattern === '*' || (!target.odd && (pattern.startsWith('*.') ? target.host.length > pattern.length - 1 && target.host.endsWith(pattern.slice(1)) : target.host === pattern))

/** `method` 能不能请求 `url`。 */
export function allowsUrl(url: string, method = 'GET'): boolean {
  const { capabilities } = config
  if (!capabilities || url.startsWith('asset:')) return true
  const target = read(url)
  if (!target || !/^(https?|wss?)$/.test(target.scheme)) return false
  const { hosts = [], http = [] } = capabilities.network || {}
  return hosts.some((h) => matches(h, target)) || http.some(({ host, methods = [], schemes = [], port, paths = [], pathPrefixes = [] }) => {
    const anywhere = !paths.length && !pathPrefixes.length
    return (
      matches(host, target) && (!methods.length || methods.includes(method)) && (!schemes.length || schemes.includes(target.scheme)) &&
      (target.odd ? port == null && anywhere : (port == null || port === target.port) && (
        anywhere || paths.includes(target.path) ||
        // 按整段匹配：`/v1` 管 `/v1/x`，不管 `/v10`。
        pathPrefixes.some((p) => target.path === p || target.path.startsWith(p.endsWith('/') ? p : `${p}/`))
      ))
    )
  })
}
function advice(url: string) {
  const target = read(url)
  if (!target || target.odd) return 'it names no host a grant could add: write it as an http(s) URL with a host, a backslash as `%5C` and no control characters'
  return /^(https?|wss?)$/.test(target.scheme) ? `add \`${target.host}\` to capabilities.network in nsh.json` : `capabilities.network grants http(s) and ws(s) URLs only, not \`${target.scheme}:\` ones`
}
export const urlDenied = (what: string, url: string, Kind?: any) => denied(`${what} ${url} is not granted: ${advice(url)}`, 'network', url, Kind)

/** WebSocket 的握手是一次 GET；也认规则里直接写的 ws、wss。返回 null 表示允许。 */
export const socketDenied = (url: string) =>
  allowsUrl(url.replace(/^ws/i, 'http')) || allowsUrl(url) ? null
  : denied(`a WebSocket to \`${url}\` is not granted; add its host to capabilities.network.hosts or a GET rule in capabilities.network.http`, 'network', url)

/** TCP 要写明 `主机:端口`，没有通配。 */
export function tcpDenied(host: string, port: number) {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '')
  const target = `${name.includes(':') ? `[${name}]` : name.replace(/\.+$/, '')}:${port}`
  return config.capabilities?.network?.sockets?.includes(target) ? null : denied(`a socket to \`${target}\` is not granted; add "${target}" to capabilities.network.sockets`, 'network', target)
}

// 图片、视频、声音 ----------------------------------------------------------

/** 应用已经有的内容：包里的、内存里的、微信给的临时文件和云文件。没有 scheme 的也是包里的。 */
const OWN = /^(asset|data|blob|wxfile|cloud):|^https?:\/\/(tmp|usr|store)\//i
/** `uri` 能不能显示、播放；不能时返回错误。 */
export function mediaDenied(what: string, uri: string): any {
  if (!config.capabilities || !uri || OWN.test(uri)) return null
  if (/^file:|^\/(data|cache)\//i.test(uri)) return grantedFile(pathOfFile(uri), false) ? null : denied(`${what} ${uri} is not granted: a local file is read under capabilities.fs.read in nsh.json: add a root that holds it`, 'fs', uri)
  if (!/^\s*([a-z][a-z\d+.-]*:|[/\\]{2})/i.test(uri) || allowsUrl(uri)) return null
  return urlDenied(what, uri)
}

// 打开网址 ------------------------------------------------------------------

/** 应用能不能打开 `url`；不能时返回错误。脚本、文件这类地址登记了也不打开。 */
export function openDenied(url: string): any {
  const [, scheme] = /^([a-z][a-z\d+.-]*):/i.exec(url) || []
  if (!scheme || scheme.length === 1 || /[\s\0-\x1f\x7f]/.test(url)) return new TypeError(`openUrl: not a URL: ${url}`)
  const name = scheme.toLowerCase()
  if (/^(javascript|vbscript|data|blob|file|about|asset)$/.test(name)) return new TypeError(`openUrl: \`${name}:\` URLs are not opened`)
  if (/^https?$/.test(name) && !read(url)) return new TypeError(`openUrl: a web address has a host (${url})`)
  const grant = config.capabilities ? config.capabilities.openUrl : true
  if (grant === true || (grant && grant.schemes.includes(name))) return null
  return denied(`openUrl: \`${scheme}:\` URLs are not granted: add \`"openUrl": true\` (or \`${scheme}\` to \`"openUrl": { "schemes": [...] }\`) to capabilities in nsh.json`, 'openUrl', url)
}
