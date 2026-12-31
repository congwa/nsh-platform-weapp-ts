// 画布上画的 CSS 渐变：形状、超出线的停点、重复。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import { env } from '../../src/runtime/core/tree.ts'
import { fillBackground } from '../../src/runtime/style/gradient.ts'

type Drawn = { shape: number[]; stops: [number, string][] }
/** 画一个背景，返回画出来的渐变；没画是 `null`。 */
function draw(backgroundImage: string, width = 100, height = 50, x = 10, y = 20): Drawn | null {
  let made: Drawn | null = null
  const create = (...shape: number[]) => {
    const stops: Drawn['stops'] = []
    made = { shape, stops }
    return { addColorStop: (at: number, color: string) => (assert.ok(at >= 0 && at <= 1, `${at}`), stops.push([at, color])) }
  }
  fillBackground({ createLinearGradient: create, createRadialGradient: create, fill() {} }, { backgroundImage }, { x, y, width, height }, env)
  return made
}
const radius = (shape: string, w = 200, h = 100) => draw(`radial-gradient(${shape}, #ff0000, #0000ff)`, w, h, 0, 0)?.shape[5]

test('渐变：圆的半径可以写长度，也可以按边和角', () => {
  for (const shape of ['circle 50px', '50px circle', '50px', '50px at 25% 75%']) assert.equal(radius(shape), 50, shape)
  assert.equal(radius('circle'), Math.hypot(100, 50))
  assert.equal(radius('circle closest-side at 12.5% 50%'), 25)
  assert.equal(radius('farthest-side circle at 12.5%'), 175)
  assert.equal(radius('circle closest-corner at 12.5% 50%'), Math.hypot(25, 50))
  assert.deepEqual(draw('radial-gradient(circle 5px at top, #ff0000, #0000ff)')!.shape, [60, 20, 0, 60, 20, 5])
})
test('渐变：椭圆和写错的形状不画', () => {
  assert.equal(draw('radial-gradient(#ff0000, #0000ff)'), null)
  for (const shape of ['66% 76% at 25% 75%', 'ellipse', 'circle garbage', 'circle 50%', '50%', 'ellipse 50px', 'circle 10px 20px', '10px ellipse 20px', '10px 20px 30px', '-10px', 'closest-side 20px', 'circle ellipse', 'circle circle', 'closest-side farthest-corner', 'circle at', 'at', 'circle at left right', 'circle at center garbage', 'circle at 25% 75% 50%'])
    assert.equal(radius(shape), undefined, shape)
})
test('渐变：写了半径的重复圆环铺到最远的角', () => {
  const rings = draw('repeating-radial-gradient(10px, #ff0000, #0000ff)')!
  assert.equal(rings.shape[5], Math.hypot(50, 25))
  assert.ok(rings.stops.length > 2)
  assert.deepEqual([rings.stops[0][0], rings.stops.at(-1)![0]], [0, 1])
})
test('渐变：停点超出线时在两头裁掉，用那里的颜色', () => {
  assert.deepEqual(draw('linear-gradient(to bottom, #000000 0%, #ffffff 200%)')!.stops, [[0, '#000000'], [1, '#808080']])
  assert.deepEqual(draw('linear-gradient(90deg, #ff0000 -20px, #0000ff)')!.stops, [[0, '#ff0000'], [1, '#0000ff']])
  // 一份占 80%：第二份停在四分之一的颜色上，不是下一份的开头。
  const bands = draw('repeating-linear-gradient(90deg, #000000 0%, #ffffff 80%)')!.stops
  assert.deepEqual([bands[0], bands.at(-1)], [[0, '#000000'], [1, '#404040']])
})
test('渐变：线正好在一份的末尾结束时，不露出下一份', () => {
  for (let periods = 1; periods < 100; periods++) {
    const { stops } = draw('repeating-linear-gradient(90deg, #ff0000 0px, #ff0000 1px, #0000ff 1px, #0000ff 24px)', periods * 24, 10)!
    assert.deepEqual(stops.map((s) => s[1]), Array(periods).fill(['#ff0000', '#ff0000', '#0000ff', '#0000ff']).flat(), `${periods}`)
    assert.ok(stops.every((s, i) => !i || s[0] >= stops[i - 1][0]))
  }
})
