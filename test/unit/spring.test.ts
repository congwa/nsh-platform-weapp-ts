import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bezier } from '../../src/runtime/motion/easing.ts'
import { settleMs, springAt, springCss } from '../../src/runtime/style/spring.ts'

test('弹簧的过渡时长和曲线照公式来', () => {
  assert.equal(settleMs(64, 16), 1154)
  assert.equal(settleMs(0, 16), 0)
  // 默认的弹簧（170、26）和官方一样是 701 毫秒。
  assert.equal(settleMs(170, 26), 701)
  // 阻尼比略小于 1：到了算出的时刻，确实已经停下。
  for (const zeta of [0.9, 0.95, 0.98, 0.995, 1, 1.05]) {
    const [k, c] = [100, 2 * 10 * zeta]
    for (let ms = settleMs(k, c); ms < 3000; ms += 20) assert.ok(Math.abs(springAt(1, 0, k, c, 1, ms / 1000)[0]) <= 0.00205, `${zeta} 在 ${ms} 毫秒`)
  }
  for (const [k, c] of [[64, 16], [1218.5, 69.8], [170, 26], [400, 60]]) {
    const { ms, css } = springCss(k, c)
    const [x1, y1, x2, y2] = css.slice(13, -1).split(',').map(Number)
    for (let i = 1; i < 20; i++) {
      const off = bezier(x1, y1, x2, y2, i / 20) - 1 + springAt(1, 0, k, c, 1, (i / 20) * (ms / 1000))[0]
      assert.ok(Math.abs(off) < 0.06, `${k},${c} 在 ${i / 20} 处差 ${off}`)
    }
  }
})
