// 运行时文件之间的依赖方向。
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const ROOT = path.join(import.meta.dirname, '../../src/runtime')
const imports = new Map<string, string[]>()
for (const name of readdirSync(ROOT, { recursive: true }) as string[]) {
  if (!name.endsWith('.ts')) continue
  const text = readFileSync(path.join(ROOT, name), 'utf8')
  const found = [...text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?from\s+)?'(\.[^']+)'/gm)]
  imports.set(name, found.map(([, to]) => path.join(path.dirname(name), to)).filter((to) => to.endsWith('.ts')))
}
const reach = (from: string) => {
  const seen = new Set<string>()
  const visit = (name: string) => {
    if (seen.has(name)) return
    seen.add(name)
    imports.get(name)?.forEach(visit)
  }
  visit(from)
  return [...seen]
}

test('每个文件都先导入 `realm/index.ts`：它不能依赖响应式系统、节点树和样式', () => {
  assert.deepEqual(reach('realm/index.ts').filter((name) => /^(core|style|elements|base|input|motion)\//.test(name)), [])
})

test('节点树和样式不依赖元素、组件和应用接口', () => {
  for (const file of ['core/reactive.ts', 'core/node.ts', 'core/tree.ts', 'style/css.ts', 'style/tailwind.ts']) {
    assert.deepEqual(reach(file).filter((name) => /^(elements|base|api|motion)\//.test(name)), [], file)
  }
})
