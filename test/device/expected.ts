// 在 Node 里运行 test/apps/device/cases.ts，结果写进应用的 expected.json。改了那些用例以后运行一次。
//
//   node test/device/expected.ts
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runCases } from '../apps/device/cases.ts'

export const FILE = join(import.meta.dirname, '../apps/device/expected.json')

if (process.argv[1] === import.meta.filename) {
  const found = await runCases()
  writeFileSync(FILE, JSON.stringify(found, null, 2) + '\n')
  console.log(`${Object.keys(found).length} 项 → ${FILE}`)
}
