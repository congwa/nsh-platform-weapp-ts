// 选项直接排在列表里，位置从列表的顶上算；官方每一项另有外层。

import { instead } from '../steps.ts'

export default instead({
  'frame label:Apple 0 0 390 30': 'frame label:Apple 0 17 390 30',
  'frame label:Banana 0 0 390 24': 'frame label:Banana 0 47 390 24',
  'frame label:Cherry 0 0 390 40': 'frame label:Cherry 0 71 390 40',
  'frame label:Apple 0 0 390 30 #2': 'frame label:Apple 0 17 390 30',
})
