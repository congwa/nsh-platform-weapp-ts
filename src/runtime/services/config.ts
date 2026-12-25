// 打包命令写进工程的配置。

/** `nsh build` 整理过的 `capabilities`：大小写、路径编码都已统一，没有登记的开关不写或是 false。 */
export interface Capabilities {
  network?: { hosts?: string[]; http?: { host: string; methods?: string[]; schemes?: string[]; port?: number; paths?: string[]; pathPrefixes?: string[] }[]; sockets?: string[] }
  fs?: { read?: string[]; write?: string[] }
  process?: { exit?: boolean }
  host?: string[]
  openUrl?: boolean | { schemes: string[] }
  clipboard?: boolean
  picker?: boolean
  audio?: boolean
  notifications?: boolean
  mediaSession?: boolean
  application?: boolean
  homeDir?: boolean
}
export interface Config {
  id: string
  name: string
  version: string | null
  build: string | null
  /** 素材：应用里的路径 → 工程里的文件；`br` 是压缩过的。 */
  assets: Record<string, { path: string; br?: boolean }>
  /** 登记过的小程序组件（`nativeComponent`）。 */
  components: string[]
  navigation: 'default' | 'custom'
  keyboard: 'adjust' | 'resize'
  webView: boolean
  followFontSize: boolean
  darkMode: boolean
  baseUrl: string
  development: boolean
  /** 应用登记的能力；nsh.json 里没有写 `capabilities` 时是 null（`access.ts`）。 */
  capabilities: Capabilities | null
  /** 应用读过 `response.body`：请求分块接收。 */
  streams: boolean
  /** 打包用的 nsh 版本。 */
  nshVersion: string
}

export const config: Config = {
  id: 'app', name: 'app', version: null, build: null, assets: {}, components: [], navigation: 'default', keyboard: 'adjust',
  webView: false, followFontSize: true, darkMode: true, baseUrl: 'https://app.invalid/', development: false, capabilities: null, streams: false, nshVersion: '',
}
export const configure = (next: Partial<Config>) => void Object.assign(config, next)

/** 启动时读到的设备信息（`core/env.ts` 填）。 */
export const device = { platform: 'devtools', system: '', idiom: 'phone', version: '', capsule: null as any, statusBar: 0 }

/** 回调式的微信接口 → Promise。 */
export function promisify<T = any>(name: string, options: any = {}, target: any = wx): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof target[name] !== 'function') {
      reject(new Error(`这个基础库没有 wx.${name}`))
      return
    }
    target[name]({ ...options, success: resolve, fail: (error: any) => reject(Object.assign(new Error((error && error.errMsg) || `${name}:fail`), error)) })
  })
}

/** 没有这个能力的功能抛出的错误。 */
export const unavailable = (what: string) => Object.assign(new Error(`小程序平台不支持${what}`), { code: 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM' })
