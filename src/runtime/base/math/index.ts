// 公式：第一次用到时才装 KaTeX 和字形，装好之前先显示 TeX 源码。

import { signal } from '../../core/reactive.ts'
import { svgData } from '../../services/assets.ts'
import type { Formula } from './layout.ts'

export interface Drawn extends Formula { uri: string }
type Engine = (tex: string, display: boolean) => Formula

const engine = signal<Engine | null>(null)
let loading = false
const made = new Map<string, Drawn | null>()

/** 排好的公式；还没装好或 TeX 有错时为 null。会跟踪。 */
export function typeset(tex: string, display: boolean): Drawn | null {
  const run = engine()
  if (!run) {
    if (!loading) {
      loading = true
      import('./layout.ts').then((m) => engine.set(m.formula), (error) => console.error('[nsh] 公式没有装上', error))
    }
    return null
  }
  const key = (display ? 'd' : 'i') + tex
  if (!made.has(key)) {
    if (made.size > 300) made.clear()
    let result: Drawn | null = null
    try {
      const f = run(tex, display)
      result = { ...f, uri: svgData(f.svg) }
    } catch (error) {
      console.warn(`[nsh] 公式 ${tex}：${(error as Error).message}`)
    }
    made.set(key, result)
  }
  return made.get(key)
}
