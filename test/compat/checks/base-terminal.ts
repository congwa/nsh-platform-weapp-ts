// 一行里颜色不同的几段各是一个节点，官方整行是一段。

import { joined } from '../steps.ts'

export default { 'expect red lide': joined('parent:text:red', 'red lide') }
