// JavaScript、TypeScript、JSX、TSX 的着色。
//
// highlight.js 分不清 JSX 里的属性和表达式，这几种语言单独写一个：逐个记号读，记着外面是代码、模板串还是标签。

import type { Token } from './index.ts'

const KEYWORDS = new Set('import from export default return if else for while do switch case break continue throw try catch finally await yield debugger with as satisfies const let var function class interface type enum namespace module declare abstract async public private protected static readonly override extends implements get set new typeof instanceof in of void delete keyof infer is asserts unique accessor'.split(' '))
/** 只在前后像声明时才算关键字，平时是普通名字。 */
const SOFT = new Set('from type of get set as is async declare abstract namespace module static readonly override public private protected satisfies infer unique accessor asserts interface enum keyof'.split(' '))
const PRIMITIVES = new Set('string number boolean any unknown never void object symbol bigint'.split(' '))
const LITERALS = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity'])
const WORD = /[\p{L}\p{Nl}_$][\p{L}\p{N}_$\u200c\u200d]*/uy
/** `<` 是标签的开头，不是比较或类型参数。 */
const TAG = /^<(?:>|[\p{L}_$][\p{L}\p{N}_$.:-]*(?:\s+(?!extends\b)[\p{L}_${/]|\s*\/?>|\s*\n))/u
const GENERIC_CALL = /^<[\p{L}\p{N}_$]+,?>\s*\(/u
const TAG_WORD = /[\p{L}_$][\p{L}\p{N}_$.:-]*/uy
const NUMBER = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?|\.\d[\d_]*(?:[eE][+-]?\d+)?)n?/y
const REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/y

type Out = (start: number, end: number, token: Token) => void
type Mode = { kind: 'code'; depth: number; plain: Token | null; parens: number[]; types: number[]; classy?: boolean } | { kind: 'template' } | { kind: 'tag'; closing: boolean; named: boolean } | { kind: 'children' }

export function script(text: string, jsx: boolean, out: Out) {
  const stack: Mode[] = [{ kind: 'code', depth: 0, plain: null, parens: [], types: [] }]
  let at = 0
  /** 前一个记号：判断 `/`、`<` 是运算符还是正则、标签的开头。 */
  let last = ''
  const run = (pattern: RegExp) => {
    pattern.lastIndex = at
    return pattern.exec(text)?.[0]
  }
  const next = (from: number) => {
    while (from < text.length && /\s/.test(text[from])) from++
    return from
  }
  const put = (length: number, token: Token | null) => {
    if (token) out(at, at + length, token)
    at += length
  }
  const string = (quote: string) => {
    let end = at + 1
    while (end < text.length && text[end] !== quote && text[end] !== '\n') end += text[end] === '\\' ? 2 : 1
    put(Math.min(end + 1, text.length) - at, 'string')
    last = 'value'
  }
  const comment = () => {
    if (text.startsWith('//', at)) {
      const end = text.indexOf('\n', at)
      put((end < 0 ? text.length : end) - at, 'comment')
      return true
    }
    if (text.startsWith('/*', at)) {
      const end = text.indexOf('*/', at + 2)
      put((end < 0 ? text.length : end + 2) - at, 'comment')
      return true
    }
    return false
  }
  /** 从 `(` 起找到配对的 `)` 后面是不是 `=>`。 */
  const arrow = (from: number) => {
    let depth = 0
    for (let i = from; i < text.length && i < from + 2000; i++) {
      const c = text[i]
      if (c === '"' || c === "'" || c === '`') {
        const q = c
        for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++
      } else if (c === '(' || c === '{' || c === '[') depth++
      else if (c === ')' || c === '}' || c === ']') {
        if (--depth) continue
        const rest = text.slice(i + 1, i + 200)
        return /^\s*=>/.test(rest) || /^\s*:[^=;{]*=>/.test(rest)
      }
    }
    return false
  }

  while (at < text.length) {
    const mode = stack[stack.length - 1]
    const c = text[at]

    if (mode.kind === 'template') {
      let end = at
      while (end < text.length && text[end] !== '`' && !text.startsWith('${', end)) end += text[end] === '\\' ? 2 : 1
      if (text[end] === '`') {
        put(end + 1 - at, 'string')
        stack.pop()
        last = 'value'
      } else {
        put(Math.min(text.length, end + 2) - at, 'string')
        stack.push({ kind: 'code', depth: 0, plain: 'string', parens: [], types: [] })
        last = ''
      }
      continue
    }

    if (mode.kind === 'children') {
      if (c === '<') {
        const closing = text[at + 1] === '/'
        at += closing ? 2 : 1
        stack.push({ kind: 'tag', closing, named: false })
      } else if (c === '{') {
        at++
        stack.push({ kind: 'code', depth: 0, plain: null, parens: [], types: [] })
        last = ''
      } else at++
      continue
    }

    if (mode.kind === 'tag') {
      if (comment()) continue
      if (c === '>' || text.startsWith('/>', at)) {
        at += c === '>' ? 1 : 2
        stack.pop()
        if (mode.closing) stack.pop()
        else if (c === '>') stack.push({ kind: 'children' })
        last = 'value'
      } else if (c === '"' || c === "'") {
        const end = text.indexOf(c, at + 1)
        put((end < 0 ? text.length : end + 1) - at, 'string')
      } else if (c === '{') {
        at++
        stack.push({ kind: 'code', depth: 0, plain: null, parens: [], types: [] })
        last = ''
      } else {
        const word = run(TAG_WORD)
        if (!word) at++
        else if (mode.named) put(word.length, 'attr')
        else {
          mode.named = true
          put(word.length, /^[a-z][^.]*$/.test(word) ? 'built' : 'title')
        }
      }
      continue
    }

    if (/\s/.test(c)) {
      at++
      continue
    }
    if (comment()) continue
    if (c === '"' || c === "'") {
      string(c)
      continue
    }
    if (c === '`') {
      put(1, 'string')
      stack.push({ kind: 'template' })
      continue
    }
    const before = last
    const operand = !/^(value|name:|\))$/.test(before)
    if (/\d/.test(c) || (c === '.' && /\d/.test(text[at + 1] || ''))) {
      put(run(NUMBER)?.length || 1, 'number')
      last = 'value'
      continue
    }
    if (c === '/' && operand) {
      const regex = run(REGEX)
      if (regex) {
        put(regex.length, 'string')
        last = 'value'
        continue
      }
    }
    if (jsx && c === '<' && operand && TAG.test(text.slice(at, at + 80)) && !GENERIC_CALL.test(text.slice(at, at + 80))) {
      at++
      stack.push({ kind: 'tag', closing: false, named: false })
      continue
    }
    const word = c === '#' ? '' : run(WORD)
    if (!word) {
      if (c === '{') {
        mode.depth++
        if (before === 'body' || (before === ':' && mode.parens[mode.parens.length - 1]) || before === 'type') mode.types.push(mode.depth)
      }
      if (c === '}' && mode.types[mode.types.length - 1] === mode.depth) mode.types.pop()
      if (c === '}' && mode.depth-- === 0 && stack.length > 1) {
        stack.pop()
        put(1, mode.plain)
        last = 'value'
        continue
      }
      if (c === '(') mode.parens.push(before === 'function' || before === 'name(' || arrow(at) ? 1 : 0)
      const parens = c === ')' ? mode.parens.pop() : 0
      if (c === '=' && text[at + 1] === '>') {
        put(2, 'keyword')
        last = '=>'
        continue
      }
      const body = c === '{' && mode.classy
      if (body) mode.classy = false
      last = body ? ';' : c === ')' ? ')' : c === ']' || c === '}' ? 'value' : c === '?' && text[at + 1] === '.' ? '.' : c === ':' && (before === ')' || before === 'name:') ? 'type' : c
      if (parens && c === ')') last = ')'
      // 模板串里没有别的颜色的都是串的颜色，运算符除外。
      put(last === '.' && c === '?' ? 2 : 1, /[(){}[\],;.]/.test(c) ? mode.plain : null)
      continue
    }

    const after = next(at + word.length)
    const follow = text[after] || ''
    const member = before === '.'
    const parameter = !!mode.parens[mode.parens.length - 1]
    /** 在类型的花括号里：成员名不着色，冒号后面是类型。 */
    const shape = mode.types[mode.types.length - 1] === mode.depth
    let token: Token | null = mode.plain
    let kind = 'value'
    const soft = SOFT.has(word) && (/[=;,.)\]?:]/.test(follow) || (follow === '(' && word !== 'async') || (word === 'from' && !/["'`]/.test(follow)) || (word === 'of' && operand))
    if (member) token = follow === '(' || (follow === '<' && /^<[^<>()]*>\s*\(/.test(text.slice(after, after + 80))) || text.startsWith('?.(', after) ? 'title' : /^[A-Z][A-Z\d_$]*$/.test(word) ? 'number' : 'attr'
    else if (LITERALS.has(word) && follow !== ':') token = 'number'
    else if (word === 'this' || word === 'super') token = 'attr'
    else if (before === 'function' || before === 'function*') [token, kind] = ['title', 'name(']
    else if (before === 'type' && PRIMITIVES.has(word)) token = 'built'
    else if (KEYWORDS.has(word) && !soft && !((follow === ':' || (follow === '?' && text[after + 1] === ':')) && word !== 'default' && word !== 'case')) {
      token = 'keyword'
      kind = word === 'function' ? 'function' : /^(const|let|var)$/.test(word) ? 'declare' : /^(class|type|enum|extends|implements|namespace|as|satisfies|new|keyof)$/.test(word) ? 'type' : word
      if (word === 'class') mode.classy = true
      if (word === 'type' && /^(import|export)$/.test(before)) kind = word
    } else if (before === 'type' || before === '|' || before === '&') token = PRIMITIVES.has(word) ? 'built' : /^[A-Z]/.test(word) || before === 'type' ? 'title' : mode.plain
    else if (before === ':' && PRIMITIVES.has(word)) token = 'built'
    else if (shape && (follow === ':' || text.startsWith('?:', after))) token = mode.plain
    else if (shape && before === ':') token = 'title'
    else if (before === ':' && parameter && /^[A-Z]/.test(word)) token = 'title'
    else if (before === '<' && PRIMITIVES.has(word)) token = 'built'
    else if (before === '<' && /^[A-Z]/.test(word)) token = 'title'
    else if (before === 'declare') token = /^=\s*(async\s*)?(\(|function\b|[\w$]+\s*=>)/.test(text.slice(after, after + 40)) && (!/^=\s*(async\s*)?\(/.test(text.slice(after, after + 40)) || arrow(text.indexOf('(', after))) ? 'title' : declared(text, at) ? 'number' : mode.plain
    else if (follow === ':' && (before === '{' || before === ',') && !parameter) token = 'attr'
    else if (parameter && (before === '(' || before === ',' || (before === '{' || before === '.') || text.startsWith('...', at - 3))) token = 'attr'
    else if (follow === '=' && text[after + 1] === '>') token = 'attr'
    else if (follow === '(') [token, kind] = ['title', before === '{' || before === 'value' || before === ';' ? 'name(' : 'value']
    else if (follow === '<' && /^<[^<>()]*(<[^<>()]*>)?[^<>()]*>\s*\(/.test(text.slice(after, after + 100))) token = 'title'
    else if (/^[A-Z][A-Z\d_$]+$/.test(word)) token = 'number'
    if (before === 'declare') kind = 'name:'
    if (before === 'interface') [token, kind] = ['title', 'body']
    put(word.length, token)
    last = kind
  }
}
/** `const` 声明的名字按常量着色，`let`、`var` 的不着色。 */
const declared = (text: string, at: number) => /\bconst\s+$/.test(text.slice(Math.max(0, at - 12), at))
