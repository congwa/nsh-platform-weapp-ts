// 触摸的编号从 0 开始，时间是现在的时间；上面的文字折行，后面的往下挪；抬手的位置不同时先报一次移动。

import { loosely } from '../steps.ts'

const check = loosely((text) => text
  .replace('#1 at 16', '#\\d+ at \\d+')
  .replace('at 34,294 of', 'at 34,[\\d.]+ of')
  .replace(' \\| capend', '( \\| capmove \\| move 30,8 page 40,82 \\| askmovecap 25,2 \\| rmove 30)? \\| capend'))

export default {
  'expect A: capstart | start 5,6 page 15,80 1/1 #1 at 16 number | askcap 1 | ask 15,80 | grant | rstart 5': check,
  'expect A: capstart | start 5,6 page 15,80 1/1 #1 at 16 number | askcap 1 | ask 15,80 | grant | rstart 5 | capmove | move 25,6 page 35,80 | askmovecap 20,0 | rmove 25': check,
  'expect A: capstart | start 5,6 page 15,80 1/1 #1 at 16 number | askcap 1 | ask 15,80 | grant | rstart 5 | capmove | move 25,6 page 35,80 | askmovecap 20,0 | rmove 25 | capend | end 0/1 | rend 30 | release': check,
  'expect C: yielder grant | want 30,5 at 34,294 of 1 | request | yielder terminate | parent grant': check,
  'expect C: yielder grant | want 30,5 at 34,294 of 1 | request | yielder terminate | parent grant | capcancel | cancel | parent terminate': check,
}
