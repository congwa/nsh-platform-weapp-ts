// 官方的 `type` 总是接在后面，这里要的是选中标题后粘贴整个词：真的这样输入。

import type { Check } from '../steps.ts'

const pasted: Check = async (t) => {
  await t.settle()
  const wrong = await t.ask(`focus('id:currency')`)
  if (wrong) return wrong
  await t.page.evaluate('document.activeElement.setSelectionRange(0, 2)')
  await t.page.send('Input.insertText', { text: 'USD' })
  return null
}
export default { 'type id:currency D': pasted }
