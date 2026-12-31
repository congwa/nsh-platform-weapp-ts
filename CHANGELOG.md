# 更新记录 / Changelog

版本号的前两位和对照的官方 nsh 相同，第三位由本项目自己递增。
The first two numbers match the official nsh version; the third is this project's own.

## 0.12.0-beta.1

对照官方 [nsh 0.12.0](https://github.com/longbridge/nsh/releases/tag/v0.12.0)（`7b4d3a743`）。0.11.0 以来每个相关提交的结论在 [`docs/upstream.md`](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/docs/upstream.md)。没有在微信开发者工具和真机上运行过。

### 不兼容的改动

除了最后一条，都和官方 0.12.0 相同。

**组件**

- `selectionMenu` 改名为 `contextMenu`。两个名字都收，旧名字给一次警告；小程序里仍不显示。
- 富文本的图片默认自成一段。要排在文字里，写 `StarterKit.configure({ image: { inline: true } })`。
- 单个 `~` 不再是删除线，要写 `~~文字~~`。
- `TextView`：一段里的几张图片并排，放不下才换行；文字里的图片没写大小时用自己的大小。
- 富文本：`setTextSelection` 越界时收进文字范围；倒过来的范围命令返回 `false`；`getHTML()` 写出图片的宽高。
- `Editor`：应用换 `value` 后，选区跟着原来的文字。
- `DataTable`：`selection` 等行和列加载好再生效；一个格子复制原文，不加引号。
- `DiffView`：补丁的路径去掉第一层目录（`i/`、`w/` 也是）；提交信息里完整的差异也算文件。
- 分隔条的读屏角色从 `adjustable` 改为 `splitter`；拖动被系统打断时回到原来的大小。
- 组件和应用都监听应用给的元素时，组件的处理函数先运行。

**手势、动画、布局**

- 移动时外面的节点拿走手势后，里面的按钮不再触发 `onPress`、`onLongPress`。
- 拿着手势的节点被去掉后，收到一次 `onResponderTerminate`。
- 动画被打断时保留当时的速度；默认弹簧的时长是 701 毫秒。
- `interpolate` 按预乘透明度混合颜色。
- 没有 `setLocale` 时，书写方向按文字实际显示的语言决定。

**标准对象**

- `getRandomValues` 一次最多 64 KB，不收浮点数组；`randomFill(target, n, cb)` 的 `n` 是长度；`randomInt` 的空范围抛 `RangeError`。
- `keymap.bind` 的 `scope: "window"` 写在 `<Window>` 外面时抛 `TypeError`。
- WebSocket、TCP 没读走的数据超过 64 MB 时断开。
- 对象和 symbol 作子节点时不显示并警告一次，不再抛错（本项目原来抛错）。

### 新增

- `Editor`：`onChange` 的 `edits` 列出每一处修改；代码片段的选项可以点选；支持 LaTeX、BibTeX；`lineNumbers` 接受函数。
- `Select`、`Combobox`、`Menu` 的 `header`。
- 富文本：装饰可以画应用的组件（`kind: "view"`）；`display: none` 的装饰藏起文字；折叠块和 Markdown 的 `<details>` 互相转换。
- `DataTable`：拖动列到边缘时自动滚动。
- 终端：重复字符、制表位和组合字符。

### 键盘（Windows、macOS 的微信）

- Tab 和 Shift+Tab 移动焦点，弹窗打开时焦点留在里面，关闭后归还；`focus-visible` 只在用键盘时生效。
- `onKeyDown`、`onKeyUp`、`keymap` 和 `ShortcutInput` 可以用；菜单、选项列表、标签页、滑块、日历、表格等组件支持方向键，方向跟随书写方向。
- 光标在输入框里时微信不报告按键，代码编辑器、富文本、终端里的快捷键仍然没有。
- 没有在电脑上的微信里试过。

### 修复

- 部件上的 `pointerEvents` 不生效，提示、滚动条、图表会挡住下面的点按。
- 图片可以用 `@2x`、`@3x` 的文件。
- `group` 的 `data-*` 改变后，`group-data-*` 的样式跟着变。
- `OtpInput` 的 `masked` 不生效；编辑器全部替换遇到中文时选区错位。
- 只写 `outlineStyle` 时没有线，一开始的 `zoomScale` 没有画出来。
- `accessible` 的视图把里面的文字合成一个读；输入框、滚动区、弹层补上读屏属性。
- 焦点在里面移动时不再报告 `onFocusIn`、`onFocusOut`。
- 滚动动画途中卡一下时，不再当作已经停下；轮播不会因此换到途中的那一张。

### 改进

- 分包：共用代码多的页面放进同一个分包，主包更小。官方 0.12.0 的 gallery 主包是 1.55 MB，不这样放会超过微信的 2 MB。
- 输入框的模板各层共用一份，每个应用的主包少 20 KB 左右。

---

Checked against official [nsh 0.12.0](https://github.com/longbridge/nsh/releases/tag/v0.12.0) (`7b4d3a743`). Not yet run in WeChat DevTools or on a real device.

**Breaking changes**, the same as in official 0.12.0 unless noted:

- `selectionMenu` is now `contextMenu`. Both names are accepted.
- Images in rich text are blocks by default. Use `StarterKit.configure({ image: { inline: true } })` to keep them in the text.
- Text between single tildes is no longer struck through. Use `~~text~~`.
- `TextView` puts several images of one paragraph side by side.
- `Editor` keeps the selection on its text when the app changes `value`. `DataTable` applies `selection` once its rows and columns are loaded, and copies a single cell as it is.
- `DiffView` drops the first directory from the paths of a patch.
- Resize handles have the role `splitter` instead of `adjustable`.
- A button inside a view that claims the gesture on a move no longer fires `onPress`.
- Interrupted animations keep their speed. Colors are interpolated with premultiplied alpha.
- Without `setLocale`, the layout direction follows the language the app is shown in.
- `getRandomValues` takes at most 64 KB. In `randomFill(target, n, cb)`, `n` is the size.
- Objects and symbols as children are skipped with a warning instead of throwing (this project only).

**Added:** `edits` in the `Editor`'s `onChange`, snippet choices, LaTeX and BibTeX, `header` slots for `Select`, `Combobox` and `Menu`, view decorations and collapsible sections in rich text, and scrolling while a `DataTable` column is dragged to the edge.

**Keyboard** in WeChat for Windows and macOS: focus with Tab, arrow keys in components, `onKeyDown`, `keymap` and `ShortcutInput`. Keys are not reported while an input or editor has the focus. Not yet tried in WeChat itself.

**Improved:** pages that share much code go into the same subpackage. The main package of the official 0.12.0 gallery is 1.55 MB; it would exceed the 2 MB limit otherwise.

## 0.11.1

npm 上的第一个版本，对照官方 nsh 0.11.0。增加英文说明，运行时代码和 0.11.0 相同。
First version on npm, checked against official nsh 0.11.0. Adds English documentation; same runtime code as 0.11.0.

## 0.11.0

第一个版本，对照官方 nsh 0.11.0，只在 GitHub 上。
First version, checked against official nsh 0.11.0. GitHub only.
