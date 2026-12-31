// 按住就开始的拖动：滑块、取色、分隔条。

import { measureAll } from '../services/measure.ts'
import { batch, untracked, type Node, type Props } from './parts.ts'

export interface Rail { left: number; top: number; width: number; height: number }
export interface Grab {
  enabled: () => boolean
  /** 拖动范围所在的节点；按下时重新量它的位置。 */
  rail: () => Node | null
  /** `x`、`y` 是手指在 `rail` 里的位置。 */
  start(at: { x: number; y: number }, rail: Rail): void
  move(delta: { x: number; y: number }): void
  end(): void
  /** 系统收走了手指；没有给时和松开一样。 */
  cancel?(): void
}
/** 里面的先拿到手指，外面的滚动区停下。 */
export function grab(g: Grab): Props {
  let from = { x: 0, y: 0 }
  let turn = 0
  let ready = false
  let waiting: (() => void)[] = []
  const later = (run: () => void) => (ready ? run() : void waiting.push(run))
  return {
    onStartShouldSetResponder: () => untracked(g.enabled),
    onResponderGrant: (e: any) => {
      const mine = ++turn
      from = { x: e.pageX, y: e.pageY }
      ready = false
      waiting = []
      const node = g.rail()
      void measureAll(node ? [node] : []).then(() => {
        if (mine !== turn) return
        ready = true
        const rail = node?.rect || { left: 0, top: 0, width: 0, height: 0 }
        batch(() => {
          g.start({ x: from.x - rail.left, y: from.y - rail.top }, rail)
          for (const run of waiting.splice(0)) run()
        })
      })
      return true
    },
    onResponderMove: (e: any) => {
      const delta = { x: e.pageX - from.x, y: e.pageY - from.y }
      later(() => g.move(delta))
    },
    onResponderTerminationRequest: () => false,
    onResponderRelease: () => later(() => g.end()),
    onResponderTerminate: () => later(() => (g.cancel ? g.cancel() : g.end())),
  }
}
