// 状态栏文字的颜色：`nsh.json` 的 `statusBar` 打底，页面和弹窗各叠一层，后来的逐项盖过先前的。

import { app } from '../core/env.ts'
import { warnOnce } from '../core/tree.ts'

export interface StatusBar { foreground?: 'auto' | 'light' | 'dark'; hidden?: boolean; animated?: boolean }
interface Layer { value: StatusBar | null | undefined }

const layers = new Set<Layer>()
export function addLayer(): Layer {
  const layer: Layer = { value: null }
  layers.add(layer)
  return layer
}
export const dropLayer = (layer: Layer) => void layers.delete(layer)

export function statusBar(): StatusBar {
  const out: any = {}
  for (const value of [app.statusBar, ...[...layers].map((l) => l.value)]) {
    for (const key of ['foreground', 'hidden', 'animated']) if (value?.[key] !== undefined && value[key] !== null) out[key] = value[key]
  }
  if (out.hidden) warnOnce('statusBar.hidden', '小程序不能隐藏状态栏，statusBar 的 hidden 不起作用')
  return out
}
