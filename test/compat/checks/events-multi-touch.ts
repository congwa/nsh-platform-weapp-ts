// 触摸的编号从 0 开始。

import { instead } from '../steps.ts'

export default instead({ 'expect ask n=1 x0=100; grant; start 1/1; end 1/; release': 'expect ask n=1 x0=100; grant; start 0/0; end 0/; release' })
