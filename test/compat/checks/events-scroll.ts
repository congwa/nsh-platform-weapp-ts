// `scroll` 真的滚动了内容，停下来时运行时自己也报一次（早晚不定）；滚到的位置落在整像素上。

import { loosely } from '../steps.ts'

const own = '( \\| rest 0,(120|300\\.5|301))?'
const check = loosely((text) => (text.startsWith('Steps') ? text.replace(/ \\\| (end|glide|stop) /g, `${own} \\| $1 `) + own : text).replaceAll('0,300\\.5', '0,(300\\.5|301)'))

export default {
  'expect Steps: begin 0,0 | end 0,120': check,
  'expect Steps: begin 0,0 | end 0,120 | glide 0,120': check,
  'expect Scroll: 0,300.5 content 300x1000 size 300x200 zoom 1': check,
  'expect Steps: begin 0,0 | end 0,120 | glide 0,120 | stop 0,300.5': check,
  'expect Steps: begin 0,0 | end 0,120 | glide 0,120 | stop 0,300.5 | rest 0,300.5': check,
}
