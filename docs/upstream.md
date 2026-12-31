# 官方提交的核对

对照版本：[`4e741f256`](https://github.com/longbridge/nsh/commit/4e741f256716fbb9c966176b28bff2fa3acf8247)（2026-12-25 的主干）。它比 nsh 0.11.0（`02c8f4f`）多 383 个提交：

- 188 个只改别的平台、命令行工具、网站、示例、CI，不涉及小程序。规则是 [`scripts/upstream.ts`](../scripts/upstream.ts) 里的 `ELSEWHERE`。
- 195 个在下面，每个一行。

应用需要的 nsh 仍是 0.11.0 以上。

换对照版本：

```sh
node scripts/upstream.ts <提交>    # 列出改过的官方用例、缺结论的提交；有缺的以 1 退出
```

写完结论后，把 [`test/compat/source.json`](../test/compat/source.json) 的 `commit` 改成这个提交。官方源码下载到缓存目录；本机有的话用 `NSH_SOURCE` 指定。

## 跟进（55）

| PR | 提交 | 结论 | 做了什么 |
| --- | --- | --- | --- |
| [7187](https://github.com/longbridge/nsh/pull/7187) | view: Replace the selection menu with `contextMenu` | 跟进 | 改名为 `contextMenu`，两个名字都收，给一次警告；小程序收不到右键，不显示 |
| [7369](https://github.com/longbridge/nsh/pull/7369) | data_table: Fit sparse columns when their text scrolls into view | 跟进 | 稀疏的列在文字滚进来时重新量宽 |
| [7499](https://github.com/longbridge/nsh/pull/7499) | select: Add a `header` slot above the rows of `Select` and `Combobox` | 跟进 | `header` 写在行的上面，`base/listbox.ts` |
| [7504](https://github.com/longbridge/nsh/pull/7504) | js: Count UTF-16 code units for all UTF-16 encodings in Buffer.byteLength | 跟进 | 认识官方的全部编码名，`node/buffer.ts` |
| [7507](https://github.com/longbridge/nsh/pull/7507) | menu: Add a `header` slot above the items of `Menu` and `ContextMenu` | 跟进 | `Menu`、`ContextMenu` 的 `header`，`base/menu.ts` |
| [7509](https://github.com/longbridge/nsh/pull/7509) | rich_editor: Make images blocks with an inline option | 跟进 | 图片默认自成一段，`inline` 可选 |
| [7539](https://github.com/longbridge/nsh/pull/7539) | js: Keep a shown tooltip when another prop of its component changes | 跟进 | 别的属性变了，正显示的 tooltip 不重建 |
| [7550](https://github.com/longbridge/nsh/pull/7550) | web: Scroll to both ends in a right-to-left app | 跟进 | `contentOffset`、`scrollTo`、事件里的横向位置从左边数，两端都到得了 |
| [7561](https://github.com/longbridge/nsh/pull/7561) | core: Open a right-to-left scroll view at its `contentOffset` | 跟进 | 同上，等量出内容宽度再定位 |
| [7566](https://github.com/longbridge/nsh/pull/7566) | rich_editor: Shrink images to fit the box their classes give | 跟进 | 图片按类名给的最大高度缩小 |
| [7581](https://github.com/longbridge/nsh/pull/7581) | rich_editor: Answer false from run when a change is refused | 跟进 | 改动被拒绝时 `run` 返回 `false` |
| [7590](https://github.com/longbridge/nsh/pull/7590) | rich_editor: Draw the app's view in the text with Decoration::view | 跟进 | `Decoration.view`、`RichDecorationViewProps` |
| [7592](https://github.com/longbridge/nsh/pull/7592) | dock: Scroll the tab strip when dragging a tab near either edge | 跟进 | 拖动标签到两端时标签条滚动 |
| [7594](https://github.com/longbridge/nsh/pull/7594) | data_table: Clear the selection when the app sets it to null | 跟进 | `selection` 从有变成 `null` 时清空 |
| [7595](https://github.com/longbridge/nsh/pull/7595) | calendar: Keep the months in place when a shown day is picked | 跟进 | 点看得见的日子不翻页 |
| [7596](https://github.com/longbridge/nsh/pull/7596) | editor: Keep the text between two comments when toggling a block comment | 跟进 | 多个块注释之间的文字不丢 |
| [7602](https://github.com/longbridge/nsh/pull/7602) | js: Follow the signals a menu's or popover's lone child reads | 跟进 | 菜单、弹层里单个子节点读的信号会跟踪 |
| [7619](https://github.com/longbridge/nsh/pull/7619) | toast: Clear a stack's hover and touch when it empties | 跟进 | 最后一条关掉后清掉悬停和触摸 |
| [7627](https://github.com/longbridge/nsh/pull/7627) | js: Follow the signals a lone child of a boundary, provider or window reads | 跟进 | 边界、Provider、窗口里单个子节点读的信号会跟踪 |
| [7629](https://github.com/longbridge/nsh/pull/7629) | web: Start a horizontal right-to-left list at its right | 跟进 | 横向列表从右边排起，留白和吸顶也换边，`elements/list.ts` |
| [7649](https://github.com/longbridge/nsh/pull/7649) | js: Keep a closing component's lone child as it is | 跟进 | 正在关的组件，单个子节点保持原样 |
| [7659](https://github.com/longbridge/nsh/pull/7659) | core: Scroll right-to-left content before it shrinks | 跟进 | 内容变窄时离右边的距离不变 |
| [7682](https://github.com/longbridge/nsh/pull/7682) | rich_editor: Apply a decoration's `style` over its `class` | 跟进 | 装饰的 `style` 盖过 `class` |
| [7686](https://github.com/longbridge/nsh/pull/7686) | list: Keep a list at its end when an Android phone turns with the keyboard up | 跟进 | 同上 |
| [7707](https://github.com/longbridge/nsh/pull/7707) | slider: Clear start thumb focus and drag state when switching from range to single | 跟进 | 从两个滑块换成一个时，清掉第一个的状态 |
| [7708](https://github.com/longbridge/nsh/pull/7708) | editor: Let a function give the text of the line numbers | 跟进 | `lineNumbers` 接受函数 |
| [7729](https://github.com/longbridge/nsh/pull/7729) | diff_view: Keep separated patch blocks when ignoring whitespace | 跟进 | 忽略空白时仍保留分开的补丁块 |
| [7734](https://github.com/longbridge/nsh/pull/7734) | editor: Apply search match limit within the selection scope | 跟进 | 搜索的数量上限只算选区里的 |
| [7738](https://github.com/longbridge/nsh/pull/7738) | rich_editor: Let a plugin's transaction hooks read the editor | 跟进 | 插件的事务钩子能读编辑器 |
| [7740](https://github.com/longbridge/nsh/pull/7740) | core: Clear container query styles when leaving a container | 跟进 | 移出容器后不再用容器查询的样式 |
| [7744](https://github.com/longbridge/nsh/pull/7744) | roving: Follow local layout direction for horizontal arrow keys | 跟进，未完成 | 随 [PC 键盘](plan.md)一起做；现在没有方向键 |
| [7747](https://github.com/longbridge/nsh/pull/7747) | transition: Let a spring just under critical damping come to rest | 跟进 | 阻尼略小于临界的弹簧能停下 |
| [7763](https://github.com/longbridge/nsh/pull/7763) | core: Restyle part classes when window size crosses a breakpoint | 跟进 | 窗口宽度跨过断点时，导航栏的样式重算 |
| [7793](https://github.com/longbridge/nsh/pull/7793) | menu: Let a system menu's item keep the menu open | 跟进 | 系统菜单的项可以让菜单不关 |
| [7798](https://github.com/longbridge/nsh/pull/7798) | notifications: Add action buttons, reported by press | 跟进 | 按钮缺 `id`、`label` 时报错；微信没有本地通知，`show` 返回失败 |
| [7801](https://github.com/longbridge/nsh/pull/7801) | video: Play blob: URLs and data: URIs on native platforms | 跟进 | `blob:`、`data:` 视频先写成临时文件 |
| [7802](https://github.com/longbridge/nsh/pull/7802) | js: Handle single-byte string encodings in Buffer | 跟进 | 同上，单字节编码按每个 UTF-16 单元一个字节 |
| [7807](https://github.com/longbridge/nsh/pull/7807) | text_view: Scale typeset formulas with the surrounding text | 跟进 | 公式随周围文字的大小缩放 |
| [7814](https://github.com/longbridge/nsh/pull/7814) | editor: Keep a very long line from freezing the window | 跟进 | 很长的一行只画看得见的部分 |
| [7822](https://github.com/longbridge/nsh/pull/7822) | rich_editor: Keep the document the app sets as it is | 跟进 | 应用给的文档不补、不改 |
| [7851](https://github.com/longbridge/nsh/pull/7851) | text_view: Read TeX from LaTeX and alttext MathML annotations | 跟进 | 从 LaTeX 和 `alttext` 读公式 |
| [7857](https://github.com/longbridge/nsh/pull/7857) | input: Take the focus off an input that is disabled | 跟进 | 输入框禁用时失去焦点 |
| [7858](https://github.com/longbridge/nsh/pull/7858) | audio: Play blob: URLs and data: URIs on native platforms | 跟进 | `blob:`、`data:` 音频同上，撤销地址后仍能放 |
| [7900](https://github.com/longbridge/nsh/pull/7900) | text_view: Leave hidden line numbers out of preformatted text | 跟进 | 隐藏的行号不进预排版文字 |
| [7901](https://github.com/longbridge/nsh/pull/7901) | text_view: Honor the last usable inline declaration at equal priority | 跟进 | 同等优先级时用最后一个有效的声明 |
| [7902](https://github.com/longbridge/nsh/pull/7902) | plot: Keep the pivot centered on a descending diverging scale | 跟进 | 降序的分段比例尺，中点仍在中间 |
| [7903](https://github.com/longbridge/nsh/pull/7903) | plot: Add decimals only to distinguish explicit tick labels | 跟进 | 刻度的小数位只加到能区分为止 |
| [7904](https://github.com/longbridge/nsh/pull/7904) | plot: End the last pie slice at the requested angle | 跟进 | 最后一片饼图到指定的角度结束 |
| [7905](https://github.com/longbridge/nsh/pull/7905) | slider: Keep fractional bounds without exposing rounding noise | 跟进 | 小数的上下限不带舍入误差 |
| [7910](https://github.com/longbridge/nsh/pull/7910) | rich_editor: Ask paste hooks about a paste with nothing in it | 跟进 | 空的粘贴也问粘贴钩子 |
| [7912](https://github.com/longbridge/nsh/pull/7912) | text_view: Read the lists after front matter that nothing closes | 跟进 | 前言没有结束的横线时按正文读 |
| [7925](https://github.com/longbridge/nsh/pull/7925) | diff: Account for content insets when revealing a selected row | 跟进 | 定位到选中的行时算上内边距 |
| [7927](https://github.com/longbridge/nsh/pull/7927) | core: Keep an exiting anchored overlay on its opened side | 跟进 | 正在关的浮层不换边 |
| [7980](https://github.com/longbridge/nsh/pull/7980) | list: Keep a bottom-aligned list at its end as the keyboard leaves | 跟进 | 视口变高变矮时，停在末尾的列表仍在末尾 |
| [7984](https://github.com/longbridge/nsh/pull/7984) | editor: Keep the keys typed before the first value comes back | 跟进 | 第一个值返回前打的字保留 |

## 已经一致（28）

| PR | 提交 | 结论 | 依据 |
| --- | --- | --- | --- |
| [7459](https://github.com/longbridge/nsh/pull/7459) | core: Keep an owner's values until its cleanups ran | 已经一致 | 先跑清理，再丢掉值，`core/reactive.ts` |
| [7476](https://github.com/longbridge/nsh/pull/7476) | transition: Keep the speed when a spring interrupts a spring | 已经一致 | `AnimatedValue` 的弹簧带着原来的速度接着动；样式过渡从静止开始，官方的网页版也是 |
| [7495](https://github.com/longbridge/nsh/pull/7495) | rich_editor: Keep table controls out of the document's height | 已经一致 | 控件不占文档的高度 |
| [7538](https://github.com/longbridge/nsh/pull/7538) | input: Return to the value an app writes, even when it is unchanged | 已经一致 | 受控的值每次都写回 |
| [7545](https://github.com/longbridge/nsh/pull/7545) | editor: Advance past zero-length matches on find next | 已经一致 | 空匹配往前走一格 |
| [7548](https://github.com/longbridge/nsh/pull/7548) | core: Make a kept component's view again where JS places it next | 已经一致 | 组件的视图跟着节点走，挪动不重建 |
| [7549](https://github.com/longbridge/nsh/pull/7549) | web: Show a short list whose offset is past its end | 已经一致 | 位置超过末尾时，按末尾排行 |
| [7558](https://github.com/longbridge/nsh/pull/7558) | core: Keep the state of components JS moves to another component | 已经一致 | 同上，状态保留 |
| [7559](https://github.com/longbridge/nsh/pull/7559) | core: Start short right-to-left scroll content at the right | 已经一致 | 浏览器按 `direction` 排，内容短时靠右 |
| [7563](https://github.com/longbridge/nsh/pull/7563) | animation: Evaluate easing on the first active frame of timing animations | 已经一致 | `timing` 按经过的时间算，第一帧不跳 |
| [7569](https://github.com/longbridge/nsh/pull/7569) | listbox: Sync highlighted value when item list update keeps the same index | 已经一致 | 高亮记的是 `key`，不是第几个 |
| [7604](https://github.com/longbridge/nsh/pull/7604) | web: Show what a timer changes in a component, the theme or the locale at once | 已经一致 | 定时器里的修改在同一个微任务里合成一次 |
| [7626](https://github.com/longbridge/nsh/pull/7626) | animation: Take over a running animation at once on the web | 已经一致 | 接管时先写下当前的值，`motion/animated.ts` |
| [7631](https://github.com/longbridge/nsh/pull/7631) | rich_editor: Scroll to text that is not laid out yet | 已经一致 | 还没画出来的段落按估计的高度滚过去，再对齐 |
| [7661](https://github.com/longbridge/nsh/pull/7661) | rich_editor: Let a long document come to rest after a scroll | 已经一致 | 同上，停下后不再动 |
| [7663](https://github.com/longbridge/nsh/pull/7663) | list: Keep unused cells from holding a shortened list scrolled past its end | 已经一致 | 空行按现在的行数回收，不撑高 |
| [7694](https://github.com/longbridge/nsh/pull/7694) | popup: Run onOpen after its content is made, whatever input follows | 已经一致 | 内容建好之后才调用 `onOpen` |
| [7703](https://github.com/longbridge/nsh/pull/7703) | storage: Settle changes once they are on disk | 已经一致 | 写完存储才算完成 |
| [7745](https://github.com/longbridge/nsh/pull/7745) | rich_editor: Clip merged cells accurately when pasting into a table | 已经一致 | 合并的单元格由 ProseMirror 的表格模块裁 |
| [7758](https://github.com/longbridge/nsh/pull/7758) | number_input: Document what a null value does at first | 已经一致 | `null` 当作受控的空值 |
| [7775](https://github.com/longbridge/nsh/pull/7775) | rich_editor: Align an animated scrollToPosition once it comes to rest | 已经一致 | 同上，动画滚动停下后对齐一次 |
| [7779](https://github.com/longbridge/nsh/pull/7779) | rich_editor: Answer false for a paste refused inside a transaction hook | 已经一致 | `paste` 返回事务有没有被接受 |
| [7787](https://github.com/longbridge/nsh/pull/7787) | js: Keep a fragment's nodes when a fragment beside it changes | 已经一致 | 按节点挪动，相邻片段互不影响 |
| [7817](https://github.com/longbridge/nsh/pull/7817) | data_table: Show the right cells when only the columns change | 已经一致 | 格子的文字跟着列的定义走，有测试 |
| [7821](https://github.com/longbridge/nsh/pull/7821) | markdown: Read a list after an item that leaves a block open | 已经一致 | micromark 按 CommonMark 读 |
| [7861](https://github.com/longbridge/nsh/pull/7861) | js: Keep the siblings of a changing child under a lone `props.children` | 已经一致 | 子节点逐个对比，不动的保留 |
| [7906](https://github.com/longbridge/nsh/pull/7906) | color_picker: Read HSB channels separated by tabs or newlines | 已经一致 | 按空白分隔读 HSB |
| [7926](https://github.com/longbridge/nsh/pull/7926) | list: Keep following the end while a label inside it animates | 已经一致 | 量完大小就回到末尾，不区分动画 |

## 不适用（112）

### 小程序没有这个能力，或手机上不会发生

| PR | 提交 | 结论 | 依据 |
| --- | --- | --- | --- |
| [7508](https://github.com/longbridge/nsh/pull/7508) | text: Show the full text of truncated text on hover | 不适用 | 鼠标悬停 |
| [7541](https://github.com/longbridge/nsh/pull/7541) | color_picker: Ignore screen color pick when disabled while pending | 不适用 | 屏幕取色 |
| [7556](https://github.com/longbridge/nsh/pull/7556) | web_view: Open pages of a URL scheme the app serves | 不适用 | 界面里的 `WebView` |
| [7560](https://github.com/longbridge/nsh/pull/7560) | slider: Step onto adjacent valid values across a short last step | 不适用 | 只改键盘和读屏的加减，拖动时本来就对齐到有效的值 |
| [7577](https://github.com/longbridge/nsh/pull/7577) | js: Parse empty and whitespace strings as zero in Intl.NumberFormat | 不适用 | `setTimeout`、`Intl` 由微信提供 |
| [7591](https://github.com/longbridge/nsh/pull/7591) | js: Convert timer delays to numbers as browsers do | 不适用 | `setTimeout`、`Intl` 由微信提供 |
| [7606](https://github.com/longbridge/nsh/pull/7606) | picker: Fill in the size of dropped files on the web | 不适用 | 从别的程序拖文件进来 |
| [7636](https://github.com/longbridge/nsh/pull/7636) | editor: End a composition where it was typed when pressing elsewhere | 不适用 | 桌面输入法的组字位置，微信的输入框不报告组字 |
| [7641](https://github.com/longbridge/nsh/pull/7641) | rich_editor: Keep the caret on the composition's line where the next text wraps | 不适用 | 桌面输入法的组字位置，微信的输入框不报告组字 |
| [7650](https://github.com/longbridge/nsh/pull/7650) | rich_editor: Select the word on Android when a double tap lands on the insertion handle | 不适用 | 系统的光标手柄，这里的光标自己画 |
| [7710](https://github.com/longbridge/nsh/pull/7710) | js: Keep the digits of a long string put together in Intl.NumberFormat | 不适用 | `setTimeout`、`Intl` 由微信提供 |
| [7713](https://github.com/longbridge/nsh/pull/7713) | input: Place the caret where a press passed on lands on iOS, Android and the web | 不适用 | 系统的光标手柄，这里的光标自己画 |
| [7731](https://github.com/longbridge/nsh/pull/7731) | input: Place the caret where a press passed on lands on Linux and Windows | 不适用 | 系统的光标手柄，这里的光标自己画 |
| [7762](https://github.com/longbridge/nsh/pull/7762) | core: Go on from where a shared element shows when its move is interrupted | 不适用 | `sharedElement`，本项目没有实现 |
| [7789](https://github.com/longbridge/nsh/pull/7789) | fetch: Follow redirects by the same rules on every platform | 不适用 | 跳转由 `wx.request` 跟随 |
| [7809](https://github.com/longbridge/nsh/pull/7809) | command: Clear root focus when switching to searchable | 不适用 | 键盘焦点 |
| [7834](https://github.com/longbridge/nsh/pull/7834) | notifications: Show an image beside a notification's text | 不适用 | 本地通知 |
| [7863](https://github.com/longbridge/nsh/pull/7863) | scroll: Add wheelMomentum to scroll views | 不适用 | 触摸板、滚轮 |
| [7866](https://github.com/longbridge/nsh/pull/7866) | rich_editor: Move the caret on screen in right-to-left text on Linux | 不适用 | 键盘移动光标 |
| [7877](https://github.com/longbridge/nsh/pull/7877) | ios: Let VoiceOver reach a table's cells and a toast's action | 不适用 | iOS、安卓原生读屏的表格支持 |
| [7881](https://github.com/longbridge/nsh/pull/7881) | scroll: Move a scroll view along each axis of a touchpad scroll | 不适用 | 触摸板、滚轮 |
| [7894](https://github.com/longbridge/nsh/pull/7894) | data_table: Let TalkBack read the rows in order and by touch | 不适用 | iOS、安卓原生读屏的表格支持 |
| [7896](https://github.com/longbridge/nsh/pull/7896) | text_view: Keep long backtick runs inside a copied code block | 不适用 | 选中文字的复制由系统做，得到纯文本，不经过 Markdown |
| [7897](https://github.com/longbridge/nsh/pull/7897) | text_view: Escape a pipe in a Markdown table cell only once | 不适用 | 选中文字的复制由系统做，得到纯文本，不经过 Markdown |
| [7898](https://github.com/longbridge/nsh/pull/7898) | text_view: Keep column positions when copying a spanning cell | 不适用 | 选中文字的复制由系统做，得到纯文本，不经过 Markdown |
| [7899](https://github.com/longbridge/nsh/pull/7899) | text_view: Keep a paragraph of hyphens as text when copied | 不适用 | 选中文字的复制由系统做，得到纯文本，不经过 Markdown |
| [7916](https://github.com/longbridge/nsh/pull/7916) | scroll: Do not hand a touchpad scroll to a view removed since it began | 不适用 | 触摸板、滚轮 |
| [7917](https://github.com/longbridge/nsh/pull/7917) | rich_editor: Pass an unused Escape on to the app's shortcut | 不适用 | 键盘快捷键 |
| [7990](https://github.com/longbridge/nsh/pull/7990) | rich_editor: Pass unused shortcuts on to the app's bindings | 不适用 | 键盘快捷键 |

### 浏览器排版，本来就对

| PR | 提交 | 结论 | 依据 |
| --- | --- | --- | --- |
| [7519](https://github.com/longbridge/nsh/pull/7519) | core: Size an `aspectRatio` box by the size it is flexed to | 不适用 | 官方自己的排版引擎或渲染器 |
| [7521](https://github.com/longbridge/nsh/pull/7521) | core: Capitalize the word after a hyphen or other punctuation | 不适用 | 官方自己的排版引擎或渲染器 |
| [7554](https://github.com/longbridge/nsh/pull/7554) | core: Scroll to the end of the content inside the trailing border | 不适用 | 官方自己的排版引擎或渲染器 |
| [7562](https://github.com/longbridge/nsh/pull/7562) | core: Keep a list's cells inside its borders | 不适用 | 官方自己的排版引擎或渲染器 |
| [7565](https://github.com/longbridge/nsh/pull/7565) | core: Fit a box to its content's percentages | 不适用 | 官方自己的排版引擎或渲染器 |
| [7578](https://github.com/longbridge/nsh/pull/7578) | core: Interpolate gradients mixing zero and absolute length stops | 不适用 | 官方自己的排版引擎或渲染器 |
| [7608](https://github.com/longbridge/nsh/pull/7608) | core: Keep an image at its natural size in a box sized by its content | 不适用 | 官方自己的排版引擎或渲染器 |
| [7784](https://github.com/longbridge/nsh/pull/7784) | core: Hold a flex container's items to their maximum size in every pass | 不适用 | 官方自己的排版引擎或渲染器 |
| [7924](https://github.com/longbridge/nsh/pull/7924) | text_view: Position aligned table cell text with auto margins and expand selection hit boxes | 不适用 | 表格的对齐用 CSS |
| [7978](https://github.com/longbridge/nsh/pull/7978) | core: Keep a bordered label on one line at fractional pixel ratios | 不适用 | 官方自己的排版引擎或渲染器 |

### 官方网页后端自己的问题

| PR | 提交 | 结论 | 依据 |
| --- | --- | --- | --- |
| [7477](https://github.com/longbridge/nsh/pull/7477) | web: Run the `transition_shader` of apps with a Rust root | 不适用 | 官方网页后端自己的问题 |
| [7482](https://github.com/longbridge/nsh/pull/7482) | web: Skip drawing views at opacity 0 that take no pointer events | 不适用 | 官方网页后端自己的问题 |
| [7513](https://github.com/longbridge/nsh/pull/7513) | web: Draw shaders that do not read `nsh` | 不适用 | 官方网页后端自己的问题 |
| [7522](https://github.com/longbridge/nsh/pull/7522) | web: Lay out an empty text as a line of its own style | 不适用 | 官方网页后端自己的问题 |
| [7537](https://github.com/longbridge/nsh/pull/7537) | web: Draw inset shadows inside the border | 不适用 | 官方网页后端自己的问题 |
| [7542](https://github.com/longbridge/nsh/pull/7542) | web: Justify text | 不适用 | 官方网页后端自己的问题 |
| [7544](https://github.com/longbridge/nsh/pull/7544) | web: Keep a scroll view's border on its edges | 不适用 | 官方网页后端自己的问题 |
| [7552](https://github.com/longbridge/nsh/pull/7552) | web: Forward estimatedItemSize and start-load props for Items slots | 不适用 | 官方网页后端自己的问题 |
| [7598](https://github.com/longbridge/nsh/pull/7598) | web: Draw `none` and `scale-down` images at their size in points | 不适用 | 官方网页后端自己的问题 |
| [7600](https://github.com/longbridge/nsh/pull/7600) | web: Fix the pictures shaders sample under transforms, in text and in nested effects | 不适用 | 官方网页后端自己的问题 |
| [7617](https://github.com/longbridge/nsh/pull/7617) | gpu: Ask `animating()` again after `render()` on the web | 不适用 | 官方网页后端自己的问题 |
| [7624](https://github.com/longbridge/nsh/pull/7624) | web: Leave the axis a `pan` does not bind to the browser | 不适用 | 官方网页后端自己的问题 |
| [7625](https://github.com/longbridge/nsh/pull/7625) | web: Let screen readers hear that a button is selected | 不适用 | 官方网页后端自己的问题 |
| [7628](https://github.com/longbridge/nsh/pull/7628) | web: Draw shaders in the frame that moves what they read | 不适用 | 官方网页后端自己的问题 |
| [7635](https://github.com/longbridge/nsh/pull/7635) | web: Draw shaders on a plain canvas, which Firefox copies fast | 不适用 | 官方网页后端自己的问题 |
| [7643](https://github.com/longbridge/nsh/pull/7643) | web: Retry the clean-up of browser tests' profiles | 不适用 | 官方网页后端自己的问题 |
| [7666](https://github.com/longbridge/nsh/pull/7666) | web: Keep Chrome from crashing over a scroll view in a hidden screen | 不适用 | 官方网页后端自己的问题 |
| [7714](https://github.com/longbridge/nsh/pull/7714) | web: Drop the canvas of a shader's picture once it stays the same | 不适用 | 官方网页后端自己的问题 |
| [7728](https://github.com/longbridge/nsh/pull/7728) | web: Show images in shader pictures as the page shows them | 不适用 | 官方网页后端自己的问题 |
| [7760](https://github.com/longbridge/nsh/pull/7760) | web: Keep a resource until nothing can use it | 不适用 | 官方网页后端自己的问题 |
| [7768](https://github.com/longbridge/nsh/pull/7768) | web: Wait for a module's top-level await in a development bundle | 不适用 | 官方网页后端自己的问题 |
| [7770](https://github.com/longbridge/nsh/pull/7770) | web: Keep non-focusable links out of Tab order | 不适用 | 官方网页后端自己的问题 |
| [7882](https://github.com/longbridge/nsh/pull/7882) | web: Wait for Chrome's port in two more browser tests | 不适用 | 官方网页后端自己的问题 |
| [7895](https://github.com/longbridge/nsh/pull/7895) | web: Draw the letters a shader samples in main memory once they rest | 不适用 | 官方网页后端自己的问题 |
| [7918](https://github.com/longbridge/nsh/pull/7918) | list: Let an `\<Each>` end when its row goes while it runs on the web | 不适用 | 官方网页后端自己的问题 |
| [7973](https://github.com/longbridge/nsh/pull/7973) | web: Keep the address when a page refuses the browser's back | 不适用 | 官方网页后端自己的问题 |
| [7996](https://github.com/longbridge/nsh/pull/7996) | web: Let flat motions release compositor layers at rest | 不适用 | 官方网页后端自己的问题 |

### Rust 核心或官方的 JS 引擎

| PR | 提交 | 结论 | 依据 |
| --- | --- | --- | --- |
| [7370](https://github.com/longbridge/nsh/pull/7370) | data_table: Batch reads when copying whole rows and columns | 不适用 | 只改速度 |
| [7498](https://github.com/longbridge/nsh/pull/7498) | core: Stop with a clear error when component node ids run out | 不适用 | 节点编号用完 |
| [7516](https://github.com/longbridge/nsh/pull/7516) | animated: Propagate allocation failures when creating animation nodes | 不适用 | QuickJS、分配失败、Rust 的响应式 |
| [7699](https://github.com/longbridge/nsh/pull/7699) | js: Keep an interrupt out of error boundaries | 不适用 | QuickJS、分配失败、Rust 的响应式 |
| [7705](https://github.com/longbridge/nsh/pull/7705) | canvas: Accept QuickJS rope strings in canvas recording | 不适用 | QuickJS、分配失败、Rust 的响应式 |
| [7816](https://github.com/longbridge/nsh/pull/7816) | text_view: Cache typeset RaTeX display lists | 不适用 | 只改速度 |
| [7838](https://github.com/longbridge/nsh/pull/7838) | editor: Drop an unused `mut` from the line number test | 不适用 | 代码检查 |
| [7860](https://github.com/longbridge/nsh/pull/7860) | chore: Fix the lints Rust 1.101's clippy adds | 不适用 | 代码检查 |
| [7959](https://github.com/longbridge/nsh/pull/7959) | core: Do not park a memo while a computation runs | 不适用 | QuickJS、分配失败、Rust 的响应式 |

### 开发时的热更新，小程序没有

| PR | 提交 | 结论 | 依据 |
| --- | --- | --- | --- |
| [7655](https://github.com/longbridge/nsh/pull/7655) | core: Keep the window's `nsh.json` defaults after a hot update of the entry | 不适用 | 开发时的热更新，小程序没有 |
| [7715](https://github.com/longbridge/nsh/pull/7715) | js: Pass every argument of a direct call to a hot component | 不适用 | 开发时的热更新，小程序没有 |
| [7792](https://github.com/longbridge/nsh/pull/7792) | core: Keep the focus of the input typed in across a hot update | 不适用 | 开发时的热更新，小程序没有 |
| [7812](https://github.com/longbridge/nsh/pull/7812) | js: Stop a module's old computeds and resources after a hot update | 不适用 | 开发时的热更新，小程序没有 |
| [7985](https://github.com/longbridge/nsh/pull/7985) | bundler: Leave functions that return a component out of hot reload | 不适用 | 开发时的热更新，小程序没有 |

### 其他平台、测试工具、更新程序

| PR | 提交 | 结论 | 依据 |
| --- | --- | --- | --- |
| [7481](https://github.com/longbridge/nsh/pull/7481) | menu: Clear bar menu handle on unmount and skip hover on disabled bar triggers | 不适用 | 其他平台、测试工具、更新程序 |
| [7492](https://github.com/longbridge/nsh/pull/7492) | windows: Scale, orient, and re-encode picked images with WIC | 不适用 | 其他平台、测试工具、更新程序 |
| [7497](https://github.com/longbridge/nsh/pull/7497) | testing: Put the last dialog presented on top wherever it is in the tree | 不适用 | 其他平台、测试工具、更新程序 |
| [7512](https://github.com/longbridge/nsh/pull/7512) | windows: Register local font files directly without copying into memory | 不适用 | 其他平台、测试工具、更新程序 |
| [7523](https://github.com/longbridge/nsh/pull/7523) | engine: Let the first-frame list tests lose the processor | 不适用 | 其他平台、测试工具、更新程序 |
| [7526](https://github.com/longbridge/nsh/pull/7526) | gpu: Open the GPU views' device with a smaller descriptor heap on Windows | 不适用 | 其他平台、测试工具、更新程序 |
| [7527](https://github.com/longbridge/nsh/pull/7527) | desktop: Give a Rust component its own JS window below another Rust component | 不适用 | 其他平台、测试工具、更新程序 |
| [7533](https://github.com/longbridge/nsh/pull/7533) | ios: Load the keyboard and navigation bar only when an app needs them | 不适用 | 其他平台、测试工具、更新程序 |
| [7553](https://github.com/longbridge/nsh/pull/7553) | testing: Commit IME composition on first headless submit | 不适用 | 其他平台、测试工具、更新程序 |
| [7601](https://github.com/longbridge/nsh/pull/7601) | xtask: Resolve newer Android SDK platforms when API 35 is absent | 不适用 | 其他平台、测试工具、更新程序 |
| [7607](https://github.com/longbridge/nsh/pull/7607) | android: Keep the view around a `MenuButton` so screen readers reach its siblings | 不适用 | 其他平台、测试工具、更新程序 |
| [7621](https://github.com/longbridge/nsh/pull/7621) | testing: Leave a hidden header's title out of headless runs | 不适用 | 其他平台、测试工具、更新程序 |
| [7622](https://github.com/longbridge/nsh/pull/7622) | testing: Keep an Android page's large title off the controls above its stack | 不适用 | 其他平台、测试工具、更新程序 |
| [7637](https://github.com/longbridge/nsh/pull/7637) | engine: Keep a view's frame from before its focus in a merged batch | 不适用 | 其他平台、测试工具、更新程序 |
| [7692](https://github.com/longbridge/nsh/pull/7692) | testing: Give views their keys headless on every platform | 不适用 | 其他平台、测试工具、更新程序 |
| [7733](https://github.com/longbridge/nsh/pull/7733) | gpui: Keep app-window animations requesting display frames | 不适用 | 其他平台、测试工具、更新程序 |
| [7746](https://github.com/longbridge/nsh/pull/7746) | engine: Keep tests that wait from failing on a slow runner | 不适用 | 其他平台、测试工具、更新程序 |
| [7767](https://github.com/longbridge/nsh/pull/7767) | testing: Name the launch link option urlScheme in its docs and error | 不适用 | 其他平台、测试工具、更新程序 |
| [7772](https://github.com/longbridge/nsh/pull/7772) | testing: Deliver wheel events to Android listeners in headless tests | 不适用 | 其他平台、测试工具、更新程序 |
| [7783](https://github.com/longbridge/nsh/pull/7783) | website: Show effects from a catalog of their own | 不适用 | 其他平台、测试工具、更新程序 |
| [7813](https://github.com/longbridge/nsh/pull/7813) | macos: Let the system quit an app without cancelling the logout | 不适用 | 其他平台、测试工具、更新程序 |
| [7825](https://github.com/longbridge/nsh/pull/7825) | video: Keep the app's own folders when sweeping temporary files | 不适用 | 其他平台、测试工具、更新程序 |
| [7833](https://github.com/longbridge/nsh/pull/7833) | ios: Keep the speed when a spring interrupts a spring | 不适用 | 其他平台、测试工具、更新程序 |
| [7841](https://github.com/longbridge/nsh/pull/7841) | updater: Make Enter install the update in the prompt's system alert | 不适用 | 其他平台、测试工具、更新程序 |
| [7865](https://github.com/longbridge/nsh/pull/7865) | android: Show the icons of an app's selection menu items | 不适用 | 其他平台、测试工具、更新程序 |
| [7870](https://github.com/longbridge/nsh/pull/7870) | windows: Show the text field in alert dialogs | 不适用 | 其他平台、测试工具、更新程序 |
| [7878](https://github.com/longbridge/nsh/pull/7878) | updater: Keep healthy packages when an install is interrupted or a write fails | 不适用 | 其他平台、测试工具、更新程序 |
| [7919](https://github.com/longbridge/nsh/pull/7919) | compat: Expect the gallery's new line for Stocks | 不适用 | 其他平台、测试工具、更新程序 |
| [7920](https://github.com/longbridge/nsh/pull/7920) | updater: Keep one Dock icon when a macOS app restarts | 不适用 | 其他平台、测试工具、更新程序 |
| [7928](https://github.com/longbridge/nsh/pull/7928) | macos: Clamp SetContentSize to display area by level and shift upward | 不适用 | 其他平台、测试工具、更新程序 |
| [7952](https://github.com/longbridge/nsh/pull/7952) | android: Log Rust panics to logcat | 不适用 | 其他平台、测试工具、更新程序 |
| [7963](https://github.com/longbridge/nsh/pull/7963) | ios: Refuse a tap's focus on a disabled input | 不适用 | 其他平台、测试工具、更新程序 |
