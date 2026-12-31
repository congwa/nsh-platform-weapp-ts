// 底部面板的页脚少一层外框。

import { instead } from '../steps.ts'

export default instead({
  // 官方的 `touch` 只有触摸；真的手指抬起来还会算一次点按，打开应用自己的提示。这里取消。
  'touch end #3': 'touch cancel',
  'touch end #4': 'touch cancel',
  'animated parent:parent:text:DetentFooter transform.0 -422': 'animated parent:text:DetentFooter transform.1 -422',
  'frame parent:parent:text:DetentFooter 0 804 390 40': 'frame parent:text:DetentFooter 0 804 390 40',
  'style parent:parent:text:DetentFooter backgroundColor #234567ff': 'style parent:text:DetentFooter backgroundColor #234567ff',
})
