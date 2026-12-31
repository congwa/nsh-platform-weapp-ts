// 桑基图的布局：和 d3-sankey 相同，每列再上下居中。

export interface FlowLink { source: number; target: number; value: number }
export interface FlowNode { index: number; value: number; depth: number; height: number; layer: number; x0: number; x1: number; y0: number; y1: number; out: number[]; into: number[] }
export interface FlowEdge extends FlowLink { index: number; y0: number; y1: number; width: number; sourceWidth: number; targetWidth: number }
export interface Flow { nodes: FlowNode[]; links: FlowEdge[]; layers: number }
export interface FlowOptions { width: number; height: number; nodeWidth: number; nodePadding: number; align: 'left' | 'right' | 'center' | 'justify'; iterations: number; sqrt: boolean }

const add = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** 画不出来时返回原因。 */
export function flowLayout(count: number, given: FlowLink[], o: FlowOptions): Flow | string {
  const nodes: FlowNode[] = Array.from({ length: count }, (_, index) => ({ index, value: 0, depth: 0, height: 0, layer: 0, x0: 0, x1: 0, y0: 0, y1: 0, out: [], into: [] }))
  const links: FlowEdge[] = given.map((l, index) => ({ ...l, value: o.sqrt ? Math.sqrt(Math.max(0, l.value)) : l.value, index, y0: 0, y1: 0, width: 0, sourceWidth: 0, targetWidth: 0 }))
  for (const l of links) {
    if (!nodes[l.source]) return `有连线指向第 ${l.source} 行，数据只有 ${count} 行`
    if (!nodes[l.target]) return `有连线指向第 ${l.target} 行，数据只有 ${count} 行`
    nodes[l.source].out.push(l.index)
    nodes[l.target].into.push(l.index)
  }
  if (!count) return { nodes, links, layers: 0 }
  const total = (list: number[]) => add(list.map((i) => links[i].value))
  for (const n of nodes) n.value = Math.min(Number.MAX_VALUE, Math.max(total(n.out), total(n.into)))
  // 位置只看各占多少：很大、很小的数先除以最大的那个，加起来才放得下。
  const largest = Math.max(...nodes.map((n) => n.value))
  const unit = largest > 0 && !(largest >= 1e-20 && largest <= 1e20) ? largest : 1
  const share = (v: { value: number }) => v.value / unit
  // 深度是从左边数第几层，高度是从右边数。
  const waiting = nodes.map((n) => n.into.length)
  const order = nodes.filter((n) => !n.into.length)
  for (let i = 0; i < order.length; i++)
    for (const l of order[i].out) {
      const target = nodes[links[l].target]
      target.depth = Math.max(target.depth, order[i].depth + 1)
      if (!--waiting[target.index]) order.push(target)
    }
  if (order.length !== count) return '连线成环'
  for (const n of [...order].reverse()) for (const l of n.out) n.height = Math.max(n.height, nodes[links[l].target].height + 1)

  const depth = Math.max(...nodes.map((n) => n.depth)) + 1
  const pitch = depth > 1 ? (o.width - o.nodeWidth) / (depth - 1) : 0
  for (const n of nodes) {
    let layer = n.depth
    if (o.align === 'right') layer = depth - 1 - n.height
    else if (o.align === 'justify') layer = n.out.length ? n.depth : depth - 1
    else if (o.align === 'center' && !n.into.length) layer = n.out.length ? Math.max(0, Math.min(...n.out.map((l) => nodes[links[l].target].depth)) - 1) : 0
    n.layer = Math.min(layer, depth - 1)
    n.x0 = n.layer * pitch
    n.x1 = n.x0 + o.nodeWidth
  }
  const layers = Math.max(...nodes.map((n) => n.layer)) + 1
  const columns: FlowNode[][] = Array.from({ length: layers }, () => [])
  for (const n of nodes) columns[n.layer].push(n)

  const longest = Math.max(...columns.map((c) => c.length))
  const gap = longest > 1 ? Math.min(o.nodePadding, o.height / (longest - 1)) : o.nodePadding
  const byTarget = (n: FlowNode) => n.out.sort((a, b) => nodes[links[a].target].y0 - nodes[links[b].target].y0 || a - b)
  const bySource = (n: FlowNode) => n.into.sort((a, b) => nodes[links[a].source].y0 - nodes[links[b].source].y0 || a - b)
  let scale = Infinity
  for (const c of columns) {
    const sum = add(c.map(share))
    if (sum > 0) scale = Math.min(scale, (o.height - (c.length - 1) * gap) / sum)
  }
  scale = Number.isFinite(scale) ? Math.max(0, scale) : 0
  for (const c of columns) {
    let y = 0
    for (const n of c) {
      n.y0 = y
      n.y1 = y + share(n) * scale
      y = n.y1 + gap
    }
    const left = (o.height - y + gap) / (c.length + 1)
    c.forEach((n, i) => {
      n.y0 += left * (i + 1)
      n.y1 += left * (i + 1)
    })
  }
  for (const l of links) l.width = share(l) * scale
  for (const n of nodes) {
    byTarget(n)
    bySource(n)
  }

  const push = (c: FlowNode[], y: number, strength: number, up: boolean) => {
    for (const n of up ? [...c].reverse() : c) {
      const move = (up ? n.y1 - y : y - n.y0) * strength
      if (move > 1e-6) {
        n.y0 += up ? -move : move
        n.y1 += up ? -move : move
      }
      y = up ? n.y0 - gap : n.y1 + gap
    }
  }
  /** 这条连线笔直时，另一头的节点该在的高度。 */
  const level = (from: FlowNode, to: FlowNode, right: boolean) => {
    const [near, far] = right ? [from.out, to.into] : [from.into, to.out]
    let y = from.y0 - ((near.length - 1) * gap) / 2
    for (const l of near) {
      if ((right ? links[l].target : links[l].source) === to.index) break
      y += links[l].width + gap
    }
    for (const l of far) {
      if ((right ? links[l].source : links[l].target) === from.index) break
      y -= links[l].width
    }
    return y
  }
  const relax = (right: boolean, alpha: number, beta: number) => {
    for (const c of right ? columns.slice(1) : [...columns].reverse().slice(1)) {
      for (const n of c) {
        let [y, weight] = [0, 0]
        for (const l of right ? n.into : n.out) {
          const other = nodes[right ? links[l].source : links[l].target]
          const v = share(links[l]) * Math.abs(other.layer - n.layer)
          y += level(other, n, right) * v
          weight += v
        }
        if (!(weight > 0)) continue
        const move = (y / weight - n.y0) * alpha
        n.y0 += move
        n.y1 += move
        for (const l of n.into) byTarget(nodes[links[l].source])
        for (const l of n.out) bySource(nodes[links[l].target])
      }
      c.sort((a, b) => a.y0 - b.y0)
      const middle = c.length >> 1
      const { y0, y1 } = c[middle] || { y0: 0, y1: 0 }
      push(c.slice(0, middle), y0 - gap, beta, true)
      push(c.slice(middle + 1), y1 + gap, beta, false)
      push(c, o.height, beta, true)
      push(c, 0, beta, false)
    }
  }
  for (let i = 0; i < o.iterations; i++) {
    const alpha = 0.99 ** i
    const beta = Math.max(1 - alpha, (i + 1) / o.iterations)
    relax(false, alpha, beta)
    relax(true, alpha, beta)
  }

  for (const n of nodes) {
    for (const side of ['out', 'into'] as const) {
      const sum = add(n[side].map((i) => share(links[i])))
      let y = n.y0
      for (const i of n[side]) {
        const width = sum > 0 ? (share(links[i]) / sum) * (n.y1 - n.y0) : 0
        links[i][side === 'out' ? 'sourceWidth' : 'targetWidth'] = width
        links[i][side === 'out' ? 'y0' : 'y1'] = y + width / 2
        y += width
      }
    }
  }
  const shift = (offsets: number[]) => {
    for (const n of nodes) {
      n.y0 += offsets[n.layer]
      n.y1 += offsets[n.layer]
    }
    for (const l of links) {
      l.y0 += offsets[nodes[l.source].layer]
      l.y1 += offsets[nodes[l.target].layer]
    }
  }
  shift(columns.map((c) => {
    const [lo, hi] = [Math.min(...c.map((n) => n.y0)), Math.max(...c.map((n) => n.y1))]
    return hi > lo ? (o.height - lo - hi) / 2 : 0
  }))
  // 连着几列都只有一个一样高的节点时，错开一点，连线才看得出来。
  const alone = columns.map((c) => (c.length === 1 ? c[0].y1 - c[0].y0 : 0))
  let run = 0
  shift(columns.map((c, l) => {
    if (!l || c.length !== 1 || columns[l - 1].length !== 1 || Math.abs(alone[l] - alone[l - 1]) >= 1e-3) return (run = 0)
    return ++run % 2 ? Math.min(alone[l] * 0.15, Math.max(0, o.height - alone[l]) / 2) : 0
  }))
  return { nodes, links, layers }
}
