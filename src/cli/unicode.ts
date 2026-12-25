// 正则里的 Unicode 属性（`\p{L}`）：给不认识它们的引擎准备码位表。见 `src/runtime/realm/regexp.ts`。

import { readFile } from 'node:fs/promises'
import * as esbuild from 'esbuild'

const LAST = 0x110000

/** 代码里提到的属性：字面量、`new RegExp` 的字符串都算。 */
export function propertiesIn(code: string): string[] {
  const names = new Set<string>()
  for (const [, name] of code.matchAll(/\\[pP]\{([\w=]+)\}/g)) {
    try {
      new RegExp(`\\p{${name}}`, 'u')
      names.add(name)
    } catch {
      // 不是属性：别的语言的例子、写错的。
    }
  }
  return [...names].sort()
}

/** 每个码位属于哪些属性，相同的连成一段。 */
export function runsOf(names: string[]): string {
  const masks = new Float64Array(LAST)
  names.forEach((name, i) => {
    const re = new RegExp(`\\p{${name}}`, 'u')
    for (let c = 0; c < LAST; c++) if (re.test(String.fromCodePoint(c))) masks[c] += 2 ** i
  })
  const out: string[] = []
  for (let from = 0, c = 1; c <= LAST; c++) {
    if (c < LAST && masks[c] === masks[from]) continue
    out.push((c - from).toString(36) + (masks[from] ? `.${masks[from].toString(36)}` : ''))
    from = c
  }
  return out.join(',')
}

/** 导出 `RegExp` 的 CommonJS 模块。 */
export async function regexpModule(names: string[], runtime: string): Promise<string> {
  const { code } = await esbuild.transform(await readFile(`${runtime}/realm/regexp.ts`, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2018', minify: true, charset: 'utf8', footer: `module.exports=module.exports.regexp(${JSON.stringify(names)},${JSON.stringify(runsOf(names))})` })
  return code
}
