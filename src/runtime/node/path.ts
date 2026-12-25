// `path`（POSIX）。

export const sep = '/'
export const delimiter = ':'
export const isAbsolute = (p: string) => p.startsWith('/')
export function normalize(p: string) {
  if (!p) return '.'
  const absolute = isAbsolute(p)
  const out: string[] = []
  for (const part of p.split('/')) {
    if (!part || part === '.') continue
    if (part === '..' && out.length && out[out.length - 1] !== '..') out.pop()
    else if (part !== '..' || !absolute) out.push(part)
  }
  const text = out.join('/') + (p.endsWith('/') && out.length ? '/' : '')
  return absolute ? '/' + text : text || '.'
}
export const join = (...parts: string[]) => normalize(parts.filter(Boolean).join('/'))
export function resolve(...parts: string[]) {
  let out = ''
  for (let i = parts.length - 1; i >= 0 && !isAbsolute(out); i--) if (parts[i]) out = out ? `${parts[i]}/${out}` : parts[i]
  const p = normalize(isAbsolute(out) ? out : `/${out}`)
  return p.length > 1 ? p.replace(/\/$/, '') : p
}
export function dirname(p: string) {
  const m = /^(.*?)\/+[^/]+\/*$/.exec(p)
  return m ? m[1] || '/' : p.startsWith('/') ? '/' : '.'
}
export function basename(p: string, suffix = '') {
  const name = (/([^/]*)\/*$/.exec(p) || ['', ''])[1]
  return suffix && name !== suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name
}
export const extname = (p: string) => (/[^./][^/]*?(\.[^./]*)$|^\.+[^./]+(\.[^./]*)$/.exec(basename(p)) || []).slice(1).find((x) => x !== undefined) || ''
export function relative(from: string, to: string) {
  const [a, b] = [resolve(from), resolve(to)].map((p) => p.split('/').filter(Boolean))
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/')
}
export function parse(p: string) {
  const base = basename(p)
  const ext = extname(base)
  const root = isAbsolute(p) ? '/' : ''
  const dir = dirname(p)
  return { root, dir: dir === '.' && !p.startsWith('.') ? '' : dir, base, ext, name: ext ? base.slice(0, -ext.length) : base }
}
export function format({ root = '', dir, base, name = '', ext = '' }: any) {
  const file = base || name + (ext && !ext.startsWith('.') ? `.${ext}` : ext)
  return dir ? (dir === root ? dir + file : `${dir}/${file}`) : root + file
}
export default { basename, delimiter, dirname, extname, format, isAbsolute, join, normalize, parse, relative, resolve, sep }
