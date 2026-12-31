// 手指移动不到 15 像素时 Chrome 不报，这一步多滑 2 像素。

import { instead } from '../steps.ts'

export default instead({ 'touch move 136 5': 'touch move 134 5' })
