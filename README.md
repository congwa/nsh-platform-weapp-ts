# nsh-platform-weapp-ts

简体中文 | [English](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/README.en.md)

> A WeChat Mini Program platform for [Native Shell](https://github.com/longbridge/nsh) (nsh), without WebAssembly. Existing TSX apps keep their UI code. Install with `npm install -g nsh-platform-weapp-ts@beta`, then run `nsh package --target weapp-ts`. Version 0.12.x follows nsh 0.12.0. Not yet run in WeChat DevTools or on real devices. [Read the English documentation](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/README.en.md).

[Native Shell](https://github.com/longbridge/nsh)（nsh）的微信小程序平台，不使用 WebAssembly：现有的 TSX 应用不改界面代码，用 `nsh package --target weapp-ts` 生成小程序工程。

界面由微信排版（WXSS）。官方的 `nsh/base` 组件只有 Rust 版本，本项目用 TypeScript 按同样的接口和外观实现了一套；应用里的 `import { Button } from "nsh/base"` 不用改。

这是社区项目，不是 Native Shell 官方的包。**还没有在微信开发者工具和真机上运行过**，见[测试](#测试)。

## 对比

另有一个用官方 wasm 引擎的版本：[nsh-platform-weapp](https://github.com/congwa/nsh-platform-weapp)（`--target weapp`）。两个可以同时安装。

| | `weapp-ts`（本项目） | `weapp` |
| --- | --- | --- |
| 排版和组件 | 微信排版，组件是 TypeScript | 官方引擎（wasm） |
| 官方例子 tasks 的主包 | 0.30 MB | 1.49 MB |
| 官方 gallery | 主包 1.55 MB，两个分包 | 超过限制，不能上传 |
| 和官方的一致性 | 接口相同，行为按官方逐项核对，nsh 更新后要跟着改 | 组件就是官方的 |
| Rust 应用 | 不支持 | 支持的范围见它的说明 |

## 使用

需要 Node 22.18 以上、nsh 0.11.0 以上、基础库 2.21.1 以上，以及[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)。

```sh
npm install -g nsh-platform-weapp-ts@beta   # 测试版，对照官方 0.12.0
npm install -g nsh-platform-weapp-ts        # 0.11.1，对照官方 0.11.0

cd my-app
nsh package --target weapp-ts --out dist   # 生成小程序工程，用微信开发者工具打开 dist
nsh run --target weapp-ts                  # 生成并打开开发者工具
nsh dev --target weapp-ts                  # 同上，源码变化时重新生成
nsh test --target weapp-ts                 # 用 nsh 的无界面引擎运行应用的测试，不经过本项目的运行时
```

开发者工具要在“设置 → 安全”里打开服务端口。命令行工具不在默认位置时，用 `WECHAT_DEVTOOLS_CLI` 指定。

## 版本

版本号的前两位和对应的官方 nsh 相同，第三位由本项目自己递增，不一定等于官方的第三位：例如本项目的 0.11.1 对照的是官方 0.11.0。

| 本项目 | 对照的官方版本 | 说明 |
| --- | --- | --- |
| 0.12.0-beta.1 | 0.12.0（[`7b4d3a7`](https://github.com/longbridge/nsh/tree/v0.12.0)） | 测试版，跟进官方 0.12.0，改动见 [`CHANGELOG.md`](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/CHANGELOG.md) |
| 0.11.1 | 0.11.0（[`02c8f4f`](https://github.com/longbridge/nsh/tree/v0.11.0)） | npm 上的第一个版本；增加英文说明，运行时代码和 0.11.0 相同 |
| 0.11.0 | 0.11.0（[`02c8f4f`](https://github.com/longbridge/nsh/tree/v0.11.0)） | 只在 GitHub 上 |

0.12.0-beta.1 用 nsh 0.11.0、0.11.1、0.12.0 的命令行各跑过一遍应用测试，都通过。组件的行为以官方 0.12.0 为准，应用还在用 0.11 的命令行时也一样。

## 配置

应用根目录的 `weapp.json`，全部可省略：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `appid` | 游客号 | 命令行 `--appid` 优先 |
| `navigation` | `"default"` | `"custom"` 时应用自己画导航栏，安全区由 `safeArea()` 给出，胶囊按钮位置在 `host.params.capsule` |
| `keyboard` | `"adjust"` | 微信把页面上推；`"resize"` 时键盘高度交给 `keyboardFrame()` 和 `env(keyboard-inset-height)` |
| `package` | `"auto"` | 主包放不下时，懒加载的代码进分包；`"main"`、`"split"` 强制 |
| `webView` | `false` | 用 `<web-view>` 页面打开 https 链接，域名要登记为业务域名 |
| `darkMode` | `true` | 跟随系统的深色模式 |
| `followFontSize` | `true` | 跟随微信的字体大小 |
| `baseUrl` | `https://app.invalid/` | 应用里相对网址的基准 |
| `components` | `{}` | 小程序组件，见下 |
| `host` | — | `host.call` 调用的模块，见下 |
| `app`、`project` | `{}` | 合并进 `app.json`、`project.config.json`；`app` 里的页面和分包加在生成的后面 |

再次生成时，在开发者工具里改过的 `project.config.json` 会留着，只有代码能运行所需的几项每次重写。

### 能力

规则和官方一样，看 `nsh.json` 的 `capabilities`：

- 没有写：全部允许，但宿主方法（`host`）、TCP（`network.sockets`）、`fs/promises`、`process.exit` 除外，必须登记。
- 写了：没有登记的一律拒绝，错误的 `code` 是 `ERR_ACCESS_DENIED`；没有登记的图片和视频不显示，触发 `onError`。

### 调用微信

`nsh/host` 是应用和微信之间的通道。`host.call` 和 `host.post` 用到的名字要写进 `nsh.json` 的 `capabilities.host`，没有写的会报错：

```tsx
import { host } from "nsh";

const { code } = await host.call("wx.login");              // 任何 wx. 接口
host.post("share", { title: "看看这个", path: "/item/1" }); // 转发卡片
host.on("show", (options) => {});                          // 微信事件
host.params.launch;                                        // 启动参数
```

没有回调的接口（名字以 `Sync`、`Manager` 结尾，`create`、`on`、`report` 开头的等）直接返回结果，要传多个参数时给数组：`host.call("wx.setStorageSync", ["key", 1])`。

```jsonc
// nsh.json
{ "capabilities": { "host": ["wx.login", "share", "add"] } }
```

`weapp.json` 的 `host` 指向一个模块，它导出的函数按名字调用：

```js
// weapp/host.js
exports.add = ({ a, b }, { wx, send }) => a + b
```

### 使用小程序组件

地图、直播等只有微信有的组件，写成普通的小程序自定义组件放在 `weapp/` 目录里，用 `nativeComponent` 显示：

```jsonc
// weapp.json
{ "components": { "meter": "weapp/meter/index" } }
```

```tsx
const Meter = nativeComponent<{ value: number }, { change: { value: number } }>("meter", { props: ["value"], events: ["change"] });
```

组件从 `props` 属性读到自己的属性，从 `command` 属性读到命令 `{ name, args }`；用 `triggerEvent('event', { name, data })` 发事件，用 `triggerEvent('size', { width, height })` 报告自己的大小。完整例子在 [`test/apps/kit`](test/apps/kit)。

## 工作方式

```text
打包（src/cli）
  App.tsx ──nsh build --split──▶ 应用代码 ──与 src/runtime 一起用 esbuild 拆分──▶ 主包 + 分包
运行（src/runtime）
  应用代码 → 响应式图 → 节点树 ──按路径的 setData──▶ 递归组件（WXML）
     ▲                  ◀──事件── 触摸、滚动、输入 ◀──── 页面
     └── host / fetch / Storage ⇄ wx
```

| 目录 | 职责 |
| --- | --- |
| `src/cli/` | 命令行；运行 nsh、打包、分包、写工程 |
| `src/shell/` | 小程序的页面和递归组件，只显示数据和转发事件 |
| `src/runtime/core/` | 响应式（signal、computed、effect）、JSX 运行时、节点树、`setData` |
| `src/runtime/style/` | Tailwind 类名、主题、颜色 → 内联 CSS |
| `src/runtime/elements/` | 基本元素：视图、文字、图片、滚动、列表、输入框、画布、视频 |
| `src/runtime/input/` | 触摸 → 点击、手势、滚动 |
| `src/runtime/motion/` | 动画值、弹簧、缓动 |
| `src/runtime/services/` | 页面栈、弹窗、测量、存储、剪贴板、音频、`host` |
| `src/runtime/api/` | `nsh`、`nsh/mobile`、`nsh/i18n`、`nsh/updater` 等模块的导出 |
| `src/runtime/base/` | `nsh/base` 的组件 |
| `src/runtime/realm/`、`node/` | 逻辑层没有的标准对象（`URL`、`fetch`、`TextDecoder` 等）和 `node:` 模块 |

几处做法：

- **更新**：节点变了哪个字段，就只发那个字段；同一轮里的修改合成一次 `setData`。子节点的内容和先后分开存，增删、挪动时只发变了的内容和一张顺序表。
- **页面**：铺满窗口的 `NavStack` 每压入一屏打开一个原生页面，返回手势由微信处理。微信最多 10 层，超过 9 层的屏画在最上面的页面里。
- **分包**：组件按文件拆分，没有用到的不进包。`lazy(() => import(…))` 的页面在主包放不下时进分包，用 `require.async` 加载；共用代码多的页面放进同一个分包。
- **代码编辑器、富文本、终端**：文字按行画成节点，光标和选区自己画，输入由一个看不见的输入框接收。富文本的文档模型用 ProseMirror。
- **正则**：部分安卓微信不认识 `\p{…}`，加载时就报错，整个小程序打不开。打包时把这些字面量改成运行时构造，引擎不认识就用附带的码位表；没有用到的应用不带。`weapp/` 里的文件原样复制，有这种写法时给出警告。
- **长列表**：`List`、`DataTable`、`Tree`、编辑器只建看得见的行，滚动时重用。`Scroll` 里直接排 1000 行，第一次要发约 1 MB，长列表用 `List`（38 KB）。

## 包体积

nsh 0.12.0，压缩代码后（微信限制单个包 2 MB、总计 30 MB）：

| 应用 | 代码 | 主包 | 分包 |
| --- | --- | --- | --- |
| [`test/apps/tasks`](test/apps/tasks)（官方例子） | 0.23 MB | 0.30 MB | — |
| [`test/apps/kit`](test/apps/kit) | 0.33 MB | 0.40 MB | 2 KB |
| [`test/apps/editors`](test/apps/editors)（代码编辑器、富文本、终端、公式） | 1.87 MB | 1.94 MB | — |
| 官方 gallery（几乎用到全部组件） | 3.78 MB | 1.55 MB | 1.77 MB、1.11 MB |

占得多的是：公式的字形 0.74 MB，富文本 0.32 MB，代码高亮。用到这些时把页面写成 `lazy`。

## 和其他平台不同的地方

| 能力 | 在小程序里 | 原因 |
| --- | --- | --- |
| Rust 写的应用 | 不支持 | 本项目只有 TypeScript 的组件 |
| `Shader`、`ShaderEffect`、屏幕特效 | 只显示里面的内容 | 着色器是 WGSL，小程序没有 WebGPU |
| `gpuView` | 样式和子节点照常显示，画面不画，`onError` 调用一次 | 同上 |
| 写在界面里的 `WebView` | 显示为空，用 `openUrl` 在单独的页面打开 | `<web-view>` 只能铺满页面 |
| `fetch` 的 `PATCH` | 报错 | `wx.request` 不能发 |
| `response.body` | 应用读了 `.body`，或请求头 `Accept` 是 `text/event-stream` 时分块到达；不支持分块的基础库整段到达。流式的请求体先读完再发 | 分不分块要在发请求时定下，微信不能暂停接收 |
| 请求的跳转 | 由微信跟随，跳转后的主机不再检查 `capabilities` | 微信不交出中间的响应 |
| `host.call` | 没有官方默认的 30 秒超时，要自己传 `timeout` | 微信的很多接口要等用户操作 |
| 随机数 | 刚启动时一次最多 64 KB，之后最多 1 MB | 微信只能异步取，预先存着用 |
| `DockArea` 的 `onPanelDropOutside` | 不触发 | 手机上没有窗口外面 |
| 没有人用的无限循环动画 | 播完这一遍停下，再用上时接着播 | 小程序不知道值什么时候被回收 |
| 本地通知、角标、图片写入剪贴板、屏幕取色 | 返回失败 | 微信没有接口 |
| `NavPage` 的 `headerLeft`、`headerTitle`、`headerRight` | 在微信导航栏下面单独一行 | 微信的导航栏放不进别的内容 |
| `headerStyle`、`headerClass` | 底色照用，文字只有黑、白 | `wx.setNavigationBarColor` 只收这两种文字颜色 |
| `statusBar`（`nsh.json`、`NavPage`、`Dialog`） | `navigation` 是 `custom` 时，`foreground` 决定状态栏文字的黑白；微信画导航栏时跟着导航栏的底色走。`hidden` 不起作用 | 微信只能改状态栏文字的颜色 |
| 半透明的当前颜色（`bg-current/50`、`text-current/50`） | iOS 低于 16.2、安卓 WebView 内核低于 111 时不显示 | 用的是 CSS 的 `color-mix()`；别的颜色都在运行时算好，不受影响 |
| `TabBar` 的系统图标名 | 不显示，要给 `<Icon svg={…} />` | 小程序没有系统图标 |
| `onTextLayout`、`adjustsFontSizeToFit` | 不起作用 | 小程序量不到每一行文字 |
| `textAlignVertical` | 纯文字都行；限一行，或文字里混着别的元素时，要 Chrome 123、iOS 17.4 以上的 WebView，低版本靠上 | 用到 `align-content` |
| 普通文字和 `TextView` 的选中内容 | 能长按选择和复制，`selectedText()` 是空的，`onSelectionChange` 不触发 | 微信不告诉小程序选中了什么 |
| 输入框的 `onCaretMove`、`onPaste`、`onCompositionChange` | 不触发 | WebView 渲染下微信的输入框没有这些事件（组字事件只有 Skyline 有） |
| 输入框的 `onSelectionChange` | 输入时报告光标位置；只移动光标、只改选区时不报告 | 微信的选区事件只有 Skyline 有 |
| 硬件键盘：焦点、方向键、`onKeyDown`、`keymap`、`ShortcutInput` | 只在 Windows、macOS 的微信（基础库 3.6.0 以上）里有；手机上按键不触发，不能录快捷键 | 手机上的微信不报告按键 |
| 光标在输入框、代码编辑器、富文本、终端里时的按键：快捷键、Escape、逐词接受行内补全、用上下键选代码片段的选项 | 不触发；代码片段的选项可以点选 | 输入框有焦点时微信不报告按键 |
| `DataTable` 复制选中的区域 | 只有制表符分隔的文字，没有 HTML 表格 | `wx.setClipboardData` 只能写文字 |
| 输入框的 `spellCheck`、`autoCorrect`、`autoCapitalize`、`autoComplete`、`pasteBehavior`、`pasteMaxSize`，文字和输入框的 `selectionColor`，`keyboardType` 的 `email-address`、`ascii-capable` | 不起作用，键盘用普通的 | 微信的输入框没有对应的属性 |
| `keyboardShouldPersistTaps` | 不起作用 | 点输入框外面收不收键盘由微信决定 |
| `textOverflow: "ellipsis-start"` | 省略号在末尾 | CSS 只能放在末尾 |
| 滚动区的 `scrollbarInset`、`disableIntervalMomentum`、`bouncesZoom` | 不起作用 | 滚动条和惯性由微信处理；缩放是自己画的，到头就停 |
| 吸顶的标题 | 后一个盖住前一个，不是推走 | 用 CSS 的 `sticky` |
| `Dialog` 的 `presentation`、`supportedOrientations` | 总是铺满窗口，不能往下滑关闭；要下滑的用 `Sheet` | 是 iOS 的弹出方式 |
| 系统材质、玻璃效果、连续圆角（`backdropMaterial`、`glassEffect`、`borderCurve`） | 不起作用 | 只有苹果的系统有 |
| 安全区 | 只有整个窗口的，没有单个页面、弹窗的 | 微信只报告窗口的 |
| `performance.now()` | 只精确到毫秒 | 微信的时间没有小数 |
| `accessibilityLiveRegion`、`accessibilityLevel`、分隔条的方向，`onAccessibilityAction` | 不起作用 | WXML 的无障碍属性里没有对应的，微信也不报告读屏的动作 |
| `contextMenu`（0.11.0 叫 `selectionMenu`，两个名字都收） | 没有右键菜单 | 小程序收不到右键 |
| `Scrollbar.setTheme`、`scrollbar={外观}` | 不改变滚动条；要自己的样子，另放一个 `<Scrollbar>` | 滚动区自带的滚动条由微信画 |
| `tooltip` | `<Tooltip open>` 才显示，别的内容不显示；Windows 的微信里，键盘焦点也会让 `<Tooltip>` 显示 | 触摸屏没有悬停，官方在手机上也不显示 |
| 鼠标悬停才有的：代码编辑器的 `onHover`、`onHoverEnd`，日历的 `data-range-preview-*` | 不触发 | 触摸屏没有悬停 |
| `spring(…)` 过渡、`revealSpring` | 时长和官方相同；来回晃几次的弹簧只有第一下是准的 | 用一条最接近的 `cubic-bezier`，旧的 WebView 没有 `linear()` |
| `backdropStyle`、`backdropClass` 里的不透明度 | 生效，淡入到这个值为止 | 官方的淡入动画会盖过它，最后总是 1 |
| `InputAccessoryView` | 不显示 | 微信的键盘上方不能加内容 |
| `nsh/extensions` | 能导入；没有扩展包，安装和卸载返回“平台不支持” | 小程序不能加载外来的代码 |
| `nsh/updater` | 对应 `wx.getUpdateManager`，下载安装包一类的方法返回“平台不支持” | 小程序的更新由微信管理 |
| 代码编辑器、富文本 | 光标不能用系统的手势拖动，选区用自己的手柄；富文本的换行位置可能和系统的差一两个字 | 光标、选区和折行是自己算的 |
| 代码编辑器、`DiffView` 里很长的一行 | 记号超过 2000 个时不着色 | 每个记号是一个节点 |
| 代码高亮 | 语法由 highlight.js 和自带的 JS/TS 分词器识别，少数记号的颜色和官方不同 | 官方用 tree-sitter |

用到时开发者工具的控制台给出一次警告。

## 测试

```sh
npm test            # 类型检查和单元测试
npm run test:app    # 打包 test/apps，在无界面的 Chrome 里操作（需要 nsh 和 Chrome）
npm run test:compat # 打包官方的兼容用例，照官方的脚本逐步对照；`-- base/base-tabs` 只跑一个
```

`test:app` 用微信开源的组件框架 [glass-easel](https://github.com/wechat-miniprogram/glass-easel) 运行生成的工程，`wx` 是假的。

组件和接口按官方 [0.12.0](https://github.com/longbridge/nsh/releases/tag/v0.12.0) 核对，每个相关提交的结论在 [`docs/upstream.md`](docs/upstream.md)。应用用 nsh 0.11.0 就能打包，有两处要注意：

- 富文本里的图片默认自成一段，和 0.12.0 相同；0.11.0 是排在文字里。要排在文字里，写 `StarterKit.configure({ image: { inline: true } })`。
- 从 `nsh/base` 导入 `RichDecorationViewProps`，要用比 0.11.0 新的 nsh，0.11.0 的命令行不认识这个名字。

在这个环境里和官方核对过：

- 官方 0.12.0 的兼容用例：8 组 274 个用例、6794 步，6449 步一致，345 步不同。每一处不同的原因在 [`test/compat/expected.json`](test/compat/expected.json)，都是上表里的能力和运行环境的差别。按键按 macOS 的微信模拟。
- 官方 0.11.0 的 gallery：手机宽度 77 页、1024 宽 76 页、48 组交互，逐张比较截图。版式和内容相同；不同的地方是上表里的能力、随机数据、几像素的行高差、惯性滚动停下的位置，以及文字折行：折行后的气泡按最大宽度占位，很窄的栏里长词断开的位置不同。
- 官方 0.12.0 的 gallery：手机宽度 77 页都能打开，没有报错；和跟进 0.12.0 之前的画面逐张比较，只有实时数据和动画不同。没有和官方 0.12.0 的网页版比较。
- 正则：在不认识 `\p{…}` 的模拟环境里，带编辑器和文档的应用能打开、能操作。
- 富文本：70 组按键（打字、回车、退格、Markdown 快捷输入）的结果逐字相同，已收进 [`test/app/typing.json`](test/app/typing.json)。

### 已验证的环境

<!-- devices:start -->
还没有。
<!-- devices:end -->

用 [`test/apps/device`](test/apps/device) 检查：`npm run test:device -- --package` 打包，在开发者工具里打开，用手机或电脑上的微信扫码，做完后复制结果。

**没有在微信开发者工具和真机上运行过。** 下面几项只能在那里确认：

- 启动时间、内存，长列表快速滚动时 `setData` 的速度；
- 中文输入法在代码编辑器和富文本里的表现；
- 分包的 `require.async`、字体加载、离屏画布测字；
- 旧系统上 `WXSS` 的差异；
- 电脑上微信的键盘：Ctrl、Command 自己的按下和抬起会不会报告（不报告时，带它们的快捷键不触发），Tab 会不会同时移动微信自己的焦点。

## 许可

[Apache-2.0](LICENSE)。打进小程序的第三方代码和数据见 [NOTICE](NOTICE)。
