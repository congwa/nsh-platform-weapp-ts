// 命令行程序编译成 `dist/cli.mjs`：Node 不给 `node_modules` 里的文件去类型。
import { build } from 'esbuild'

await build({
  entryPoints: [new URL('../src/cli/main.ts', import.meta.url).pathname],
  outfile: new URL('../dist/cli.mjs', import.meta.url).pathname,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['esbuild'],
  legalComments: 'none',
})
