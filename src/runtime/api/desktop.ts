// `nsh/desktop`：小程序没有窗口，和官方的手机平台一样：`isAvailable` 是 false，`<Window>` 打开时显示里面的内容。

import { cleanup, getOwner, renderEffect, signal, untracked } from '../core/reactive.ts'
import { unavailable } from '../services/config.ts'
import { allows, refused } from '../services/access.ts'
import { setTitle } from '../services/host.ts'
import { showDialog } from '../services/dialogs.ts'
import { inWindow } from '../core/env.ts'

export const isAvailable = false
const never = () => () => {}
const nothing = () => {}
const main = {
  id: 'main', main: true, parent: null as any, state: () => null as any, titleBar: () => titleBar(),
  set: (attributes: any) => void (attributes?.title !== undefined && setTitle(attributes.title)),
  show: nothing, hide: nothing, focus: nothing, close: nothing, minimize: nothing, restore: nothing, setMode: nothing, setBounds: nothing, setPlacement: nothing, center: nothing, requestAttention: nothing, on: never,
}
/** 管标题的那个窗口：`main`，没有时是第一个。 */
const titled = signal<any>(null)
const isOpen = (props: any) => (props.open === undefined || props.open === null ? props.defaultOpen !== false : !!props.open)

export const Window = Object.assign(
  (props: any) => {
    const me = {}
    untracked(() => (props.id === 'main' || !titled()) && titled.set(me))
    cleanup(() => untracked(titled) === me && titled.set(null))
    if (typeof props.ref === 'function') props.ref(main)
    renderEffect(() => void (titled() === me && isOpen(props) && props.title != null && setTitle(String(props.title))))
    return () => (isOpen(props) ? inWindow.Provider({ value: true, get children() { return props.children } }) : null)
  },
  {
    open: () => {
      throw unavailable('打开窗口')
    },
    get: (_id: string) => null as any,
  },
)
export const currentWindow = () => {
  if (!getOwner()) throw new Error('currentWindow() 要在组件里调用；处理函数里用组件开头取到的那个')
  return main
}
export const windows = () => [main]
export const focusedWindow = () => null as any
export const windowState = () => null as any
export const titleBar = () => ({ height: 0, left: 0, right: 0 })
export const displays = () => [] as any[]

const reject = (what: string) => () => Promise.reject(unavailable(what))
export const openPath = reject('打开本地路径')
export const revealPath = reject('打开本地路径')
export const moveToTrash = reject('移到废纸篓')
export const FileDialog = { openFile: reject('文件对话框'), openFiles: reject('文件对话框'), openFolder: reject('文件对话框'), openFolders: reject('文件对话框'), saveFile: reject('文件对话框') }
/** 没有登记 `application` 时不执行，写日志。 */
const app = (act: () => void) => () => (allows('application') ? act() : console.warn(`[nsh] ${refused('application').message}`))
export const Application = {
  launch: () => ({ args: [] as string[], cwd: '' }),
  quit: app(() => wx.exitMiniProgram?.({ fail() {} })),
  restart: app(() => wx.restartMiniProgram?.({ path: '/pages/index/index', fail() {} })),
  setQuitMode: nothing, setQuitRequestOptions: nothing, cancelQuitRequest: nothing,
  launchAtLogin: () => Promise.resolve(false), setLaunchAtLogin: reject('开机启动'), on: never,
}
export const Menu = {
  setApplicationMenu: nothing, setDockMenu: nothing, perform: nothing, setMenuBar: nothing,
  /** 用系统的操作菜单显示。 */
  async popup(items: any[]) {
    const flat = (list: any[]): any[] => (list || []).filter((x) => x && x.type !== 'separator' && !x.disabled).flatMap((x) => (x.submenu ? flat(x.submenu) : x.label ? [x] : []))
    const list = flat(items)
    if (!list.length) return
    const { index } = await showDialog({ buttons: list.map((x) => ({ label: x.label, style: x.destructive ? 'destructive' : 'default' })), sheet: true }).answer
    list[index]?.onSelect?.()
  },
}
export const Tray = { set: nothing }
export const GlobalShortcut = { register: () => Promise.resolve(false), unregister: nothing, unregisterAll: nothing }
