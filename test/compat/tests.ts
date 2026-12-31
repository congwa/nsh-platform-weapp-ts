// 官方用 `nsh/test` 写的用例：照原文运行，`open`、`expect` 换成对小程序页面的操作和检查。每个 `expect`、`waitFor` 是一步。

import { readdirSync, readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import path from 'node:path'
import * as esbuild from 'esbuild'
import type { Bench, Case } from './steps.ts'

interface Size { width?: number; height?: number }
interface View { id: number; up: number; testID?: string; label?: string; text?: string; role?: string; disabled: boolean; current?: string; box: { x: number; y: number; width: number; height: number } | null }

/** 一组里的 `<名字>.test.tsx` 用这一组的应用；`<名字>/App.test.tsx` 自带应用。 */
export const testsIn = (source: string, group: string): Case[] =>
  readdirSync(path.join(source, group), { withFileTypes: true }).flatMap((entry): Case[] => {
    const dir = path.join(source, group, entry.name)
    if (entry.isFile() && entry.name.endsWith('.test.tsx')) return [{ group, name: entry.name.replace('.test.tsx', '-test'), steps: [], test: dir }]
    return entry.isDirectory() && readdirSync(dir).includes('App.test.tsx') ? [{ group, name: entry.name, steps: [], test: path.join(dir, 'App.test.tsx'), app: `${group}/${entry.name}` }] : []
  })

/** `id:a >> role:button[名字]`、`text:字`，只有字时是文字。 */
function find(views: View[], selector: string): View | null {
  let within: number | null = null
  for (const part of selector.split(' >> ')) {
    const [, kind = 'text', want, name] = /^(?:(id|text|label|role):)?([^]*?)(?:\[(.+)\])?$/.exec(part)
    const key = ({ id: 'testID', text: 'text', label: 'label', role: 'role' } as const)[kind as 'id']
    const inside = (i: number, outer: number): boolean => i >= 0 && (views[i].up === outer || inside(views[i].up, outer))
    const called = (i: number) => (views[i].label ?? views.flatMap((v, at) => (v.text && inside(at, i) ? [v.text] : [])).join(' ')) === name
    const at = views.findIndex((v, i) => v[key] === want && (within === null || inside(i, within)) && (name === undefined || called(i)))
    if (at < 0) return null
    within = at
  }
  return views[within]
}
const same = (a: any, b: any): boolean => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1.01 : Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => same(v, b[i])) : isDeepStrictEqual(a, b))

export async function runTest(one: Case, fresh: (size: Size) => Promise<Bench>): Promise<{ step: string; found: string | null }[]> {
  const results: { step: string; found: string | null }[] = []
  let name = ''
  const report = (what: string, found: string | null) => {
    const step = `${name}：${what}`
    const count = results.filter((r) => r.step === step || r.step.startsWith(`${step} #`)).length
    results.push({ step: count ? `${step} #${count + 1}` : step, found })
  }
  const open = async (_: string, size: Size = {}) => {
    const bench = await fresh(size)
    let views: View[] = []
    /** 等画完、动画停下，再记下整个页面：官方的读取都是同步的。 */
    const look = async () => {
      let last = ''
      for (const end = Date.now() + 2000; Date.now() < end;) {
        await bench.settle()
        const now = JSON.stringify((views = await bench.ask('snapshot()')))
        if (now === last) return
        last = now
        await new Promise((done) => setTimeout(done, 100))
      }
    }
    const act = async (line: string) => {
      const { found } = await bench.run(line)
      if (found) report(line, found)
      await look()
    }
    await look()
    return {
      texts: () => views.flatMap((v) => (v.text ? [v.text] : [])),
      layout: (selector: string) => find(views, selector)?.box,
      accessibility: (selector: string) => find(views, selector),
      shows: (selector: string) => !!find(views, selector),
      press: async (selector: string) => {
        const view = find(views, selector)
        return view ? act(`tap node:${view.id}`) : report(`press ${selector}`, '没有这个视图')
      },
      keyboard: { press: (key: string) => act(`key ${key}`) },
      wait: async (ms: number) => {
        await act(`wait ${ms}`)
      },
      waitFor: async (text: string) => {
        report(`waitFor ${text}`, (await bench.run(`expect ${text}`)).found)
        await look()
      },
    }
  }
  const expect = (value: any, not = false): any => {
    const matcher = (what: string, test: (want: any) => boolean) => (want?: any) => {
      const words = `${not ? 'not ' : ''}${what}${want === undefined ? '' : ` ${JSON.stringify(want)}`}`
      report(words, test(want) !== not ? null : `是 ${JSON.stringify(value)}`)
    }
    return {
      toBe: matcher('toBe', (want) => same(value, want)),
      toEqual: matcher('toEqual', (want) => same(value, want)),
      toBeUndefined: matcher('toBeUndefined', () => value === undefined),
      toContain: matcher('toContain', (want) => value.includes(want)),
      ...(!not && { get not() { return expect(value, true) } }),
    }
  }
  const tests: [string, () => Promise<void>][] = []
  const { code } = await esbuild.transform(readFileSync(one.test, 'utf8'), { loader: 'tsx', format: 'cjs' })
  new Function('require', 'exports', 'module', code)(() => ({ open, expect, test: (title: string, run: () => Promise<void>) => tests.push([title, run]) }), {}, {})
  for (const [title, run] of tests) {
    name = title
    await run()
  }
  return results
}
