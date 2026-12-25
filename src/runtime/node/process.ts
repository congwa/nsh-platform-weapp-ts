// `process` 和 `os`：小程序不能启动进程。

import { denied } from '../services/access.ts'
import { config, device, unavailable } from '../services/config.ts'
import { cacheDir, dataDir } from '../services/files.ts'

const PLATFORMS: Record<string, string> = { ios: 'ios', android: 'android', ohos: 'android', windows: 'windows', mac: 'macos', devtools: 'web' }
const systemOf = () => PLATFORMS[device.platform] || 'web'
export const run = () => Promise.reject(unavailable('启动进程'))
export function spawn(): any {
  throw unavailable('启动进程')
}
export function exit(_code?: number) {
  if (!config.capabilities?.process?.exit) throw denied('process.exit() is not granted; set capabilities.process.exit to true in the manifest', 'process', 'exit')
  wx.exitMiniProgram?.({ fail() {} })
}
export const nextTick = (fn: (...args: any[]) => void, ...args: any[]) => void Promise.resolve().then(() => fn(...args))
export class ChildProcess {}
const process = { run, spawn, exit, nextTick, ChildProcess, env: {} as Record<string, string>, dataDir, cacheDir, get platform() { return systemOf() }, get arch() { return 'unknown' } }
export default process
export const platform = 'web'
export const arch = 'unknown'
