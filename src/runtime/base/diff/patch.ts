// 统一格式的补丁（`git diff`、`diff -u`）。

import type { Hunk } from './algorithm.ts'

type Line = [' ' | '+' | '-' | '\\', string]
export interface PatchHunk { oldStart: number; oldCount: number; newStart: number; newCount: number; header: string; lines: Line[] }
export interface FilePatch {
  oldPath: string | null; newPath: string | null; hunks: PatchHunk[]; binary: boolean; renamed: boolean; copied: boolean
  /** 文件模式（`100644`）；重命名、复制时有多像（百分比）。 */
  oldMode: string | null; newMode: string | null; similarity: number | null
  /** 路径没有 `a/`、`b/` 这样的前缀：`diff -u`，或 git 的 `--no-prefix`。 */
  whole: boolean
}

const empty = (): FilePatch => ({ oldPath: null, newPath: null, hunks: [], binary: false, renamed: false, copied: false, oldMode: null, newMode: null, similarity: null, whole: false })
/** 重命名、复制：开头那几行写的是完整的路径。 */
const moved = (file: FilePatch) => file.renamed || file.copied
/** 去掉第一层目录：`a/`、`b/`，或 `diff.mnemonicPrefix` 的 `i/`、`w/`。 */
const withoutPrefix = (path: string) => (path.indexOf('/') > 0 ? path.slice(path.indexOf('/') + 1) : path)

/**
 * 列出的文件和 `git apply` 会改的一样：提交信息里写完整的差异也算，不完整的不算；别的文字跳过。
 */
export function parsePatch(text: string): FilePatch[] {
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  const trimmed = (i: number) => lines[i]?.replace(/\r$/, '')
  const files: FilePatch[] = []
  /** 正在读最后一个文件的开头，到第一行不认识的为止。 */
  let header = false
  /** 最后的 `diff --git` 在哪一行；它后面是不是马上接了别的文字。 */
  let named = 0
  let lone = false
  /** 在 `format-patch` 的提交信息里：像差异的可能只是引用了一段。 */
  let message = false
  /** 提交信息里第一处读不了的改动。后面没有 git 的文件时，坏的就是补丁自己。 */
  let broken: Error | null = null
  /** 提交信息里，改动只能从这一行开始：文件名后面，或上一处改动后面。 */
  let hunkAt = 0
  for (let i = 0; i < lines.length; i++) {
    const line = trimmed(i)
    const last = files[files.length - 1]
    if (header) {
      if (!/^(@@ -|diff|From)/.test(line) && extended(last, line)) {
        header = !last.binary
        if (message) [message, broken] = [false, null]
        continue
      }
      header = false
      lone = i === named + 1
      if (message) {
        // 后面没有别的开头行时，git 把提交信息里的 `diff --git` 当文字。
        files.pop()
        lone = false
      }
    }
    if (line.startsWith('From') && line.endsWith(' Mon Sep 17 00:00:00 2001')) message = true
    else if (line.startsWith('diff --git ')) {
      files.push(gitFile(line.slice(11)))
      header = true
      named = i
      lone = false
    } else if (line.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ') && (!message || lines[i + 2]?.startsWith('@@ -'))) {
      const next = trimmed(i + 1)
      if (lone && last && !last.hunks.length) {
        // 开头的几行之间隔了别的文字。
        extended(last, line)
        extended(last, next)
      } else files.push({ ...empty(), oldPath: patchName(line.slice(4)), newPath: patchName(next.slice(4)), whole: true })
      lone = false
      i++
      hunkAt = i + 1
    } else if (line.startsWith('@@ -') && (!message || i === hunkAt)) {
      if (!files.length) files.push({ ...empty(), whole: true })
      const file = files[files.length - 1]
      try {
        const { hunk, end } = readHunk(lines, i)
        file.hunks.push(hunk)
        i = end
        hunkAt = i + 1
      } catch (error) {
        if (!message) throw error
        if (!file.hunks.length) files.pop()
        broken ??= error as Error
      }
    }
  }
  if (header && message) files.pop()
  if (broken) throw broken
  // git 对一个补丁里的每条路径去掉同样的前缀。
  if (files.some((f) => !f.whole)) {
    for (const f of files) {
      if (!f.whole || moved(f)) continue
      f.oldPath &&= withoutPrefix(f.oldPath)
      f.newPath &&= withoutPrefix(f.newPath)
    }
  }
  return files
}

/** 读从 `lines[at]` 开始的一处改动；`end` 是它的最后一行。 */
function readHunk(lines: string[], at: number): { hunk: PatchHunk; end: number } {
  const line = lines[at].replace(/\r$/, '')
  const hunk = hunkHeader(line, at + 1)
  let [oldLeft, newLeft] = [hunk.oldCount, hunk.newCount]
  let i = at
  for (; i + 1 < lines.length; i++) {
    const next = lines[i + 1]
    if (!oldLeft && !newLeft && next[0] !== '\\') break
    // 空行：两边都有，前面的空格被别的工具去掉了。
    const kind = (!next || next === '\r' ? ' ' : next[0]) as Line[0]
    if (!' +-\\'.includes(kind)) throw new Error(`第 ${i + 2} 行：改动里不该有 ${JSON.stringify(next)}`)
    if (kind === ' ' || kind === '-') oldLeft--
    if (kind === ' ' || kind === '+') newLeft--
    if (oldLeft < 0 || newLeft < 0) throw new Error(`第 ${i + 2} 行：第 ${at + 1} 行的改动比它标的行数多`)
    hunk.lines.push([kind, next === '\r' ? next : next.slice(1)])
  }
  if (oldLeft || newLeft) throw new Error(`第 ${i + 1} 行：改动 ${JSON.stringify(line)} 没有写完`)
  return { hunk, end: i }
}

function hunkHeader(line: string, at: number): PatchHunk {
  const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/s.exec(line)
  if (!m) throw new Error(`第 ${at} 行：改动的开头写错了 ${JSON.stringify(line)}`)
  return { oldStart: +m[1], oldCount: +(m[2] ?? 1), newStart: +m[3], newCount: +(m[4] ?? 1), header: m[5], lines: [] }
}

/** 读 `diff --git` 后面的一行开头；不是开头时返回 `false`。 */
function extended(file: FilePatch, line: string) {
  const rest = (...prefixes: string[]) => {
    const prefix = prefixes.find((p) => line.startsWith(p))
    return prefix === undefined ? null : line.slice(prefix.length)
  }
  let value: string | null
  if ((value = rest('new file mode ')) !== null) [file.oldPath, file.newMode] = [null, value]
  else if ((value = rest('deleted file mode ')) !== null) [file.newPath, file.oldMode] = [null, value]
  else if ((value = rest('old mode ')) !== null) file.oldMode = value
  else if ((value = rest('new mode ')) !== null) file.newMode = value
  else if (rest('index ', 'dissimilarity index ') !== null) return true
  else if ((value = rest('--- ')) !== null) moved(file) || headerName(file, 'oldPath', value)
  else if ((value = rest('+++ ')) !== null) moved(file) || headerName(file, 'newPath', value)
  else if ((value = rest('rename from ', 'rename old ')) !== null) {
    file.renamed = true
    movedName(file, 'oldPath', value)
  } else if ((value = rest('rename to ', 'rename new ')) !== null) {
    file.renamed = true
    file.whole = movedName(file, 'newPath', value)
  } else if ((value = rest('copy from ')) !== null) {
    file.copied = true
    movedName(file, 'oldPath', value)
  } else if ((value = rest('copy to ')) !== null) {
    file.copied = true
    file.whole = movedName(file, 'newPath', value)
  } else if ((value = rest('similarity index ')) !== null) file.similarity = /^\d+%*$/.test(value) ? parseInt(value, 10) : null
  else if (line.startsWith('Binary files ') || line === 'GIT binary patch') file.binary = true
  else return false
  return true
}
/** 重命名、复制的那几行总是完整的路径。返回 `diff --git` 那行写的是不是也完整（没有前缀）。 */
function movedName(file: FilePatch, key: 'oldPath' | 'newPath', name: string) {
  const path = unquoted(name)
  const whole = file[key] !== path
  file[key] = path
  return whole
}
/** `---`、`+++` 里的名字。只有 `diff --git` 那行带前缀时，用那行的：git 改的是它。 */
function headerName(file: FilePatch, key: 'oldPath' | 'newPath', name: string) {
  const path = patchName(name)
  const short = path === null ? null : withoutPrefix(path)
  const known = file[key]
  if (path !== null && known !== null) {
    // 只有这里带前缀：这个补丁是有前缀的。
    if (file.whole && known !== path && known === short) file.whole = false
    if (known === (file.whole ? path : short) || (!path.includes('/') && (!file.whole || known.includes('/')))) return
  }
  file[key] = file.whole ? path : short
}

/** `diff --git` 那行的文件。同样的路径一字不差地写了两遍：没有前缀。 */
function gitFile(names: string): FilePatch {
  const halves = gitHalves(names)
  if (halves && halves[0] === halves[1]) {
    const path = unquoted(halves[0])
    return { ...empty(), oldPath: path, newPath: path, whole: true }
  }
  const found = gitNames(names)
  return { ...empty(), oldPath: found?.[0] ?? null, newPath: found?.[1] ?? null }
}
/** 路径没有变时，中间的空格把两个名字分开，名字里有空格也行。 */
function gitHalves(names: string): [string, string] | null {
  const half = names.length >> 1
  return names.length % 2 && names[half] === ' ' ? [names.slice(0, half), names.slice(half + 1)] : null
}
/** `a/x b/x` 里的两个名字，去掉前缀。 */
function gitNames(names: string): [string, string] | null {
  const paths = (old: string, fresh: string): [string, string] => [withoutPrefix(old), withoutPrefix(fresh)]
  if (names[0] === '"') {
    const old = unquote(names)
    return old && old[1][0] === ' ' ? paths(old[0], unquoted(old[1].slice(1))) : null
  }
  const quoted = names.indexOf(' "')
  if (quoted >= 0) {
    const fresh = unquote(names.slice(quoted + 1))
    return fresh && paths(names.slice(0, quoted), fresh[0])
  }
  const halves = gitHalves(names)
  if (halves && withoutPrefix(halves[0]) === withoutPrefix(halves[1])) return paths(...halves)
  const at = names.indexOf(' b/')
  if (at >= 0) return paths(names.slice(0, at), names.slice(at + 1))
  const [old, fresh, more] = names.split(' ')
  return more === undefined && old.includes('/') && fresh?.includes('/') ? paths(old, fresh) : null
}

/** `---`、`+++` 后面的名字：到制表符为止（`diff -u` 后面写时间）；`/dev/null` 是没有这个文件。 */
function patchName(name: string): string | null {
  name = name.split('\t')[0]
  return /^\/dev\/null( |$)/.test(name) ? null : unquoted(name)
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
