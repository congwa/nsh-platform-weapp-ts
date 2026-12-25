// 文档的尺寸、颜色和各部件的外观。单位是 px。

import { colorScheme, token } from '../../core/env.ts'
import { formatColor, parseColor, toLinear, withAlpha } from '../../style/color.ts'
import type { Alert, Cell } from '../document/model.ts'
import { computed, type Props, type Sheet } from '../parts.ts'

export const BODY = { size: 15, line: 25.5 }
export const CODE = { fontSize: 13, lineHeight: 20.8 }
export const TABLE = { fontSize: 14, lineHeight: 21.7 }
export const BLOCK_GAP = 11.25
export const ITEM_GAP = 3.75
export const HEADINGS = [
  { size: 27, line: 1.25, tracking: -0.02, above: 1.1 }, { size: 20, line: 1.35, tracking: -0.012, above: 1.6 }, { size: 17, line: 1.35, tracking: -0.012, above: 1.4 }, { size: 15, line: 1.35, tracking: -0.012, above: 1.4 },
]
const LIST_INDENT = 21
/** 编号每多一位，多缩进这么多。 */
const DIGIT = 10.5
export const MARKER_BOX = 45
export const listIndent = (ordered: boolean, last: number) => LIST_INDENT + (ordered ? DIGIT * (String(last).length - 1) : 0)
export const BULLETS = ['•', '◦', '▪']

export const tone = (light: string, dark: string) => (colorScheme() === 'dark' ? dark : light)
export const faded = (color: any, by: number) => formatColor(withAlpha(parseColor(String(color)) || [0, 0, 0, 0], by))
export const mono = () => String(token('font-mono') || 'monospace')
export const ALERTS: Record<Alert, { glyph: string; color: () => string }> = {
  note: { glyph: 'i', color: () => tone('#0969da', '#4493f8') },
  tip: { glyph: '✓', color: () => tone('#1a7f37', '#3fb950') },
  important: { glyph: 'i', color: () => tone('#8250df', '#ab7df8') },
  warning: { glyph: '!', color: () => tone('#9a6700', '#d29922') },
  caution: { glyph: '!', color: () => String(token('destructive')) },
}
/** 自定义底色上的字：深底浅字，浅底深字。 */
export function inkOn(color: string): string {
  const [r, g, b] = parseColor(color).map((v) => toLinear(v / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#1f1e1c' : '#f4f3f0'
}

/** 部件的外观：`classes`、`styles` 里按名字给的，后面的盖过前面的。 */
export function partsOf(props: Props) {
  const given = computed(() => !!(props.classes || props.styles))
  return (...names: string[]): Props => {
    if (!given()) return {}
    return {
      class: () => names.map((n) => props.classes?.[n]).filter(Boolean).join(' ') || undefined,
      style: () => {
        const styles = names.map((n) => props.styles?.[n]).filter(Boolean)
        return styles.length ? styles : undefined
      },
    }
  }
}

// 表格的列宽：按内容估出来的宽度分。 ------------------------------------------------

/** 这行字大约几个字号宽。 */
function widthOf(line: string): number {
  let n = 0
  for (const c of line) n += c === ' ' ? 0.3 : /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u.test(c) ? 1 : 0.6
  return n
}
/** @param columns 每列跨度为 1 的格子的文字 */
export function tracksOf(columns: string[][]): { tracks: string; least: number } {
  const share = 1 / columns.length
  const floors: number[] = []
  const tracks = columns.map((cells) => {
    const content = Math.max(0, ...cells.map((text) => Math.max(...text.split('\n').map(widthOf))))
    const floor = Math.min(content + 2, Math.min(30, Math.max(10, content / 2)))
    floors.push(floor)
    return `minmax(${(Math.floor(Math.max(0, floor * 16 - share) * 100) / 100).toFixed(2)}px,${Math.max(content + 2, floor, 1).toFixed(2)}fr)`
  })
  return { tracks: tracks.join(' '), least: floors.reduce((a, b) => a + b, 0) * 16 }
}
export type { Cell, Sheet }
