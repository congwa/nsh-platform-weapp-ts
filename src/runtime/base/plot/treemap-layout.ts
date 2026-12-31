// 矩形树图的布局：squarify，块尽量接近给定的长宽比。

export type Box4 = [x0: number, y0: number, x1: number, y1: number]
export interface Branch { parent: (number | null)[]; children: number[][]; roots: number[]; value: number[]; problems: string[] }

export function grow(ids: string[], parents: string[], values: number[]): Branch {
  const problems: string[] = []
  const byId = new Map<string, number>()
  ids.forEach((id, row) => {
    if (byId.has(id)) problems.push(`第 ${row} 行的 id「${id}」前面已经有了`)
    else byId.set(id, row)
  })
  const parent = parents.map((p, row) => {
    if (!p) return null
    if (!byId.has(p)) problems.push(`第 ${row} 行的上级「${p}」不存在，放在最外层`)
    return byId.get(p) ?? null
  })
  // 0 没走过，1 正在走，2 好的，3 在环上。
  const state = new Array(ids.length).fill(0)
  ids.forEach((_, start) => {
    const path: number[] = []
    let at: number | null = start
    while (at !== null && !state[at]) {
      state[at] = 1
      path.push(at)
      at = parent[at]
    }
    const lost = at !== null && state[at] !== 2
    if (at !== null && state[at] === 1) problems.push(`第 ${at} 行是自己的上级，它和它下面的不画`)
    for (const row of path) state[row] = lost ? 3 : 2
  })
  const children: number[][] = ids.map(() => [])
  const roots: number[] = []
  ids.forEach((_, row) => {
    if (state[row] === 3) return
    if (parent[row] === null) roots.push(row)
    else children[parent[row]].push(row)
  })
  const value = ids.map(() => 0)
  // 下级的排在后面，从后往前加：应用写多深都不递归。加到放不下时停在最大的数。
  const order = [...roots]
  for (let i = 0; i < order.length; i++) for (const c of children[order[i]]) order.push(c)
  for (const row of order.reverse()) value[row] = children[row].length ? Math.min(Number.MAX_VALUE, children[row].reduce((n, c) => n + value[c], 0)) : values[row] > 0 && Number.isFinite(values[row]) ? values[row] : 0
  return { parent, children, roots, value, problems }
}

export function squarify(values: number[], [x0, y0, x1, y1]: Box4, ratio: number): Box4[] {
  const unit = Math.max(0, ...values)
  if (!(unit > 0) || x1 <= x0 || y1 <= y0) return values.map(() => [x0, y0, x0, y0])
  const out: Box4[] = []
  // 比最大的小太多时是 0，几个 0 也可能排成一行。
  const part = (length: number, value: number, sum: number) => (sum > 0 ? (length * value) / sum : 0)
  const shares = values.map((v) => v / unit)
  let left = shares.reduce((a, b) => a + b, 0)
  for (let from = 0; from < shares.length; ) {
    const [dx, dy] = [x1 - x0, y1 - y0]
    const alpha = Math.max(dy / dx, dx / dy) / (left * Math.max(1, ratio))
    let sum = shares[from]
    let [min, max] = [sum, sum]
    const worst = () => Math.max(max / (sum * sum * alpha), (sum * sum * alpha) / min)
    let best = worst()
    let to = from + 1
    for (; to < shares.length; to++) {
      const v = shares[to]
      sum += v
      min = Math.min(min, v)
      max = Math.max(max, v)
      const now = worst()
      if (now > best) {
        sum -= v
        break
      }
      best = now
    }
    const last = to >= shares.length
    const share = last ? 1 : sum / left
    if (dx < dy) {
      const bottom = last ? y1 : y0 + dy * share
      let x = x0
      for (let i = from; i < to; i++) {
        const next = i + 1 === to ? x1 : x + part(dx, shares[i], sum)
        out.push([x, y0, next, bottom])
        x = next
      }
      y0 = bottom
    } else {
      const right = last ? x1 : x0 + dx * share
      let y = y0
      for (let i = from; i < to; i++) {
        const next = i + 1 === to ? y1 : y + part(dy, shares[i], sum)
        out.push([x0, y, right, next])
        y = next
      }
      x0 = right
    }
    left -= sum
    from = to
  }
  return out
}

export interface Leaf { row: number; depth: number; box: Box4; content: Box4; group: boolean; header: number; first: number; last: number; root: number }
export interface TreemapOptions { width: number; height: number; ratio: number; byValue: boolean; inner: number[]; outer: number[]; top: number[] }
/** 每一层的边距；没写的层用最后一个。 */
export const levelOf = (levels: number[], depth: number) => Math.max(0, levels[depth] ?? levels[levels.length - 1] ?? 0)

/** 最多分这么多层：没有间距时，只有一个下级的分组和下级一样大，多深都放得下。到这一层的分组不再往下分。 */
const MAX_LEVELS = 64

/** 上级在前，它下面的紧跟着（`first`…`last`）。 */
export function treemapLayout(tree: Branch, o: TreemapOptions): Leaf[] {
  const out: Leaf[] = []
  const ordered = (rows: number[]) => {
    const kept = rows.filter((r) => tree.value[r] > 0)
    return o.byValue ? kept.sort((a, b) => tree.value[b] - tree.value[a]) : kept
  }
  const fill = (rows: number[], depth: number, [x0, y0, x1, y1]: Box4, root: number | null) => {
    const kept = ordered(rows)
    const p = levelOf(o.inner, depth) / 2
    const tiles = squarify(kept.map((r) => tree.value[r]), [x0 - p, y0 - p, x1 + p, y1 + p], o.ratio)
    // 有一个分组放不下标题，这一层就都不放。
    const band = levelOf(o.top, depth)
    const banded = band > 0 && kept.every((r, i) => !tree.children[r].length || Math.min(tiles[i][2] - tiles[i][0], tiles[i][3] - tiles[i][1]) - 2 * p >= 2 * band)
    kept.forEach((r, i) => place(r, depth, tiles[i], p, banded && tree.children[r].length ? band : 0, root ?? i))
  }
  const place = (row: number, depth: number, tile: Box4, p: number, header: number, root: number) => {
    let [x0, y0, x1, y1] = [tile[0] + p, tile[1] + p, tile[2] - p, tile[3] - p]
    if (x1 < x0) x0 = x1 = (x0 + x1) / 2
    if (y1 < y0) y0 = y1 = (y0 + y1) / 2
    const box = [x0, y0, x1, y1].map(Math.round) as Box4
    if (!(box[2] - box[0] >= 1 && box[3] - box[1] >= 1)) return
    const at = out.length
    const leaf: Leaf = { row, depth, box, content: box, group: false, header: 0, first: at, last: at, root }
    out.push(leaf)
    const outer = levelOf(o.outer, depth)
    const top = Math.min(box[1] + outer + header, box[3])
    const content: Box4 = [box[0] + outer, top, Math.max(box[2] - outer, box[0] + outer), Math.max(box[3] - outer, top)]
    if (depth + 1 < MAX_LEVELS) fill(tree.children[row], depth + 1, content, root)
    leaf.last = out.length - 1
    if (leaf.last > at) Object.assign(leaf, { group: true, header, content })
  }
  if (o.width > 0 && o.height > 0) fill(tree.roots, 0, [0, 0, o.width, o.height], null)
  return out
}
/** 一个分组里直接的下级；`null` 是最外层。 */
export function childrenOf(all: Leaf[], at: number | null): number[] {
  const out: number[] = []
  const last = at === null ? all.length - 1 : all[at].last
  for (let i = at === null ? 0 : at + 1; i <= last; i = all[i].last + 1) out.push(i)
  return out
}
