// 检查的清单。Node 里的脚本和测试也读它，不能导入 nsh 的模块。

export interface Check { id: string; title: string; expect: string }
export interface Manual extends Check {
  /** 怎么操作。 */
  steps: string;
  /** 打开哪一屏。没有的在首页上看。 */
  screen: string;
  /** 只在 PC 端微信里做。 */
  pc?: true;
}

/** 单次更新、打字到显示的 P95 上限（毫秒）。本项目自己定的目标。 */
export const LIMIT = { scroll: 50, typing: 100 };
/** 测得的字宽和显示的宽度最多差这么多（px）。 */
export const FONT_LIMIT = 1;

export const autoChecks: Check[] = [
  { id: "startup", title: "启动", expect: "没有报错；记录 appLaunch、evaluateScript、firstRender" },
  { id: "lazy", title: "分包", expect: "lazy 的页面能打开" },
  { id: "standard", title: "正则、标准对象", expect: "和 Chrome 里的结果相同" },
  { id: "fonts", title: "字体、离屏画布测字", expect: `测得的宽度和实际显示相差不超过 ${FONT_LIMIT} px` },
  { id: "storage", title: "存储", expect: "超过 1 MB 的值能存能取" },
  { id: "scroll", title: "更新速度：1000 行的 List 连续滚动", expect: `单次更新的 P95 不超过 ${LIMIT.scroll} ms` },
  { id: "typing", title: "更新速度：打字", expect: `打字到显示的 P95 不超过 ${LIMIT.typing} ms` },
];

export const manualChecks: Manual[] = [
  { id: "ime", title: "中文输入法", steps: "在输入框、多行输入框、代码编辑器、富文本里各打一句拼音，选词，再删除几个字", expect: "不丢字、不重复，光标位置对", screen: "ime" },
  { id: "keyboard-adjust", title: "键盘弹出（keyboard 为 adjust）", steps: "点最下面的输入框。打包时没有加 --keyboard 的就是这一种", expect: "输入框不被挡住", screen: "keyboard" },
  { id: "keyboard-resize", title: "键盘弹出（keyboard 为 resize）", steps: "用 --keyboard resize 重新打包后，点最下面的输入框，屏上显示的键盘高度大于 0", expect: "输入框不被挡住", screen: "keyboard" },
  { id: "overlays", title: "Dialog、Sheet 的关闭", steps: "打开抽屉：下滑一点松开，再下滑到底松开；重新打开，点遮罩。打开对话框，点遮罩", expect: "抽屉跟手，松开后弹回或关闭；遮罩停在应用写的不透明度，关闭时淡出", screen: "overlays" },
  { id: "dock", title: "DockArea 的抽屉", steps: "打开左边的抽屉，再点遮罩关闭", expect: "遮罩同时淡入淡出", screen: "dock" },
  { id: "drag", title: "拖动分栏、滑块、标签", steps: "按住分隔条、滑块、停靠区的标签，各拖几秒，途中手指离开它原来的位置", expect: "按下后能一直拖到松手", screen: "drag" },
  { id: "fling", title: "快速滚动长列表", steps: "连续快速上下滑动，再停下", expect: "停下后没有空白", screen: "rows" },
  { id: "back", title: "返回手势、返回键", steps: "连进三层，用系统的返回手势或返回键退一层，再用屏上的按钮退一层", expect: "与应用的页面状态一致：屏上写的层数和栈里的相同", screen: "back" },
  { id: "media", title: "录音、选图、播放音频和视频", steps: "依次点每个按钮；在微信里关掉录音权限后再录一次", expect: "能用；拒绝授权时应用收到错误", screen: "media" },
  { id: "speech", title: "读屏软件", steps: "打开旁白或 TalkBack，依次移到按钮、开关、滑块、标签上", expect: "读出名称和状态", screen: "speech" },
  { id: "appearance", title: "深色模式、字体放大", steps: "切换系统的深色模式；在微信的设置里把字体调到最大，重新打开", expect: "界面跟着变化，文字不被截断", screen: "appearance" },
  { id: "pc-keys", title: "PC 端键盘操作", steps: "Tab 走完一页，Enter 点击，Esc 关闭弹窗，方向键操作标签、菜单、表格，按 Ctrl+K（苹果电脑是 ⌘K）", expect: "都起作用，焦点样式可见", screen: "keys", pc: true },
  { id: "pc-typing", title: "PC 端在输入框里打字", steps: "点进输入框，打几个字，再按 Ctrl+K（苹果电脑是 ⌘K）和方向键", expect: "不触发应用的快捷键", screen: "keys", pc: true },
];
