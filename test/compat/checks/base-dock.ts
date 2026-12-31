// 停靠区：面板和抽屉少几层外框。

import { instead } from '../steps.ts'

export default instead({
  'prop parent:parent:parent:parent:id:panel-a role tabpanel': 'prop parent:parent:parent:id:panel-a role tabpanel',
  'style parent:parent:parent:parent:parent:parent:parent:parent:id:panel-files backgroundColor #ffffffff': 'style parent:parent:parent:parent:parent:parent:id:panel-files backgroundColor #ffffffff',
  'style below:parent:parent:parent:parent:parent:parent:parent:parent:id:panel-files backgroundColor #00000066': 'style below:parent:parent:parent:parent:parent:parent:id:panel-files backgroundColor #00000066',
  'tap below:parent:parent:parent:parent:parent:parent:parent:parent:id:panel-files': 'tap below:parent:parent:parent:parent:parent:parent:id:panel-files',
})
