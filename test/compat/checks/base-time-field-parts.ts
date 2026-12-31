// 小程序的输入框只收数字、看不见，时间由几段文字显示；一段少两层外框。

import { instead, joined } from '../steps.ts'

export default {
  'prop label:Clock value 09:05:07 PM': joined('parent:label:Clock', 'Shour=09:Sminute=05:Ssecond=07'),
  ...instead({
    'style parent:parent:parent:text:Shour=09 opacity 0.7': 'style parent:text:Shour=09 opacity 0.7',
    'style parent:parent:parent:text:Shour=09 backgroundColor #a00000ff': 'style parent:text:Shour=09 backgroundColor #a00000ff',
  }),
}
