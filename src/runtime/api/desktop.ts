// `nsh/desktop`：小程序只有一个窗口。`isAvailable` 是 false；`<Window>` 直接显示里面的内容。

import { signal } from '../core/reactive.ts'
import { insert, element, component } from '../core/rt.ts'
import { windowSize } from '../core/env.ts'
import { unavailable } from '../services/config.ts'
import { allows, refused } from '../services/access.ts'
import { setTitle } from '../services/host.ts'
import { showDialog } from '../services/dialogs.ts'
import { renderEffect } from '../core/reactive.ts'

export const isAvailable = false
const never = () => () => {}
const bounds = () => ({ origin: { x: 0, y: 0 }, size: windowSize() })
const state = () => ({ mode: 'normal', minimized: false, visible: true, focused: true, bounds: bounds(), contentBounds: bounds(), placement: { mode: 'normal', bounds: bounds() }, display: null as any, scaleFactor: 1 })
const nothing = () => {}
const main = {
  id: 'main', main: true, parent: null as any, state, titleBar: () => titleBar(),
  set: (attributes: any) => void (attributes?.title !== undefined && setTitle(attributes.title)),
  show: nothing, hide: nothing, focus: nothing, close: nothing, minimize: nothing, restore: nothing, setMode: nothing, setBounds: nothing, setPlacement: nothing, center: nothing, requestAttention: nothing, on: never,
}
const opened = signal(false)

export const Window = Object.assign(
  (props: any) => {
    if (props.id !== undefined && props.id !== 'main' && opened()) return null
    opened.set(true)
    if (typeof props.ref === 'function') props.ref(main)
    if ('title' in props) renderEffect(() => void (props.title != null && setTitle(String(props.title))))
    const box = element('view')
    Object.assign(box.props, { style: { flex: 1 } })
    insert(box, () => {
      const { children } = props
      return typeof children === 'function' ? component(children, {}) : children
    })
    return box
  },
  {
    open: () => {
      throw unavailable('打开窗口')
    },
    get: (id: string) => (id === 'main' ? main : null),
  },
)
export const currentWindow = () => main
export const windows = () => [main]
export const focusedWindow = () => main
export const windowState = state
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
