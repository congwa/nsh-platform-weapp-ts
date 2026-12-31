// 前面两次由鼠标悬停触发的查询没有发生，次数少 2。

import { instead } from '../steps.ts'

export default instead({ 'expect Defined: 3 key 7 5-11': 'expect Defined: 1 key 7 5-11' })
