// `fs/promises`：应用自己的目录（`services/files.ts`）。

import { bytesOf, utf8Decode, utf8Encode } from '../realm/encoding.ts'
import { bufferOf } from '../realm/fetch.ts'
import { denied } from '../services/access.ts'
import { cacheDir, dataDir, filesRoot, grantedFile, pathOfFile } from '../services/files.ts'

const fault = (code: string, syscall: string, path: string, message = code) => Object.assign(new Error(`${message}: ${syscall} '${path}'`), { code, syscall, path })

/** 微信的错误文本 → errno 名。 */
function codeOf(error: any) {
  const text = String(error.errMsg || error.message || error)
  if (/no such file|not found|not exist/i.test(text)) return 'ENOENT'
  if (/already exists/i.test(text)) return 'EEXIST'
  if (/not empty/i.test(text)) return 'ENOTEMPTY'
  if (/permission denied|not permitted/i.test(text)) return 'EACCES'
  if (/maximum size|storage limit|exceeded/i.test(text)) return 'ENOSPC'
  if (/illegal operation on a directory/i.test(text)) return 'EISDIR'
  if (/not a directory/i.test(text)) return 'ENOTDIR'
  return 'EIO'
}

export { cacheDir, dataDir }
const manager = () => wx.getFileSystemManager()

/** 应用看到的路径 → 微信的路径。`capabilities.fs` 没有登记时拒绝，没有默认的权限。 */
function real(path: any, write = false) {
  const text = path && typeof path === 'object' && 'href' in path ? String(path.href) : String(path)
  const full = grantedFile(pathOfFile(text), write)
  const what = write ? 'write' : 'read'
  if (full === null) throw denied(`filesystem ${what} of \`${text}\` is not granted by capabilities.fs.${what}`, 'fs', text)
  return filesRoot() + (full === '/' ? '' : full)
}
const exists_ = (path: string) => {
  try {
    manager().accessSync(path)
    return true
  } catch {
    return false
  }
}
let ready = false
function prepare() {
  if (ready) return
  for (const dir of ['', dataDir, cacheDir]) if (!exists_(filesRoot() + dir)) manager().mkdirSync(filesRoot() + dir, true)
  ready = true
}
/** 每个操作都放到下一轮，失败时带上 Node 的错误字段。 */
const run = <T>(syscall: string, path: any, act: (file: string) => T, write = false): Promise<T> =>
  Promise.resolve().then(() => {
    const file = real(path, write)
    prepare()
    try {
      return act(file)
    } catch (error) {
      if ((error as any).syscall || (error as any).permission) throw error
      throw fault(codeOf(error), syscall, String(path), String((error as any).errMsg || (error as any).message))
    }
  })
const isDir = (file: string) => manager().statSync(file).isDirectory()
const encodingOf = (options: any) => (typeof options === 'string' ? options : options?.encoding)

class Stats {
  size = 0
  mtimeMs = 0
  mode = 0
  declare directory: boolean
  isFile() { return !this.directory }
  isDirectory() { return this.directory }
  isSymbolicLink() { return false }
  get mtime() { return new Date(this.mtimeMs) }
}
class Dirent {
  name = ''
  parentPath = ''
  declare directory: boolean
  isFile() { return !this.directory }
  isDirectory() { return this.directory }
  isSymbolicLink() { return false }
}
const hide = <T extends object>(target: T, directory: boolean): T => Object.defineProperty(target, 'directory', { value: directory })

export const readFile = (path: any, options?: any): Promise<any> =>
  run('open', path, (file) => {
    if (exists_(file) && isDir(file)) throw fault('EISDIR', 'read', String(path))
    const bytes = bytesOf(manager().readFileSync(file))
    return encodingOf(options) ? utf8Decode(bytes) : bytes
  })
export const writeFile = (path: any, data: any, _options?: any) =>
  run<void>('open', path, (file) => {
    if (exists_(file) && isDir(file)) throw fault('EISDIR', 'open', String(path))
    manager().writeFileSync(file, bufferOf(typeof data === 'string' ? utf8Encode(data) : bytesOf(data)))
  }, true)
export const exists = (path: any) => run('access', path, exists_)
export const mkdir = (path: any, options?: any) =>
  run<void>('mkdir', path, (file) => {
    if (exists_(file)) {
      if (options?.recursive && isDir(file)) return
      throw fault('EEXIST', 'mkdir', String(path))
    }
    manager().mkdirSync(file, !!options?.recursive)
  }, true)
export const readdir = (path: any, options?: any): Promise<any[]> =>
  run('scandir', path, (file) => {
    if (exists_(file) && !isDir(file)) throw fault('ENOTDIR', 'scandir', String(path))
    const names: string[] = manager().readdirSync(file)
    if (!options?.withFileTypes) return names
    return names.map((name) => hide(Object.assign(new Dirent(), { name, parentPath: String(path) }), isDir(`${file}/${name}`)))
  })
export const stat = (path: any) =>
  run('stat', path, (file) => {
    const s = manager().statSync(file)
    const directory = s.isDirectory()
    return hide(Object.assign(new Stats(), { size: directory ? 0 : s.size, mtimeMs: (s.lastModifiedTime || 0) * 1000, mode: s.mode || 0 }), directory)
  })
export const lstat = stat
export const readlink = (path: any) => run<string>('readlink', path, () => {
  throw fault('EINVAL', 'readlink', String(path))
})
export const unlink = (path: any) =>
  run<void>('unlink', path, (file) => {
    if (exists_(file) && isDir(file)) throw fault('EISDIR', 'unlink', String(path))
    manager().unlinkSync(file)
  }, true)
export const rmdir = (path: any) =>
  run<void>('rmdir', path, (file) => {
    if (file === filesRoot()) throw fault('EBUSY', 'rmdir', String(path))
    if (!exists_(file)) throw fault('ENOENT', 'rmdir', String(path))
    if (!isDir(file)) throw fault('ENOTDIR', 'rmdir', String(path))
    if (manager().readdirSync(file).length) throw fault('ENOTEMPTY', 'rmdir', String(path))
    manager().rmdirSync(file, false)
  }, true)
export const rename = (path: any, next: any) =>
  run<void>('rename', path, (file) => {
    const to = real(next, true)
    if (!exists_(file)) throw fault('ENOENT', 'rename', String(path))
    if (file === to) return
    if (exists_(to)) {
      if (isDir(to) !== isDir(file)) throw fault(isDir(to) ? 'EISDIR' : 'ENOTDIR', 'rename', String(path))
      if (isDir(to)) {
        if (manager().readdirSync(to).length) throw fault('ENOTEMPTY', 'rename', String(path))
        manager().rmdirSync(to, false)
      } else manager().unlinkSync(to)
    }
    manager().renameSync(file, to)
  }, true)
export default { readFile, writeFile, readdir, exists, mkdir, rename, unlink, rmdir, stat, lstat, readlink }
