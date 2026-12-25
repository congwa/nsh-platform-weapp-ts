import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bezier } from '../../src/runtime/motion/easing.ts'
import { settleMs, springAt, springCss } from '../../src/runtime/style/spring.ts'

test('弹簧的过渡时长和曲线照公式来', () => {
  assert.equal(settleMs(64, 16), 1154)
  assert.equal(settleMs(0, 16), 0)
  for (const [k, c] of [[64, 16], [1218.5, 69.8], [170, 26], [400, 60]]) {
    const { ms, css } = springCss(k, c)
    const [x1, y1, x2, y2] = css.slice(13, -1).split(',').map(Number)
    for (let i = 1; i < 20; i++) {
      const off = bezier(x1, y1, x2, y2, i / 20) - 1 + springAt(1, 0, k, c, 1, (i / 20) * (ms / 1000))[0]
      assert.ok(Math.abs(off) < 0.06, `${k},${c} 在 ${i / 20} 处差 ${off}`)
    }
  }
})
