// 这里的 `tap` 是真的触摸，按下、抬起也各报一次；官方只发 `onPress`。前面点过一次。

import { instead } from '../steps.ts'

export default instead({
  'expect Downs: 1, ups: 0': 'expect Downs: 2, ups: 1',
  'expect Downs: 1, ups: 1': 'expect Downs: 2, ups: 2',
})
