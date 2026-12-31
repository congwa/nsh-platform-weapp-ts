# 官方提交的核对

对照版本：[nsh 0.12.0](https://github.com/longbridge/nsh/releases/tag/v0.12.0)（[`7b4d3a743`](https://github.com/longbridge/nsh/commit/7b4d3a743925613d6b709ed111032741c7f49383)）。它比 nsh 0.11.0（`02c8f4f`）多 1067 个提交：

- 478 个只改别的平台、命令行工具、网站、示例、CI，不涉及小程序。规则是 [`scripts/upstream.ts`](../scripts/upstream.ts) 里的 `ELSEWHERE`。
- 589 个在下面，每个一行。

应用需要的 nsh 仍是 0.11.0 以上。

换对照版本：

```sh
node scripts/upstream.ts <提交>    # 列出改过的官方用例、缺结论的提交；有缺的以 1 退出
```

写完结论后，把 [`test/compat/source.json`](../test/compat/source.json) 的 `commit` 改成这个提交。官方源码下载到缓存目录；本机有的话用 `NSH_SOURCE` 指定。

## 跟进（150）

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
| [7744](https://github.com/longbridge/nsh/pull/7744) | roving: Follow local layout direction for horizontal arrow keys | 跟进 | 标签页、工具栏、单选、切换按钮组、滑块、轮播等的左右键跟随局部书写方向（core/focus.ts 的 rtlOf，base/keys.ts）；有单元测试 |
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
| [7847](https://github.com/longbridge/nsh/pull/7847) | rich_editor: Keep formatting next to Unicode spaces in Markdown | 跟进 | markdown.ts 写出部分按官方 0.12.0 重写：格式两头的不换行空格、全角空格等留在标记外面，写出再读回格式不丢；12000 篇随机文档和官方程序输出逐字相同，有单元测试 |
| [8002](https://github.com/longbridge/nsh/pull/8002) | image: Read a file again once it changed | 跟进 | Image.getSize 对应用自己写的文件每次重新读，不再返回换内容之前的大小；有单元测试。<Image> 由微信按地址读取和缓存，同一路径覆盖后会不会显示旧图没有验证 |
| [8023](https://github.com/longbridge/nsh/pull/8023) | editor: Report the separate edits of a change in onChange | 跟进 | onChange 增加 edits（改变前文本中的 range 与 text，从后往前，相接的合并，撤销、重做、replaceAll 也报告）；新文件 editor/edit-log.ts |
| [8031](https://github.com/longbridge/nsh/pull/8031) | keymap: Accept the window scope inside a Window without windows | 跟进 | keymap.bind 的 scope:"window" 在 <Window> 外抛 TypeError，在里面照常登记，PC 微信上能触发；scope、overFocused 写错也报错（api/keymap.ts、api/desktop.ts） |
| [8077](https://github.com/longbridge/nsh/pull/8077) | text_view: Fix a stack overflow and flicker when a streamed fence line is held back | 跟进 | streaming.ts：流式时没写完的围栏行先不显示，前面写完的行（连同换行）原样留着，不再递归，两万行像半个围栏的代码也不慢 |
| [8089](https://github.com/longbridge/nsh/pull/8089) | core: Limit how deep `color-mix()` nests | 跟进 | parseColor 的 color-mix() 最多套 64 层，更深的不算颜色，不再栈溢出；测试输入照官方 |
| [8112](https://github.com/longbridge/nsh/pull/8112) | data_table: Load more again after the rows are replaced | 跟进 | 行数变过后可再次触发 onLoadMore，换成同样多的另一批行也会再要；加载失败不重复要（base/table.ts） |
| [8113](https://github.com/longbridge/nsh/pull/8113) | core: Stop three crashes on extreme input | 跟进 | 三处里适用的是 diffClamp：不是数的上下限不再得出 NaN，按不限制处理，吸附时跳过无限的一边；有单元测试。快捷键条件的嵌套上限和着色器时钟不适用 |
| [8115](https://github.com/longbridge/nsh/pull/8115) | text_view: Bound nested containers, tags, formulas and wide tables | 跟进 | 容器和不认识的标签最多套 32 层，再深当文字；表格短行缺 64 格以上时不补，显示成一个跨列的空格子。终端公式和编辑器片段两处不在本组 |
| [8116](https://github.com/longbridge/nsh/pull/8116) | plot: Lay out extreme values and deep treemaps without a crash | 跟进 | 图表：极端值域没有刻度、不报错，对齐双轴跳过放不下的范围，桑基图按占比算，树图不递归求和且最多分 64 层（plot/scale、sankey-layout、treemap-layout、flow） |
| [8127](https://github.com/longbridge/nsh/pull/8127) | rich_editor: Refuse pastes, steps and schemas that crash or exhaust memory | 跟进 | 新建 grid.ts：表格最多 2^20 格，太大的表格内容保留但不排版、表格命令不做（HTML 里的 colspan/rowspan 直接收到 1000/65534）；插入表格、加行列、粘贴超限时不做；粘贴的嵌套层数限 256；列宽按跨列写；倒序的事务步骤报错；倒序的查找范围找不到东西。没做：schema 内容表达式的上限（结构是应用自己写死的代码） |
| [8132](https://github.com/longbridge/nsh/pull/8132) | js: Keep zlib bounded_options immune to __proto__ and prototype shadowing | 跟进 | 解压原来不认 maxOutputLength：现在应用可以定得更低，只读一次，自有的 __proto__ 不影响上限（node/zlib.ts） |
| [8147](https://github.com/longbridge/nsh/pull/8147) | js: Keep a __proto__ key of JSON data as a property | 跟进 | JSON 的键在微信的引擎里本来就是自有属性；structuredClone 原来会让 __proto__ 键改掉副本的原型，现在留作属性（realm/index.ts） |
| [8149](https://github.com/longbridge/nsh/pull/8149) | rich_editor: Bound a pasted column's width | 跟进 | dom.ts 的 widthOf：粘贴的列宽最多 1000000，留两位小数，收成 0 的不算；有单元测试 |
| [8151](https://github.com/longbridge/nsh/pull/8151) | js: Bound Path2D.addPath and keep wrapped modules out of reach | 跟进 | Path2D.addPath 可以接上自己，超过 2^20 段抛 RangeError，原来的路径不变（api/painter.ts）；包装模块的部分是 QuickJS 的 |
| [8153](https://github.com/longbridge/nsh/pull/8153) | js: Throw where Buffer.alloc and crypto.randomInt ended the process | 跟进 | Buffer.alloc 按字节重复 ArrayBuffer、DataView 和各种数组，编码名去掉首尾空白；crypto.randomInt 空范围抛 ERR_OUT_OF_RANGE，范围超过 2^32 时不再死循环 |
| [8187](https://github.com/longbridge/nsh/pull/8187) | terminal: Repeat the preceding character for REP | 跟进 | terminal/vt.ts 支持 CSI b：重复上一个字，最多一屏 |
| [8188](https://github.com/longbridge/nsh/pull/8188) | terminal: Draw box characters in the DEC graphics set | 跟进 | 线框字符原来就有；补上保存和恢复光标（ESC 7/8、CSI s/u、1049）时带着字符集 |
| [8189](https://github.com/longbridge/nsh/pull/8189) | terminal: Stop relative cursor moves at the scroll margins | 跟进 | CSI A/B/E/F 移动光标不出滚动区 |
| [8191](https://github.com/longbridge/nsh/pull/8191) | terminal: Keep combining marks with the character they follow | 跟进 | 声调、元音符号、零宽连接符、韩文字母并到前一个字；零宽空格和方向符丢掉；底色按实际占的列数画 |
| [8193](https://github.com/longbridge/nsh/pull/8193) | emoji_picker: Match dotted and dotless I in Turkish search | 跟进 | emoji.ts 的查询、名字、关键词都改用 listbox.ts 的 fold，土耳其文的 İ、ı、I、i 互相搜得到；有单元测试 |
| [8194](https://github.com/longbridge/nsh/pull/8194) | js: Keep `Buffer` ranges in the buffer, and copy within one | 跟进 | Buffer 的 toString、copy、from 的范围不超出自己的字节，负的起点当 0（node/buffer.ts）；createHmac("md5") 官方改成抛错，这里仍能算 |
| [8228](https://github.com/longbridge/nsh/pull/8228) | resizable: Put a drag the system cancels back where it started | 跟进 | 分栏、停靠区、数据表列宽：系统收走手指（onResponderTerminate）时回到开始的大小，不触发通知；停靠区没有挪动时不改写自己的大小；有单元测试 |
| [8229](https://github.com/longbridge/nsh/pull/8229) | editor: Expose Bold, Italic and Operator on EditorToken | 跟进 | 记号加 operator，颜色取 syntax-operator，没有就取 syntax-keyword；内置高亮把 JS/TS、Rust、Python 的单词运算符标成它；bold、italic 原来就有（base/code/index.ts） |
| [8231](https://github.com/longbridge/nsh/pull/8231) | animation: Mix the colors of an interpolation with premultiplied alpha | 跟进 | motion/animated.ts 的颜色插值改用预乘透明度的 mix()，判断能否用 CSS 过渡时也按预乘比；["#ff0000","transparent"] 的一半是 rgba(255,0,0,0.5)；有单元测试 |
| [8237](https://github.com/longbridge/nsh/pull/8237) | editor: Add built-in LaTeX and BibTeX languages and fence aliases | 跟进 | Editor 支持 LaTeX、BibTeX 的注释、缩进、引号、着色和扩展名；代码块信息串认 ts{1,3}、{python}、{.python .x}（editor/rules.ts、base/code） |
| [8259](https://github.com/longbridge/nsh/pull/8259) | js: Fill random bytes in the range of the buffer | 跟进 | randomFill、randomFillSync 只写给的那一段，超出抛 ERR_OUT_OF_RANGE；getRandomValues 不收浮点数组，一次最多 64 KB（node/crypto.ts、realm/random.ts） |
| [8263](https://github.com/longbridge/nsh/pull/8263) | gpu: Report when a GPU view cannot draw | 跟进 | gpuView 会调用一次 onError，样式和子节点照常显示；渲染器自己叫 onError 的属性和事件不碰（api/components.ts） |
| [8285](https://github.com/longbridge/nsh/pull/8285) | rich_editor: Preserve formatting across soft breaks in Markdown | 跟进 | markdown.ts：格式跨过软换行时整段保留，写出后读回不变；与官方程序对照相同，有单元测试 |
| [8292](https://github.com/longbridge/nsh/pull/8292) | runtime: Say that a font is empty, and which one registerFont could not read | 跟进 | registerFont 的内容为空或不是字体时，报错写明是哪个文件和“0 字节”；失败后再注册同名字体不再当成已经装好；有单元测试 |
| [8317](https://github.com/longbridge/nsh/pull/8317) | web: Keep a web view's bridge from pages of other sites, and bound held WebSocket messages | 跟进 | 没读走的 WebSocket、TCP 数据超过 64 MB 时断开，读完已有的再报错（node/net.ts、node/websocket.ts）；网页视图的桥接是 iframe 的，不适用 |
| [8337](https://github.com/longbridge/nsh/pull/8337) | core: Keep the headers of a stack inside a page clear of the status bar | 跟进 | navigation 为 custom 时，页面里的导航栈的标题行：外面的页面已经有标题行就不再加状态栏的高度，外面没有就照旧让开（api/navigation.ts）；有单元测试 |
| [8370](https://github.com/longbridge/nsh/pull/8370) | editor: Advance after replacing a zero-length match | 跟进 | replace 换完从替换处末尾往后找下一处，不会选中换进来的字（editor/index.ts） |
| [8393](https://github.com/longbridge/nsh/pull/8393) | date_picker: Discard the edited time when a value is restored | 跟进 | calendar.ts 的 DatePicker：编辑中的时间在值变了以后丢掉，值恢复时不带回；没选日子时改的时间仍留给第一次选的日子；有单元测试 |
| [8430](https://github.com/longbridge/nsh/pull/8430) | diff_view: Show file changes that have no source hunks | 跟进 | 没有改动行的文件（只改名、改权限、二进制、空文件）在差异视图里多一行说明 |
| [8431](https://github.com/longbridge/nsh/pull/8431) | data_table: Scroll horizontally while dragging a column to the edge | 跟进 | 拖动列到滚动区两边时持续横向滚动，固定列不滚，列变化或取消即停；速度同官方，每 48 毫秒发一次（base/table.ts、新文件 base/autoscroll.ts） |
| [8434](https://github.com/longbridge/nsh/pull/8434) | rich_editor: Drop the undo events a small depth no longer counts | 跟进 | prosemirror-history 有同样的问题，keys.ts 的 historyPlugin 补上：depth 为 0、1 时丢掉的步骤不再留在内存里，depth: 0 不再被当成 100；40 组撤销/重做和官方程序相同，有单元测试 |
| [8435](https://github.com/longbridge/nsh/pull/8435) | rich_editor: Refuse an inverted range in the document model | 跟进 | 倒过来的范围：cut、deleteRange、insertContentAt 返回 false，dispatch 的步骤报 RangeError；原来 ProseMirror 会把中间的内容写两遍；有单元测试 |
| [8436](https://github.com/longbridge/nsh/pull/8436) | rich_editor: Fix crashes on list items directly in the document | 跟进 | prosemirror-schema-list 有同样的问题，新建 lists.ts：条目直接放在文档下时，拆分、提出、缩进不做也不报错（原来拆分会抛错、can 说能做）；列表退格键也加了判断；有单元测试 |
| [8443](https://github.com/longbridge/nsh/pull/8443) | rich_editor: Fix a crash wrapping a list item after a rule | 跟进 | lists.ts 的 wrapInList：前一个是分隔线这类接不起来的节点时返回 false（原来抛错）；有单元测试 |
| [8448](https://github.com/longbridge/nsh/pull/8448) | rich_editor: Fix lost text and broken tables in four edits | 跟进 | 四处中改了三处：关闭列表时只提出选中的那一条、选中的分隔线能提出来（commands.ts）；字数上限不把表情切成两半（count.ts）；图片输入规则一次提交长文字、替换选区时不丢后面的字（rules.ts）。贴到合并格子里原来就对，已加测试 |
| [8451](https://github.com/longbridge/nsh/pull/8451) | editor: Keep the selections on their text when `value` changes | 跟进 | 应用换 value 或 setValue 后选区跟着自己的文字，不从代理对中间分开（editor/model.ts 的 replaceAll） |
| [8452](https://github.com/longbridge/nsh/pull/8452) | data_table: Apply a selection given before its rows load | 跟进 | selection 在行、列加载之前给出时先等着，加载后选中；用户另选后不再等（base/table.ts） |
| [8468](https://github.com/longbridge/nsh/pull/8468) | diff_view: Preserve trailing spaces in patch paths | 跟进 | diff/patch.ts：文件头里路径末尾的空格保留 |
| [8469](https://github.com/longbridge/nsh/pull/8469) | scroll: Tell the end of a drag that something else ends | 跟进 | 拖到一半 scrollable 变成 false，或手势拿走滚动时，立刻报 onScrollDragEnd，抬手时不再报（input/scroll.ts 的 letGo）；有单元测试。应用在拖动中调 scrollTo 时，微信的拖动照旧，和官方网页版一样 |
| [8472](https://github.com/longbridge/nsh/pull/8472) | editor: Keep escaped commas and pipes in snippet choices | 跟进 | 代码片段选项里 \, 和 \\| 只在选项内转义，没有写完的占位符照原样插入（新文件 editor/snippet.ts） |
| [8479](https://github.com/longbridge/nsh/pull/8479) | diff_view: Preserve a/ and b/ directories in git diff --no-prefix | 跟进 | 用 --no-prefix 生成的补丁不再把第一层目录当前缀去掉 |
| [8504](https://github.com/longbridge/nsh/pull/8504) | combobox: Search for the whole text typed over the selected title | 跟进 | listbox.ts 的 Combobox 记住选中的标题，盖着它打的字整段算查询，接在后面打的只算新的部分；有单元测试（官方的输入和期望值） |
| [8508](https://github.com/longbridge/nsh/pull/8508) | rich_editor: Honor display: none on inline decorations | 跟进 | 装饰写 display: none 时那段文字不画、不占宽度，光标跨过去，退格删看得见的字并能接起两段（pieces.ts、view.ts）；有单元测试；方向键、Delete 部分不适用 |
| [8509](https://github.com/longbridge/nsh/pull/8509) | editor: Accept an inline completion one word at a time | 跟进 | presentInlineCompletion 给空文本时清除行内补全，换行统一成 \n；Ctrl+Right 逐词接受要按键，小程序收不到，未做 |
| [8530](https://github.com/longbridge/nsh/pull/8530) | editor: Skip an empty match at the end of a replacement | 跟进 | 正则空匹配（$、[ ]*$）逐个替换时每处只停一次（editor/index.ts 的 replace） |
| [8536](https://github.com/longbridge/nsh/pull/8536) | text_view: Size and place an app's image in a line by its own style | 跟进 | renderImage 的图片在文字里时，百分比宽度、verticalAlign 按应用写的那个视图算，外壳不占位置（无界面 Chrome 里量过，和官方测试的数值相同） |
| [8540](https://github.com/longbridge/nsh/pull/8540) | i18n: Lay an app out in the direction of the language it shows | 跟进 | 没有 setLocale 时，书写方向按文字实际显示的语言：用户语言里第一个有翻译的，都没有按英文，没有任何翻译按系统语言；addTranslations 后重算（env.ts、api/i18n.ts）；测试表照官方 |
| [8550](https://github.com/longbridge/nsh/pull/8550) | core: Support explicit radii in radial gradients | 跟进 | CSS 背景由浏览器支持显式半径；style/gradient.ts 里画布上的渐变照官方重写形状解析：圆的半径、closest/farthest、写错的不画、椭圆不画、重复圆环铺到最远的角；测试输入照官方 |
| [8565](https://github.com/longbridge/nsh/pull/8565) | diff_view: Reuse unchanged file headers and separators on updates | 跟进 | 差异视图的文件头、分隔行、说明在差异更新时留着原来的节点，只挪位置 |
| [8582](https://github.com/longbridge/nsh/pull/8582) | rich_editor: Preserve Markdown formatting at punctuation boundaries | 跟进 | markdown.ts 的 protect：格式以标点开头或结尾、旁边紧挨着字时，把那个字写成 &#N;，读回格式不丢；与官方程序对照相同，有单元测试 |
| [8595](https://github.com/longbridge/nsh/pull/8595) | rich_editor: Keep setTextSelection inside the document's text | 跟进 | setTextSelection 的位置越界时收进文字范围并返回 true（原来返回 false）；有单元测试 |
| [8596](https://github.com/longbridge/nsh/pull/8596) | rich_editor: Read Markdown beside CJK text as TextView does | 跟进 | 富文本读 Markdown 改用 TextView 的中文强调和网址规则（document/markdown.ts 的 gfmTree），单个 ~ 不再是删除线；有单元测试。官方同时改的“网址在代码、链接目的地里不算，网址末尾的星号不算进网址”在 document/cjk.ts，属于 text 组，这里没改 |
| [8600](https://github.com/longbridge/nsh/pull/8600) | slider: Keep small decimal steps from rounding to zero | 跟进 | numeric.ts：很小的步长（1e-10）不再当成误差取整为 0，步进和显示不用 1e-7 这样的写法；有单元测试 |
| [8601](https://github.com/longbridge/nsh/pull/8601) | editor: Keep unfinished snippet defaults and choices as written | 跟进 | 没写完的占位符里面完整的占位符保留，外层照原样（editor/snippet.ts） |
| [8602](https://github.com/longbridge/nsh/pull/8602) | diff_view: Skip unified diffs quoted in Git patch messages | 跟进 | 改名、复制、改权限的文件头按 git 的写法读，带引号和空格的路径也认得 |
| [8613](https://github.com/longbridge/nsh/pull/8613) | core: End a repeating gradient with its last period | 跟进 | 画布上的重复渐变按官方的 repeat_stops、cut_stops 铺开并在两头裁掉，末尾不再露出下一份；超出 0..100% 的停点也裁（以前会让 addColorStop 报错）；有单元测试 |
| [8645](https://github.com/longbridge/nsh/pull/8645) | web: Initialize view outline to 0 solid transparent for outline transitions | 跟进 | .v 和 .t 默认写 outline: 0 solid transparent，轮廓的过渡不再闪一下 3px 的文字颜色；没写颜色的轮廓补上 currentcolor（nsh-node/index.wxss、style/css.ts） |
| [8663](https://github.com/longbridge/nsh/pull/8663) | text_view: Put the images of a paragraph side by side | 跟进 | 一段或一格里的几张图片并排，放不下换行；行内图片用自己的大小，最宽和文字一样，百分比按文字宽度算（无界面 Chrome 里量过） |
| [8707](https://github.com/longbridge/nsh/pull/8707) | data_table: Copy cell ranges as HTML tables and keep pre-wrap in HTML | 跟进 | 富文本解析 HTML 时 pre-wrap 的块保留空白且不外漏（rich-editor/html.ts）；1x1 区域复制原文、最多 10 万行；HTML 剪贴板不适用，wx.setClipboardData 只能写纯文字 |
| [8708](https://github.com/longbridge/nsh/pull/8708) | editor: Let users pick a value from snippet choices | 跟进 | 占位符选项列出来可点选，编号相同的一起换、撤销一次还原，Tab 字符到下一处，失焦和只读时收起（editor/completion.ts）；上下键、Enter、Esc 在手机上收不到 |
| [8709](https://github.com/longbridge/nsh/pull/8709) | rich_editor: Preserve collapsible sections in Markdown | 跟进 | 新建 details.ts：装了折叠块扩展时，Markdown 读写 <details>/<summary>；6000 例对照只有 17 例不同（属性的引号没关上的残缺 HTML）；有单元测试 |
| [8754](https://github.com/longbridge/nsh/pull/8754) | js: Tell a removed responder after the update that removed it | 跟进 | 拿着手势的节点被去掉后，改动做完再调用一次 onResponderTerminate，去掉的节点不再收到触摸；原来不通知，还一直收到移动（input/responder.ts） |
| [8755](https://github.com/longbridge/nsh/pull/8755) | diff_view: List every file of a patch that Git would change | 跟进 | 提交信息里完整的差异算文件；路径按 git 去掉第一层目录（git 自己的各种前缀都一样去掉） |
| [8796](https://github.com/longbridge/nsh/pull/8796) | web: Serve Icon and the other exports the browser runtime lacked | 跟进 | 导出和官方清单逐个对过，不缺；对象和 symbol 作子节点改为不显示并警告一次，原来抛错（core/rt.ts）；Video、WebView 不放子节点 |
| [8808](https://github.com/longbridge/nsh/pull/8808) | command: Show the list's padding past the first and last rows | 跟进 | listbox.ts：露出最后一行时滚到底、露出第一行时滚到顶，列表两头的留白也露出来；有单元测试 |
| [8816](https://github.com/longbridge/nsh/pull/8816) | list: Keep a list at its end when a row arrives as its viewport grows | 跟进 | 视口变高时微信先把位置夹住再报，列表会误以为用户离开了末尾：现在先重新量视口再决定；用模拟的 scroll-view 复现（先报位置、后来新行）并测试，滚轮离开末尾不受影响 |
| [8823](https://github.com/longbridge/nsh/pull/8823) | core: Keep a list following its end after a scroll that moves nothing | 跟进 | 动画滚到已经在的位置时不再留着目标等滚动事件；动画停下后重新判断是否跟着末尾。以前动画 scrollToEnd 之后视口变矮，列表会停在旧位置；用模拟的 scroll-view 复现并测试 |
| [8862](https://github.com/longbridge/nsh/pull/8862) | listbox: Forget a scroll the close cut off when the list opens again | 跟进 | listbox.ts：等着滚动时列表关了又开，不滚到旧的那一行；再打开时点亮的还是上次那一行也重新滚过去；后一半有单元测试 |
| [8912](https://github.com/longbridge/nsh/pull/8912) | core: Keep interrupted animation velocity and recycled row positions | 跟进 | timing 走到一半被弹簧、衰减或自己的重新开始打断时，按曲线斜率算出速度接着走；stop()、播完、set() 之后速度为 0；测试输入照官方。回收行的部分：列表行没有位置动画，本来就一致 |
| [8927](https://github.com/longbridge/nsh/pull/8927) | picker: Know .jfif, .pjpeg, .pjp and .dib images by their names | 跟进 | 选取的文件按名字认得 .jfif、.pjpeg、.pjp、.jpe、.dib、.svgz、.heic、.heif、.tif（services/assets.ts 的 TYPES）；有单元测试 |
| [8953](https://github.com/longbridge/nsh/pull/8953) | rich_editor: Keep formatting across blank lines in Markdown | 跟进 | markdown.ts：格式里的空行写成 &#10;，格式不断开；与官方程序对照相同，有单元测试 |
| [8963](https://github.com/longbridge/nsh/pull/8963) | list: Ask again at the start when a page keeps the row count | 跟进 | 列表总数不变、前面来了新的一页、末尾去掉同样多的行时，onLoadMoreAtStart 再触发一次；太短的列表不再问（elements/list.ts 的 pageOnTop）；测试输入照官方 |
| [8968](https://github.com/longbridge/nsh/pull/8968) | core: Give what a slot passed on gets to the app's element | 跟进 | parts.ts 的 wire 和 rt.ts 的 share：插槽层层传下去时，角色、标签、状态、点击都落在应用的元素上，两边合并，组件的处理函数先运行，元素换掉或组件拿走时还给应用；有单元测试 |
| [8981](https://github.com/longbridge/nsh/pull/8981) | rich_editor: Write an image's width and height in getHTML() | 跟进 | starter.ts 的图片 toDOM 写出 width、height；有单元测试 |
| [8982](https://github.com/longbridge/nsh/pull/8982) | carousel: Keep the slide asked for among those at the end | 跟进 | carousel.ts：最后几张停在同一个位置时，要去的那一张到了还是它，不换成其中第一张、不重复通知；End、Home 在已经停在那里时不动。前者有单元测试，按键部分在 PC 微信上生效 |
| [8986](https://github.com/longbridge/nsh/pull/8986) | terminal: Move by tab stops for CSI I and CSI Z | 跟进 | terminal/vt.ts 支持 CSI I、CSI Z，按制表位前进、后退 |
| [9001](https://github.com/longbridge/nsh/pull/9001) | rich_editor: Keep replacements inside the search range | 跟进 | search.ts：replaceCurrent、replaceNext 只认完全在查找范围里的选中项；560 组查找替换与官方程序对照，替换结果相同；有单元测试 |
| [9002](https://github.com/longbridge/nsh/pull/9002) | editor: Preserve trailing text during multi-caret completion | 跟进 | 多光标补全的范围原来已逐处跟着文本走；补上端点反着给、越界，以及只替换应用给的范围（editor/completion.ts） |
| [9003](https://github.com/longbridge/nsh/pull/9003) | editor: Skip overlapping matches when adding a selection | 跟进 | 加选下一处、上一处只在已有选区之间的空当找，不再和选区重叠（editor/model.ts 的 occurrence） |
| [9004](https://github.com/longbridge/nsh/pull/9004) | data_table: Honor resized widths on growing columns | 跟进 | grow 列回写 onColumnResize 报的宽度后保持手动宽度，换成别的宽度才重新分（base/table-columns.ts） |
| [9006](https://github.com/longbridge/nsh/pull/9006) | touch: End the presses inside a responder granted on a move | 跟进 | 移动时外面的节点拿到手势，它自己和里面的按下到此为止：发 onPressUp，不再发 onPress、onLongPress；按下时就拿到的不变（responder.ts、touch.ts）；有单元测试。DataTable 列标题的拖动标记本来就在每次按下时清掉 |
| [9013](https://github.com/longbridge/nsh/pull/9013) | core: Add splitter accessibility role for resize handles | 跟进 | 分栏、停靠区、列宽手柄的角色由 adjustable 改成 splitter，view.ts 输出 aria-role=separator；有单元测试；本项目对所有角色都不发 aria-orientation |
| [9014](https://github.com/longbridge/nsh/pull/9014) | editor: Reuse ordered fold candidates when folding all regions | 跟进 | 官方是速度优化；本项目没有折叠遍历的速度问题，但 foldAll、foldLevel 的结果不同，已改为保留手动折叠、丢掉交叉的（editor/model.ts 的 addFolds） |
| [9017](https://github.com/longbridge/nsh/pull/9017) | dock: Give the dock across from an empty one its room back | 跟进 | dock/index.ts：对面的停靠区没有可见面板时不再占它的宽度；有单元测试（官方的 1000 宽、500 和 700） |
| [9064](https://github.com/longbridge/nsh/pull/9064) | editor: Match the Turkish i letters in the completion list | 跟进 | 补全匹配土耳其语 i/İ/ı/I，按打的那种写法排前；排序规则同官方（editor/model.ts 的 fuzzy） |
| [9065](https://github.com/longbridge/nsh/pull/9065) | list: Keep an animated scroll's target after a jump in the same update | 跟进 | “已经在目标位置”按同一次更新里瞬移之后的位置判断，先跳走再动画滚回来时目标不丢；有单元测试 |
| [7560](https://github.com/longbridge/nsh/pull/7560) | slider: Step onto adjacent valid values across a short last step | 跟进 | 滑块的键盘和读屏加减都按官方规则停在格子上，`max` 不在格子上也停得到，下一步回到相邻的格子（base/numeric.ts 的 stepBy）；有单元测试，数据取自官方用例 |
| [7809](https://github.com/longbridge/nsh/pull/7809) | command: Clear root focus when switching to searchable | 跟进 | Command 打开 searchable 后，根节点放掉键盘焦点，关掉后也不接着接按键（base/listbox.ts）；有单元测试。只在 PC 微信上有 |
| [8558](https://github.com/longbridge/nsh/pull/8558) | dock: Cancel a tab drag on Escape with modifiers held | 跟进 | 停靠区拖动标签时，Escape 连同任意修饰键都取消拖动（base/dock/index.ts）；有单元测试。只在 PC 微信上有 |

## 已经一致（86）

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
| [7940](https://github.com/longbridge/nsh/pull/7940) | web: Read a text's inline views in their place in the sentence | 已经一致 | 文字里的视图就写在那个位置（cli/wxml.ts 的 inline 模板），读屏按节点先后读；没有在真机读屏上验证 |
| [7951](https://github.com/longbridge/nsh/pull/7951) | text_view: Read lists with an open block right after a heading | 已经一致 | 绕开 Rust 解析库的毛病；本项目用 micromark，按官方 92 个用例跑过，结果符合 CommonMark（其中 16 个是官方库自己的偏差，不跟）；补了测试 |
| [7966](https://github.com/longbridge/nsh/pull/7966) | core: Settle list structure before queued row computations | 已经一致 | List.setItems 先去掉和挪动行，再换数据，行里的计算不会对着已经删掉的行跑 |
| [8008](https://github.com/longbridge/nsh/pull/8008) | menu: Leave the focus in an autoFocus input the choice made | 已经一致 | 菜单关上时，焦点还在里面才还给触发器；选中后应用把焦点给了别处就留在别处（core/focus.ts、base/menu.ts）；有单元测试 |
| [8012](https://github.com/longbridge/nsh/pull/8012) | core: Report the system's color scheme while the app forces another | 已经一致 | core/env.ts 里系统深浅色单独存，应用强制某个配色时照样更新，换回 system 立刻用系统现在的 |
| [8130](https://github.com/longbridge/nsh/pull/8130) | js: Cache intrinsic WeakRef and drop fetch borrow before deref | 已经一致 | realm/events.ts 和 realm/fetch.ts 不用 WeakRef，应用改全局变量影响不到 |
| [8131](https://github.com/longbridge/nsh/pull/8131) | js: Stop global AbortController and WeakRef overrides from forging AbortSignal aborts | 已经一致 | AbortSignal.any 直接用模块里的类和强引用（realm/events.ts），不读全局的 AbortController、WeakRef |
| [8135](https://github.com/longbridge/nsh/pull/8135) | rich_editor: Restore nested lists when undoing clear nodes or a heading | 已经一致 | 在嵌套的三种列表上对 8 条命令、65 种选区跑撤销和重做（1560 例），文档和选区与官方程序逐例相同；ProseMirror 的撤销本来就恢复嵌套 |
| [8156](https://github.com/longbridge/nsh/pull/8156) | js: Check and propagate QuickJS property exceptions in resource and sibling helpers | 已经一致 | 读属性时抛的错照 JavaScript 的规则传出来，没有要另外检查的引擎接口 |
| [8168](https://github.com/longbridge/nsh/pull/8168) | js: Keep the globals made on first use working when an app freezes or replaces them | 已经一致 | Buffer、crypto、process 等是 realm/index.ts 的模块变量，由打包器注入；应用冻结或改写全局变量影响不到 |
| [8186](https://github.com/longbridge/nsh/pull/8186) | terminal: Keep semicolons in the window title | 已经一致 | terminal/vt.ts 设置标题时本来就只切第一个分号，后面的分号都留在标题里；补了测试 |
| [8244](https://github.com/longbridge/nsh/pull/8244) | animation: Interpolate matching filter lists on Windows and Linux | 已经一致 | filter 的过渡由浏览器逐项插值；在无界面 Chrome 里从 blur(0) brightness(1) 到 blur(10px) brightness(2)，一半时是 blur(5px) brightness(1.5) |
| [8271](https://github.com/longbridge/nsh/pull/8271) | js: Pass on what reading animation and window options throws | 已经一致 | 动画选项的取值函数抛的错原样传出；用 interpolate、timing、LayoutAnimation 实际跑过 |
| [8310](https://github.com/longbridge/nsh/pull/8310) | core: Keep what a component was given in a view that is leaving | 已经一致 | 浮层、弹窗离场时内容一直挂在树上，动画结束才卸载（base/popup.ts 的 leaving），没有把内容先拿走的步骤 |
| [8311](https://github.com/longbridge/nsh/pull/8311) | core: Change the layout at once when the user asks for less motion | 已经一致 | 运行时的减少动态信号恒为 false（微信没有接口）；代码里减少动态时布局直接到位，进入动画和过渡都不播 |
| [8312](https://github.com/longbridge/nsh/pull/8312) | core: Drop a recycled cell's old content at once under a layout animation | 已经一致 | 列表的行不改给别的行用，离开屏幕的行直接清空；布局动画只有新节点的进入动画，没有离场动画，不会在新位置淡出旧内容 |
| [8330](https://github.com/longbridge/nsh/pull/8330) | audio: Let a sound play to its end when nothing holds it | 已经一致 | AudioPlayer 放在 players 集合里、Sound 的每次播放放在 voices 里，应用不再引用也播到结束 |
| [8339](https://github.com/longbridge/nsh/pull/8339) | transition: Animate between transform lists of different steps | 已经一致 | transform 的过渡由浏览器做，步数不同的按 CSS 规则补齐；在无界面 Chrome 里从 translate(0) 过渡到 translate(100px) scale(3)，一半时是 translate(50px) scale(2) |
| [8351](https://github.com/longbridge/nsh/pull/8351) | web: Run given source in sandboxed pages, and draw no javascript: links | 已经一致 | openUrl 拒绝 javascript: 等地址（services/access.ts 的 openDenied，实际跑过），视图的 href 不生成链接；沙盒 iframe 是网页版的 |
| [8357](https://github.com/longbridge/nsh/pull/8357) | updater: Restart into a downloaded package in place on iOS and Android | 已经一致 | 小程序不能下载代码：restartToPackage 拒绝并给 ERR_FEATURE_UNAVAILABLE_ON_PLATFORM（api/updater.ts），和官方不能换包时的错误码相同 |
| [8398](https://github.com/longbridge/nsh/pull/8398) | scroll: Report the last offset before the event that ends a scroll | 已经一致 | input/scroll.ts 的 tell() 在 onScrollDragEnd、onMomentumEnd、onScrollEnd 之前先补发还没报的 onScroll |
| [8433](https://github.com/longbridge/nsh/pull/8433) | rich_editor: Drop steps that map out of order and bound step maps | 已经一致 | prosemirror-transform 1.13.1 的 ReplaceAroundStep.map 已判断 gapFrom > gapTo，用官方的例子实跑返回 null；其余是官方内部映射表的越界处理 |
| [8457](https://github.com/longbridge/nsh/pull/8457) | fetch: On macOS and iOS, keep responses with credentials out of the disk cache, make credentials: "omit" work, and give embedded apps stores of their own | 已经一致 | 微信的请求不自动留 Cookie，credentials:"omit" 本来就是这样，应用自己写的 Cookie、Authorization 照发；磁盘缓存是苹果平台的 |
| [8460](https://github.com/longbridge/nsh/pull/8460) | docs: Say where a fling past the last snap offset goes | 已经一致 | 只是说明：滑过最后一个吸附点会停到内容末尾，网页版除外；snapTarget 的做法和网页版一样，停下后回到最近的吸附点 |
| [8525](https://github.com/longbridge/nsh/pull/8525) | core: Take an `aspectRatio` height from the width its maximum leaves | 已经一致 | aspect-ratio 由浏览器排版；在无界面 Chrome 里 width 300、maxWidth 100、aspectRatio 2 的高度是 50 |
| [8594](https://github.com/longbridge/nsh/pull/8594) | emoji_picker: Choose an emoji on the first tap with the keyboard up | 已经一致 | 表情的点击走微信 tap，键盘开着时第一次点就触发 onPress；键盘会不会收起由微信决定，没有在真机上验证 |
| [8605](https://github.com/longbridge/nsh/pull/8605) | data_table: Press a cell's button beside a view with its own pointerEvents | 已经一致 | 表格没有套在 pointerEvents none 里，none 只写在叠在旁边的浮层上（base/table.ts），格子里的按钮自己收点按；有单元测试 |
| [8648](https://github.com/longbridge/nsh/pull/8648) | macos: Give headings their accessibilityLevel, and TextView's Markdown headings theirs | 已经一致 | text-view/index.ts 的 Markdown 标题已带 role=header 和 accessibilityLevel；但级别没有发到 WXML（cli/wxml.ts 没有 aria-level），读屏读不出级别；macOS 部分不适用 |
| [8671](https://github.com/longbridge/nsh/pull/8671) | core: Keep a component's values until the cleanups inside it ran | 已经一致 | 修的是 Rust 的 signal 在 cleanup 里已经释放而崩溃，官方说明 TSX 不受影响；core/reactive.ts 的值是普通对象，归属释放后仍能读写 |
| [8672](https://github.com/longbridge/nsh/pull/8672) | fetch: Send a Blob or File body without copying its bytes | 已经一致 | Blob 请求体直接用它的字节，不整份复制（realm/fetch.ts） |
| [8676](https://github.com/longbridge/nsh/pull/8676) | overlay: Place an overlay beside its zoomed anchor as large as it shows | 已经一致 | 浮层按 boundingClientRect 量到的锚点定位，已经含滚动区的缩放 |
| [8682](https://github.com/longbridge/nsh/pull/8682) | core: Press what opens out of a box laid out on its own | 已经一致 | 按下由 WebView 命中，超出上级范围的内容照样收到，再沿节点树找能点的；没有按区域剪枝的命中计算 |
| [8710](https://github.com/longbridge/nsh/pull/8710) | scroll: Keep a focused view clear of the content inset | 已经一致 | "nearest" 避开 contentInset 只在自绘平台和 iOS，官方在安卓和网页版不避开；reveal() 和网页版一样 |
| [8721](https://github.com/longbridge/nsh/pull/8721) | picker: Give a picked movie its own type, not image/heic | 已经一致 | pickImages 只能选图片，类型来自 getImageInfo；pickFiles 按文件名定类型，影片不会是 image/heic |
| [8742](https://github.com/longbridge/nsh/pull/8742) | style: Declare "auto" for minWidth and minHeight | 已经一致 | min-w-auto、min-h-auto 和 minWidth: "auto" 原样输出成 CSS；类型来自官方的声明文件 |
| [8744](https://github.com/longbridge/nsh/pull/8744) | syntax: Color JSON keys as attributes, apart from string values | 已经一致 | code/index.ts 里 highlight.js 的 attr 本来就映射成属性色，JSON 的键和文字的值颜色不同；用官方用例补了测试 |
| [8745](https://github.com/longbridge/nsh/pull/8745) | android: Apply lineHeight to multiline inputs | 已经一致 | lineHeight 写进 textarea 的样式，一行的最小高度也按它算（elements/input.ts） |
| [8747](https://github.com/longbridge/nsh/pull/8747) | core: Carry a follower's hit area to every view around it | 已经一致 | 按下由 WebView 命中，超出上级范围的内容照样收到，再沿节点树找能点的；没有按区域剪枝的命中计算 |
| [8751](https://github.com/longbridge/nsh/pull/8751) | core: Let a member's cleanup use its group's values, in a when too | 已经一致 | 修的是 Rust 的 signal 在 cleanup 里已经释放而崩溃，官方说明 TSX 不受影响；core/reactive.ts 的值是普通对象，归属释放后仍能读写 |
| [8762](https://github.com/longbridge/nsh/pull/8762) | android: Insert the line break a soft keyboard types in an input that submits | 已经一致 | textarea 的键盘确认键走 bindconfirm，键入的换行走 input 事件：submitBehavior 为 submit 时换行留在文字里，不触发 onSubmit |
| [8795](https://github.com/longbridge/nsh/pull/8795) | web: Hold a cell stuck to the right at the viewport's right | 已经一致 | 钉在右边的单元格用微信 WebView 自己的 position: sticky，没有另外算位置 |
| [8818](https://github.com/longbridge/nsh/pull/8818) | collapsible: Show content changed while closed at its new places as it opens | 已经一致 | disclosure.ts 展开时只改高度，内容由浏览器排版，没有要更新的旧位置（读代码得出，没有在浏览器里实测） |
| [8829](https://github.com/longbridge/nsh/pull/8829) | web: Preserve border overlay transitions when toggling overflow clipping | 已经一致 | 边框写在视图自己的样式上，没有另一层，切换 overflow 不会打断圆角的过渡 |
| [8835](https://github.com/longbridge/nsh/pull/8835) | fs: Write files of up to 64 MiB with writeFile | 已经一致 | node/fs.ts 的 writeFile 没有自己的大小上限（归 js 组），只受微信的配额限制 |
| [8836](https://github.com/longbridge/nsh/pull/8836) | data_table: Keep a column resize going when the app gives the width back | 已经一致 | 应用回写列宽时拖动本来就接着走（base/table.ts 调宽手柄按列序号留住）；加了单元测试，并补上列换掉后停止拖动 |
| [8867](https://github.com/longbridge/nsh/pull/8867) | js: Upgrade quickjs-jit to 0.15.4 | 已经一致 | 引擎升级不适用；其中 Buffer 按 2^64 这样的位置读会抛 RangeError，这里用 DataView，本来如此 |
| [8878](https://github.com/longbridge/nsh/pull/8878) | list: Keep the rows being read when taller rows replace others above | 已经一致 | 列表按行的 key 记住正在看的行，上面的行量出新高度后跟着改滚动位置；照官方的例子（一行换成三行更高的）加了单元测试，正在看的行不动 |
| [8896](https://github.com/longbridge/nsh/pull/8896) | core: Mount components in order when they take their root's kind | 已经一致 | 节点的先后来自 children 数组，组件的根是什么类型都不会重新插入 |
| [8924](https://github.com/longbridge/nsh/pull/8924) | input: Add Latin keyboard hint for ASCII-first fields on mobile | 已经一致 | "ascii-capable" 落到普通文字键盘，和官方网页版的说明一样；微信没有只出拉丁字母的键盘 |
| [9021](https://github.com/longbridge/nsh/pull/9021) | js: Keep AbortSignal.any signals alive while they have listeners | 已经一致 | 来源强引用跟随者（realm/events.ts 的 _followers），有监听的信号不会被回收；强制回收后实际跑过 |
| [9040](https://github.com/longbridge/nsh/pull/9040) | rich_editor: Give long code its colors when its text or its language changes meanwhile | 已经一致 | 这里着色是同步算的（view.ts 的 colorsOf），语法加载好后按当时的语言和文字重算；实跑 3000 行代码：加载途中从 js 换成 python、再改字，颜色都对 |
| [9053](https://github.com/longbridge/nsh/pull/9053) | editor: Leave the hidden input where it is while the text scrolls | 已经一致 | 隐藏输入框放在滚动内容里，位置只随光标和排版变，滚动时不更新（editor/index.ts 的 input）；只看了代码，没有真机验证 |
| [8399](https://github.com/longbridge/nsh/pull/8399) | scroll: Leave a focused view that fills the viewport in place | 已经一致 | 焦点移到的视图用 nearest 对齐滚进来，已经盖满可视区的不动（input/scroll.ts 的 reveal）；读代码得出，没有实测 |
| [8494](https://github.com/longbridge/nsh/pull/8494) | core: Notice when menu items leave the tree together | 已经一致 | 菜单每次打开都按当前的节点重新排项，关上再打开后用方向键从末一项往上走正常；有单元测试 |
| [8505](https://github.com/longbridge/nsh/pull/8505) | calendar: Keep the keyboard on the days when a JS matcher disables one | 已经一致 | 匹配函数同步得到结果，方向键直接跳过禁用的日子，焦点留在日子上（base/calendar.ts）；有单元测试 |
| [8587](https://github.com/longbridge/nsh/pull/8587) | web: Reach sticky rows in their place with Tab | 已经一致 | 焦点顺序由平台按节点树走，不看 DOM，吸顶的行在自己的位置上（core/focus.ts）；读代码得出，没有实测 |
| [8607](https://github.com/longbridge/nsh/pull/8607) | web: Keep the focus in a row that sticks, and let Shift+Tab leave the page | 已经一致 | 焦点记在节点上，行变成吸顶时不会丢；没有浏览器焦点（core/focus.ts）；读代码得出，没有实测 |
| [8779](https://github.com/longbridge/nsh/pull/8779) | overlay: Keep an overlay after a list's last row in the Tab order | 已经一致 | 没有锚点的浮层按节点树排在列表后面，有锚点的接在锚点后面（core/focus.ts 的 stops）；接在锚点后面有单元测试，列表后面的读代码得出 |

## 不适用（353）

### 小程序没有这个能力，或手机上不会发生

| PR | 提交 | 结论 | 依据 |
| --- | --- | --- | --- |
| [7508](https://github.com/longbridge/nsh/pull/7508) | text: Show the full text of truncated text on hover | 不适用 | 鼠标悬停 |
| [7541](https://github.com/longbridge/nsh/pull/7541) | color_picker: Ignore screen color pick when disabled while pending | 不适用 | 屏幕取色 |
| [7556](https://github.com/longbridge/nsh/pull/7556) | web_view: Open pages of a URL scheme the app serves | 不适用 | 界面里的 `WebView` |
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
| [7917](https://github.com/longbridge/nsh/pull/7917) | rich_editor: Pass an unused Escape on to the app's shortcut | 不适用 | 富文本没用上的 Escape 交给应用；编辑器有焦点时输入框也有焦点，微信不报告按键 |
| [7990](https://github.com/longbridge/nsh/pull/7990) | rich_editor: Pass unused shortcuts on to the app's bindings | 不适用 | 富文本没用上的快捷键交给应用；编辑器有焦点时输入框也有焦点，微信不报告按键 |
| [7907](https://github.com/longbridge/nsh/pull/7907) | text_view: Copy typeset display formula blocks as their TeX source | 不适用 | 只改复制公式得到的 TeX 和 Web 平台的选区；选中文字的复制由微信做，得到纯文本，不经过 Markdown |
| [7983](https://github.com/longbridge/nsh/pull/7983) | core: Draw the texts of an inline view again when it is shown | 不适用 | 官方自绘文字的重画和旧页面图层的释放先后；小程序里显示由 WebView 完成 |
| [7986](https://github.com/longbridge/nsh/pull/7986) | core: Show the next page before the old one is freed | 不适用 | 官方自绘文字的重画和旧页面图层的释放先后；小程序里显示由 WebView 完成 |
| [8013](https://github.com/longbridge/nsh/pull/8013) | input: Add spellCheck to Input, separate from autoCorrect | 不适用 | spellCheck 是拼写检查的下划线；微信的 input、textarea 没有这个属性，传了不起作用，和 autoCorrect 一样 |
| [8029](https://github.com/longbridge/nsh/pull/8029) | rich_editor: Close the dialog around an editor on an unused Escape | 不适用 | 富文本没用上的 Escape 交给外层弹窗；编辑器有焦点时输入框也有焦点，微信不报告按键 |
| [8037](https://github.com/longbridge/nsh/pull/8037) | core: Keep the focus ring of views far along a nested scroll view outside | 不适用 | 系统键盘焦点环在嵌套滚动区里的裁剪；小程序的视图没有系统焦点环，只有应用写的 focus-visible 样式 |
| [8042](https://github.com/longbridge/nsh/pull/8042) | Show a horizontal I-beam for `cursor: vertical-text` | 不适用 | cursor: vertical-text 的指针样子；触摸屏没有指针，cursor-* 不输出 |
| [8043](https://github.com/longbridge/nsh/pull/8043) | keymap: Keep the keys of the main window's focus in that window | 不适用 | 多个窗口之间的快捷键归属；小程序只有一个窗口 |
| [8076](https://github.com/longbridge/nsh/pull/8076) | shader: Keep the default cross-fade from darkening over transparency | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [8109](https://github.com/longbridge/nsh/pull/8109) | keymap: Keep the forFocus keys of a window's view in that window | 不适用 | 几个窗口之间 forFocus 快捷键的归属；小程序只有一个窗口，forFocus 本身在 PC 微信上生效 |
| [8152](https://github.com/longbridge/nsh/pull/8152) | text_view: Copy a short header row as a full one | 不适用 | 只改复制表格得到的 Markdown，复制由微信做 |
| [8182](https://github.com/longbridge/nsh/pull/8182) | text_view: Keep a copied list tight around a nested list | 不适用 | 只改复制嵌套列表得到的 Markdown，复制由微信做 |
| [8183](https://github.com/longbridge/nsh/pull/8183) | text_view: Keep spaces outside copied emphasis marks | 不适用 | 只改复制强调文字得到的 Markdown，复制由微信做 |
| [8184](https://github.com/longbridge/nsh/pull/8184) | text_view: Keep highlight colors and image sizes when copying | 不适用 | 只改复制高亮颜色和图片大小得到的 Markdown，复制由微信做 |
| [8185](https://github.com/longbridge/nsh/pull/8185) | text_view: Keep copied line breaks inside table cells and headings | 不适用 | 只改复制格子和标题里换行得到的 Markdown，复制由微信做 |
| [8190](https://github.com/longbridge/nsh/pull/8190) | terminal: Send the control bytes for Space, slash and underscore | 不适用 | Ctrl+空格等组合键发给终端的字节；终端的按键走输入框，输入框有焦点时微信不报告按键 |
| [8192](https://github.com/longbridge/nsh/pull/8192) | input: Keep vowel signs and Hangul finals with their letters | 不适用 | 官方自绘输入框的光标移动；输入框由微信处理。代码编辑器的分字已经按 \p{M} 带上元音符号，单独写的韩文字母（非完整音节）没有合并 |
| [8236](https://github.com/longbridge/nsh/pull/8236) | popup: Settle open and closing popups when Reduce Motion turns on | 不适用 | 微信没有“减弱动态效果”的接口，env.ts 的 reduceMotion 恒为 false，不会中途打开 |
| [8260](https://github.com/longbridge/nsh/pull/8260) | selection: Select and copy the texts of a page that have no view | 不适用 | 选中没有原生视图的文字（合并绘制的文字）；小程序里每段文字都是真的节点 |
| [8284](https://github.com/longbridge/nsh/pull/8284) | webview: Hold downloads to the web view's allowNavigation and allowOrigin | 不适用 | WebView 组件的隐私模式、权限、下载、请求和 javascript: 地址；写在界面里的 WebView 显示为空，不装任何地址 |
| [8287](https://github.com/longbridge/nsh/pull/8287) | websocket: Keep the app running while a peer floods frames or takes none | 不适用 | 官方原生 WebSocket 的线程；这里由微信收发 |
| [8321](https://github.com/longbridge/nsh/pull/8321) | webview: Say what incognito web views share on Windows | 不适用 | WebView 组件的隐私模式、权限、下载、请求和 javascript: 地址；写在界面里的 WebView 显示为空，不装任何地址 |
| [8322](https://github.com/longbridge/nsh/pull/8322) | webview: Hold a Rust app's web views to the capabilities it declares | 不适用 | WebView 组件的隐私模式、权限、下载、请求和 javascript: 地址；写在界面里的 WebView 显示为空，不装任何地址 |
| [8366](https://github.com/longbridge/nsh/pull/8366) | webview: Say that Windows may send a refused page's request | 不适用 | WebView 组件的隐私模式、权限、下载、请求和 javascript: 地址；写在界面里的 WebView 显示为空，不装任何地址 |
| [8385](https://github.com/longbridge/nsh/pull/8385) | storage: Take removed values off the disk soon after they are removed | 不适用 | 官方存储文件的落盘方式；小程序用微信的 Storage，归 js 组 |
| [8396](https://github.com/longbridge/nsh/pull/8396) | scroll: Let a touchpad scroll's first points pick its view | 不适用 | 鼠标、滚轮、触摸板的行为，小程序里是触摸滚动，由 scroll-view 处理：触摸板开头几个点选哪个滚动区 |
| [8397](https://github.com/longbridge/nsh/pull/8397) | scroll: Pick the view a key scrolls as a wheel does | 不适用 | 鼠标、滚轮、触摸板的行为，小程序里是触摸滚动，由 scroll-view 处理：按键滚哪个滚动区 |
| [8403](https://github.com/longbridge/nsh/pull/8403) | storage: Rewrite the file in steps after a removal | 不适用 | 官方存储文件的落盘方式；小程序用微信的 Storage，归 js 组 |
| [8420](https://github.com/longbridge/nsh/pull/8420) | core: List the animated transform operands as unitless | 不适用 | 只在官方的单位检查清单里加一行 |
| [8432](https://github.com/longbridge/nsh/pull/8432) | rich_editor: Drag to select whole words and paragraphs | 不适用 | 双击、三击后按住拖动扩大选区是鼠标手势；小程序的编辑器用选区两端的手柄调整，没有按住拖选 |
| [8456](https://github.com/longbridge/nsh/pull/8456) | webview: Let only the page read what its URL scheme serves | 不适用 | WebView 组件的隐私模式、权限、下载、请求和 javascript: 地址；写在界面里的 WebView 显示为空，不装任何地址 |
| [8470](https://github.com/longbridge/nsh/pull/8470) | scroll: Give a view switched on under resting fingers its whole gesture | 不适用 | 触控板的手指停着时打开滚动，只涉及 macOS、Linux 和 GPUI |
| [8471](https://github.com/longbridge/nsh/pull/8471) | core: Fix a panic when a long view's tooltip or input scroll bar is replaced | 不适用 | 自绘平台上长文字的 tooltip 和输入框滚动条被替换时崩溃；输入框由微信画，没有悬停提示 |
| [8477](https://github.com/longbridge/nsh/pull/8477) | keymap: Keep forFocus keys bound at mount in the first window | 不适用 | 几个窗口之间 forFocus 快捷键的归属；小程序只有一个窗口，挂载时绑的 forFocus 快捷键在 PC 微信上生效 |
| [8484](https://github.com/longbridge/nsh/pull/8484) | input: Keep a scroll on the onWheel listener that observes its start | 不适用 | 鼠标、滚轮、触摸板的行为，小程序里是触摸滚动，由 scroll-view 处理：onWheel 不触发 |
| [8490](https://github.com/longbridge/nsh/pull/8490) | core: Tell file drags their moves and modifier keys | 不适用 | 文件拖放只在桌面和网页有；onFileDrag* 传进来不报错，也不会调用 |
| [8499](https://github.com/longbridge/nsh/pull/8499) | text_view: Check oversized TeX by key in the formula cache test | 不适用 | 只改公式缓存的测试 |
| [8529](https://github.com/longbridge/nsh/pull/8529) | term: Send the mouse to a program that tracks it | 不适用 | 鼠标上报给终端里的程序；官方对手指触摸也不上报，手机上只有触摸 |
| [8531](https://github.com/longbridge/nsh/pull/8531) | core: Drop a drag only where the views around the destination show it | 不适用 | 系统拖放的落点；小程序没有 onDrop 这一类的拖放 |
| [8533](https://github.com/longbridge/nsh/pull/8533) | core: Cancel a drag on Escape with modifiers held | 不适用 | 按 Escape 取消系统拖放；本项目没有系统拖放 |
| [8559](https://github.com/longbridge/nsh/pull/8559) | text: Make a headless line as tall as the views in it | 不适用 | 无界面测试里一行的高度；文字由 WebView 排版 |
| [8562](https://github.com/longbridge/nsh/pull/8562) | js: Skip unchanged window state, title bar and focus signals | 不适用 | 桌面窗口的状态信号；这里 windowState 总是 null |
| [8599](https://github.com/longbridge/nsh/pull/8599) | gpu: Draw GPU views on Android phones without Vulkan | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [8609](https://github.com/longbridge/nsh/pull/8609) | core: End the hover of a view whose class stopped reading it | 不适用 | 悬停状态的结束；触摸屏没有悬停 |
| [8611](https://github.com/longbridge/nsh/pull/8611) | network: Use the proxy set in Windows for fetch, images and the updater | 不适用 | Windows 的系统代理；小程序的请求由微信发 |
| [8612](https://github.com/longbridge/nsh/pull/8612) | scroll: Read right-to-left scroll views, and rows on Linux and macOS, from the right on desktop | 不适用 | 官方各桌面后端按左边缘排先后；本项目的 Tab 按节点树走，和书写方向无关，读屏按微信自己的顺序 |
| [8615](https://github.com/longbridge/nsh/pull/8615) | tooltip: Wait for the pointer's own move | 不适用 | tooltip 等鼠标自己移动才出现；触摸屏没有悬停，本项目的 Tooltip 只由 open 控制 |
| [8636](https://github.com/longbridge/nsh/pull/8636) | core: Drop two needless conversions in the list tests | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8668](https://github.com/longbridge/nsh/pull/8668) | button: Say how a button that is off keeps the focus | 不适用 | 只改 Button 关闭时键盘焦点的文档说明，没有行为改动 |
| [8683](https://github.com/longbridge/nsh/pull/8683) | layout_animation: Finish a removal's animation when its views are deleted meanwhile | 不适用 | LayoutAnimation 的 delete 动画；这里去掉的视图直接消失，没有这个动画 |
| [8758](https://github.com/longbridge/nsh/pull/8758) | webview: Refuse javascript: sources, and post web messages to the app's HTML only | 不适用 | WebView 组件的隐私模式、权限、下载、请求和 javascript: 地址；写在界面里的 WebView 显示为空，不装任何地址 |
| [8771](https://github.com/longbridge/nsh/pull/8771) | core: Keep an audio test from racing the file it writes | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8806](https://github.com/longbridge/nsh/pull/8806) | core: Get the Core workflow past the tests of #8671 | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8849](https://github.com/longbridge/nsh/pull/8849) | text_view: Keep URLs whole where a plugin turns tables off | 不适用 | 插件关掉表格语法时的网址；本项目的 TextView 没有能改语法的插件 |
| [8887](https://github.com/longbridge/nsh/pull/8887) | text_view: Keep a sized image after a hard break in its paragraph | 不适用 | 只改复制带大小的图片得到的 Markdown，复制由微信做 |
| [8894](https://github.com/longbridge/nsh/pull/8894) | js: Keep the frame time test from failing on a busy machine | 不适用 | 只改官方的测试 |
| [8906](https://github.com/longbridge/nsh/pull/8906) | gpu: Stop the clock when an animation ends between two frames | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [8935](https://github.com/longbridge/nsh/pull/8935) | core: Keep a window's own title bar at an embedding app's UI scale | 不适用 | 桌面窗口自己画的标题栏的缩放 |
| [8936](https://github.com/longbridge/nsh/pull/8936) | runtime: Let an app claim mailto links | 不适用 | 系统里登记的地址协议（Windows 打开链接、认领 mailto）；小程序不能登记协议 |
| [8994](https://github.com/longbridge/nsh/pull/8994) | title_bar: Add app padding to window control insets | 不适用 | 给桌面窗口按钮留的左右边距加上应用的 padding；小程序没有窗口按钮，TitleBar 不预留左右，应用的 padding 照常生效 |
| [8998](https://github.com/longbridge/nsh/pull/8998) | core: Skip shader transitions when reduce_motion is enabled | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [8999](https://github.com/longbridge/nsh/pull/8999) | core: Allow reactive bindings for ShaderView duration and fallback | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [9016](https://github.com/longbridge/nsh/pull/9016) | rich_editor: Stop at the requested word edge when moving by word | 不适用 | 按词移动光标；编辑器有焦点时输入框也有焦点，微信不报告按键 |
| [9029](https://github.com/longbridge/nsh/pull/9029) | core: Start shader transitions with the props set after their value | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [9036](https://github.com/longbridge/nsh/pull/9036) | core: Compile the core once for the tests' text engines | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [9060](https://github.com/longbridge/nsh/pull/9060) | terminal: Send the Insert key to the program | 不适用 | Insert 键发给终端的字节；终端的按键走输入框，输入框有焦点时微信不报告按键 |
| [9066](https://github.com/longbridge/nsh/pull/9066) | time_field: Cross the AM/PM boundary when stepping the hour at 12 | 不适用 | 时间框用上下键步进跨上午下午；本项目的 TimeField 是输入框，有焦点时微信不报告按键，也没有步进 |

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
| [7875](https://github.com/longbridge/nsh/pull/7875) | web: Keep multi-line text selection steady when dragging beside runs | 不适用 | 官方网页版自己分段画文字，才要稳住选区；这里文字由微信的 text 组件选中，触摸屏也没有鼠标拖选 |
| [7995](https://github.com/longbridge/nsh/pull/7995) | web: Release compositor layers for small canvas icons at rest | 不适用 | 只涉及 Chromium 给小画布留的合成层，是显存问题；小程序的画布不能换成图片 |
| [8001](https://github.com/longbridge/nsh/pull/8001) | web: Join cursive letters across styled runs | 不适用 | 官方网页版自己分段量字，才要补连写；这里排版由微信的 WebView 做 |
| [8030](https://github.com/longbridge/nsh/pull/8030) | web: Paint tinted images in shader pictures | 不适用 | 着色器读界面画面用的：小程序没有着色器 |
| [8301](https://github.com/longbridge/nsh/pull/8301) | web: Activate extensions shipped with a web app | 不适用 | 小程序不能加载外来的代码，扩展包一个也没有（api/extensions.ts） |
| [8302](https://github.com/longbridge/nsh/pull/8302) | web: Load the WebGPU drawing backend on the first GPU view | 不适用 | 小程序没有 WebGPU |
| [8473](https://github.com/longbridge/nsh/pull/8473) | web: Give a web view's page the keyboard on focus() | 不适用 | 小程序的 web-view 占满整页，没有给里面网页焦点的接口 |
| [8480](https://github.com/longbridge/nsh/pull/8480) | web: Let a web view's page fill the screen and write the clipboard | 不适用 | 全屏和剪贴板的权限由微信的 web-view 管，没有可写的属性 |
| [8485](https://github.com/longbridge/nsh/pull/8485) | web: Close what is open on Escape and on a press in a web view's page | 不适用 | 在 WebView 的页面里按 Escape、点按时关掉浮层；写在界面里的 WebView 在小程序里显示为空。页面自己的浮层在 PC 微信上按 Escape 会关 |
| [8500](https://github.com/longbridge/nsh/pull/8500) | web: Hold a web view's navigations to webview.hosts | 不适用 | web-view 能打开的域名由小程序后台的业务域名管；这里的跳转没有接口可以拦 |
| [8501](https://github.com/longbridge/nsh/pull/8501) | web: Show a web view's new source when it comes before the first page | 不适用 | iframe 换地址时 Chrome 的问题；小程序用微信的 web-view |
| [8541](https://github.com/longbridge/nsh/pull/8541) | web: Give random bytes to the Rust crates of every web app | 不适用 | 给网页应用里的 Rust 包用；小程序不跑 Rust |
| [8549](https://github.com/longbridge/nsh/pull/8549) | web: Preserve filters in shader pictures | 不适用 | 着色器读界面画面用的：小程序没有着色器 |
| [8552](https://github.com/longbridge/nsh/pull/8552) | web: Take the whole screen back for an alert or a dialog | 不适用 | 浏览器全屏元素和弹窗的关系；小程序的弹窗和 web-view 不在同一页 |
| [8579](https://github.com/longbridge/nsh/pull/8579) | web: Delete the web view hosts test's profile with `rm`, not `rmSync` | 不适用 | 只改官方的测试 |
| [8608](https://github.com/longbridge/nsh/pull/8608) | web: Read a right-to-left horizontal scroll view from its right | 不适用 | 官方网页后端按左边缘排先后；本项目的 Tab 按节点树走，和书写方向无关，读屏和选中文字按微信自己的顺序 |
| [8623](https://github.com/longbridge/nsh/pull/8623) | web: Keep the focus in an app of another origin when an alert opens | 不适用 | 应用嵌在别的网页的 iframe 里才有 |
| [8666](https://github.com/longbridge/nsh/pull/8666) | web: Keep scroll bars on the edge of a view that zooms in | 不适用 | 官方网页版自己画的滚动条的位置；这里滚动条由微信显示 |
| [8718](https://github.com/longbridge/nsh/pull/8718) | web: Keep an app's focus while its host lifts the iframe for an alert | 不适用 | 应用嵌在别的网页的 iframe 里才有 |
| [8735](https://github.com/longbridge/nsh/pull/8735) | web: Find the visible part of a nested scroll view in one pass | 不适用 | 同上，只是更快 |
| [8787](https://github.com/longbridge/nsh/pull/8787) | web: Keep a built-in scroll bar on its view's edge after a view around it moves | 不适用 | 官方网页版自己画的滚动条的位置；这里滚动条由微信显示 |
| [8841](https://github.com/longbridge/nsh/pull/8841) | web: Run the engine for a test's host message on an idle page | 不适用 | 只改官方的测试工具 |
| [8853](https://github.com/longbridge/nsh/pull/8853) | web: Wait for the files in the image browser test | 不适用 | 只改官方的测试 |
| [8881](https://github.com/longbridge/nsh/pull/8881) | web: Keep the number of history entries when a reload shows fewer pages | 不适用 | 浏览器的历史记录；小程序没有地址栏和重新加载 |
| [8938](https://github.com/longbridge/nsh/pull/8938) | web: Keep a press on a link as its hover style draws it again | 不适用 | 鼠标悬停时重画链接丢了按下；触摸屏没有悬停 |
| [8943](https://github.com/longbridge/nsh/pull/8943) | web: Let the embedding page handle the URLs an app opens | 不适用 | 给嵌入应用的网页用的接口；应用调用的 openUrl 不变 |
| [8992](https://github.com/longbridge/nsh/pull/8992) | web: Hold images, videos and sounds to the declared hosts in the page's policy | 不适用 | 网页的 Content-Security-Policy；小程序的图片、音视频由 services/access.ts 和小程序后台的域名管 |
| [8996](https://github.com/longbridge/nsh/pull/8996) | web: Place spinbutton role and range attributes on the input field | 不适用 | 微信只能把读屏属性写在 input 组件的外层，放不到里面真正的输入框；这里外层只写名字，没有写角色，不会读成两个元素 |
| [8997](https://github.com/longbridge/nsh/pull/8997) | web: Disable backdrop filters under prefers-reduced-transparency | 不适用 | 只有 Chromium 认这个媒体查询，安卓系统没有这项设置，iOS 的 WebKit 不认 |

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
| [7741](https://github.com/longbridge/nsh/pull/7741) | core: blocking carries the engine's context to its thread | 不适用 | 只有 Rust 应用用得到（blocking 的线程、JsObject 宏） |
| [7872](https://github.com/longbridge/nsh/pull/7872) | text_view: Cache parsed static Markdown | 不适用 | 缓存解析好的静态 Markdown，只改速度，显示不变 |
| [7960](https://github.com/longbridge/nsh/pull/7960) | text: Typeset a text shrunk to fit at fewer scales | 不适用 | 官方文字排版引擎的速度和写法；文字由 WebView 排版 |
| [8000](https://github.com/longbridge/nsh/pull/8000) | text: Keep a text's measurements when only its hidden letters change | 不适用 | 官方文字排版引擎的速度和写法；文字由 WebView 排版 |
| [8034](https://github.com/longbridge/nsh/pull/8034) | js: Guard host entry points against a retired context | 不适用 | QuickJS 上下文释放后的保护 |
| [8059](https://github.com/longbridge/nsh/pull/8059) | core: Compile with taffy features another crate turns on | 不适用 | 官方引擎的编译选项、内存和缓存键，应用看不出区别 |
| [8069](https://github.com/longbridge/nsh/pull/8069) | svg: Upgrade resvg to 0.51 | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8074](https://github.com/longbridge/nsh/pull/8074) | image: Keep a decoded file's stamp when its bytes are evicted | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8084](https://github.com/longbridge/nsh/pull/8084) | svg: Limit what the XML and CSS parsers repeat | 不适用 | 官方自己的 SVG 解析器；这里 SVG 由微信解码 |
| [8086](https://github.com/longbridge/nsh/pull/8086) | svg: Bound the time and memory an SVG's fonts take | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8128](https://github.com/longbridge/nsh/pull/8128) | js: Keep values alive and sizes bounded where app code runs inside a call | 不适用 | QuickJS 里值的释放和 Rust 侧的内存上限 |
| [8133](https://github.com/longbridge/nsh/pull/8133) | svg: Draw deeply nested documents without overflowing the stack | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8148](https://github.com/longbridge/nsh/pull/8148) | calendar: Show a value at the end of the dates without a panic | 不适用 | 官方是 Rust chrono 到日期上限时 panic；本项目用 Date 计算，实跑 +262142-12-31、9999-12-31 挂载 Calendar 和 DatePicker 都不报错 |
| [8150](https://github.com/longbridge/nsh/pull/8150) | js: Capture web intrinsics at install and set built only after classes exist | 不适用 | QuickJS 里网页接口的延后安装 |
| [8158](https://github.com/longbridge/nsh/pull/8158) | svg: Deduplicate shared clip paths, bound PathOp count, and include path bytes in cache cost | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8169](https://github.com/longbridge/nsh/pull/8169) | svg: Limit the time it takes to count what an SVG draws | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8208](https://github.com/longbridge/nsh/pull/8208) | core: Read deeply nested items and extreme file times from JS safely | 不适用 | Rust 的栈深度和文件时间；这里自己套自己的数据得到的是普通的 RangeError，不会退出应用 |
| [8212](https://github.com/longbridge/nsh/pull/8212) | core: Check an image's and a sound's size before decoding it | 不适用 | 官方解码图片、声音前的大小检查、内存释放、EXIF 和文件变化的判断；小程序里由微信解码和缓存 |
| [8213](https://github.com/longbridge/nsh/pull/8213) | core: Share the defaults of a node's rare parts between engines | 不适用 | 官方引擎的编译选项、内存和缓存键，应用看不出区别 |
| [8290](https://github.com/longbridge/nsh/pull/8290) | rich_editor: Read a long document's text in linear time | 不适用 | 只改官方文档模型读文字的速度；这里用 ProseMirror，4 万段的 getText、textBetween 实测不到 10 毫秒 |
| [8303](https://github.com/longbridge/nsh/pull/8303) | svg: Limit what matching the rules of an SVG takes | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8316](https://github.com/longbridge/nsh/pull/8316) | js: Do not leave what a logged value throws to the next import | 不适用 | QuickJS 的日志；console 由微信提供 |
| [8335](https://github.com/longbridge/nsh/pull/8335) | input: Step back on long lines without scanning from the start | 不适用 | 官方文字排版引擎的速度和写法；文字由 WebView 排版 |
| [8449](https://github.com/longbridge/nsh/pull/8449) | svg: Load images whose namespace ends in a non-ASCII character | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8453](https://github.com/longbridge/nsh/pull/8453) | js: Let Intl's NumberFormat, DateTimeFormat and Collator run without `new` | 不适用 | Intl 由微信的引擎提供，不带 new 就能用（用 V8 跑过） |
| [8466](https://github.com/longbridge/nsh/pull/8466) | rich_editor: Find the width of tables with rowspans in one pass | 不适用 | 只改官方求表格宽度的速度，结果不变；这里用 prosemirror-tables 自己的算法，5000 行带合并的表格实测约 0.1 秒 |
| [8502](https://github.com/longbridge/nsh/pull/8502) | core: Release a bound image's first picture when it changes | 不适用 | 官方解码图片、声音前的大小检查、内存释放、EXIF 和文件变化的判断；小程序里由微信解码和缓存 |
| [8506](https://github.com/longbridge/nsh/pull/8506) | js: Write UTC's offset for the offset styles of timeZoneName | 不适用 | Intl 由微信的引擎提供；V8 上 UTC 的偏移写法本来就是 GMT+00:00 |
| [8514](https://github.com/longbridge/nsh/pull/8514) | core: Keep fractional text advances through UI scaling | 不适用 | 官方文字排版引擎的速度和写法；文字由 WebView 排版 |
| [8557](https://github.com/longbridge/nsh/pull/8557) | image: Notice a file replaced by one of the same length and time | 不适用 | 官方解码图片、声音前的大小检查、内存释放、EXIF 和文件变化的判断；小程序里由微信解码和缓存 |
| [8606](https://github.com/longbridge/nsh/pull/8606) | menu: Choose a MenuList row on the first tap with the keyboard up | 不适用 | MenuList 只有 Rust 接口（官方 website/elements/menu.md 标明 Rust），TSX 应用用不到，本项目没有这个组件 |
| [8610](https://github.com/longbridge/nsh/pull/8610) | data_table: Let TalkBack read rows beside a view with pointerEvents | 不适用 | 只改 Android 宿主的 rowsLayer、TalkBack 触摸探索和官方布局引擎；小程序的读屏由微信处理 |
| [8614](https://github.com/longbridge/nsh/pull/8614) | menu: Show the items of a MenuList row's Submenu in a sheet | 不适用 | 同 8606：MenuList 里的 Submenu，只有 Rust 接口 |
| [8653](https://github.com/longbridge/nsh/pull/8653) | macros: Declare a generic JsObject with its type parameters | 不适用 | 只有 Rust 应用用得到（blocking 的线程、JsObject 宏） |
| [8656](https://github.com/longbridge/nsh/pull/8656) | js: Build when another crate turns on quickjs-jit's `parallel` | 不适用 | QuickJS 的编译选项 |
| [8679](https://github.com/longbridge/nsh/pull/8679) | js: Free a closed DataTable whose renderCell reaches it | 不适用 | QuickJS 的内存回收 |
| [8684](https://github.com/longbridge/nsh/pull/8684) | data_table: Keep rare fields of rows in the room of their cells | 不适用 | 官方 Rust 侧稀疏字段的内存布局；本项目直接读应用的行对象，不另存一份 |
| [8731](https://github.com/longbridge/nsh/pull/8731) | core: Drop a released component's records of the listeners it had | 不适用 | 官方引擎的编译选项、内存和缓存键，应用看不出区别 |
| [8776](https://github.com/longbridge/nsh/pull/8776) | js: Keep Intl in the Windows time zone used by Date | 不适用 | QuickJS 在 Windows 上的时区；这里由微信的引擎提供 |
| [8859](https://github.com/longbridge/nsh/pull/8859) | svg: Read an SVG's size from its root alone | 不适用 | 官方自带的 SVG 解码器的升级、上限和速度；小程序里 SVG 由 WebView 解码 |
| [8886](https://github.com/longbridge/nsh/pull/8886) | core: Factor BatchText struct in prepare_texts_with_widths for clippy | 不适用 | 官方文字排版引擎的速度和写法；文字由 WebView 排版 |
| [8892](https://github.com/longbridge/nsh/pull/8892) | rich_editor: Step one grapheme without listing every stop in the paragraph | 不适用 | 只改官方按键移动光标的速度；小程序里没有方向键移动 |
| [8893](https://github.com/longbridge/nsh/pull/8893) | core: Count a kept text layout once | 不适用 | 官方文字排版引擎的速度和写法；文字由 WebView 排版 |
| [8930](https://github.com/longbridge/nsh/pull/8930) | core: Hash the grid lines in Rust styles' cache keys | 不适用 | 官方引擎的编译选项、内存和缓存键，应用看不出区别 |
| [8957](https://github.com/longbridge/nsh/pull/8957) | scroll: Keep built-in scroll bars on the visible edge under motion on Linux, macOS and GPUI | 不适用 | 官方自己画的滚动条在动画里的位置；滚动区的滚动条由微信画 |
| [8960](https://github.com/longbridge/nsh/pull/8960) | data_table: Write numbers straight into copied text | 不适用 | 官方复制数字时少分配一次字符串，只涉及速度，复制出的内容不变 |
| [8961](https://github.com/longbridge/nsh/pull/8961) | data_table: Skip absent sparse fields when hashing custom rows | 不适用 | 官方自绘格子的稀疏行哈希，只涉及速度；本项目格子靠响应式更新，不算行哈希 |
| [8962](https://github.com/longbridge/nsh/pull/8962) | rich_editor: Count only the units crossed by a caret step | 不适用 | 只改官方按键移动光标的速度；小程序里没有方向键移动 |
| [8970](https://github.com/longbridge/nsh/pull/8970) | i18n: Write one of a long compact unit in the singular | 不适用 | Intl 由微信的引擎提供；V8 上本来就是 1 millón、2 millones |
| [9015](https://github.com/longbridge/nsh/pull/9015) | diff_view: Compare shared token IDs when pairing changed lines | 不适用 | 改动行配对只改速度；用官方的配对用例跑过，结果相同 |
| [9056](https://github.com/longbridge/nsh/pull/9056) | data_table: Share the table's handle instead of copying it | 不适用 | 官方 Rust 表格句柄改为共享指针，只涉及内存，行为和接口不变 |
| [9072](https://github.com/longbridge/nsh/pull/9072) | js: Upgrade quickjs-jit to 0.15.5 | 不适用 | QuickJS 升级 |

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
| [7424](https://github.com/longbridge/nsh/pull/7424) | macos: Break the lines of a short label once | 不适用 | 只改 macOS 文字引擎的短标签折行和测试；本项目的文字由 WebView 排版 |
| [7502](https://github.com/longbridge/nsh/pull/7502) | linux: Support X11 window positioning, display work areas, and tray click bounds | 不适用 | Linux 的窗口位置和托盘 |
| [7975](https://github.com/longbridge/nsh/pull/7975) | updater: Finish Windows updates at exit when open files block the swap | 不适用 | 桌面和安卓应用自己更新的流程；小程序由微信更新 |
| [8003](https://github.com/longbridge/nsh/pull/8003) | android: Grow large text by the system's font size curve | 不适用 | 安卓 14 的字号曲线；字号倍数由微信的设置给出，是一个固定的倍数 |
| [8060](https://github.com/longbridge/nsh/pull/8060) | ios: Only return visible, unclipped zoom sources | 不适用 | iOS 系统的缩放转场要找原来的视图；小程序的换页动画由微信做 |
| [8129](https://github.com/longbridge/nsh/pull/8129) | android: Select a list's rows in reading order when text follows them | 不适用 | 安卓原生的跨行选中顺序；小程序里选中由 WebView 处理 |
| [8195](https://github.com/longbridge/nsh/pull/8195) | release: Raise main to 0.11.1 | 不适用 | 只改官方的版本号 |
| [8232](https://github.com/longbridge/nsh/pull/8232) | testing: Report a view as clipped only when something is cut | 不适用 | 只改官方的测试工具 |
| [8235](https://github.com/longbridge/nsh/pull/8235) | ios: Refresh active custom ContextMenu previews when content changes | 不适用 | iOS 系统上下文菜单的自定义预览；微信没有这种菜单 |
| [8239](https://github.com/longbridge/nsh/pull/8239) | testing: Focus the clicked control in headless Windows tests | 不适用 | 只改官方的测试工具 |
| [8240](https://github.com/longbridge/nsh/pull/8240) | testing: Run quit listeners when a headless app quits | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8241](https://github.com/longbridge/nsh/pull/8241) | testing: Report held modifier keys to the focused view | 不适用 | 只改官方的测试工具 |
| [8245](https://github.com/longbridge/nsh/pull/8245) | testing: Match selectors where transforms draw views | 不适用 | 只改官方的测试工具 |
| [8261](https://github.com/longbridge/nsh/pull/8261) | testing: Fail a middle, back or forward press on a covered view | 不适用 | 只改官方的测试工具 |
| [8326](https://github.com/longbridge/nsh/pull/8326) | gpui: Keep a web view's frames from posting to the app | 不适用 | 桌面 GPUI 的网页视图 |
| [8347](https://github.com/longbridge/nsh/pull/8347) | linux: Use Vulkan where wgpu's OpenGL loses a shader's bindings | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [8363](https://github.com/longbridge/nsh/pull/8363) | docs: Say how to report a vulnerability privately | 不适用 | 官方仓库的安全报告说明 |
| [8367](https://github.com/longbridge/nsh/pull/8367) | updater: Fix prompts disturbed by the app's own checks | 不适用 | 桌面和安卓应用自己更新的流程；小程序由微信更新 |
| [8372](https://github.com/longbridge/nsh/pull/8372) | updater: Read the update configuration only from the installed app | 不适用 | 桌面和安卓应用自己更新的流程；小程序由微信更新 |
| [8379](https://github.com/longbridge/nsh/pull/8379) | macos: Render discrete GPU view changes without the display link | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [8395](https://github.com/longbridge/nsh/pull/8395) | testing: Move a held clock along with a platform's gestures | 不适用 | 只改官方的测试工具 |
| [8400](https://github.com/longbridge/nsh/pull/8400) | testing: Scroll into a content inset in headless tests | 不适用 | 只改官方的测试工具 |
| [8404](https://github.com/longbridge/nsh/pull/8404) | testing: Keep two transform tests from covering each other's views | 不适用 | 只改官方的测试 |
| [8412](https://github.com/longbridge/nsh/pull/8412) | windows: Open only URL schemes an app registered | 不适用 | 系统里登记的地址协议（Windows 打开链接、认领 mailto）；小程序不能登记协议 |
| [8415](https://github.com/longbridge/nsh/pull/8415) | testing: Explain why a headless press misses a clipped view | 不适用 | 只改官方测试工具的错误说明 |
| [8416](https://github.com/longbridge/nsh/pull/8416) | android: Trust a WebSocket's certificates as the network security config says | 不适用 | 安卓原生 WebSocket 的证书；这里由微信检查 |
| [8417](https://github.com/longbridge/nsh/pull/8417) | gpui: Hold a web page's capture on macOS to webview.media | 不适用 | 桌面 GPUI 的网页视图 |
| [8418](https://github.com/longbridge/nsh/pull/8418) | desktop: Let a window's scroll views follow its smoothWheel | 不适用 | 桌面窗口的 smoothWheel 设置；小程序没有桌面窗口 |
| [8429](https://github.com/longbridge/nsh/pull/8429) | windows: Select Chinese and Japanese words with the system dictionary | 不适用 | Windows 的系统词典分词 |
| [8447](https://github.com/longbridge/nsh/pull/8447) | engine: Wait for the memory reading in an idle collection test | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8450](https://github.com/longbridge/nsh/pull/8450) | macos: Read NSH_CHUNK_DIR in debug builds of the runner only | 不适用 | macOS 运行器的调试选项 |
| [8463](https://github.com/longbridge/nsh/pull/8463) | engine: Name the type a sound test records into | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8464](https://github.com/longbridge/nsh/pull/8464) | engine: Queue both updates of a hot focus test before the engine runs | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8482](https://github.com/longbridge/nsh/pull/8482) | dev: Send a published build before the next test step | 不适用 | 官方开发服务器和测试步骤的先后 |
| [8489](https://github.com/longbridge/nsh/pull/8489) | windows: Ship WebView2's loader with apps that show web views | 不适用 | Windows 打包要带的文件 |
| [8496](https://github.com/longbridge/nsh/pull/8496) | macos: Keep fractional line heights when measuring text | 不适用 | macOS 的文字测量、30 Hz 动画和绘制速度 |
| [8497](https://github.com/longbridge/nsh/pull/8497) | desktop: Let wheel notches follow the pointer to another view | 不适用 | 鼠标、滚轮、触摸板的行为，小程序里是触摸滚动，由 scroll-view 处理：滚轮跟着指针换视图 |
| [8516](https://github.com/longbridge/nsh/pull/8516) | linux: Apply EXIF orientation to images and their natural size | 不适用 | 官方解码图片、声音前的大小检查、内存释放、EXIF 和文件变化的判断；小程序里由微信解码和缓存 |
| [8537](https://github.com/longbridge/nsh/pull/8537) | testing: Treat a focused text input listener as editing | 不适用 | 只改官方的测试工具 |
| [8553](https://github.com/longbridge/nsh/pull/8553) | macos: Keep the size of the app's own windows in nsh test | 不适用 | 官方测试工具里 macOS 窗口的大小 |
| [8554](https://github.com/longbridge/nsh/pull/8554) | updater: Accept updates again after an app replaces its root key | 不适用 | 桌面和安卓应用自己更新的流程；小程序由微信更新 |
| [8560](https://github.com/longbridge/nsh/pull/8560) | updater: Count a view from the moment it picks its package | 不适用 | 桌面和安卓应用自己更新的流程；小程序由微信更新 |
| [8561](https://github.com/longbridge/nsh/pull/8561) | bundler: Reuse the NativeUse parse for ungranted host warnings | 不适用 | 官方打包器的速度；这里用 esbuild |
| [8568](https://github.com/longbridge/nsh/pull/8568) | testing: Keep the image an app copies on the test's clipboard | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8589](https://github.com/longbridge/nsh/pull/8589) | desktop: Leave the HTML parser's warnings out of apps' logs | 不适用 | 桌面应用的日志内容和目录 |
| [8620](https://github.com/longbridge/nsh/pull/8620) | testing: Reject a stand-in's calls with what it throws | 不适用 | 官方测试工具里的替身 |
| [8631](https://github.com/longbridge/nsh/pull/8631) | android: Let the Android development host take nsh test --attach steps | 不适用 | 官方安卓开发壳的测试步骤 |
| [8633](https://github.com/longbridge/nsh/pull/8633) | engine: Show how often texts were typeset in the trace | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8638](https://github.com/longbridge/nsh/pull/8638) | cli: Optimize NSH build speed | 不适用 | 官方命令行的编译速度 |
| [8644](https://github.com/longbridge/nsh/pull/8644) | ios: Show the application menu and its shortcuts on iPad | 不适用 | iPad 的应用菜单；小程序没有，setApplicationMenu 什么也不做 |
| [8665](https://github.com/longbridge/nsh/pull/8665) | testing: Fail typing into a field under an open dialog | 不适用 | 只改官方的测试工具 |
| [8673](https://github.com/longbridge/nsh/pull/8673) | engine: Keep a list test from failing on a slow machine | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8685](https://github.com/longbridge/nsh/pull/8685) | gallery: Rebuild AI Chat around apps that run in the reply | 不适用 | 只改官方的 gallery 示例 |
| [8687](https://github.com/longbridge/nsh/pull/8687) | android: Keep a view's move when it rounds anew in a sliding group | 不适用 | 安卓上合并视图时坐标取整；位置由 WebView 排版 |
| [8702](https://github.com/longbridge/nsh/pull/8702) | android: Tell file drags their moves | 不适用 | 安卓上从别的应用拖文件进来；微信不提供 |
| [8714](https://github.com/longbridge/nsh/pull/8714) | engine: Cut a turn short when the engine is dropped | 不适用 | 原生引擎销毁时提前停下；小程序由微信结束 |
| [8719](https://github.com/longbridge/nsh/pull/8719) | bundler: Warn of web workers the build does not ship | 不适用 | 网页的 Worker；小程序没有全局的 Worker，打包时没有加警告 |
| [8722](https://github.com/longbridge/nsh/pull/8722) | photos: Let the user pick a video from the photo library on iOS | 不适用 | nsh-extra 的 Photos，只有 iOS 有；小程序不支持 nsh-extra |
| [8723](https://github.com/longbridge/nsh/pull/8723) | windows: Close the app and remove its links and file types on uninstall | 不适用 | Windows 卸载时清理链接和文件类型 |
| [8727](https://github.com/longbridge/nsh/pull/8727) | testing: Take the focus from a view as Tab does when a step types | 不适用 | 只改官方的测试工具 |
| [8746](https://github.com/longbridge/nsh/pull/8746) | engine: Give an app longer to start in the tests | 不适用 | 只改官方的测试、无界面运行环境或 CI |
| [8750](https://github.com/longbridge/nsh/pull/8750) | gpui: Update zbus to 5.19.1 and 6.9.0 | 不适用 | 桌面 GPUI 的依赖升级 |
| [8752](https://github.com/longbridge/nsh/pull/8752) | gpui: Hold a frame's capture on macOS to the hosts of its web view | 不适用 | 桌面 GPUI 的网页视图 |
| [8763](https://github.com/longbridge/nsh/pull/8763) | testing: Press what an undimmed sheet leaves usable | 不适用 | 只改官方的测试工具 |
| [8778](https://github.com/longbridge/nsh/pull/8778) | testing: Give each headless app a data directory | 不适用 | 只改官方的测试工具 |
| [8784](https://github.com/longbridge/nsh/pull/8784) | package: Leave unused parts out of Android's library in a second | 不适用 | 官方打包时裁掉没用到的 GPU 代码；和小程序的产物无关 |
| [8811](https://github.com/longbridge/nsh/pull/8811) | macos: Do not hold updates for the frames of a 30 Hz endless animation | 不适用 | macOS 的文字测量、30 Hz 动画和绘制速度 |
| [8817](https://github.com/longbridge/nsh/pull/8817) | macos: Answer a script's quit event when the app decides | 不适用 | macOS、iOS 的退出事件、剪贴板测试和快速查看 |
| [8828](https://github.com/longbridge/nsh/pull/8828) | dev: Keep control sequences from hosts off the terminal | 不适用 | 官方开发服务器写到终端的内容 |
| [8847](https://github.com/longbridge/nsh/pull/8847) | testing: Let Windows tests choose a display | 不适用 | 官方测试工具选择 Windows 显示器 |
| [8850](https://github.com/longbridge/nsh/pull/8850) | testing: Keep the focus of each window in the headless runner | 不适用 | 只改官方的测试工具 |
| [8858](https://github.com/longbridge/nsh/pull/8858) | testing: Document dragAndHold on Windows and Android | 不适用 | 只改官方测试工具的文档和测试 |
| [8860](https://github.com/longbridge/nsh/pull/8860) | testing: Propagate headless pressed state and add macOS dragAndHold | 不适用 | 只改官方的测试工具 |
| [8864](https://github.com/longbridge/nsh/pull/8864) | macos: Speed up ASCII text, reactive paint updates, and memory | 不适用 | macOS 的文字测量、30 Hz 动画和绘制速度 |
| [8880](https://github.com/longbridge/nsh/pull/8880) | dev: Ask hosts on other machines for a token | 不适用 | 官方开发服务器的口令；这里用微信开发者工具预览 |
| [8897](https://github.com/longbridge/nsh/pull/8897) | gpui: Let nsh test --attach drive an embedded AppView | 不适用 | 官方测试工具连接嵌入的 GPUI 视图 |
| [8900](https://github.com/longbridge/nsh/pull/8900) | macos: Isolate native clipboard actions in test sessions | 不适用 | macOS、iOS 的退出事件、剪贴板测试和快速查看 |
| [8908](https://github.com/longbridge/nsh/pull/8908) | linux: Label role items in the app's language | 不适用 | Linux 托盘和菜单项的语言 |
| [8919](https://github.com/longbridge/nsh/pull/8919) | engine, linux: Report driver-refused shaders and pre-decode small icons off the main thread | 不适用 | 着色器和 GPU 视图的修改；小程序没有 WebGPU，Shader 只显示里面的内容，gpuView 为空 |
| [8926](https://github.com/longbridge/nsh/pull/8926) | ios: Open a file of the app's own in Quick Look | 不适用 | macOS、iOS 的退出事件、剪贴板测试和快速查看 |
| [8937](https://github.com/longbridge/nsh/pull/8937) | testing: Let an app quit while it animates on a manual clock | 不适用 | 只改官方的测试工具 |
| [8942](https://github.com/longbridge/nsh/pull/8942) | testing: Let other steps run while waitFor waits | 不适用 | 只改官方的测试工具 |
| [8965](https://github.com/longbridge/nsh/pull/8965) | testing: Run what the end of an animation sets off before a step returns | 不适用 | 只改官方的测试工具 |
| [8975](https://github.com/longbridge/nsh/pull/8975) | gpui: Open only registered URL schemes on Windows | 不适用 | 桌面 GPUI 在 Windows 上打开链接 |
| [9005](https://github.com/longbridge/nsh/pull/9005) | testing: Let Android's clippy pass on the engine panic watcher | 不适用 | 只改官方代码检查的标注 |
| [9008](https://github.com/longbridge/nsh/pull/9008) | testing: Press visible views near the edge of paging and snapping scroll views | 不适用 | 只改官方的测试工具 |
| [9022](https://github.com/longbridge/nsh/pull/9022) | linux: Keep packaged apps' logs in the state directory | 不适用 | 桌面应用的日志内容和目录 |
| [9026](https://github.com/longbridge/nsh/pull/9026) | testing: Turn a page a finger's first drag did not reach the half of | 不适用 | 只改官方的测试工具 |
| [9030](https://github.com/longbridge/nsh/pull/9030) | release: Prepare version 0.12.0 | 不适用 | 只改官方的版本号 |
| [9032](https://github.com/longbridge/nsh/pull/9032) | android: Open text files as text | 不适用 | 安卓的 openPath；小程序不能打开本地路径 |
| [9037](https://github.com/longbridge/nsh/pull/9037) | xtask: Leave the link kit's gates out of the runtime crate link test | 不适用 | 只改官方的测试 |
| [9050](https://github.com/longbridge/nsh/pull/9050) | gpui: Wait for the app after a click in the embedded view test | 不适用 | 只改官方的测试 |
| [9057](https://github.com/longbridge/nsh/pull/9057) | testing: Look once more before wait_until gives up | 不适用 | 只改官方的测试工具 |
| [9071](https://github.com/longbridge/nsh/pull/9071) | gpui: Update zbus and zvariant | 不适用 | 桌面 GPUI 的依赖升级 |
| [7b4d3a7](https://github.com/longbridge/nsh/commit/7b4d3a7) | macos: Forward the GPU view clock through the link gates | 不适用 | 官方打包时裁掉没用到的 GPU 代码；和小程序的产物无关 |
