// 行用位移放到自己的位置，不在各自列里排：量两行的格子差多少。

import type { Check } from '../steps.ts'

const below: Check = (t) => t.until(
  `(([a, b]) => b.y - a.y === 40 && b.x === a.x && b.width === 120 && b.height === 40)(['apple', 'fig'].map((name) => compat.rectOf(compat.view('parent:text:' + name))))`,
  '第二行的格子不在第一行下面 40',
)
export default { 'frame parent:parent:text:fig 0 40 120 40': below }
