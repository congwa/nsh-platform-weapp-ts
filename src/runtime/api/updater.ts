// `nsh/updater`：小程序由微信更新。`wx.getUpdateManager` 已经在后台下载，这里接上“重启用新版本”。

import { config, unavailable } from '../services/config.ts'
import { appInfo } from './device.ts'
import { showDialog } from '../services/dialogs.ts'

const update = { version: '', notes: '', url: '', canInstall: true }
let state: Promise<boolean> | null = null
let ready: Promise<void> | null = null
const manager = () => (typeof wx.getUpdateManager === 'function' ? wx.getUpdateManager() : null)

function watch(): Promise<boolean> {
  if (state) return state
  const m = manager()
  if (!m) return (state = Promise.resolve(false))
  ready = new Promise((resolve, reject) => {
    m.onUpdateReady(() => resolve())
    m.onUpdateFailed(() => reject(new Error('新版本没有下载成功')))
  })
  ready.catch(() => {})
  return (state = new Promise((resolve) => m.onCheckForUpdate((r: any) => resolve(!!r.hasUpdate))))
}
export const checkForUpdate = async (_options?: any) => ((await watch()) ? { ...update } : null)
export async function downloadUpdate(progress?: (p: { received: number; total: number | null }) => void) {
  if (!(await watch())) throw unavailable('安装更新：没有新版本')
  await ready
  progress?.({ received: 1, total: 1 })
}
export async function installAndRestart() {
  if (!(await watch())) throw unavailable('安装更新：没有新版本')
  await ready
  manager()?.applyUpdate()
}
/** 微信下次冷启动会用新版本。 */
export async function installOnQuit() {
  if (!(await watch())) throw unavailable('安装更新：没有新版本')
}
export async function promptForUpdate(_options?: any) {
  if (!(await watch())) return false
  await downloadUpdate()
  const { index } = await showDialog({ title: '有新版本', message: '重启后使用新版本', buttons: [{ label: '以后', style: 'cancel' }, { label: '重启' }] }).answer
  if (index === 1) await installAndRestart()
  return index === 1
}
export const checkForPackage = () => Promise.resolve(null)

// 小程序不能下载代码来执行：没有代码包更新，也没有扩展。
export const downloadPackage = (_progress?: any): Promise<void> => Promise.reject(unavailable('下载代码包'))
export const restartToPackage = (): Promise<void> => Promise.reject(unavailable('换用下载的代码包'))
export const runningPackage = () => null
export function shellInfo() {
  const { version, build } = appInfo() as any
  return { version: version ?? null, build: build ?? null, nshVersion: config.nshVersion, packages: false }
}
export const checkForExtension = (_id: string, _options?: any) => Promise.resolve(null)
export const downloadExtension = (_update: any, _progress?: any): Promise<void> => Promise.reject(unavailable('下载扩展'))
export const installedExtensions = () => []
