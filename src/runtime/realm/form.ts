// `FormData`。

import { utf8Decode, utf8Encode } from './encoding.ts'
import { Blob, File, joinBytes } from './fetch.ts'
import { parseQuery } from './url.ts'

export class FormData {
  private list: [string, any][] = []
  private value(value: any, name?: string) {
    if (!(value instanceof Blob)) {
      if (name !== undefined) throw new TypeError('FormData: 有文件名时，内容要是 Blob')
      return String(value)
    }
    return value instanceof File && name === undefined ? value : new File([value], name ?? 'blob', { type: value.type })
  }
  append(key: string, value: any, name?: string) { this.list.push([String(key), this.value(value, name)]) }
  delete(key: string) { this.list = this.list.filter(([k]) => k !== key) }
  get(key: string) { return this.list.find(([k]) => k === key)?.[1] ?? null }
  getAll(key: string) { return this.list.filter(([k]) => k === key).map(([, v]) => v) }
  has(key: string) { return this.list.some(([k]) => k === key) }
  set(key: string, value: any, name?: string) {
    const at = this.list.findIndex(([k]) => k === key)
    if (at < 0) return this.append(key, value, name)
    this.list = this.list.filter(([k], i) => k !== key || i === at)
    this.list[at] = [key, this.value(value, name)]
  }
  forEach(run: (value: any, key: string, parent: FormData) => void) { for (const [k, v] of this) run(v, k, this) }
  *entries(): IterableIterator<[string, any]> { for (let i = 0; i < this.list.length; i++) yield this.list[i] }
  *keys() { for (const [k] of this) yield k }
  *values() { for (const [, v] of this) yield v }
  [Symbol.iterator]() { return this.entries() }
  get [Symbol.toStringTag]() { return 'FormData' }
  /** `fetch` 的请求体：[内容, 类型]。 */
  _multipart(): [Uint8Array, string] {
    const boundary = `----nsh${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
    const quote = (text: string) => text.replace(/\r?\n/g, '%0D%0A').replace(/"/g, '%22')
    const parts: Uint8Array[] = []
    for (const [key, value] of this.list) {
      const file = value instanceof File
      parts.push(utf8Encode(`--${boundary}\r\nContent-Disposition: form-data; name="${quote(key)}"${file ? `; filename="${quote(value.name)}"\r\nContent-Type: ${value.type || 'application/octet-stream'}` : ''}\r\n\r\n`))
      parts.push(file ? value._bytes : utf8Encode(value), utf8Encode('\r\n'))
    }
    parts.push(utf8Encode(`--${boundary}--\r\n`))
    return [joinBytes(parts), `multipart/form-data; boundary=${boundary}`]
  }
}

/** 收到的表单（`Response.formData()`）。 */
export function formOf(bytes: Uint8Array, type: string): FormData {
  const form = new FormData()
  if (/^application\/x-www-form-urlencoded/i.test(type)) {
    for (const [key, value] of parseQuery(utf8Decode(bytes))) form.append(key, value)
    return form
  }
  const [, quoted, plain] = /^multipart\/form-data.*;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type) || []
  const mark = quoted || plain
  if (!mark) throw new TypeError(`formData(): 不是表单：${type || '没有 content-type'}`)
  // 每个字节当一个字符，找分隔符和切开都按位置来。
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x2000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x2000) as any)
  let at = text.indexOf(`--${mark}`)
  while (at >= 0) {
    const start = at + mark.length + 2
    const next = text.indexOf(`\r\n--${mark}`, start)
    const head = text.indexOf('\r\n\r\n', start)
    if (next < 0 || head < 0) break
    const lines = utf8Decode(bytes.subarray(start, head))
    const field = (name: string) => new RegExp(`[;\\s]${name}="([^"]*)"`, 'i').exec(lines)?.[1].replace(/%22/g, '"').replace(/%0D%0A/gi, '\r\n')
    const content = bytes.slice(head + 4, Math.max(head + 4, next))
    const file = field('filename')
    if (field('name') === undefined) throw new TypeError('formData(): 有一段没有名字')
    form.append(field('name'), file === undefined ? utf8Decode(content) : new File([content], file, { type: /content-type:\s*([^\r\n]+)/i.exec(lines)?.[1] || 'text/plain' }))
    at = next + 2
  }
  return form
}
