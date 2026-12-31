// 单元格少一层外框。

import { instead } from '../steps.ts'

export default instead({
  'style parent:parent:text:"Cell 1:name fig" backgroundColor #00ff00ff': 'style parent:text:"Cell 1:name fig" backgroundColor #00ff00ff',
})
