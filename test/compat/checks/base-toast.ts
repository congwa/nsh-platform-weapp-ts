// 手指移动不到 15 像素时 Chrome 不报，这一步多滑 2 像素。
// 刚出现的样式只有 50 毫秒，正在离开只有 100 毫秒，慢的机器来不及看：
// 到了那时先停住应用的计时器和去掉刚出现的样式的那一个，看完再走。

import { type Check, instead } from '../steps.ts'

const HELD = ['Log: pushed a replaced none', 'Log: ending b', 'Log: pushed a replaced TitleA', 'Log: dismissed c']
const hold: Check = async (t, line) => {
  await t.page.evaluate(`(() => {
    const [every, after] = [window.setInterval, window.setTimeout]
    const still = () => held.some((log) => compat.view('text:' + log))
    window.held = ${JSON.stringify(HELD)}
    window.setInterval = (run, ms, ...rest) => every(() => still() || run(...rest), ms)
    window.setTimeout = (run, ms, ...rest) => {
      const go = () => (still() ? after(go, 10) : run(...rest))
      return after(ms === 50 ? go : run, ms, ...rest)
    }
  })()`)
  return t.as(line)
}
const release = (log: string): Check => async (t, line) => {
  const found = await t.as(line)
  await t.page.evaluate(`void (held = held.filter((log) => log !== ${JSON.stringify(log)}))`)
  return found
}

export default {
  'tap id:case-base-toast': hold,
  'style parent:text:TitleA opacity 0.5': release(HELD[0]),
  'style parent:text:TitleB opacity 0.25': release(HELD[1]),
  'expect Log: pushed a replaced TitleA': release(HELD[2]),
  'expect Log: dismissed c': release(HELD[3]),
  ...instead({ 'touch move 136 5': 'touch move 134 5' }),
}
