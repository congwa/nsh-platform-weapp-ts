// 选项直接排在列表里，位置从列表的顶上算；官方每一项另有外层。

import { instead } from '../steps.ts'

export default instead({
  'frame parent:text:Second 0 0 390 22': 'frame parent:text:Second 0 46 390 22',
  // 分隔线上下各空 2，官方把空白算在它的外层里。
  'frame below:parent:parent:text:Second 0 39 390 7': 'frame below:parent:text:Second 0 41 390 3',
})
