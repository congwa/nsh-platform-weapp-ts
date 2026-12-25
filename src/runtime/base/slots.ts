// 槽位：很长的列表只建看得见的那几行，滚过去的换上新的内容，不重建节点。

import { computed, type Accessor } from '../core/reactive.ts'

/** 同一个槽一直画 `序号 % 槽数` 相同的那些；没有内容时是 -1。 */
export function slots(range: Accessor<[number, number]>) {
  let most = 0
  const count = computed(() => (most = Math.max(most, range()[1] - range()[0])))
  return {
    list: computed(() => Array.from({ length: count() }, (_, i) => i)),
    item: (slot: number) => computed(() => {
      const n = count()
      const [start, end] = range()
      const item = start + ((slot + n - (start % n)) % n)
      return item < end ? item : -1
    }),
  }
}
export const sameRange = (a: [number, number] | undefined, b: [number, number]) => a?.[0] === b[0] && a?.[1] === b[1]
/** 看得见的行前后多画一些；按块变，不是每滚一行都换。 */
export function overscan([start, end]: [number, number], count: number): [number, number] {
  const more = Math.max(4, Math.ceil((end - start) / 2))
  const step = Math.max(2, more >> 1)
  return [Math.max(0, Math.floor((start - more) / step) * step), Math.min(count, Math.ceil((end + more) / step) * step)]
}
