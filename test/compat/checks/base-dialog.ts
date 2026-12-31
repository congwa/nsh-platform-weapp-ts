// 弹窗：默认值和标志没有对应的属性，看关不关得上；打开、关上由运行时自己报，脚本不用再发。

import { all, instead, loosely } from '../steps.ts'

/** 没有写标志的弹窗，用这个办法关得上。 */
const closes = (reason: string) => all('tap text:Open synced', 'expect Synced dialog', `event text:"Synced dialog" onCancel reason=${reason}`, 'absent Synced dialog', 'wait 500', 'tap text:Clear log', 'expect Log: empty')
/** 标志是 false 的，关不上。 */
const stays = (reason: string) => all(`event text:"Guarded dialog" onCancel reason=${reason}`, 'expect Guarded dialog', 'tap text:Clear log', 'expect Log: empty')

export default {
  'prop id:plain closeOnEscape true': closes('cancel'),
  'prop id:plain closeOnBackdropPress true': closes('backdropPress'),
  'prop id:plain closeOnSwipe true': closes('swipe'),
  'prop id:guarded closeOnEscape false': stays('cancel'),
  'prop id:guarded closeOnBackdropPress false': stays('backdropPress'),
  'prop id:guarded closeOnSwipe false': stays('swipe'),
  ...instead({
    'prop id:plain presentation fullScreen': 'frame id:plain 0 0 390 844',
    'event text:"Synced dialog" onOpen': 'expect Log: synced opened',
    'event text:"Synced dialog" onClose': 'tap text:Close synced',
  }),
  // 前一次关上的 `synced closed` 可能在清掉记录之后才到。
  'expect Log: synced closed': loosely(() => 'Log: (synced closed, )?synced opened, synced closed'),
}
