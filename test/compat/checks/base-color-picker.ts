// 透明度底下的棋盘格由 CSS 渐变画，官方用画布画 10 见方的灰格子。

import type { Check } from '../steps.ts'

const checkered: Check = (t) => t.until(
  `(({ backgroundImage, backgroundSize }) => /^conic-gradient\\(.*rgb\\(204, 204, 204\\)/.test(backgroundImage) && backgroundSize === '20px 20px')(compat.styleOf(compat.elementOf(compat.view('below:below:id:check'))))`,
  '没有棋盘格',
)
export default {
  'drawing below:below:id:check fillStyle #ccccccff': checkered,
  'drawing below:below:id:check fillRect 0 0 10 10': checkered,
  'drawing below:below:id:check fillRect 10 10 10 10': checkered,
}
