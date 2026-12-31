// 开关的部件跟着手指按下变样子：按下时长宽变了，标签往右让 4。

import { instead } from '../steps.ts'

export default instead({
  'state id:wifi pressed': 'event id:wifi onPressDown',
  'state id:wifi none': 'event id:wifi onPressUp',
})
