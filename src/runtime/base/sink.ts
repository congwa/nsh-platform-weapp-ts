// 自己画文字的组件（终端、编辑器）怎么收到打的字：一个看不见的输入框，
// 它的内容和上次比，就知道多了哪些字、删了几个。
//
// 开头垫着几个看不见的字，光标前没有别的可删时按退格也有动静。垫的字后面，
// 总是文档里光标前的那几个字；对不上了（光标移走、应用改了文字）就清空重来。

import { clusters } from './editor/model.ts'
import { signal } from './parts.ts'

const PAD = '\u200b'
/** 清空一次换一种开头：从第一个字看得出收到的是清空之前还是之后的内容。 */
const FRESH = [PAD.repeat(8), '\u2060' + PAD.repeat(7)]
const plain = (text: string) => text.replace(/[\u200b\u2060]/g, '')
const pads = (text: string) => text.length - plain(text).length
const sameUntil = (a: string, b: string) => {
  let at = 0
  while (at < a.length && a[at] === b[at]) at++
  // 不从代理对中间分开。
  return at && a.charCodeAt(at - 1) >> 10 === 0x36 ? at - 1 : at
}
/** 可能是输入法还没有选字的拼音。 */
const SPELLING = /^[a-z'\s]{1,2}$/i

export interface Keys {
  /** 从光标往前删几个字；`length` 是它们的 UTF-16 长度。 */
  gone: number
  length: number
  added: string
  /** 长按退格，一次删一个词。 */
  word: boolean
}
/** 文档里光标前面就是这几个字。 */
export type Holds = (text: string) => boolean

export function sink() {
  const value = signal(FRESH[0])
  let fresh = FRESH[0]
  let sent = fresh
  /** 输入框里已经进了文档的字。文档没有收下时，比 `sent` 里的少。 */
  let held = ''
  let kept = ''
  let typed = ''
  let filling = false
  /** 清空。打过的字不再和光标前的对应。 */
  const fill = () => {
    if (filling || sent === fresh) return
    fresh = FRESH[fresh === FRESH[0] ? 1 : 0]
    held = ''
    filling = true
    value.set(fresh)
  }
  return {
    value,
    fill,
    read(text: string, holds: Holds = () => true): Keys {
      if (filling && (!text || text[0] === fresh[0])) {
        sent = fresh
        filling = false
      }
      const at = sameUntil(sent, text)
      let cut = sent.slice(at)
      let added = plain(text.slice(at))
      typed = added
      const word = !added && cut.length > 1 && pads(cut) === cut.length
      if (!filling && plain(sent) !== held && (added || clusters(cut).length > 1)) {
        // 上次的字文档没有收下：和收下的那些比。
        const now = plain(text)
        const from = sameUntil(held, now)
        cut = held.slice(from)
        added = now.slice(from)
      }
      let [gone, length] = [word ? 1 : clusters(cut).length, plain(cut).length]
      if (length && !holds(plain(cut))) {
        // 清空之前的内容晚到了：要删的字已经不在光标前。
        if (added || gone > 1) gone = 0
        length = 0
      }
      sent = text
      if (!filling) {
        kept = held
        held = plain(text)
        value.set(text)
        if (pads(text) < 3) fill()
      }
      return { gone, length, added, word }
    },
    /** 改完以后核对一次。`refused`：文档没有收下这次的字。 */
    settle(holds: Holds, refused = false) {
      if (!held || holds(held)) return
      // 拼音放不下时先不清空，选出来的字也许放得下。
      if (refused && SPELLING.test(typed)) held = kept
      else fill()
    },
  }
}
