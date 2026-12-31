// 统一格式的补丁（`git diff`、`diff -u`）。

import type { Hunk } from './algorithm.ts'

type Line = [' ' | '+' | '-' | '\\', string]
export interface PatchHunk { oldStart: number; oldCount: number; newStart: number; newCount: number; header: string; lines: Line[] }
export interface FilePatch { oldPath: string | null; newPath: string | null; hunks: PatchHunk[]; binary: boolean; renamed: boolean; copied: boolean }

const empty = (): FilePatch => ({ oldPath: null, newPath: null, hunks: [], binary: false, renamed: false, copied: false })
const strip = (text: string, prefix: string) => (text.startsWith(prefix) ? text.slice(prefix.length) : text)

export function parsePatch(text: string): FilePatch[] {
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  const files: FilePatch[] = []
  let git = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '')
    const last = files[files.length - 1]
    if (line.startsWith('diff --git ')) {
      git = true
      const names = gitNames(line.slice(11))
      files.push({ ...empty(), oldPath: names?.[0] ?? null, newPath: names?.[1] ?? null })
    } else if (git && last && !last.hunks.length && extended(last, line)) {
      // 这一行已经记到文件上。
    } else if (line.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) {
      if (!last || last.hunks.length || !git) {
        git = false
        files.push(empty())
      }
      const file = files[files.length - 1]
      file.oldPath = pathOf(line.slice(4), git ? 'a/' : '')
      file.newPath = pathOf(lines[++i].replace(/\r$/, '').slice(4), git ? 'b/' : '')
    } else if (line.startsWith('@@ ')) {
      if (!files.length) files.push(empty())
      const at = i + 1
      const hunk = hunkHeader(line, at)
      let [oldLeft, newLeft] = [hunk.oldCount, hunk.newCount]
      while (i + 1 < lines.length) {
        const next = lines[i + 1]
        if (!oldLeft && !newLeft && next[0] !== '\\') break
        const kind = (!next || next === '\r' ? ' ' : next[0]) as Line[0]
        if (!' +-\\'.includes(kind)) throw new Error(`第 ${i + 2} 行：改动里不该有 ${JSON.stringify(next)}`)
        if (kind === ' ' || kind === '-') oldLeft--
        if (kind === ' ' || kind === '+') newLeft--
        if (oldLeft < 0 || newLeft < 0) throw new Error(`第 ${i + 2} 行：第 ${at} 行的改动比它标的行数多`)
        hunk.lines.push([kind, next === '\r' ? next : next.slice(1)])
        i++
      }
      if (oldLeft || newLeft) throw new Error(`第 ${i + 1} 行：改动 ${JSON.stringify(line)} 没有写完`)
      files[files.length - 1].hunks.push(hunk)
    }
  }
  return files
}

function hunkHeader(line: string, at: number): PatchHunk {
  const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/s.exec(line)
  if (!m) throw new Error(`第 ${at} 行：改动的开头写错了 ${JSON.stringify(line)}`)
  return { oldStart: +m[1], oldCount: +(m[2] ?? 1), newStart: +m[3], newCount: +(m[4] ?? 1), header: m[5], lines: [] }
}

function extended(file: FilePatch, line: string) {
  const rest = (prefix: string) => (line.startsWith(prefix) ? line.slice(prefix.length) : null)
  let name: string | null
  if (rest('new file mode ') !== null) file.oldPath = null
  else if (rest('deleted file mode ') !== null) file.newPath = null
  else if ((name = rest('rename from ')) !== null) [file.renamed, file.oldPath] = [true, unquoted(name)]
  else if ((name = rest('rename to ')) !== null) [file.renamed, file.newPath] = [true, unquoted(name)]
  else if ((name = rest('copy from ')) !== null) [file.copied, file.oldPath] = [true, unquoted(name)]
  else if ((name = rest('copy to ')) !== null) [file.copied, file.newPath] = [true, unquoted(name)]
  else if (line.startsWith('Binary files ') || line === 'GIT binary patch') file.binary = true
  else return /^(old mode|new mode|similarity index) /.test(line)
  return true
}

function gitNames(names: string): [string, string] | null {
  if (names[0] === '"') {
    const old = unquote(names)
    if (!old || old[1][0] !== ' ') return null
    const rest = old[1].slice(1)
    const fresh = rest[0] === '"' ? unquote(rest)?.[0] : rest
    return fresh === undefined ? null : [strip(old[0], 'a/'), strip(fresh, 'b/')]
  }
  const quoted = names.indexOf(' "b/')
  if (quoted >= 0) {
    const fresh = unquote(names.slice(quoted + 1))
    return fresh && [strip(names.slice(0, quoted), 'a/'), strip(fresh[0], 'b/')]
  }
  // 名字里有空格时：前后两半去掉 `a/`、`b/` 相同。
  const half = names.length >> 1
  const [a, b] = [strip(names.slice(0, half), 'a/'), strip(names.slice(half + 1), 'b/')]
  if (names.length % 2 && names[half] === ' ' && a === b) return [a, b]
  const at = names.indexOf(' b/')
  return at < 0 ? null : [strip(names.slice(0, at), 'a/'), names.slice(at + 3)]
}

function pathOf(name: string, prefix: string) {
  name = name.split('\t')[0].trimEnd()
  return name === '/dev/null' ? null : strip(unquoted(name), prefix)
}
const unquoted = (name: string) => {
  const out = unquote(name)
  return out && !out[1] ? out[0] : name
}
/** `"a\303\251.txt"`：八进制是 UTF-8 的字节。 */
function unquote(text: string): [string, string] | null {
  if (text[0] !== '"') return null
  let hex = ''
  const ESCAPES: Record<string, number> = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11 }
  for (let i = 1; i < text.length; ) {
    if (text[i] === '"') {
      try {
        return [decodeURIComponent(hex), text.slice(i + 1)]
      } catch {
        return null
      }
    }
    let byte: number
    if (text[i] === '\\') {
      const octal = /^[0-7]{1,3}/.exec(text.slice(i + 1, i + 4))
      if (octal) {
        byte = parseInt(octal[0], 8)
        i += 1 + octal[0].length
      } else {
        byte = ESCAPES[text[i + 1]] ?? text.charCodeAt(i + 1)
        i += 2
      }
      if (!(byte < 256)) return null
      hex += '%' + byte.toString(16).padStart(2, '0')
    } else {
      const c = String.fromCodePoint(text.codePointAt(i))
      hex += encodeURIComponent(c)
      i += c.length
    }
  }
  return null
}

const fileLine = (start: number, count: number) => (count ? Math.max(0, start - 1) : start)

/** 补丁里的行拼成两段文字；`firsts` 是每处改动在文件里从第几行开始，`starts` 是在拼好的文字里从第几行开始。 */
export function textsOf(file: FilePatch) {
  let [old, fresh] = ['', '']
  let [o, n] = [0, 0]
  const firsts: [number, number][] = []
  const starts: [number, number][] = []
  const blocks: Hunk[] = []
  /** 挨着的改动连同上下文，中间没有跳过的行。 */
  const runs: Hunk[] = []
  let run: Hunk | null = null
  let block: Hunk | null = null
  let end: [number, number] | null = null
  const close = () => {
    if (block) blocks.push(block)
    block = null
  }
  for (const hunk of file.hunks) {
    const first: [number, number] = [fileLine(hunk.oldStart, hunk.oldCount), fileLine(hunk.newStart, hunk.newCount)]
    if (end && (first[0] > end[0] || first[1] > end[1])) {
      close()
      run = null
    }
    end = [first[0] + hunk.oldCount, first[1] + hunk.newCount]
    firsts.push(first)
    starts.push([o, n])
    hunk.lines.forEach(([kind, text], i) => {
      if (kind === '\\') return
      const line = text + (hunk.lines[i + 1]?.[0] === '\\' ? '' : '\n')
      if (kind === ' ') close()
      else {
        block ||= { old: [o, o], new: [n, n] }
        if (kind === '-') block.old[1] = o + 1
        else block.new[1] = n + 1
      }
      if (kind !== '+') old += line, o++
      if (kind !== '-') fresh += line, n++
    })
    const [from, to] = starts[starts.length - 1]
    if (o > from || n > to) {
      if (!run) runs.push((run = { old: [from, o], new: [to, n] }))
      else [run.old[1], run.new[1]] = [o, n]
    }
  }
  close()
  return { old, new: fresh, firsts, starts, blocks, runs }
}
