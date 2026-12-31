// 行内公式接着前后的字排成一段，官方是单独的视图。

import { joined } from '../steps.ts'

export default { 'expect Math inline: E=mc^2': joined('span:Math inline', 'Math inline: E=mc^2') }
