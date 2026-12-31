// 菜单里打勾的一项：标记少一层外框。

import { instead } from '../steps.ts'

export default instead({
  'style parent:parent:id:sidebar-mark backgroundColor #222222ff': 'style parent:id:sidebar-mark backgroundColor #222222ff',
  'style parent:parent:id:sidebar-mark opacity 0.5': 'style parent:id:sidebar-mark opacity 0.5',
  'style parent:parent:id:sidebar-mark backgroundColor #111111ff': 'style parent:id:sidebar-mark backgroundColor #111111ff',
  'style parent:parent:id:sidebar-mark backgroundColor #222222ff #2': 'style parent:id:sidebar-mark backgroundColor #222222ff',
  'style parent:parent:id:minimap-mark backgroundColor #333333ff': 'style parent:id:minimap-mark backgroundColor #333333ff',
})
