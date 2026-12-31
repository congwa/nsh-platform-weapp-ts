// 图表：官方的脚本用鼠标指着看，手机上是按住横着滑（官方在手机上也这样）。

import { instead, scrub, type Check } from '../steps.ts'

/** 悬停的圆点、十字线：官方排在提示的前面，小程序在各自的标记里。看得见、大小对得上就算。 */
const sized = (width: number, height: number): Check => (t) => t.until(
  `[...compat.elementOf(compat.view('id:plot')).parentElement.querySelectorAll('view')].some((el) => el.offsetWidth === ${width} && el.offsetHeight === ${height} && el.checkVisibility({ opacityProperty: true }))`,
  `没有 ${width}×${height} 的`,
)

export default {
  ...scrub([
    'event id:plot onMouseMove position.x=45 position.y=10',
    'event id:plot onMouseMove position.x=45 position.y=80',
    'event id:plot onMouseMove position.x=45 position.y=10 #2',
    'event id:plot onMouseMove position.x=90 position.y=10',
    'event id:plot onMouseLeave',
    'event id:plot onMouseMove position.x=60 position.y=10',
    'event id:plot onMouseLeave #2',
    'event id:plot onMouseLeave #3',
    'event id:spark onMouseMove position.x=90 position.y=10',
    'event id:pie onMouseLeave',
    'event id:pie onMouseMove position.x=55 position.y=80',
    'event id:pie onMouseMove position.x=75 position.y=55',
    'event id:pie onMouseMove position.x=35 position.y=75',
    'event id:pie onMouseMove position.x=25 position.y=45',
    'event id:pie onMouseMove position.x=55 position.y=80 #2',
    'event id:pie onMouseMove position.x=55 position.y=55',
    'event id:pie onMouseMove position.x=55 position.y=80 #3',
    'event id:pie onMouseMove position.x=55 position.y=95',
    'event id:pie onMouseMove position.x=57 position.y=53',
    'event id:pie onMouseMove position.x=57 position.y=53 #2',
    'event id:bars onMouseMove position.x=160 position.y=10',
    'event id:bars onMouseLeave',
    'event id:candles onMouseMove position.x=50 position.y=50',
    'event id:candles onMouseLeave',
    'event id:bubbles onMouseMove position.x=140 position.y=70',
    'event id:bubbles onMouseMove position.x=75 position.y=80',
    'event id:bubbles onMouseMove position.x=100 position.y=5',
    'event id:heat onMouseMove position.x=150 position.y=25',
    'event id:heat onMouseMove position.x=50 position.y=75',
    'event id:heat onMouseLeave',
    'event id:hanging onMouseMove position.x=40 position.y=10',
    'event id:hanging onMouseLeave',
    'event id:radar onMouseMove position.x=53 position.y=70',
    'event id:radar onMouseMove position.x=25 position.y=25',
    'event id:radar onMouseMove position.x=77 position.y=27',
    'event id:radar onMouseMove position.x=50 position.y=5',
    'event id:radar onMouseLeave',
    'event id:flows onMouseMove position.x=4 position.y=50',
    'event id:flows onMouseMove position.x=30 position.y=50',
    'event id:flows onMouseLeave',
    'event id:flows onMouseLeave #2',
    'event id:tree onMouseMove position.x=50 position.y=50',
    'event id:tree onMouseMove position.x=50 position.y=10',
    'event id:tree onMouseLeave',
  ]),
  'frame below:parent:parent:parent:id:tip 0 0 10 10': sized(10, 10),
  'frame below:below:parent:parent:parent:id:tip 0 0 12 12': sized(12, 12),
  'frame below:below:below:parent:parent:parent:id:tip 0 0 8 8': sized(8, 8),
  'frame below:below:below:below:parent:parent:parent:id:tip 0 0 4 6': sized(4, 6),
  'frame below:parent:parent:parent:id:bar-tip 0 0 60 80': sized(60, 80),
  // 动画的参数直接算进了画的命令。
  'drawing id:slices arc animated animated 2 -1.571 0.063': (t) => t.drawn('id:slices', /^arc \S+ \S+ 2 -1.571 0.063$/),
  'animated id:wicks slot.0 1': (t) => t.drawn('id:wicks', /^globalAlpha 1$/),
  'animated id:wicks slot.1 0.25': (t) => t.drawn('id:wicks', /^globalAlpha 0.25$/),
  'animated id:dots slot.0 1': (t) => t.drawn('id:dots', /^globalAlpha 1$/),
  'animated id:dots slot.1 0.25': (t) => t.drawn('id:dots', /^globalAlpha 0.25$/),
  'animated below:below:below:below:below:parent:parent:text:visits opacity 0.4': (t) => t.drawn('id:sankey', /^globalAlpha 0.32$/),
  // 从左往右画出来：没画完时裁到画到的地方，画完就不裁了。
  'animated id:scoped-line slot.0 0': (t) => t.drawn('id:scoped-line', /^rect -12 -12 12 44$/),
  'animated id:scoped-line slot.0 0 #2': (t) => t.drawn('id:scoped-line', /^rect -12 -12 12 44$/),
  ...instead({
    'animated id:scoped-line slot.0 100': 'nodrawing id:scoped-line clip',
    'animated id:scoped-line slot.0 100 #2': 'nodrawing id:scoped-line clip',
    // 提示少一层外框。
    'frame parent:parent:id:tip 0 6 40 16': 'frame parent:id:tip 0 6 40 16',
    'frame parent:parent:id:tip 6 -22 40 16': 'frame parent:id:tip 6 -22 40 16',
    'frame parent:parent:id:tip 6 6 40 16': 'frame parent:id:tip 6 6 40 16',
    // 横线落在屏幕像素的中间：官方是 1 倍屏，这里是 2 倍。
    'drawing id:dual-grid moveTo 0 52.5': 'drawing id:dual-grid moveTo 0 52.75',
    'drawing id:aligned-grid moveTo 0 27.5': 'drawing id:aligned-grid moveTo 0 27.75',
    // 得到焦点时做什么由运行时管，组件不用自己听。
    'listens id:plot onFocus': 'prop id:plot focusable true',
    'listens id:plot onBlur': 'prop id:plot focusable true',
    // 标记的不透明度画在画布里。
    'style below:below:below:below:below:parent:parent:text:visits opacity 0.8': 'drawing id:sankey globalAlpha 0.8',
    'style below:below:below:below:below:below:below:below:parent:parent:text:visits opacity 0.9': 'drawing id:sankey globalAlpha 0.9',
    'style below:parent:parent:text:Grow opacity 0.9': 'drawing id:treemap globalAlpha 0.9',
    'style below:below:below:parent:parent:text:Grow opacity 0.5': 'drawing id:treemap globalAlpha 0.5',
  }),
}
