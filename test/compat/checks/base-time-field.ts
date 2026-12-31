// 小程序的输入框只收数字、看不见，时间由几段文字显示。

import { joined } from '../steps.ts'

export default { 'prop label:Appointment value 09:30': joined('parent:label:Appointment', '09:30') }
