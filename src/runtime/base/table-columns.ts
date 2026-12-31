// 数据表的列：宽度、先后、固定在左右、分掉剩下的宽度。

export interface Spec { width: number; min: number; max: number; fixed: 0 | 1 | 2; grow: number; hidden: boolean }
export const SORT_WIDTH = 20
const DEFAULT_WIDTH = 120
const MIN_WIDTH = 20
const MAX_WIDTH = 1200

const num = (v: any, fallback: number) => (typeof v === 'number' && !Number.isNaN(v) ? v : fallback)
export function specOf(c: any): Spec {
  const min = Math.max(0, num(c.minWidth, MIN_WIDTH))
  return { width: num(c.width, DEFAULT_WIDTH), min, max: Math.max(min, num(c.maxWidth, MAX_WIDTH)), fixed: c.fixed === 'right' ? 2 : c.fixed ? 0 : 1, grow: Math.max(0, num(c.grow, 0)), hidden: !!c.hidden }
}
const fit = (s: Spec, width: number) => Math.min(Math.max(width, s.min), s.max)

/** `def` 是列在 `columns` 里的序号，`at` 是显示的第几列。 */
export class Columns {
  specs: Spec[]
  keys: string[]
  widths: number[] = []
  private bases: number[]
  private settled: boolean[]
  fitted: boolean[]
  private room = 0
  /** 全部列（含隐藏的）的先后。 */
  all: number[]
  order: number[] = []
  starts: number[] = [0]
  /** 固定在左边的列数；固定在右边的从 `end` 开始。 */
  fixed = 0
  end = 0

  constructor(columns: any[], old?: Columns) {
    this.specs = columns.map(specOf)
    this.keys = columns.map((c) => String(c.key))
    const n = columns.length
    const from = this.keys.map((key) => (old ? old.keys.indexOf(key) : -1))
    // 应用没有改宽度，或把 `onColumnResize` 报的写了回来：用户拖过的留着，不再分剩下的宽度。
    const stays = this.specs.map((s, i) => from[i] >= 0 && (old.specs[from[i]].width === s.width || old.bases[from[i]] === s.width))
    this.bases = this.specs.map((s, i) => fit(s, stays[i] ? old.bases[from[i]] : s.width))
    this.settled = stays.map((same, i) => same && old.settled[from[i]])
    this.fitted = from.map((i) => i >= 0 && old.fitted[i])
    this.room = old?.room ?? 0
    const same = old && old.keys.length === n && from.every((o, i) => o === i)
    this.all = this.sorted(same ? old.all : this.specs.map((_, i) => i))
    this.reindex()
    this.grow()
  }
  private sorted = (list: number[]) => [0, 1, 2].flatMap((zone) => list.filter((i) => this.specs[i].fixed === zone))
  private reindex() {
    this.order = this.all.filter((i) => !this.specs[i].hidden)
    this.fixed = this.order.filter((i) => this.specs[i].fixed === 0).length
    this.end = this.order.length - this.order.filter((i) => this.specs[i].fixed === 2).length
  }
  /** 剩下的宽度按 `grow` 分给没有拖过的列，到了最大的不再分。 */
  private grow() {
    this.widths = [...this.bases]
    let free = Math.floor(this.room - this.bases.reduce((sum, w, i) => sum + (this.specs[i].hidden ? 0 : w), 0))
    let growing = this.specs.map((_, i) => i).filter((i) => !this.specs[i].hidden && this.specs[i].grow > 0 && !this.settled[i])
    while (free >= 1 && growing.length) {
      const weight = growing.reduce((sum, i) => sum + this.specs[i].grow, 0)
      const full = growing.find((i) => this.widths[i] + (free * this.specs[i].grow) / weight > this.specs[i].max)
      if (full !== undefined) {
        growing = growing.filter((i) => i !== full)
        free -= this.specs[full].max - this.widths[full]
        this.widths[full] = this.specs[full].max
        continue
      }
      let given = 0
      growing.forEach((i, k) => {
        const part = k === growing.length - 1 ? free - given : Math.floor((free * this.specs[i].grow) / weight)
        this.widths[i] += part
        given += part
      })
      break
    }
    this.starts = [0]
    for (const def of this.order) this.starts.push(this.starts[this.starts.length - 1] + this.widths[def])
  }
  private relayout() {
    const before = this.widths.join()
    this.grow()
    return before !== this.widths.join()
  }
  get count() { return this.order.length }
  get total() { return this.starts[this.count] }
  get fixedWidth() { return this.starts[this.fixed] }
  get endWidth() { return this.total - this.starts[this.end] }
  atOf = (def: number) => this.order.indexOf(def)
  setRoom(room: number) {
    if (room === this.room) return false
    this.room = room
    return this.relayout()
  }
  setWidth(def: number, width: number) {
    if (Number.isNaN(width)) return false
    this.settled[def] = this.fitted[def] = true
    this.bases[def] = fit(this.specs[def], width)
    return this.relayout()
  }
  applyFits(fits: [number, number][]) {
    for (const [def, width] of fits) {
      this.fitted[def] = true
      this.bases[def] = fit(this.specs[def], width)
    }
    return fits.length > 0 && this.relayout()
  }
  /** 滚动的列里，从 `from` 到 `to`（表里的位置）看得见的 `[起, 止)`。 */
  visible(from: number, to: number): [number, number] {
    let first = this.fixed
    while (first < this.end - 1 && this.starts[first + 1] <= from) first++
    let last = first
    while (last < this.end && this.starts[last] < to) last++
    return [first, last]
  }
  /** 能移动到的范围：不出自己那一段。 */
  zone(at: number): [number, number] {
    return at < this.fixed ? [0, this.fixed] : at >= this.end ? [this.end, this.count] : [this.fixed, this.end]
  }
  moveTo(from: number, to: number) {
    const [low, high] = from < this.count ? this.zone(from) : [0, 0]
    if (from === to || to < low || to >= high) return false
    const [def, target] = [this.order[from], this.order[to]]
    this.all = this.all.filter((d) => d !== def)
    this.all.splice(this.all.indexOf(target) + (to < from ? 0 : 1), 0, def)
    this.reindex()
    this.relayout()
    this.grow()
    return true
  }
}
