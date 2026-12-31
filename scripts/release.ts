// 发布用：核对版本，取 CHANGELOG 里这一版的说明。
//
//   node scripts/release.ts check v0.12.0    核对标签和各处写的版本，输出 version、dist-tag、prerelease
//   node scripts/release.ts notes v0.12.0    输出 CHANGELOG.md 里这一版的说明
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')

/** `v0.12.0`、`v0.12.0-beta.1`。beta 用 `beta`，不占 `latest`。 */
export function parseTag(tag: string) {
  const [, version, beta] = /^v(\d+\.\d+\.\d+(-beta\.\d+)?)$/.exec(tag) || []
  if (!version) throw new Error(`标签 ${tag} 不对：要是 v0.12.0 或 v0.12.0-beta.1 这样的`)
  return { version, distTag: beta ? 'beta' : 'latest', prerelease: !!beta }
}

/** 几处写着版本的地方。 */
export function versions(root = ROOT): Record<string, string | undefined> {
  const read = (file: string) => readFileSync(join(root, file), 'utf8')
  return {
    'package.json': JSON.parse(read('package.json')).version,
    'nsh.json': JSON.parse(read('nsh.json')).version,
    'src/cli/main.ts': /^export const VERSION = '([^']+)'/m.exec(read('src/cli/main.ts'))?.[1],
  }
}

/** 返回和标签不同的，没有时是空的。 */
export const mismatches = (version: string, found: Record<string, string | undefined>) =>
  Object.entries(found).filter(([, v]) => v !== version).map(([file, v]) => `${file} 里是 ${v ?? '（没有找到）'}，标签是 ${version}`)

/** `## 版本` 下面、下一个二级标题以前的内容。beta 没有自己的一节时用正式版的。 */
export function notes(changelog: string, version: string): string {
  const sections = changelog.split(/^## /m).slice(1).map((text) => {
    const end = text.indexOf('\n')
    return { title: text.slice(0, end < 0 ? undefined : end).trim(), body: end < 0 ? '' : text.slice(end).trim() }
  })
  const found = [version, version.replace(/-.*/, '')].map((name) => sections.find((s) => /^[\w.-]*/.exec(s.title)[0] === name)).find(Boolean)
  if (!found?.body) throw new Error(`CHANGELOG.md 里没有 ${version} 的说明`)
  return found.body
}

if (process.argv[1] === import.meta.filename) {
  const [, , command, tag = ''] = process.argv
  try {
    const { version, distTag, prerelease } = parseTag(tag)
    const text = () => notes(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), version)
    if (command === 'notes') console.log(text())
    else if (command === 'check') {
      const wrong = mismatches(version, versions())
      if (wrong.length) throw new Error(wrong.join('\n'))
      // 没有说明的也不发布。
      text()
      console.log(`version=${version}\ndist-tag=${distTag}\nprerelease=${prerelease}`)
    } else throw new Error('用法：node scripts/release.ts check|notes <标签>')
  } catch (error) {
    console.error(`错误：${(error as Error).message}`)
    process.exitCode = 1
  }
}
