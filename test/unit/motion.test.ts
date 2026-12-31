// 动画值：插值的颜色、打断之后的速度、没有上下限的 diffClamp。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import './setup.ts'
import { Animated, createAnimatedValue } from '../../src/runtime/motion/animated.ts'
import { ease, easeSlope, type EasingValue } from '../../src/runtime/motion/easing.ts'

test('插值：透明度不同的颜色按预乘混，渐隐时颜色不变暗', () => {
  const value = createAnimatedValue(0.5)
  const color = (...outputRange: string[]) => value.interpolate({ inputRange: [0, 1], outputRange }).live()
  assert.equal(color('#ff0000', 'transparent'), 'rgba(255,0,0,0.5)')
  assert.equal(color('rgba(255,0,0,0)', '#0000ff'), 'rgba(0,0,255,0.5)')
  assert.equal(color('rgba(255,0,0,0.5)', '#0000ff'), 'rgba(85,0,170,0.75)')
  assert.equal(color('#000000', '#ffffff'), '#808080')
})

test('diffClamp：不是数的一边不限制', () => {
  const value = createAnimatedValue(0)
  const nodes = [[NaN, 10], [10, NaN], [NaN, NaN]].map(([min, max]) => value.diffClamp(min, max))
  const at = (x: number) => {
    value.set(x)
    return nodes.map((node) => node.live())
  }
  assert.deepEqual(at(0), [0, 10, 0])
  assert.deepEqual(at(50), [10, 60, 50])
  assert.deepEqual(at(-50), [-90, 10, -50])
})

test('曲线的斜率：和前后两点量出来的一样', () => {
  const easings: EasingValue[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', [0.16, 1, 0.3, 1], { steps: 3 }]
  for (const curve of ['quad', 'cubic', 'poly', 'sin', 'circle', 'exp', 'elastic', 'back', 'bounce'] as const)
    for (const mode of ['in', 'out', 'inOut'] as const) easings.push({ curve, mode })
  for (const easing of easings) for (const p of [0.1, 0.3, 0.475, 0.7, 0.95]) {
    const measured = (ease(easing, p + 0.005) - ease(easing, p - 0.005)) / 0.01
    assert.ok(Math.abs(easeSlope(easing, p) - measured) < 0.02 + 0.02 * Math.abs(measured), `${JSON.stringify(easing)} ${p}`)
  }
})

test('打断：弹簧和衰减从 timing 这一刻的速度接着走', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  for (const next of ['spring', 'decay'] as const) {
    const value = createAnimatedValue(0)
    // 每秒 1000，走到一半。
    value.timing(100, { duration: 100, easing: 'linear', frameRate: 1000 })
    t.mock.timers.tick(50)
    const from = value.current()
    assert.ok(Math.abs(from - 50) < 1e-3, `${from}`)
    if (next === 'spring') value.spring(50)
    else value.decay()
    t.mock.timers.tick(2)
    const moved = value.current() - 50
    assert.ok(Math.abs(moved - 2) < 0.1, `${next}: ${moved}`)
    // 走完的停住了：再弹到原处不动。
    value.timing(100, { duration: 100, easing: 'linear', frameRate: 1000 })
    t.mock.timers.tick(200)
    value.spring(100)
    t.mock.timers.tick(10)
    assert.equal(value.current(), 100, next)
    // 停下来的也没有速度。
    value.timing(0, { duration: 100, easing: 'linear', frameRate: 1000 })
    t.mock.timers.tick(50)
    await value.stop()
    const stopped = value.current()
    value.spring(stopped)
    t.mock.timers.tick(10)
    assert.equal(value.current(), stopped, next)
    t.mock.timers.tick(100)
  }
})

test('打断：重新开始同一个动画时速度留着', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const value = createAnimatedValue(0)
  const spring = Animated.spring(value, { toValue: 100 })
  spring.start()
  t.mock.timers.tick(100)
  const from = value.current()
  const speed = value.velocity
  assert.ok(speed > 100)
  spring.start()
  t.mock.timers.tick(2)
  assert.ok(Math.abs((value.current() - from) / 0.002 - speed) < speed * 0.1)
  spring.stop()
  assert.equal(value.velocity, 0)
  t.mock.timers.tick(100)
})
