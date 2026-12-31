// 包内文件和图片地址。
// 微信只打包白名单里的文件类型，其余的由打包命令压成 `.br`（`config.assets` 的 `br`）。

import { base64Encode, readDataUrl, utf8Decode, utf8Encode } from '../realm/encoding.ts'
import { allowsUrl, urlDenied } from './access.ts'
import { blobs } from './blobs.ts'
import { config } from './config.ts'
import { filesRoot, localFile } from './files.ts'
import { createTemp } from './temp.ts'

const SVG = 'image/svg+xml'
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', pjpeg: 'image/jpeg', pjp: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', svgz: 'image/svg+xml', bmp: 'image/bmp', dib: 'image/bmp', heic: 'image/heic', heif: 'image/heif', tiff: 'image/tiff', tif: 'image/tiff', ico: 'image/x-icon', avif: 'image/avif', pdf: 'application/pdf', txt: 'text/plain', json: 'application/json', mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' }
const EXTENSIONS: Record<string, string> = { 'image/jpeg': '.jpg', 'image/svg+xml': '.svg', 'image/x-icon': '.ico' }
export const typeOf = (path: string) => TYPES[(/\.([a-z0-9]+)$/i.exec(path) || ['', ''])[1].toLowerCase()] || 'application/octet-stream'
export const extensionOf = (type: string) => EXTENSIONS[type] || `.${Object.keys(TYPES).find((key) => TYPES[key] === type) ?? (type.startsWith('image/') ? type.slice(6) : 'png')}`
export const dataUrl = (type: string, bytes: Uint8Array) => `data:${type};base64,${base64Encode(bytes)}`

export const temp = /* @__PURE__ */ createTemp(wx)

/** 高倍图：`logo.png` 可能只有 `logo@2x.png`。 */
const VARIANT = /^(.*?)(\.[^./]+)$/
const shown = new Map<string, string>()
/** `URL.createObjectURL` 的地址：写成临时文件，太大的内容不经过 `setData`。 */
function blobFile(uri: string): string {
  const kept = blobs.get(uri)
  if (!kept) return ''
  const { _bytes: bytes, type } = kept.blob
  if (!shown.has(uri)) {
    // 微信按扩展名和响应头认 SVG，本地文件认不出来。
    const file = type === SVG ? '' : temp.write(bytes, extensionOf(type))
    shown.set(uri, file || dataUrl(SVG, bytes))
    kept.drop = () => {
      shown.delete(uri)
      if (file) temp.remove(file)
    }
  }
  return shown.get(uri)
}

function entryOf(path: string) {
  const own = config.assets[path]
  if (own) return own
  const m = VARIANT.exec(path)
  for (const scale of ['@2x', '@3x', '@1x']) if (m && config.assets[m[1] + scale + m[2]]) return config.assets[m[1] + scale + m[2]]
  return null
}
const nameOf = (uri: string) => uri.replace(/^(asset:)?\/*/, '')

export const assets = {
  /** `asset:/…` 或相对 `assets/` 的路径；没有时返回 null。 */
  read(uri: string): Uint8Array | null {
    const entry = entryOf(nameOf(uri))
    if (!entry) return null
    const fs = wx.getFileSystemManager()
    try {
      return new Uint8Array(entry.br ? fs.readCompressedFileSync({ filePath: entry.path, compressionAlgorithm: 'br' }) : fs.readFileSync(entry.path))
    } catch (error) {
      console.error('[nsh] 读不到包内文件', uri, error)
      return null
    }
  },
  /** 视图层能显示的地址。 */
  show(uri: string): string {
    if (uri?.startsWith('blob:')) return blobFile(uri)
    if (!uri?.startsWith('asset:/')) {
      const file = uri && localFile(uri)
      return file ? filesRoot() + file : uri || ''
    }
    const entry = entryOf(nameOf(uri))
    if (!entry) return ''
    if (!entry.br) return entry.path
    if (!shown.has(uri)) {
      const bytes = assets.read(uri)
      shown.set(uri, bytes ? dataUrl(typeOf(uri), bytes) : '')
    }
    return shown.get(uri)
  },
  text(uri: string) {
    const bytes = assets.read(uri)
    return bytes && utf8Decode(bytes)
  },
}

const colored = new Map<string, string>()
const embedded = new Map<string, string>()

const svgText = (uri: string): string | null => {
  if (uri.startsWith('asset:/') && /\.svg$/i.test(uri)) return assets.text(uri)
  if (uri.startsWith(`data:${SVG}`)) return utf8Decode(readDataUrl(uri).bytes)
  return blobs.get(uri) ? utf8Decode(blobs.get(uri).blob._bytes) : null
}

export const isSvg = (uri: string) => /\.svg$/i.test(uri) || uri.startsWith(`data:${SVG}`) || blobs.get(uri)?.blob.type === SVG
export const svgData = (svg: string) => dataUrl(SVG, utf8Encode(svg))

export interface Ink { color: string; fill?: string; stroke?: string; strokeWidth?: string | number }

/** 图片地址；SVG 里的 `currentColor` 换成 `ink.color`（图片里的 SVG 看不到外面的颜色）。 */
export function imageSource(uri: string, ink?: Ink): string {
  if (!uri) return ''
  if (ink && isSvg(uri)) {
    const key = `${uri}\n${ink.color}\n${ink.fill}\n${ink.stroke}\n${ink.strokeWidth}`
    if (!colored.has(key)) {
      const svg = svgText(uri)
      if (!svg) return assets.show(uri)
      const over = `${ink.fill ? `fill="${ink.fill}" ` : ''}${ink.stroke ? `stroke="${ink.stroke}" ` : ''}${ink.strokeWidth ? `stroke-width="${ink.strokeWidth}" ` : ''}`
      const drop = ink.fill || ink.stroke || ink.strokeWidth
      const made = drop
        ? svg.replace(/<svg\b[^>]*>/, (tag) => {
            let out = tag
            if (ink.fill) out = out.replace(/\sfill="[^"]*"/, '')
            if (ink.stroke) out = out.replace(/\sstroke="[^"]*"/, '')
            if (ink.strokeWidth) out = out.replace(/\sstroke-width="[^"]*"/, '')
            return out.replace('<svg', `<svg ${over}`)
          })
        : svg
      if (colored.size > 500) colored.clear()
      colored.set(key, svgData(made.replace(/currentColor/gi, ink.color)))
    }
    return colored.get(key)
  }
  return assets.show(uri)
}

/** 样式里能用的地址：`mask` 不能用包内路径，换成 data URL。 */
export function embeddedSource(uri: string, ink?: Ink): string {
  const source = imageSource(uri, ink)
  if (source.startsWith('data:')) return source
  if (uri.startsWith('blob:')) return source && dataUrl(blobs.get(uri).blob.type, blobs.get(uri).blob._bytes)
  if (!uri.startsWith('asset:/')) return source
  if (!embedded.has(uri)) {
    const bytes = assets.read(uri)
    embedded.set(uri, bytes ? dataUrl(typeOf(uri), bytes) : '')
  }
  return embedded.get(uri)
}

/** 字体文件里写的字体名（`name` 表的 16、1 号）。压缩过的 woff 读不出来。 */
export function familyIn(source: string | Uint8Array): string | null {
  const bytes = typeof source !== 'string' ? source : /^https?:/i.test(source) ? null : assets.read(source)
  if (!bytes || bytes.length < 12) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = view.getUint32(0)
  if (tag !== 0x00010000 && tag !== 0x4f54544f && tag !== 0x74727565) return null
  try {
    for (let i = 0; i < view.getUint16(4); i++) {
      const entry = 12 + i * 16
      if (view.getUint32(entry) !== 0x6e616d65) continue
      const at = view.getUint32(entry + 8)
      const names = at + view.getUint16(at + 4)
      let best: [number, string] | null = null
      for (let j = 0; j < view.getUint16(at + 2); j++) {
        const record = at + 6 + j * 12
        const platform = view.getUint16(record)
        const id = view.getUint16(record + 6)
        if (id !== 1 && id !== 16) continue
        // 16 号（整个字体族）优先，其次英文名。
        const rank = (id === 16 ? 4 : 0) + (platform === 3 ? (view.getUint16(record + 4) === 0x409 ? 3 : 1) : 2)
        if (best && best[0] >= rank) continue
        const start = names + view.getUint16(record + 10)
        const length = view.getUint16(record + 8)
        let text = ''
        if (platform === 1) for (let k = 0; k < length; k++) text += String.fromCharCode(view.getUint8(start + k))
        else for (let k = 0; k + 1 < length; k += 2) text += String.fromCharCode(view.getUint16(start + k))
        best = [rank, text]
      }
      return best && best[1]
    }
  } catch {
    // 长度对不上：不是完整的字体文件。
  }
  return null
}

/** 注册字体。返回字体名。 */
const families = new Set<string>()
export function loadFont(family: string, source: string | Uint8Array, desc?: any): Promise<string> {
  if (typeof source === 'string' && /^https?:/i.test(source) && !allowsUrl(source)) return Promise.reject(urlDenied('registerFont:', source))
  if (families.has(family) || typeof wx.loadFontFace !== 'function') return Promise.resolve(family)
  let url: string
  if (typeof source === 'string' && /^https?:/.test(source)) url = source
  else {
    const bytes = typeof source === 'string' ? assets.read(source) : source
    if (!bytes) return Promise.reject(new Error(`没有字体文件 ${source}`))
    const which = typeof source === 'string' ? `${source}：` : ''
    if (!bytes.length) return Promise.reject(new Error(`registerFont: ${which}字体是空的（0 字节）`))
    if (bytes.length < 12) return Promise.reject(new Error(`registerFont: ${which}不是字体文件`))
    const magic = String.fromCharCode(...bytes.subarray(0, 4))
    const type = magic === 'wOFF' ? 'woff' : magic === 'wOF2' ? 'woff2' : magic === 'OTTO' ? 'otf' : 'ttf'
    url = `data:font/${type};base64,${base64Encode(bytes)}`
  }
  families.add(family)
  return new Promise((resolve, reject) => {
    wx.loadFontFace({
      global: true, family, source: `url("${url}")`, scopes: ['webview', 'native'], ...(desc ? { desc } : {}),
      success: () => resolve(family),
      fail: (error: any) => {
        families.delete(family)
        reject(new Error(`字体 ${family} 没有装上：${error && error.errMsg}`))
      },
    })
  })
}
