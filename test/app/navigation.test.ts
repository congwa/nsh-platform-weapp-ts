// 页面栈、懒加载、浮层、列表、生命周期。
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Opened } from '../harness/run.ts'
import { sleep } from '../harness/run.ts'
import { openKit, skip } from './kit.ts'

let p: Opened
before(async () => (p = await openKit({ query: `?url=${encodeURIComponent('/item?q=100%&a=中')}` })), { timeout: 60000 })
after(() => p && p.close())
const text = () => p.evaluate('pages.at(-1).element.innerText')

test('从转发的地址打开；再转发带着同一个地址', skip, async () => {
  await p.waitText('环境 web light active wifi 375')
  assert.equal(await p.evaluate(`pages.at(-1).page.onShareAppMessage({ from: 'menu' }).path`), `/pages/index/index?url=${encodeURIComponent('/item?q=100%&a=中')}`)
})

test('打开的地址作为 open 事件送到，只送一次', skip, async () => {
  await p.waitText('打开的地址 [/item?q=100%&a=中]')
})

test('抽屉：打开，点遮罩关闭', skip, async () => {
  await p.tap('抽屉')
  await p.waitText('抽屉里的字')
  await sleep(500)
  await p.tap([187, 80])
  await p.until(`!pages.at(-1).element.innerText.includes('抽屉里的字')`)
})

test('抽屉：拉一点会弹回去，往下拉过头才关闭', skip, async () => {
  await p.tap('抽屉')
  await p.waitText('抽屉里的字')
  await sleep(500)
  const top = () => p.evaluate(`(() => { const all = [...pages.at(-1).element.querySelectorAll('*')].filter((e) => e.innerText?.trim() === '抽屉里的字'); return all.at(-1).getBoundingClientRect().top })()`)
  const y = await top()
  await p.drag([187, y + 5], [187, y + 20], { ms: 400 })
  await sleep(500)
  assert.ok(Math.abs((await top()) - y) < 1)
  await p.drag([187, y + 5], [187, 660])
  await p.until(`!pages.at(-1).element.innerText.includes('抽屉里的字')`)
  assert.equal(await p.evaluate('pages.length'), 1)
})

test('对话框：点遮罩关闭', skip, async () => {
  await p.tap('对话框')
  await p.waitText('对话框里的字')
  await sleep(400)
  await p.tap([20, 640])
  await p.until(`!pages.at(-1).element.innerText.includes('对话框里的字')`)
  assert.equal(await p.evaluate('pages.length'), 1)
})

test('长列表：只建看得见的行；滚动、下拉刷新', skip, async () => {
  await p.tap('长列表')
  await p.until('pages.length === 2')
  await p.waitText('第 0 行')
  assert.ok((await p.evaluate(`pages.at(-1).element.innerText.match(/第 \\d+ 行/g).length`)) < 60)
  await p.evaluate(`void pages.at(-1).element.querySelector('scroll-view').scrollTo(0, 20000)`)
  await p.waitText('第 460 行')
  await p.until(`/位置 20000/.test(pages.at(-1).element.innerText)`)
  await p.evaluate(`void pages.at(-1).element.querySelector('scroll-view').scrollTo(0, 0)`)
  await p.waitText('第 0 行')
  const scroll = `(() => { const el = pages.at(-1).element.querySelector('scroll-view'); el.__wxElement.triggerEvent('refresherrefresh', {}, {}) })()`
  await p.evaluate(scroll)
  await p.until(`/刷新 1 次/.test(pages.at(-1).element.innerText)`)
  await p.until(`pages.at(-1).element.querySelector('scroll-view').__wxElement?.refresherTriggered !== true`)
})

test('画在栈上面的角标跟到新页面，返回后还在', skip, async () => {
  assert.match(await text(), /最上面的角标/)
  await p.evaluate('back()')
  await p.until('pages.length === 1')
  assert.match(await text(), /最上面的角标/)
})

test('页面打不开时稍后再试，之后返回照常', skip, async () => {
  await p.evaluate(`{ const open = wx.navigateTo; let left = 1; wx.navigateTo = (o) => { if (left-- > 0) { const e = { errMsg: 'navigateTo:fail' }; setTimeout(() => (o.fail(e), o.complete?.(e))) } else open(o) } }`)
  await p.tap('表单')
  await sleep(300)
  assert.equal(await p.evaluate('pages.length'), 1)
  await p.until('pages.length === 2')
  await p.evaluate('back()')
  await p.until('pages.length === 1')
})

test('懒加载的代码块', skip, async () => {
  await p.tap('懒加载')
  await p.waitText('懒加载的屏 1')
  await p.until('pages.length === 2')
  await p.tap('乙')
  await p.waitText('选中 b')
})

test('超过页面栈上限的屏画在最上面的页面，返回时逐屏退', skip, async () => {
  for (let depth = 2; depth <= 11; depth++) {
    await p.tap('再进一层', { last: true })
    await p.waitText(`懒加载的屏 ${depth}`)
    await sleep(360)
  }
  assert.equal(await p.evaluate('pages.length'), 9)
  const top = () => p.evaluate(`document.elementsFromPoint(187, 300).map((e) => e.textContent.match(/懒加载的屏 \\d+/)).find(Boolean)?.[0]`)
  assert.equal(await top(), '懒加载的屏 11')
  await p.evaluate('back()')
  await p.until('pages.length === 9')
  await sleep(400)
  assert.equal(await top(), '懒加载的屏 10')
  await p.tap('回首页', { last: true })
  await p.until('pages.length === 1')
  assert.match(await text(), /结果/)
})

/** 换掉一个导航接口：先回报完成，页面过一会儿才真的开或关。 */
const slowly = (name: string, run: string) => p.evaluate(`{ const old = wx.${name}; wx.${name} = (o) => { calls.push(['${name}', o.delta || o.url]); setTimeout(() => (o.success?.({}), o.complete?.({}))); setTimeout(() => { ${run} }, 300) }; window.restore = () => (wx.${name} = old) }`)
const count = async (name: string) => (await p.calls()).filter((c) => c[0] === name).length

test('微信先回报完成、后关页面：不会多退一页', skip, async () => {
  await p.tap('懒加载')
  await p.until('pages.length === 2')
  for (const depth of [2, 3]) {
    await p.tap('再进一层', { last: true })
    await p.until(`pages.length === ${depth + 1}`)
    await sleep(400)
  }
  const before = await count('navigateBack')
  await slowly('navigateBack', 'for (let i = 0; i < o.delta; i++) back()')
  await p.tap('退一层', { last: true })
  await p.until('pages.length === 3')
  await sleep(700)
  assert.deepEqual([await p.evaluate('pages.length'), (await count('navigateBack')) - before], [3, 1])
  await p.waitText('懒加载的屏 2')
  await p.evaluate('restore()')
  await p.tap('回首页', { last: true })
  await p.until('pages.length === 1')
})

test('微信先回报完成、后开页面：不会开两个', skip, async () => {
  const before = await count('navigateTo')
  await slowly('navigateTo', 'old(o)')
  await p.tap('表单')
  await p.until('pages.length === 2')
  await sleep(700)
  // `old` 自己也记了一次。
  assert.deepEqual([await p.evaluate('pages.length'), (await count('navigateTo')) - before], [2, 2])
  await p.evaluate('restore()')
  await p.evaluate('back()')
  await p.until('pages.length === 1')
})

test('从分享卡片再次进入：地址送到，模块里的播放器还能用', skip, async () => {
  await p.tap('播放')
  await p.until(`calls.some((c) => c[0] === 'audio.play')`)
  await p.evaluate(`void wx.reLaunch({ url: '/pages/index/index?url=' + encodeURIComponent('/again') })`)
  await p.waitText('打开的地址 [/item?q=100%&a=中][/again]')
  await p.tap('播放')
  await p.until(`/^结果\\s*playing/.test(pages.at(-1).element.innerText.trim())`)
  assert.equal(await p.evaluate(`calls.filter((c) => c[0] === 'audio.play').length`), 2)
})

test('主题、窗口、前后台', skip, async () => {
  await p.evaluate(`fire('ThemeChange', { theme: 'dark' })`)
  await p.waitText('环境 web dark active wifi 375')
  await p.evaluate(`fire('NetworkStatusChange', { isConnected: true, networkType: '4g' })`)
  await p.until(`/环境 web dark active (cellular|4g)/.test(pages.at(-1).element.innerText)`)
  await p.evaluate(`fire('AppHide')`)
  await p.until(`/ background /.test(pages.at(-1).element.innerText)`).catch(async (e) => assert.fail(e))
  await p.evaluate(`fire('AppShow', {})`)
  await p.until(`/ active /.test(pages.at(-1).element.innerText)`)
  assert.deepEqual(await p.errors(), [])
})
