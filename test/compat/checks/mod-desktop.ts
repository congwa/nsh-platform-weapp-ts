// 小程序用系统的操作菜单代替弹出菜单，要用户点了才关：这里替用户点取消。

import type { Check } from '../steps.ts'

const dismissed: Check = async (t, line) => {
  await t.page.evaluate('answerSheet(-1)')
  return t.as(line)
}
export default { 'expect Popup: closed': dismissed }
