// 图表的布局和比例尺：数字来自官方 `nsh-base/src/plot` 的测试，再用随机数据查不该变的关系。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import { flowLayout, type FlowLink, type FlowOptions } from '../../src/runtime/base/plot/sankey-layout.ts'
import { slicesOf } from '../../src/runtime/base/plot/round.ts'
import { align, bandOf, extent, linearMap, pointMap, shades, ticksOf, tickText } from '../../src/runtime/base/plot/scale.ts'
import { childrenOf, grow, squarify, treemapLayout, type TreemapOptions } from '../../src/runtime/base/plot/treemap-layout.ts'

let seed = 11
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 1e-3, `${what} ${a} ≠ ${b}`)

test('比例尺：反着写的值域、反向的轴、只有一个值', () => {
  for (const domain of [[0, 100], [100, 0]] as [number, number][]) assert.deepEqual([0, 25, 100].map(linearMap(domain, [200, 0]).tick), [200, 150, 0])
  assert.deepEqual([linearMap([0, 100], [200, 0]).backward, linearMap([100, 0], [0, 200]).backward], [true, false])
  assert.deepEqual([linearMap([5, 5], [0, 100]).tick(5), linearMap([0, 1], [0, 100]).tick(NaN)], [50, NaN])
  assert.deepEqual([pointMap(3, [0, 100]).ticks(3, null), pointMap(1, [0, 100]).tick(0)], [[0, 50, 100], 50])
  assert.deepEqual([extent([3, NaN, -1, 2]), extent([NaN])], [[-1, 3], null])
})

test('刻度：应用给的几个值写出来不能一样，最多六位', () => {
  const texts = (values: number[]) => {
    const { digits } = ticksOf(linearMap([0, 100], [0, 100]), 0, 5, values)
    return values.map((v) => tickText(v, digits))
  }
  assert.deepEqual(texts([0, 50, 100]), ['0', '50', '100'])
  assert.deepEqual(texts([1, 1.25, 1.5]), ['1.0', '1.3', '1.5'])
  assert.deepEqual(texts([1, 1.02, 1.04]), ['1.00', '1.02', '1.04'])
})

test('颜色比例尺：反着写的值域，两头的颜色对调', () => {
  const scale = (domain: number[], values: number[]) => shades({ domain, range: ['#ff0000', '#0000ff'] }, values, null)
  assert.deepEqual(scale([0, 10], [0, 3, 10]), [...scale([10, 0], [10, 7, 0])!])
})

test('饼图：最后一块停在终点，数很大也分得开', () => {
  const end = 2 * Math.PI
  assert.equal(slicesOf([0.1, 0.2, 0.3, 0.7], 0, end).at(-1)!.end, end)
  const huge = slicesOf([1e308, 1e308, 1e308], 0, end)
  huge.forEach((s, i) => near(s.end, (end * (i + 1)) / 3, '大数'))
})

test('比例尺：带子的位置，反向时从尾部开始', () => {
  const at = (rows: number, range: [number, number], scale: any = {}) => {
    const band = bandOf(rows, range, scale)
    return Array.from({ length: rows }, (_, i) => band.start(i))
  }
  assert.deepEqual(at(3, [0, 90]), [0, 30, 60])
  assert.deepEqual(at(3, [100, 10]), [10, 40, 70])
  assert.deepEqual(at(3, [0, 90], { reverse: true }), [60, 30, 0])
  assert.deepEqual(at(2, [0, 200], { maxBandWidth: 30 }), [35, 135])
  assert.deepEqual(at(2, [0, 100], { bandCount: 4 }), [0, 25])
  const gapped = bandOf(1, [0, 30], { groupPadding: 0.25 }).split(3)
  near(gapped.start(2) + gapped.width, 30)
})

test('比例尺：两条轴用同样多的整刻度，零对齐', () => {
  const [volume, price] = align([0, 280e6], [172.4, 191.8], 5)!
  assert.deepEqual([volume, price], [{ domain: [0, 300e6], step: 100e6 }, { domain: [170, 200], step: 10 }])
  const [profit, margin] = align([-20, 100], [-0.05, 0.3], 6)!
  assert.deepEqual([profit, margin.step], [{ domain: [-20, 100], step: 20 }, 0.1])
  near(-profit.domain[0] / (profit.domain[1] - profit.domain[0]), -margin.domain[0] / (margin.domain[1] - margin.domain[0]))
  assert.equal(align([5, 5], [0, 1], 5), null)
})

const flow = (count: number, links: [number, number, number][], o: Partial<FlowOptions> = {}) =>
  flowLayout(count, links.map(([source, target, value]): FlowLink => ({ source, target, value })), { width: 100, height: 100, nodeWidth: 24, nodePadding: 8, align: 'justify', iterations: 6, sqrt: false, ...o })
const laid = (...args: Parameters<typeof flow>) => {
  const made = flow(...args)
  if (typeof made === 'string') throw new Error(made)
  // 每个节点的两边都被连线盖满，不出画面。
  for (const n of made.nodes) {
    assert.ok(n.y0 >= -1e-3 && n.y1 <= 100 + 1e-3 && n.y0 <= n.y1, JSON.stringify(n))
    for (const [side, y, width] of [['out', 'y0', 'sourceWidth'], ['into', 'y1', 'targetWidth']] as const) {
      let at = n.y0
      for (const i of n[side]) {
        near(made.links[i][y], at + made.links[i][width] / 2, '连线')
        at += made.links[i][width]
      }
      if (n[side].some((i) => made.links[i].value > 0)) near(at, n.y1, '节点')
    }
  }
  return made
}

test('桑基图：分层、粗细、居中和错开', () => {
  const chain = laid(3, [[0, 1, 5], [1, 2, 5]], { nodeWidth: 10 })
  assert.deepEqual(chain.nodes.map((n) => [n.depth, n.height, n.layer, n.x0, Math.round(n.y1 - n.y0)]), [[0, 2, 0, 0, 100], [1, 1, 1, 45, 100], [2, 0, 2, 90, 100]])
  const layers = (side: FlowOptions['align']) => laid(4, [[0, 1, 1], [1, 2, 1], [0, 3, 1]], { align: side }).nodes.map((n) => n.layer)
  assert.deepEqual([layers('left'), layers('right'), layers('justify'), layers('center')], [[0, 1, 2, 1], [0, 1, 2, 2], [0, 1, 2, 2], [0, 1, 2, 1]])
  const root = laid(4, [[0, 1, 90], [1, 2, 40], [1, 3, 50]], { sqrt: true })
  near((root.nodes[3].y1 - root.nodes[3].y0) / (root.nodes[2].y1 - root.nodes[2].y0), Math.sqrt(50 / 40))
  const trunk = laid(6, [[0, 1, 100], [1, 2, 40], [1, 3, 30], [1, 4, 20], [1, 5, 10]], { nodePadding: 20 })
  assert.ok(Math.abs(trunk.nodes[0].y0 - trunk.nodes[1].y0) > 1e-3)
  assert.deepEqual([flow(2, [[0, 1, 1], [1, 0, 1]]), flow(1, [[0, 0, 1]])], ['连线成环', '连线成环'])
  assert.match(flow(2, [[0, 5, 1]]) as string, /5/)
  for (const made of [laid(2, [[0, 1, 0]]), laid(2, [])]) for (const n of made.nodes) assert.ok([n.x0, n.x1, n.y0, n.y1].every(Number.isFinite))
  for (let round = 0; round < 200; round++) {
    const count = 2 + random(8)
    const links = Array.from({ length: random(16) }, (): [number, number, number] => {
      const source = random(count - 1)
      return [source, source + 1 + random(count - 1 - source), random(20)]
    })
    laid(count, links, { align: (['left', 'right', 'center', 'justify'] as const)[random(4)], sqrt: !!random(2), nodePadding: random(30) })
  }
})

const options: TreemapOptions = { width: 100, height: 100, ratio: (1 + Math.sqrt(5)) / 2, byValue: true, inner: [], outer: [], top: [] }

test('矩形树图：按数值分面积，铺满、不重叠', () => {
  const tiles = squarify([6, 6, 4, 3, 2, 2, 1], [0, 0, 600, 400], 1)
  assert.deepEqual(tiles.slice(0, 2), [[0, 0, 300, 200], [0, 200, 300, 400]])
  for (let round = 0; round < 200; round++) {
    const values = Array.from({ length: 1 + random(20) }, () => 1 + random(1000))
    const [w, h] = [1 + random(600), 1 + random(600)]
    const all = squarify(values, [0, 0, w, h], 1 + random(3))
    const total = values.reduce((a, b) => a + b)
    all.forEach(([x0, y0, x1, y1], i) => {
      near(((x1 - x0) * (y1 - y0)) / (w * h), values[i] / total, '面积')
      assert.ok(x0 >= 0 && y0 >= 0 && x1 <= w && y1 <= h)
      for (const b of all.slice(i + 1)) assert.ok(Math.min(x1, b[2]) - Math.max(x0, b[0]) < 1e-6 || Math.min(y1, b[3]) - Math.max(y0, b[1]) < 1e-6)
    })
  }
})

test('矩形树图：分组求和、写错的行、间距和标题', () => {
  const sums = grow(['tech', 'fin', 'a', 'b', 'c', 'd', 'e'], ['', '', 'tech', 'tech', 'fin', 'fin', 'fin'], [99, NaN, 3, 2, 0, -4, NaN])
  assert.deepEqual([sums.value, sums.problems], [[5, 0, 3, 2, 0, 0, 0], []])
  assert.deepEqual(treemapLayout(sums, { ...options, height: 50 }).map((n) => n.row), [0, 2, 3])
  const wrong = grow(['a', 'a', 'b', 'c', 'd'], ['', '', 'x', 'd', 'c'], [1, 1, 1, 1, 1])
  assert.equal(wrong.problems.length, 3)
  assert.deepEqual(treemapLayout(wrong, options).map((n) => n.row).sort(), [0, 1, 2])

  const nested = treemapLayout(grow(['g', 'h', 'a', 'b', 'c', 'd'], ['', '', 'g', 'g', 'h', 'h'], [0, 0, 5, 3, 4, 2]), { ...options, width: 201, height: 101, inner: [3, 1] })
  const of = (row: number) => nested.find((n) => n.row === row)!.box
  const gap = (a: number[], b: number[]) => Math.max(b[0] - a[2], b[1] - a[3], a[0] - b[2], a[1] - b[3])
  assert.deepEqual([gap(of(0), of(1)), gap(of(2), of(3)), nested[0].last, childrenOf(nested, 0).length], [3, 1, 2, 2])
  const banded = (...values: number[]) => treemapLayout(grow(['g', 'h', 'a', 'b', 'c'], ['', '', 'g', 'g', 'h'], [0, 0, ...values]), { ...options, width: 400, height: 200, top: [20] }).filter((n) => n.depth === 0).map((n) => n.header)
  assert.deepEqual([banded(30, 30, 40), banded(60, 60, 1)], [[20, 20], [0, 0]])
})

test('图表：很大、很小的数不出错，按各占多少排', () => {
  for (const [lo, hi] of [[-3e-308, 3e-308], [0, 5e-324], [0, 1e-310], [-1.7e308, 1.7e308]]) assert.deepEqual(ticksOf(linearMap([lo, hi], [0, 100]), 0, 10), { values: [], digits: 0 }, `${lo} ${hi}`)
  const small = ticksOf(linearMap([0, 1e-300], [0, 100]), 0, 10)
  assert.equal(small.values.length, 11)
  assert.doesNotThrow(() => small.values.map((v) => tickText(v, small.digits)))
  for (const extent of [[0, 1.7e308], [-1.7e308, 1.7e308], [0, 1e-320]] as [number, number][])
    for (const most of [1, 5, 10]) {
      const [a] = align(extent, [0, 1], most) || []
      if (a) assert.ok(Number.isFinite(a.domain[1] - a.domain[0]) && a.step > 0)
    }
  assert.equal(align([0, 1.7e308], [0, 1], 5), null)

  const flows = (unit: number) => flow(6, [[0, 3, 3 * unit], [0, 4, unit], [1, 3, 2 * unit], [2, 4, 4 * unit], [3, 5, 5 * unit], [4, 5, 0.5 * unit]], { width: 400, height: 300 }) as any
  const plain = flows(1)
  for (const unit of [1e39, 1e300, 1e-60, 1e-300, 1e-310]) flows(unit).nodes.forEach((n: any, i: number) => {
    near(n.y0, plain.nodes[i].y0, `${unit}`)
    near(n.y1, plain.nodes[i].y1, `${unit}`)
  })
  const crowded: [number, number, number][] = []
  for (let i = 0; i < 64; i++) crowded.push([i, 64 + ((i * 7) % 32), Number.MAX_VALUE / (1 + (i % 5))], [64 + (i % 32), 96 + ((i * 5) % 48), 1e-3 * i])
  const { nodes, links } = flow(144, crowded, { width: 400, height: 300 }) as any
  for (const x of [...nodes, ...links]) assert.ok(Number.isFinite(x.y0) && Number.isFinite(x.y1))
})

test('矩形树图：数值悬殊、嵌套很深也画得出来', () => {
  for (const values of [[1e308, 1e-100, 1e-100], [1e-100, 1e-100, 1e308], [1e308, 1e-100, 1e308, 1e-100, 1e-100]])
    for (const [w, h] of [[600, 400], [400, 600]]) assert.ok(squarify(values, [0, 0, w, h], 1).flat().every(Number.isFinite))
  const options: TreemapOptions = { width: 100, height: 50, ratio: 1, byValue: true, inner: [], outer: [], top: [] }
  assert.equal(treemapLayout(grow(['a', 'b', 'c'], ['', '', ''], [1e308, 1e-100, 1e-100]), options).length, 1)
  assert.equal(grow(['a', 'b', 'c'], ['', 'a', 'a'], [0, 1.7e308, 1.7e308]).value[0], Number.MAX_VALUE)

  const deep = 50000
  const tree = grow(Array.from({ length: deep }, (_, i) => String(i)), Array.from({ length: deep }, (_, i) => (i ? String(i - 1) : '')), Array.from({ length: deep }, (_, i) => (i === deep - 1 ? 3 : 0)))
  assert.ok(tree.value.every((v) => v === 3))
  const all = treemapLayout(tree, options)
  assert.deepEqual([all.length, all[62].group, all[63].group], [64, true, false])
})
