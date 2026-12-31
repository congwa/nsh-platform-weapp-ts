// 收起的动画从按下那一刻算起：按下 700 毫秒后看内容还在不在，不等前面几步量完。

import { lingers } from '../steps.ts'

export default lingers('tap id:trigger #2', 'id:details', 'frame id:details 0 0 390 30 #2')
