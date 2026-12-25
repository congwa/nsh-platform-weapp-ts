// `URL.createObjectURL` 给出的地址 → 内容。

interface Kept { blob: any; drop?: () => void }
const kept = new Map<string, Kept>()
let serial = 0
export const blobs = {
  add(blob: any): string {
    if (!(blob?._bytes instanceof Uint8Array)) throw new TypeError('URL.createObjectURL: 要给一个 Blob')
    const url = `blob:nsh/${++serial}`
    kept.set(url, { blob })
    return url
  },
  /** 作废以后是 undefined。`drop` 在作废时调用。 */
  get: (url: string) => kept.get(url),
  revoke(url: string) {
    kept.get(url)?.drop?.()
    kept.delete(url)
  },
}
