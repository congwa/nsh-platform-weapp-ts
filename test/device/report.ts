// 设备测试的结果文件：格式和检查。应用里的 `report.ts` 生成，`run.ts` 和 `scripts/devices.ts` 读。
import { autoChecks, manualChecks } from '../apps/device/checks.ts'

type Values = Record<string, any> | null
export interface Item { id: string; title: string; status: string; value: Values; note?: string | null }
export interface Report {
  schema: 1
  version: string | null
  commit: string | null
  date: string
  finished: boolean
  environment: Record<'brand' | 'model' | 'system' | 'platform' | 'wechat' | 'sdk' | 'webview', string | null>
  auto: Item[]
  manual: Item[]
}

const AUTO = ['pass', 'fail', 'none']
const MANUAL = ['pass', 'fail', 'todo', 'skip']
const ENVIRONMENT = ['brand', 'model', 'system', 'platform', 'wechat', 'sdk', 'webview']
/** 用户标识和小程序的编号：键名，或者像 openid、AppID 的值。 */
const PRIVATE_KEY = /openid|unionid|session|token|nickname|avatar|phone|appid/i
const PRIVATE_VALUE = /\bwx[0-9a-f]{16}\b|(?<![\w-])o[\w-]{27}(?![\w-])/

/** 返回不对的地方，没有时是空的。 */
export function problems(report: any): string[] {
  const out: string[] = []
  if (!report || typeof report !== 'object') return ['不是对象']
  if (report.schema !== 1) out.push(`schema 是 ${report.schema}，只认识 1`)
  if (Number.isNaN(Date.parse(report.date))) out.push('date 不是日期')
  if (report.finished !== true) out.push('自动检查没有做完')
  if (!report.commit) out.push('没有提交号：用 npm run test:device 打包')
  for (const key of ENVIRONMENT) if (report.environment?.[key] !== null && typeof report.environment?.[key] !== 'string') out.push(`environment.${key} 要是字符串或 null`)
  for (const [name, known, all] of [['auto', autoChecks, AUTO], ['manual', manualChecks, MANUAL]] as const) {
    const items: any[] = Array.isArray(report[name]) ? report[name] : []
    if (items.map((item) => item?.id).join() !== known.map((item) => item.id).join()) out.push(`${name} 和清单里的检查对不上`)
    for (const item of items) if (!all.includes(item?.status)) out.push(`${name} 的 ${item?.id} 的结果是 ${item?.status}`)
  }
  const look = (value: any, at: string) => {
    if (typeof value === 'string' && PRIVATE_VALUE.test(value)) out.push(`${at} 像是用户或小程序的编号`)
    if (value && typeof value === 'object') for (const [key, v] of Object.entries(value)) {
      if (PRIVATE_KEY.test(key)) out.push(`${at}.${key} 不能写进结果`)
      look(v, `${at}.${key}`)
    }
  }
  look(report, '结果')
  return out
}
