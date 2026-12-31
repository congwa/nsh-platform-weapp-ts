// 第三个滚动区 3 秒内只报一次，第二次滚动要等满 3 秒才显示。

import type { Check } from '../steps.ts'

const later: Check = (t) => t.until("compat.texts().includes('Scrolled: 200')", '4 秒后还没有显示', 4000)

export default { 'expect Scrolled: 200': later }
