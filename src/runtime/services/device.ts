// 剪贴板、选图、打开网址、存储、应用地址：微信接口的薄封装。

import { batch, cleanup } from '../core/reactive.ts'
import { warnOnce } from '../core/tree.ts'
import { bytesOf } from '../realm/encoding.ts'
import { File } from '../realm/fetch.ts'
import { allows, guard, mediaDenied, need, openDenied, refused } from './access.ts'
import { imageSource, typeOf } from './assets.ts'
import { between, oneOf, range, type } from './check.ts'
import { config, promisify, unavailable } from './config.ts'
import { localFile } from './files.ts'

type Listener = (payload?: any) => void
export function emitter() {
  const all = new Map<string, Set<Listener>>()
  return {
    on(event: string, fn: Listener) {
      if (typeof fn !== 'function') throw new TypeError('监听函数要是函数')
      if (!all.has(event)) all.set(event, new Set())
      all.get(event).add(fn)
      // 组件里接的，组件卸载时自动去掉。
      return cleanup(() => void all.get(event).delete(fn)) as () => void
    },
    emit(event: string, payload?: any) {
      batch(() => [...(all.get(event) || [])].forEach((fn) => fn(payload)))
    },
    has: (event: string) => !!all.get(event)?.size,
  }
}

const write = (data: string) => promisify('setClipboardData', { data }).then(() => 'written', () => 'failed')
const readText = (): Promise<string> => promisify('getClipboardData').then((r) => r.data || '', () => '')
export const Clipboard = {
  writeText: (text: string) => write(String(text)),
  write: (item: any) => write(String(item?.text ?? '')),
  readText,
  hasText: async () => !!(await readText()),
  writeImage: () => Promise.reject(unavailable('把图片写进剪贴板')),
  readImage: () => Promise.resolve(null),
  hasImage: () => Promise.resolve(false),
  readFiles: () => Promise.resolve([] as string[]),
}

async function open(url: string) {
  const phone = /^tel:(.+)$/i.exec(url)
  if (phone) return promisify('makePhoneCall', { phoneNumber: decodeURIComponent(phone[1]) })
  // `weapp://<appid>/<路径>`：打开别的小程序。
  const other = /^weapp:\/\/([^/?]+)\/?(.*)$/i.exec(url)
  if (other) return promisify('navigateToMiniProgram', { appId: other[1], path: other[2] })
  if (/^https:/i.test(url) && config.webView) return promisify('navigateTo', { url: `/pages/web/index?url=${encodeURIComponent(url)}` })
  throw new Error('微信不允许小程序打开任意网页：在 weapp.json 里设 webView 并登记业务域名')
}
/** 组件里的链接用它：不能打开时只写日志。应用用的在 `api/index.ts`，没有登记时会拒绝。 */
export const openUrl = (url: string): Promise<{ opened: boolean }> => {
  const error = openDenied(String(url))
  return (error ? Promise.reject(error) : open(String(url))).then(
    () => ({ opened: true }),
    (error) => {
      console.warn(`[nsh] openUrl ${url}：${error.message}`)
      return { opened: false }
    },
  )
}

// 选图、选文件 --------------------------------------------------------------

const readFile = (filePath: string): Promise<Uint8Array> => promisify('readFile', { filePath }, wx.getFileSystemManager()).then((r) => bytesOf(r.data))
const cancelled = (error: any) => {
  if (!/cancel/.test(String(error.message))) throw error
  return []
}
async function pickedImage(path: string, options: any) {
  const current = options.format === 'current'
  let info = await promisify('getImageInfo', { src: path })
  const longest = Math.max(info.width, info.height)
  if (!current && options.maxDimension > 0 && longest > options.maxDimension) {
    const scale = options.maxDimension / longest
    const small = await promisify('compressImage', { src: path, quality: Math.round((options.quality ?? 0.8) * 100), compressedWidth: Math.round(info.width * scale), compressedHeight: Math.round(info.height * scale) })
    path = small.tempFilePath
    info = await promisify('getImageInfo', { src: path })
  }
  const type = info.type && info.type !== 'unknown' ? `image/${info.type}` : typeOf(path)
  return { file: new File([await readFile(path)], path.split('/').pop(), { type }), size: { width: info.width, height: info.height } }
}
const limitOf = (o: any, max: number) => {
  const limit = between('`limit`', o.limit, 1, Infinity, max)
  return o.multiple ? Math.min(max, limit) : 1
}
export const Picker = /* @__PURE__ */ guard('picker', {
  pickImages: async (options: any) => {
    const o = options || {}
    between('`maxDimension`', o.maxDimension, 1, Infinity, 1)
    between('`quality`', o.quality, 0, 1, 1)
    oneOf('`format`', o.format, ['compatible', 'current'], 'compatible')
    return promisify('chooseMedia', { count: limitOf(o, 20), mediaType: ['image'], sizeType: o.format === 'current' ? ['original'] : ['original', 'compressed'] })
      .then((res) => Promise.all(res.tempFiles.map((f: any) => pickedImage(f.tempFilePath, o))))
      .catch(cancelled)
  },
  /** 微信只能从聊天记录里选文件。 */
  pickFiles: async (options: any) => {
    const o = options || {}
    between('`maxSize`', o.maxSize, 0, Infinity, 0)
    if ((o.filters || []).some((f: any) => !f?.extensions?.length)) throw range('`filters` 的每一项至少要有一个 `extensions`')
    const extension = (o.filters || []).flatMap((f: any) => f.extensions).map((x: string) => x.replace(/^\*?\./, '').toLowerCase())
    return promisify('chooseMessageFile', { count: limitOf(o, 100), type: extension.length ? 'file' : 'all', ...(extension.length ? { extension } : {}) })
      .then((res) => Promise.all(res.tempFiles.map(async (f: any) => {
        const type = typeOf(f.name)
        const large = f.size > (o.maxSize ?? Infinity)
        return { file: large ? null : new File([await readFile(f.path)], f.name, { type, lastModified: (f.time || 0) * 1000 }), name: f.name, type, size: f.size, status: large ? 'tooLarge' : 'read' }
      })))
      .catch(cancelled)
  },
})

const sizes = new Map<string, Promise<any>>()
const uriOf = (src: any) => String(src && typeof src === 'object' ? src.uri ?? src.src ?? src.url ?? src : src)
export const ImageApi = {
  getSize(src: any): Promise<{ width: number; height: number }> {
    const uri = uriOf(src)
    const error = mediaDenied('Image.getSize / prefetch of', uri)
    if (error) return Promise.reject(error)
    // 应用自己写的文件可能换过内容，每次重新读。
    if (!sizes.has(uri) || localFile(uri)) {
      const load = promisify('getImageInfo', { src: imageSource(uri) }).then(({ width, height }) => ({ width, height }), () => {
        sizes.delete(uri)
        throw new Error(`图片没有装上：${uri}`)
      })
      sizes.set(uri, load)
    }
    return sizes.get(uri)
  },
  prefetch: (src: any) => ImageApi.getSize(src).then(() => {}),
}

// 存储 ----------------------------------------------------------------------

/** 微信的同步存储：单个键上限 1 MB，总量 10 MB。长的值切成几段，主键里只记段数和批次。 */
const PREFIX = 'nsh:'
/** 一个字最多三个字节，一段不超过 1 MB。 */
const PIECE = 300_000
interface Pieces { batch: string; count: number }
const pieceKey = (key: string, { batch }: Pieces, i: number) => `nsh#${batch}:${i}:${key}`
const piecesOf = (key: string): Pieces | null => {
  const head = wx.getStorageSync(PREFIX + key)
  return head && typeof head === 'object' ? head : null
}
const dropPieces = (key: string, pieces: Pieces | null) => {
  for (let i = 0; i < (pieces?.count ?? 0); i++) wx.removeStorageSync(pieceKey(key, pieces, i))
}
const later = <T>(run: () => T): Promise<T> => Promise.resolve().then(run)
const allKeys = (): string[] => wx.getStorageInfoSync().keys.filter((k: string) => k.startsWith(PREFIX)).map((k: string) => k.slice(PREFIX.length))
export const Storage = {
  getItem: (key: string) => later(() => {
    const pieces = piecesOf(key)
    if (pieces) return Array.from({ length: pieces.count }, (_, i) => wx.getStorageSync(pieceKey(key, pieces, i))).join('')
    const value = wx.getStorageSync(PREFIX + key)
    return typeof value === 'string' && (value || allKeys().includes(String(key))) ? value : null
  }),
  setItem: (key: string, value: string) => later(() => {
    const text = String(value)
    const before = piecesOf(key)
    const pieces = text.length > PIECE ? { batch: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), count: Math.ceil(text.length / PIECE) } : null
    try {
      // 先写各段，最后写主键：中途失败时，原来的值还在。
      for (let i = 0; i < (pieces?.count ?? 0); i++) wx.setStorageSync(pieceKey(key, pieces, i), text.slice(i * PIECE, (i + 1) * PIECE))
      wx.setStorageSync(PREFIX + key, pieces || text)
      dropPieces(key, before)
    } catch (error) {
      dropPieces(key, pieces)
      // 写字符串只会因为超出上限失败。
      throw Object.assign(new Error(`Storage.setItem：${(error as any)?.errMsg || (error as any)?.message || error}`), { code: 'ERR_NSH_QUOTA_EXCEEDED' })
    }
  }),
  removeItem: (key: string) => later(() => {
    const pieces = piecesOf(key)
    wx.removeStorageSync(PREFIX + key)
    dropPieces(key, pieces)
  }),
  keys: () => later(() => allKeys().sort()),
  clear: () => later(() => {
    for (const key of wx.getStorageInfoSync().keys) if (/^nsh[:#]/.test(key)) wx.removeStorageSync(key)
  }),
  /** `change` 只报告别处的修改；小程序的存储只有自己在写，所以不会触发。 */
  on: /* @__PURE__ */ emitter().on,
}

// 应用地址 ------------------------------------------------------------------

/** 小程序没有地址栏：地址随转发卡片带出去，打开后从 `open` 事件进来。 */
const urls = emitter()
/** 还没有监听时先留着，最多这么多条。 */
const MAX_LATE = 16
let late: string[] = []
export const address = {
  current: null as string | null,
  /** 从转发卡片或扫码进来。 */
  open(url: string) {
    address.current = url
    if (urls.has('open')) urls.emit('open', { url })
    else late = [...late, url].slice(-MAX_LATE)
  },
}
export const UrlScheme = {
  on(event: string, fn: Listener) {
    const off = urls.on(event, fn)
    if (event === 'open' && late.length) void Promise.resolve().then(() => {
      if (urls.has('open')) for (const url of late.splice(0)) urls.emit('open', { url })
    })
    return off
  },
  url: () => address.current,
  setUrl(url: string, options?: any) {
    if (typeof url !== 'string' || /[\s\0-\x1f\x7f]/.test(url)) throw type('UrlScheme.setUrl：地址要是没有空白和控制字符的字符串')
    if (url.length > 8192) throw type('UrlScheme.setUrl：地址最长 8192 个字节')
    oneOf('UrlScheme.setUrl 的 `history`', options?.history, ['replace', 'push'], 'replace')
    address.current = url
  },
}

const notifications = {
  permission: () => Promise.resolve('unavailable'),
  requestPermission: () => Promise.resolve('unavailable'),
  async show(options: any) {
    if (!options?.id || !options.title) throw range('Notifications.show：`id` 和 `title` 不能是空的')
    if (options.actions?.some((x: any) => !x?.id || !x.label)) throw range('Notifications.show：按钮的 `id` 和 `label` 不能是空的')
    warnOnce('notify', '小程序没有本地通知：用订阅消息，通过 host.call("wx.requestSubscribeMessage") 申请')
    return false
  },
  close: () => Promise.resolve(),
  closeAll: () => Promise.resolve(),
  async setBadge(count: number) {
    if (!Number.isInteger(count) || count < 0) throw range(`Notifications.setBadge：数量要是不小于 0 的整数，给的是 ${count}`)
  },
}
export const Notifications = /* @__PURE__ */ Object.assign(/* @__PURE__ */ guard('notifications', notifications), {
  on(event: string, listener: unknown) {
    need('notifications')
    oneOf('Notifications.on 的事件', event, ['press'])
    if (typeof listener !== 'function') throw type('Notifications.on：要给函数')
    return () => {}
  },
})
let metadata: any = null
let playbackState = 'none'
/** 小程序没有系统的播放控制：只记下应用设的值。 */
export const MediaSession = {
  get metadata() { return metadata },
  set metadata(value) {
    need('mediaSession')
    if (value != null && typeof value?.title !== 'string') throw type('MediaSession.metadata 要有 `title`，或者是 null')
    metadata = value ?? null
  },
  get playbackState() { return playbackState },
  set playbackState(value) {
    need('mediaSession')
    playbackState = oneOf('MediaSession.playbackState', value, ['none', 'playing', 'paused'])
  },
  setActionHandler(action: string, handler: unknown) {
    need('mediaSession')
    oneOf('MediaSession.setActionHandler 的动作', action, ['play', 'pause', 'stop'])
    if (handler !== null && typeof handler !== 'function') throw type('MediaSession.setActionHandler：要给函数或 null')
  },
}
export const Haptics = {
  selection: () => vibrate('light'),
  impact: (style?: string) => vibrate({ light: 'light', soft: 'light', medium: 'medium', heavy: 'heavy', rigid: 'heavy' }[oneOf('Haptics.impact', style, ['light', 'medium', 'heavy', 'soft', 'rigid'], 'medium')]),
  notification: (kind?: string) => vibrate(oneOf('Haptics.notification', kind, ['success', 'warning', 'error'], 'success') === 'success' ? 'light' : 'heavy'),
}
const vibrate = (type: string) => void wx.vibrateShort?.({ type, fail() {} })
export const AppSettings = {
  available: () => Promise.resolve(allows('application') && typeof wx.openSetting === 'function'),
  open: () => !allows('application') ? Promise.reject(refused('application')) : typeof wx.openSetting !== 'function' ? Promise.reject(unavailable('打开设置')) : promisify('openSetting').then(() => ({ opened: true }), () => ({ opened: false })),
}
