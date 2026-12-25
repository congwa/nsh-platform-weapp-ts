// 两列记号的差异：直方图算法找最长的少见公共段，再按缩进把可以上下挪的改动放到读着自然的位置（与 git 相同）。

export interface Hunk { old: [number, number]; new: [number, number] }

const MAX_CHAIN = 63
const BLANK = 255

/** 字符串 → 编号，相同的编号相同。 */
export function intern(...lists: string[][]): number[][] {
  const ids = new Map<string, number>()
  return lists.map((list) => list.map((text) => {
    let id = ids.get(text)
    if (id === undefined) ids.set(text, (id = ids.size))
    return id
  }))
}

type Marks = { removed: boolean[]; added: boolean[]; /** 已经扫过多少行。 */ work: number }
/** 扫过这么多行还没比完（隔一行改一行的大文件），剩下的先按只出现一次的行切开。 */
const PATIENCE = 4e6

function histogram(a: number[], b: number[], [a0, a1]: [number, number], [b0, b1]: [number, number], out: Marks) {
  for (;;) {
    if (a0 === a1) return void out.added.fill(true, b0, b1)
    if (b0 === b1) return void out.removed.fill(true, a0, a1)
    out.work += a1 - a0 + b1 - b0
    if (out.work > PATIENCE && a1 - a0 > MAX_CHAIN) {
      const pairs = anchors(a, b, [a0, a1], [b0, b1])
      if (!pairs.length) return myers(a, b, [a0, a1], [b0, b1], out)
      for (const [i, j] of [...pairs, [a1, b1]]) {
        histogram(a, b, [a0, i], [b0, j], out)
        ;[a0, b0] = [i + 1, j + 1]
      }
      return
    }
    const seen = new Map<number, number[]>()
    for (let i = a0; i < a1; i++) {
      const list = seen.get(a[i])
      if (!list) seen.set(a[i], [i])
      else if (list.length <= MAX_CHAIN) list.push(i)
    }
    const times = (token: number) => seen.get(token)?.length || 0
    let best = { a: a0, b: b0, length: 0 }
    let fewest = MAX_CHAIN + 1
    let common = false
    for (let at = b0; at < b1; ) {
      const list = seen.get(b[at])
      if (list) common = true
      if (!list || list.length > fewest) {
        at++
        continue
      }
      let next = at + 1
      let reached = -1
      for (const i of list) {
        if (i <= reached) continue
        let occurrences = list.length
        let [s1, s2, e1, e2] = [i, at, i + 1, at + 1]
        while (s1 > a0 && s2 > b0 && a[s1 - 1] === b[s2 - 1]) {
          s1--
          s2--
          occurrences = Math.min(occurrences, times(a[s1]))
        }
        while (e1 < a1 && e2 < b1 && a[e1] === b[e2]) {
          occurrences = Math.min(occurrences, times(a[e1]))
          e1++
          e2++
        }
        next = Math.max(next, e2)
        if (best.length < e2 - s2 || fewest > occurrences) {
          fewest = occurrences
          best = { a: s1, b: s2, length: e2 - s2 }
        }
        reached = a0 + (e2 - b0)
      }
      at = next
    }
    if (common && fewest > MAX_CHAIN) return myers(a, b, [a0, a1], [b0, b1], out)
    if (!best.length) {
      out.added.fill(true, b0, b1)
      out.removed.fill(true, a0, a1)
      return
    }
    histogram(a, b, [a0, best.a], [b0, best.b], out)
    a0 = best.a + best.length
    b0 = best.b + best.length
  }
}

/** 两边都只出现一次的行里，顺序一致的最多的那些。 */
function anchors(a: number[], b: number[], [a0, a1]: [number, number], [b0, b1]: [number, number]) {
  const once = (list: number[], from: number, to: number) => {
    const at = new Map<number, number>()
    for (let i = from; i < to; i++) at.set(list[i], at.has(list[i]) ? -1 : i)
    return at
  }
  const [inA, inB] = [once(a, a0, a1), once(b, b0, b1)]
  interface Pair { i: number; j: number; before: Pair | undefined }
  const piles: Pair[] = []
  for (let j = b0; j < b1; j++) {
    const i = inA.get(b[j]) ?? -1
    if (i < 0 || inB.get(b[j]) !== j) continue
    let [lo, hi] = [0, piles.length]
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (piles[mid].i < i) lo = mid + 1
      else hi = mid
    }
    piles[lo] = { i, j, before: piles[lo - 1] }
  }
  const out: [number, number][] = []
  for (let p = piles[piles.length - 1]; p; p = p.before) out.push([p.i, p.j])
  return out.reverse()
}

/** Myers 的最短编辑，线性空间：从两头找中间的一段，再分成两半。 */
function myers(a: number[], b: number[], [a0, a1]: [number, number], [b0, b1]: [number, number], out: Marks) {
  while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) a0++, b0++
  while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) a1--, b1--
  if (a0 === a1) return void out.added.fill(true, b0, b1)
  if (b0 === b1) return void out.removed.fill(true, a0, a1)
  const [x, y] = middle(a, b, a0, a1, b0, b1)
  if ((x === a0 && y === b0) || (x === a1 && y === b1)) {
    out.added.fill(true, b0, b1)
    out.removed.fill(true, a0, a1)
    return
  }
  myers(a, b, [a0, x], [b0, y], out)
  myers(a, b, [x, a1], [y, b1], out)
}

function middle(a: number[], b: number[], a0: number, a1: number, b0: number, b1: number): [number, number] {
  const [n, m] = [a1 - a0, b1 - b0]
  const delta = n - m
  const odd = (delta & 1) !== 0
  const most = Math.ceil((n + m) / 2)
  // 差得太多时不求最短，取走得最远的地方。
  const limit = Math.min(most, Math.max(256, Math.ceil(Math.sqrt(n + m))))
  const size = 2 * limit + 3
  const forward = new Int32Array(size).fill(-1)
  const backward = new Int32Array(size).fill(-1)
  const mid = limit + 1
  forward[mid + 1] = 0
  backward[mid + 1] = 0
  let far: [number, number] = [a0, b0]
  for (let d = 0; d <= limit; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && forward[mid + k - 1] < forward[mid + k + 1]) ? forward[mid + k + 1] : forward[mid + k - 1] + 1
      let y = x - k
      while (x < n && y < m && x >= 0 && y >= 0 && a[a0 + x] === b[b0 + y]) x++, y++
      forward[mid + k] = x
      if (x <= n && y <= m && y >= 0 && x + y > far[0] - a0 + far[1] - b0) far = [a0 + x, b0 + y]
      const other = delta - k
      if (odd && Math.abs(other) <= d - 1 && x + backward[mid + other] >= n && x <= n && y <= m) return [a0 + x, b0 + y]
    }
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && backward[mid + k - 1] < backward[mid + k + 1]) ? backward[mid + k + 1] : backward[mid + k - 1] + 1
      let y = x - k
      while (x < n && y < m && x >= 0 && y >= 0 && a[a1 - 1 - x] === b[b1 - 1 - y]) x++, y++
      backward[mid + k] = x
      const other = delta - k
      if (!odd && Math.abs(other) <= d && x + forward[mid + other] >= n && x <= n && y <= m) return [a1 - x, b1 - y]
    }
  }
  return far
}

const endOf = (marks: boolean[], at: number) => {
  while (at < marks.length && marks[at]) at++
  return at
}
const startOf = (marks: boolean[], at: number) => {
  while (at > 0 && marks[at - 1]) at--
  return at
}

/** 每行的缩进；空行是 `BLANK`。 */
export const indentOf = (line: string) => {
  let level = 0
  for (const c of line) {
    if (c === ' ') level++
    else if (c === '\t') level += 8 - (level % 8)
    else if (!/[\r\n\f]/.test(c)) return level
    if (level >= 200) return level
  }
  return BLANK
}

/** 可以上下挪的改动挪到哪里：缩进少、上面是空行的地方更好。 */
function slide(marks: boolean[], others: boolean[], tokens: number[], indents: ((token: number) => number) | null) {
  let [bs, be, as, ae] = [0, 0, 0, 0]
  const up = () => {
    if (as === 0 || tokens[as - 1] !== tokens[ae - 1]) return false
    marks[as - 1] = true
    marks[ae - 1] = false
    ae--
    as = startOf(marks, as - 1)
    be = bs - 1
    bs = startOf(others, be)
    return true
  }
  const down = () => {
    if (ae >= tokens.length || tokens[as] !== tokens[ae]) return false
    marks[as] = false
    marks[ae] = true
    as++
    ae = endOf(marks, ae)
    bs = be + 1
    be = endOf(others, bs)
    return true
  }
  /** 走到这一边的下一处改动，另一边跟着走过同样多没改的行。 */
  const next = () => {
    const at = marks.indexOf(true, ae)
    if (at < 0) return false
    let left = at - ae
    for (;;) {
      const found = others.indexOf(true, be)
      const same = (found < 0 ? others.length : found) - be
      if (same > left) {
        bs = be = be + left
        break
      }
      left -= same
      bs = be + same
      be = endOf(others, bs)
      if (!left) break
    }
    as = at
    ae = endOf(marks, as)
    return true
  }
  while (next()) {
    let earliest: number
    let modified: boolean
    for (;;) {
      while (up());
      earliest = ae
      modified = bs !== be
      const size = ae - as
      while (down()) modified = modified || bs !== be
      if (size === ae - as) break
    }
    if (ae === earliest) continue
    if (modified) {
      while (bs === be && up());
      continue
    }
    // 不看缩进时停在最靠后的地方。
    if (!indents) continue
    const group = ae - as
    let from = Math.max(earliest, as - 1, ae - 100)
    let best = from
    let score = scoreOf(tokens, from - group, from, indents)
    for (from++; from <= ae; from++) {
      const now = scoreOf(tokens, from - group, from, indents)
      if (Math.sign(now.indent - score.indent) * 60 + now.penalty - score.penalty <= 0) {
        score = now
        best = from
      }
    }
    while (ae > best && up());
  }
}

function scoreOf(tokens: number[], start: number, end: number, indents: (token: number) => number) {
  const [a, b] = [edge(tokens, start, indents), edge(tokens, end, indents)]
  return { indent: a.indent + b.indent, penalty: a.penalty + b.penalty }
}

function edge(tokens: number[], at: number, indents: (token: number) => number) {
  const walk = (from: number, by: number): [number, number] => {
    for (let i = 0, t = from; t >= 0 && t < tokens.length; i++, t += by) {
      if (i === 20) return [20, 0]
      const level = indents(tokens[t])
      if (level !== BLANK) return [i, level]
    }
    return [at & 255, BLANK]
  }
  const [above, previous] = walk(at - 1, -1)
  const [below, following] = at >= tokens.length ? [0, BLANK] : walk(at + 1, 1)
  const own = at < tokens.length ? indents(tokens[at]) : BLANK
  let penalty = 0
  if (previous === BLANK && above === 0) penalty += 1
  if (following === BLANK && below === 0) penalty += 21
  const trailing = own === BLANK ? below + 1 : 0
  const blank = trailing + above
  penalty += -30 * blank + 6 * trailing
  const indent = own === BLANK ? following : own
  if (indent !== BLANK && previous !== BLANK && indent !== previous) {
    if (indent > previous) penalty += blank ? 10 : -4
    else if (following <= indent) penalty += blank ? 17 : 23
    else penalty += blank ? 17 : 24
  }
  return { indent: indent === BLANK ? -1 : indent, penalty }
}

function collect({ removed, added }: Marks): Hunk[] {
  const out: Hunk[] = []
  let [i, j] = [0, 0]
  while (i < removed.length || j < added.length) {
    if (removed[i] || added[j]) {
      const [x, y] = [endOf(removed, i), endOf(added, j)]
      out.push({ old: [i, x], new: [j, y] })
      ;[i, j] = [x, y]
    } else i++, j++
  }
  return out
}

/** 按行比：`lines` 要带着行尾的换行符。 */
export function diffLines(before: string[], after: string[]): Hunk[] {
  const [a, b] = intern(before, after)
  const marks = { removed: a.map(() => false), added: b.map(() => false), work: 0 }
  histogram(a, b, [0, a.length], [0, b.length], marks)
  const text: string[] = []
  a.forEach((id, i) => (text[id] = before[i]))
  b.forEach((id, i) => (text[id] = after[i]))
  const levels: number[] = []
  const indents = (id: number) => (levels[id] ??= indentOf(text[id]))
  slide(marks.added, marks.removed, b, indents)
  slide(marks.removed, marks.added, a, indents)
  return collect(marks)
}

/** 行内按词或字比：求最短的编辑。 */
export function diffTokens(before: string[], after: string[]): Hunk[] {
  const [a, b] = intern(before, after)
  const marks = { removed: a.map(() => false), added: b.map(() => false), work: 0 }
  myers(a, b, [0, a.length], [0, b.length], marks)
  slide(marks.added, marks.removed, b, null)
  slide(marks.removed, marks.added, a, null)
  return collect(marks)
}
