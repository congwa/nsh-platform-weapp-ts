// 自测应用的公用步骤。
import path from 'node:path'
import { chrome, open, type Opened } from '../harness/run.ts'

export const skip = { skip: chrome ? false : '没有 Chrome' }
export const openKit = (options: any) => open(path.join(import.meta.dirname, '../apps/kit'), options)
const tight = (s: string) => s.replace(/\s/g, '')
/** 页面上的文字，去掉空白：不受折行影响。 */
export const TEXT = `pages.at(-1).element.innerText.replace(/\\s/g, '')`
/** 等结果行变成这段文字；正则则匹配结果行的开头。 */
export const result = (p: Opened, text: string | RegExp) =>
  p.until(text instanceof RegExp ? `new RegExp('结果' + ${JSON.stringify(text.source)}).test(${TEXT})` : `${TEXT}.startsWith(${JSON.stringify(tight(`结果${text}环境`))})`, `结果 ${text}`)
/** 点一个按钮，等结果。 */
export const act = async (p: Opened, label: string, text: string | RegExp) => {
  await p.tap(label)
  await result(p, text)
}
/** 指定文字的元素中心。 */
export const center = (selector: string) => `(() => { const b = ${selector}.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })()`
