// 代码块放主包还是分包。

import type { Chunk } from './bundle.ts'

const MB = 1024 * 1024
/** 微信的限制：单个包 2 MB，全部 30 MB。 */
export const PACK_LIMIT = 2 * MB
export const TOTAL_LIMIT = 30 * MB
/** 分包装到这么多就开下一个：留出工程文件和误差。 */
const FULL = PACK_LIMIT - 64 * 1024

/** @returns 块名 → 分包序号；不在里面的放主包 */
export function placeChunks(chunks: Chunk[], sizes: Map<string, number>, mode: 'auto' | 'main' | 'split', others: number): Map<string, number> {
  const all = new Map(chunks.map((c) => [c.name, c]))
  const total = [...sizes.values()].reduce((a, b) => a + b, 0)
  if (mode === 'main' || (mode === 'auto' && total + others <= PACK_LIMIT)) return new Map()
  const reach = (start: string[]) => {
    const seen = new Set<string>()
    const visit = (name: string) => {
      if (seen.has(name)) return
      seen.add(name)
      all.get(name)?.imports.forEach(visit)
    }
    start.forEach(visit)
    return seen
  }
  const entry = chunks.find((c) => c.entry)
  // 应用的入口也是动态导入的，但一启动就要：和主包放一起。
  const startup = reach([entry.name, ...entry.lazy])
  const roots = [...new Set(chunks.flatMap((c) => c.lazy))].filter((name) => !startup.has(name))
  const packs: { roots: string[]; size: number }[] = []
  const owner = new Map<string, number>()
  const sizeOf = (names: Iterable<string>) => [...names].reduce((n, name) => n + (sizes.get(name) || 0), 0)
  for (const root of roots) {
    const own = [...reach([root])].filter((name) => !startup.has(name))
    const extra = sizeOf(own)
    let at = packs.findIndex((p) => p.size + extra <= FULL)
    if (at < 0) at = packs.push({ roots: [], size: 0 }) - 1
    packs[at].roots.push(root)
    packs[at].size += extra
    for (const name of own) owner.set(name, owner.has(name) && owner.get(name) !== at ? -1 : at)
  }
  // 两个分包都要用的放主包。
  const out = new Map<string, number>()
  for (const [name, at] of owner) if (at >= 0) out.set(name, at)
  return out
}
