// 小程序的页面和 `nsh-node` 组件，以及应用的启动和结束。
// `src/shell` 里的文件只把这里的定义交给 `Page` 和 `Component`。

import './realm/builtins.ts'
import './elements/view.ts'
import './elements/scroll.ts'
import './elements/image.ts'
import './elements/input.ts'
import './elements/canvas.ts'
import './elements/media.ts'
import './elements/surfaces.ts'

import { onSettled } from './core/reactive.ts'
import { Node } from './core/node.ts'
import { abandon, adopt, commit, live, onWake, resetTree, root, setRoot } from './core/tree.ts'
import { startEnv, stopEnv, syncEnv } from './core/env.ts'
import { mountAgain, unmountApp } from './core/rt.ts'
import { prepareRandom } from './realm/random.ts'
import { config, configure, device, type Config } from './services/config.ts'
import { address } from './services/device.ts'
import { host, hostEvent, setHostModule, shareCard } from './services/host.ts'
import { answerDialog, resetDialogs } from './services/dialogs.ts'
import { startKeyboard, stopKeyboard } from './services/keyboard.ts'
import { attachPage, detachPage, resetPages, syncPages, type Page } from './services/pages.ts'
import { fields } from './elements/input.ts'
import { images } from './elements/image.ts'
import { natives, videoEvent } from './elements/media.ts'
import { resetResponder } from './input/responder.ts'
import { resetTouches, touches } from './input/touch.ts'
import { scrolls } from './input/scroll.ts'

export interface Parts { config: Config; load: () => Promise<any>; host?: () => Promise<any> }
let parts: Parts
export const setup = (given: Parts) => void (parts = given)

// 提交 ----------------------------------------------------------------------

let queued = false
function flush() {
  queued = false
  if (!root) return
  try {
    syncEnv()
    commit()
    syncPages()
  } catch (error) {
    showError(error)
    throw error
  }
}
const schedule = () => {
  if (queued) return
  queued = true
  void Promise.resolve().then(flush)
}
onWake(schedule)
onSettled(schedule)

// 启动 ----------------------------------------------------------------------

let first: any = null
let loaded = false

const showError = (error: any) => {
  const text = String(error?.stack || error?.message || error)
  console.error('[nsh]', error)
  if (first && (parts.config.development || !loaded)) first.setData({ err: text })
}
const onError = (error: any) => parts.config.development && first?.setData({ err: String(error?.reason?.stack || error?.reason || error?.message || error) })

let listening = false
/** 小程序级的事件只接一次：应用的页面可以关掉再进。 */
function listenOnce() {
  if (listening) return
  listening = true
  wx.onUnhandledRejection?.(onError)
  wx.onError?.(onError)
  for (const [event, name] of [['onAppShow', 'show'], ['onAppHide', 'hide']]) wx[event]?.((detail: any) => first && hostEvent(name, detail || {}))
}

async function start(page: any, query: any) {
  if (first) stop()
  first = page
  configure(parts.config)
  const url = query.url && decode(query.url)
  if (url) address.current = url
  listenOnce()
  startEnv()
  startKeyboard()
  Object.assign(host.params, { platform: 'weapp', navigation: config.navigation, capsule: device.capsule, statusBarHeight: device.statusBar, launch: wx.getLaunchOptionsSync?.() || {} })
  const node = new Node('root')
  setRoot(node)
  flush()
  attachPage(page, null)
  try {
    await prepareRandom()
    if (parts.host) {
      const module = await parts.host()
      setHostModule(module.default || module)
    }
    if (first !== page) return
    // 模块只执行一次：再次进入时把上次的应用重新挂上。
    // 打开它的地址：第一次先留着，等应用接上监听；之后等组件挂好再送，两处的监听都收得到。
    if (loaded) {
      mountAgain()
      if (url) address.open(url)
    } else {
      if (url) address.open(url)
      await parts.load()
    }
    loaded = true
  } catch (error) {
    showError(error)
  }
}
const decode = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

function stop() {
  unmountApp()
  stopEnv()
  stopKeyboard()
  resetPages()
  resetTouches()
  resetResponder()
  resetDialogs()
  resetTree()
  first = null
}

/** `pages/index`：第一个启动应用；之后每压入一屏再打开一个，带着屏的编号（`?screen=`）。 */
export const page = {
  data: { r: null as any, o: [] as any[], m: false, dlg: null as any, err: '' },

  onLoad(this: any, query: any) {
    if (query.screen) {
      if (root) attachPage(this as Page, Number(query.screen))
      else wx.navigateBack({ fail: () => wx.reLaunch({ url: '/pages/index/index' }) })
      return
    }
    void start(this, query)
  },
  onUnload(this: any) {
    if (first === this) stop()
    else detachPage(this as Page)
  },
  onShareAppMessage: (e: any) => shareCard(e.from),
  onTouchMove: (e: any) => touches.move(e),

  // 平台自己画的对话框（`services/dialogs.ts`）。没有输入过时用原来的内容。
  onDialogText(this: any, e: any) {
    this.typed = e.detail.value
  },
  onDialogButton(this: any, e: any) {
    const { dlg } = this.data
    const { index } = e.currentTarget.dataset
    const text = this.typed === undefined ? dlg.input || '' : this.typed
    const button = dlg.buttons.find((b: any) => b.i === index)
    if (dlg.required && !text && button && button.style !== 'cancel') return
    this.typed = undefined
    answerDialog(index, text)
  },
  onDialogMask(this: any) {
    if (answerDialog(null)) this.typed = undefined
  },
  onError(this: any) {
    this.setData({ err: '' })
  },
  onKeep() {},
}

// 事件 ----------------------------------------------------------------------

const idOf = (target: any): number | undefined => target?.dataset?.i
/** 按下的是哪个节点：事件的目标，没有编号时是绑定的节点。 */
const targetOf = (e: any) => idOf(e.target) ?? idOf(e.currentTarget)
const touch = (use: (id: number, e: any) => void) => (e: any) => use(targetOf(e), e)
/** 组件自己的事件（滚动、输入）只看绑定的节点。 */
const own = (use: (node: Node, detail: any, e: any) => void) => (e: any) => {
  const node = live.get(idOf(e.currentTarget))
  if (node?.mounted) use(node, e.detail || {}, e)
}

export const node = {
  options: { virtualHost: true, addGlobalClass: true, pureDataPattern: /^_/ },
  properties: { n: { type: Object, value: { i: 0, k: '', s: '', c: {} as Record<string, any>, o: [] as string[] } } },
  observers: {
    'n.i'(this: any, id: number) {
      this.adopt(id)
    },
  },
  lifetimes: {
    attached(this: any) {
      this.ready_ = true
      this.adopt(this.data.n?.i)
    },
    detached(this: any) {
      this.ready_ = false
      if (this.id_) abandon(this.id_, this)
    },
  },
  methods: {
    adopt(this: any, id: number) {
      if (!this.ready_ || id === this.id_) return
      if (this.id_) abandon(this.id_, this)
      this.id_ = id
      if (id) adopt(id, this)
    },
    onTap: touch((id, e) => touches.tap(id, e)),
    onTouchStart: touch((id, e) => touches.start(id, e)),
    onTouchMove: touch((_, e) => touches.move(e)),
    onTouchEnd: touch((_, e) => touches.end(e, false)),
    onTouchCancel: touch((_, e) => touches.end(e, true)),
    onScroll: own((n, detail) => scrolls.scrolled(n, detail)),
    onDragStart: own((n) => scrolls.dragStart(n)),
    onDragEnd: own((n) => scrolls.dragEnd(n)),
    onPull: own((n, detail) => scrolls.pull(n, detail.dy || 0)),
    onRefresh: own((n) => scrolls.refresh(n)),
    onInput: own((n, detail) => fields.input(n, detail)),
    onFocus: own((n) => fields.focused(n)),
    onBlur: own((n) => fields.blurred(n)),
    onConfirm: own((n, detail) => fields.submitted(n, detail)),
    onSelection: own((n, detail) => fields.selected(n, detail)),
    onLines: own((n, detail) => fields.lines(n, detail)),
    onImageLoad: own((n, detail) => images.loaded(n, detail)),
    onImageError: own((n, detail) => images.failed(n, detail)),
    onVideo: own((n, detail, e) => videoEvent(n, e.type, detail)),
    onNative: own((n, detail) => natives.event(n, detail)),
    onNativeSize: own((n, detail) => natives.sized(n, detail)),
  },
}
