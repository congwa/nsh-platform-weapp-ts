// 分隔条：读屏说成分隔条，官方说成可以调的；手柄少一层外框。

import { instead } from '../steps.ts'

export default instead({
  'prop label:Resize role adjustable': 'prop label:Resize role splitter',
  'style parent:parent:parent:text:"Grip 0 horizontal idle" backgroundColor #ff0000ff': 'style parent:text:"Grip 0 horizontal idle" backgroundColor #ff0000ff',
  'style parent:parent:parent:text:"Grip 0 horizontal idle" opacity 0.5': 'style parent:text:"Grip 0 horizontal idle" opacity 0.5',
})
