// 图片一显示出来，运行时就自己报 `onLoadStart`，脚本不用再发。

import { instead } from '../steps.ts'

export default instead({ 'expect Image:': 'expect Image: start', 'event id:image onLoadStart': 'expect Image: start' })
