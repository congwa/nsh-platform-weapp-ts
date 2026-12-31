// 数字输入框：按钮少一层外框。

import { instead } from '../steps.ts'

export default instead({
  'frame parent:parent:text:Less 0 0 30 30': 'frame parent:text:Less 0 0 30 30',
  'style parent:parent:text:Less backgroundColor #ff0000ff': 'style parent:text:Less backgroundColor #ff0000ff',
  'frame parent:parent:text:More 130 0 30 30': 'frame parent:text:More 130 0 30 30',
  'style parent:parent:text:More backgroundColor #00ff00ff': 'style parent:text:More backgroundColor #00ff00ff',
  'frame parent:parent:text:Up 0 0 30 15': 'frame parent:text:Up 0 0 30 15',
  'frame parent:parent:text:Down 0 15 30 15': 'frame parent:text:Down 0 15 30 15',
  'style parent:parent:parent:text:Up backgroundColor #0000ffff': 'style parent:parent:text:Up backgroundColor #0000ffff',
  'frame parent:parent:text:"Locked less" 0 0 20 30': 'frame parent:text:"Locked less" 0 0 20 30',
  'frame parent:parent:text:"Locked more" 120 0 20 30': 'frame parent:text:"Locked more" 120 0 20 30',
  // 后缀直接排在输入框右边。
  'frame id:weight-suffix 0 0 30 10': 'frame id:weight-suffix 270 0 30 10',
})
