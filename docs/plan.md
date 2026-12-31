# 计划：真机验证、键盘、跟上官方

本文写要做成的样子，一次交付全部内容。

## 现状

| 项目 | 情况 |
| --- | --- |
| 对照的官方版本 | 0.12.0（`7b4d3a743`），结论见 [`upstream.md`](upstream.md) |
| 官方兼容用例 | 0.12.0 的 8 组 274 个用例、6794 步，6449 步一致，345 步不同，每一步都有原因 |
| 仓库里的测试 | 单元测试 392 项、应用测试 74 项；提 PR 和推到 `main` 时在 GitHub 上全部运行 |
| 运行兼容用例的脚本 | `npm run test:compat` |
| 微信开发者工具、真机 | 没有运行过 |
| 安装 | `npm install -g nsh-platform-weapp-ts`，npm 上的正式版是 0.11.1；测试版用 `nsh-platform-weapp-ts@beta` |

要解决的问题：

| 问题 | 影响 |
| --- | --- |
| 没有在微信里运行过，启动、输入法、分包、`setData` 速度都不知道 | 高 |
| PC 端的键盘只在模拟环境里试过，Ctrl、Command 自己的按下微信报不报告还不知道 | 中 |

## 一、终态设计

### 1. 验证分四层

| 层 | 环境 | 验证什么 | 命令 |
| --- | --- | --- | --- |
| 单元测试 | Node | 算法、样式、节点树 | `npm test` |
| 应用测试 | 无界面 Chrome 和 glass-easel | 打包结果、触摸、输入 | `npm run test:app` |
| 官方兼容用例 | 同上 | 和官方脚本逐步对照 | `npm run test:compat` |
| 设备测试 | 微信开发者工具、手机、PC 端微信 | 只有微信里才有的行为和速度 | `npm run test:device` |

前三层进 CI，每个 PR 都运行。设备测试由人在本机运行，结果文件提交到仓库。

### 2. 官方兼容用例

用例不复制进仓库。`test/compat/source.json` 记下官方的提交号，运行时取到缓存目录；设了 `NSH_SOURCE` 时用本机的源码。

```text
test/compat/
  source.json     官方仓库地址和提交号
  run.ts          打包用例、分片运行、写报告
  steps.ts        官方指令 → 触摸、页面查询
  checks/<用例>.ts 官方查法不适用的步骤，换成对页面的检查
  expected.json   预期不同的步骤和原因
```

- `below:<选择器>` 指画在它下面的前一个兄弟节点，`parent:<选择器>` 指它外面的视图，与官方一致。
- 现在“另外核对过”的 174 步写进 `checks/`，每一步直接查页面上的位置、样式、文字或画布命令，运行后算一致或不一致。
- `Dialog` 的 5 个默认值用行为检查：取消、点遮罩、下滑后是否关闭，以及打开时的位置和大小。点遮罩关闭、`Sheet` 下滑关闭和弹回，在应用测试里用真实触摸驱动。小程序里的 `Dialog` 总是铺满窗口，手指下滑不会关闭它。
- `expected.json` 的每一条是 `{ case, step, reason }`。原因只能取这几种：

| `reason` | 含义 |
| --- | --- |
| `input-keys` | 焦点在输入框里时，微信不报告按键 |
| `paste-ime` | 粘贴、组字、选区、拖入文件 |
| `a11y-action` | 读屏动作 |
| `mouse` | 鼠标移动、悬停、右键 |
| `platform` | 只在 iOS、安卓、桌面有的属性 |
| `wechat` | 微信和触摸屏的限制，README 有说明 |
| `gpu` | 着色器、内嵌网页 |
| `environment` | 语言、平台名、存储上限等环境不同 |
| `text-metrics` | 官方用估算的文字宽高 |

- 结果只有四种：一致；预期不同；**新的不同**；**预期已过期**（原来不同，现在一致）。后两种都算失败。
- 每个用例单独开页面。失败的用例重跑一次，第二次通过的单独列出，不算失败，也不隐藏。

### 3. 设备测试

新应用 `test/apps/device`，自己运行检查，自己显示结果。不依赖自动化工具也能在任何一台设备上完成。

- **自动检查**：打开后依次运行，每项显示通过、失败和实测值。
- **手工检查**：每项写明操作和应有的现象，由人点“符合”或“不符合”。
- **结果**：点一下复制成 JSON，存为 `test/device/results/<环境>.json`。内容是机型、系统、微信版本、基础库、WebView 内核、提交号、日期和每项结果，不含用户标识。
- README 的“已验证的环境”由 `scripts/devices.ts` 从结果文件生成。

`npm run test:device` 打包这个应用，用微信的 `miniprogram-automator` 打开开发者工具，运行自动检查并存结果。手机和 PC 端由人扫码打开同一个包。微信文档写明自动化截图只支持模拟器，所以真机不截图。

启动数据取自 `wx.getPerformance`，更新数据取自组件的 `setUpdatePerformanceListener`。接口或指标不存在时记“没有”，不记 0。

### 4. PC 端键盘

微信从基础库 3.6.0 起有 `wx.onKeyDown` 和 `wx.onKeyUp`，只在 PC 端有效。焦点在 `input`、`textarea` 里时不触发，用户操作过窗口之后才触发。

```text
wx.onKeyDown ─▶ services/keyboard.ts ─▶ keymap、组件的按键 ─▶ 焦点节点 ─▶ 上级 ─▶ 默认动作
                 修饰键、重复             应用的快捷键、方向键   onKeyDown（core/focus.ts）
```

| 部分 | 做法 |
| --- | --- |
| `services/keyboard.ts` | 有这两个接口、平台是 `windows` 或 `mac` 时监听。事件里没有 `ctrlKey` 和 `metaKey`，由这两个键自己的按下和抬起记录；进入后台时清空。没抬起又按下的算重复 |
| `core/focus.ts` | 保存当前焦点。顺序是节点树的先后，只算 `focusable`、没有禁用、画在屏幕上的节点。有弹窗时只在最上层里移动，关闭后回到打开前的节点 |
| 派发 | 和官方 0.12.0 相同：`overFocused` 的快捷键、组件自己的按键、浮层的 Escape、其余 `keymap` 和动作、打字查找、焦点节点的 `onKeyDown` 逐级往上、默认动作 |
| 默认动作 | Tab、Shift+Tab 移动焦点；Enter、空格点击；Esc 关闭最上层弹窗 |
| 组件 | `Tabs`、`Toolbar`、`RadioGroup`、`ToggleGroup`、`Menu`、`Select`、`Listbox`、`Tree`、`DataTable`、`Slider`、`Carousel`、`Plot` 按官方规则处理方向键、Home、End |
| `ShortcutInput` | 有键盘时能录入，没有时仍只显示 |
| 样式 | 由键盘得到焦点时 `focus-visible:` 生效，由触摸得到时不生效 |
| `keymap` | 已有登记、查询和显示，接上派发 |

`core/focus.ts` 不引用元素和组件，由现有的分层测试检查。没有接口的手机不建立监听，包体积只增加派发部分。

输入框里的方向键、快捷键在 PC 端仍收不到。代码编辑器、富文本、终端的输入都经过输入框，也受这个限制，README 写明。

### 5. 跟上官方

对照版本从 `02c8f4f` 改为 0.12.0（`7b4d3a743`）。应用需要的最低版本仍是 nsh 0.11.0；两个版本接口不同的地方两种写法都接受。

`docs/upstream.md` 列出这 1067 个提交中与 TSX 接口、组件、样式、动画有关的每一个，写明结论：跟进、已经一致、不适用，并附依据。下表是按提交标题选出的部分，编号是官方仓库的 PR 号；逐个读过代码后的结论以 `upstream.md` 为准。

| 部分 | 内容 |
| --- | --- |
| 选择、菜单 | `Select`、`Combobox` 的 `header`（7499）；`Menu`、`ContextMenu` 的 `header`（7507）；菜单项点击后不关闭（7793）；列表更新后保持高亮（7569） |
| 可选中的文字 | `contextMenu` 取代 `selectionMenu`（7187），小程序里仍不显示，接口和警告改用新名字 |
| 代码编辑器 | `lineNumbers` 接受函数（7708）；搜索数量限制在选区内（7734）；块注释切换（7596）；空匹配（7545）；首个值返回前输入的字（7984） |
| 富文本 | 图片是块，`inline` 可选（7509）；`Decoration::view`（7590）；装饰的 `style` 盖过 `class`（7682）；滚到还没排版的文字（7631）；动画滚动停下后对齐（7775）；粘贴合并的单元格（7745）；拒绝的修改返回 `false`（7581）；保留应用给的文档（7822） |
| 文档、公式 | 公式随文字缩放（7807）；Markdown 列表（7821、7912）；表格里的竖线（7897）；MathML 里的 TeX（7851） |
| 列表、滚动 | 短列表的偏移（7549）；缩短后的列表（7663）；从右到左的起点（7550、7559、7561、7629）；保持在末尾（7926、7980） |
| 表格 | 选择设为 `null` 时清空（7594）；只改列（7817）；稀疏列的宽度（7369） |
| 其他组件 | `Slider` 的步进和小数（7560、7905）；日历选中当前月的日期（7595）；拖动标签时滚动（7592）；`Toast` 清空后的状态（7619）；`Plot` 的刻度和饼图（7902、7903、7904）；`NumberInput` 的空值（7758） |
| 运行时 | `Buffer` 和 `Intl.NumberFormat`（7504、7577、7710、7802）；定时器的时间换成数字（7591）；跟踪单个子节点读到的信号（7602、7627、7861）；清理前保留值（7459）；重定向规则（7789，微信自己跟随跳转，只核对能控制的部分） |
| 样式、动画 | 百分比和绝对长度混合的渐变（7578）；`aspectRatio`（7519）；连字符后的大写（7521）；弹簧中断时保留速度（7476）；接近临界阻尼的弹簧（7747）；锚定的弹层退出时留在原来那边（7927） |
| 方向键 | 跟随局部的书写方向（7744），与上一节一起做 |

以后换对照版本时，改 `source.json`，运行 `scripts/upstream.ts <提交>`：它列出两个版本之间改过的用例和与小程序有关的提交，缺结论的提交会让 CI 失败。

### 6. 发布

- 包名 `nsh-platform-weapp-ts`，`npm i -g nsh-platform-weapp-ts` 后就能用 `nsh package --target weapp-ts`。
- 推送 `v*` 标签时，GitHub Actions 运行全部检查，用可信发布（OIDC）发到 npm，并建 GitHub Release。仓库里不存 npm 令牌。
- 版本号的前两位和对照的官方版本相同，第三位自己递增。本次版本是 `0.12.0`，设备测试完成前先发 `0.12.0-beta.N`。`CHANGELOG.md` 写新增、修复、不兼容的改动和对照的官方版本。

## 二、完整交付清单

**测试**

- [x] `test/compat/`：`run.ts`、`steps.ts`、`checks/`、`expected.json`
- [x] `checks/` 覆盖原来另外核对的步骤
- [x] `test/apps/device`、`scripts/devices.ts`
- [x] `test/device/run.ts`：用 `miniprogram-automator` 驱动开发者工具
- [ ] `test/device/results/`：开发者工具、iOS、安卓、PC 端各一份
- [x] 单元测试：焦点顺序、弹窗内的焦点、修饰键记录、按键派发、`keymap`
- [x] 测试环境的假 `wx` 加上 `onKeyDown`、`onKeyUp`，兼容用例的 `key` 指令由它发出

**运行时**

- [x] `services/keyboard.ts`、`core/focus.ts`
- [x] `keymap` 接上派发，`ShortcutInput` 能录入
- [x] 设计第 4 节列出的 12 个组件的方向键
- [x] 设计第 5 节表中的条目（7744 随方向键一起做）
- [ ] 设备测试发现的问题全部修好；微信本身做不到的写进 README

**工程**

- [x] `.github/workflows/check.yml`：类型检查、单元测试、应用测试、兼容用例。兼容用例的 `base` 分 4 片，其余 7 组合成 3 个任务，另有一个用 nsh 0.11.0 跑应用测试。nsh 用官方 Linux 发布包，固定版本并核对 sha256
- [x] `.github/workflows/release.yml`
- [x] `scripts/upstream.ts`、`test/compat/source.json`
- [x] `package.json`：`test:compat`、`test:device` 命令，版本 `0.12.0-beta.1`

**文档**

- [x] README：安装方式、键盘、已验证的环境、兼容用例的结果
- [x] `docs/upstream.md`
- [x] `CHANGELOG.md`

## 三、整体验收标准

### 自动化检查

- [ ] `npm test`、`npm run test:app`、`npm run test:compat` 在 CI 和本机都通过
- [x] 兼容用例没有“新的不同”和“预期已过期”；`expected.json` 每一条都有原因，README 有对应的说明
- [x] 没有“另外核对过”这一类：每一步都由脚本判断
- [x] 键盘和焦点的步骤里，与输入框无关的都一致；其余 16 步的焦点在输入框里，原因记为 `input-keys`
- [x] `docs/upstream.md` 没有缺结论的提交
- [x] 0.12.0 新增和改动的官方用例全部运行
- [x] 官方 gallery 每一页都能打开，没有报错（0.12.0，手机宽度 77 页）
- [x] tasks 的主包不超过 0.31 MB，gallery 的主包不超过 2 MB（0.30 MB、1.55 MB）
- [x] 在空目录里执行 `npm i -g nsh-platform-weapp-ts` 后，能打包官方的 tasks 例子（0.11.1）

### 设备测试

四个环境都要完成：微信开发者工具、一台 iPhone、一台安卓手机、PC 端微信。

| 自动检查 | 标准 |
| --- | --- |
| 启动 | 没有报错；记录 `appLaunch`、`evaluateScript`、`firstRender` |
| 分包 | `lazy` 的页面能打开 |
| 正则、标准对象 | 和 Chrome 里的结果相同 |
| 字体、离屏画布测字 | 测得的宽度和实际显示相差不超过 1 px |
| 存储 | 超过 1 MB 的值能存能取 |
| 更新速度 | 1000 行的 `List` 连续滚动时，单次更新的 P95 不超过 50 ms；打字到显示的 P95 不超过 100 ms |

更新速度的两个数字是本项目自己定的目标，没有实测依据。

| 手工检查 | 应有的现象 |
| --- | --- |
| 中文输入法在输入框、代码编辑器、富文本里打字、选词、删除 | 不丢字、不重复，光标位置对 |
| 键盘弹出，`keyboard` 分别为 `adjust`、`resize` | 输入框不被挡住 |
| `Sheet` 下滑关闭，`Dialog`、`Sheet` 点遮罩关闭 | 跟手，松开后关闭或弹回；遮罩停在应用写的不透明度，关闭时淡出 |
| `DockArea` 的抽屉打开和关闭 | 遮罩同时淡入淡出 |
| 分栏、滑块、标签拖动 | 按下后能一直拖到松手 |
| 快速滚动长列表 | 停下后没有空白 |
| 返回手势、返回键 | 与应用的页面状态一致 |
| 录音、选图、播放音频和视频 | 能用；拒绝授权时应用收到错误 |
| 读屏软件朗读按钮、开关、滑块、标签 | 读出名称和状态 |
| 深色模式、字体放大 | 界面跟着变化，文字不被截断 |
| PC 端：Tab 走完一页，Enter 点击，Esc 关闭弹窗，方向键操作 `Tabs`、`Menu`、`DataTable`，快捷键 | 都起作用，焦点样式可见 |
| PC 端：在输入框里打字 | 不触发应用的快捷键 |

## 实施前置条件

- 装有微信开发者工具的电脑，已登录，并在“设置 → 安全”里打开服务端口。
- 一个小程序 appid。微信文档没有写明游客号能否用于自动化和真机调试。
- 一台 iPhone、一台安卓手机、一台装有 PC 端微信的 Windows 或 Mac。PC 端微信的基础库在 3.6.0 以上。
- npm 账号，并在 npm 上把本仓库设为可信发布者。npm 要求包先存在时，首个版本由账号持有人手动发布。
- PC 端微信会报告 Ctrl、Meta 键自己的按下和抬起。文档没有写，由设备测试确认；不报告时，带这两个键的快捷键写进 README 的限制。

## 不做的内容

| 内容 | 理由 |
| --- | --- |
| 改用 Skyline 渲染 | 能得到输入框的组字和选区事件。微信文档写明它不支持行内布局、`em`、`currentColor`、多个阴影和 `overflow: scroll`，现有的样式和 `nsh/base` 都依赖这些 |
| 鼠标悬停、右键菜单 | 在微信文档和官方类型包里没有找到小程序的鼠标移动、悬停和右键事件 |
| 粘贴事件、拖入文件到界面 | 输入框没有粘贴事件；没有找到把文件拖到界面某个位置的事件 |
| 读屏动作 `accessibilityActions` | 微信没有对应的接口，应用另放按钮 |
| `Shader`、`gpuView` | 官方的着色器是 WGSL，还要读取子界面的画面；小程序没有 WebGPU，也不能把界面画进纹理 |
| Rust 写的应用 | 由 [nsh-platform-weapp](https://github.com/congwa/nsh-platform-weapp) 支持 |
| 上传代码、提交审核的命令 | 开发者工具和微信的 `miniprogram-ci` 已经有 |
| 用模拟数据测试应用 hook 流程 | 响应式系统已和官方引擎对照过 61 个场景，兼容用例也覆盖了组件里的使用 |

## 依据

- [wx.onKeyDown](https://developers.weixin.qq.com/miniprogram/dev/api/device/keyboard/wx.onKeyDown.html)、[PC 小程序接入指南](https://developers.weixin.qq.com/miniprogram/dev/framework/pc/)
- [小程序自动化](https://developers.weixin.qq.com/miniprogram/dev/devtools/auto/)、[截图的限制](https://developers.weixin.qq.com/miniprogram/dev/devtools/auto/miniprogram.html)
- [wx.getPerformance](https://developers.weixin.qq.com/miniprogram/dev/api/base/performance/wx.getPerformance.html)
- [input 的 Skyline 特有属性](https://developers.weixin.qq.com/miniprogram/dev/component/input.html)、[Skyline 的样式支持](https://developers.weixin.qq.com/miniprogram/dev/framework/runtime/skyline/wxss.html)
- [nsh 的外部平台约定](https://github.com/longbridge/nsh/blob/v0.11.0/docs/dev/platforms.md)、[0.11.0 之后的提交](https://github.com/longbridge/nsh/compare/v0.11.0...4e741f256)
