// 每种语言的编辑规则：注释、括号、自动补上的另一半、缩进。

import { languageOf } from '../code/index.ts'

export interface Rules {
  line?: string
  block?: [string, string]
  /** 自动补上另一半的引号；括号总是补。 */
  quotes: string
  /** 除字母、数字和 `_` 外也算在单词里的字。 */
  word: string
  hard: boolean
  size: number
  /** 括号之外，哪样的行后面要多缩进一级、哪样的行要少一级。 */
  indent?: RegExp
  outdent?: RegExp
}
const base: Rules = { quotes: '"\'', word: '', hard: false, size: 4 }
const C: Rules = { ...base, line: '//', block: ['/*', '*/'] }
const WEB: Rules = { ...C, quotes: '"\'`', word: '$', size: 2 }
const HASH: Rules = { ...base, line: '#' }
const MARKUP: Rules = { ...base, block: ['<!--', '-->'], word: '-', size: 2, indent: /<(?!area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|[!?/])[\w:.-]+(?:\s[^<>]*)?>$/i, outdent: /^<\// }
const STYLE: Rules = { ...C, word: '-', size: 2 }

const TABLE: Record<string, Rules> = {
  script: WEB, tsx: WEB, json: { ...C, quotes: '"', size: 2 }, go: { ...C, quotes: '"\'`', hard: true }, rust: { ...C, quotes: '"' },
  c: C, cpp: C, csharp: C, java: C, kotlin: C, swift: C, objectivec: C, dart: { ...C, size: 2 }, scala: { ...C, size: 2 }, zig: { ...base, line: '//' }, protobuf: { ...C, size: 2 }, php: { ...C, quotes: '"\'`', word: '$' },
  css: { ...STYLE, line: undefined }, scss: { ...STYLE, word: '-$' }, less: { ...STYLE, word: '-@' }, sass: { ...STYLE, word: '-$' },
  python: { ...HASH, indent: /:$/, outdent: /^(?:elif\b|else\b|except\b|finally\b)/ },
  ruby: { ...HASH, word: '?!', size: 2, indent: /^(?:def|class|module|if|unless|while|until|for|case|begin|else|elsif|when|rescue|ensure)\b(?!.*\bend$)|\bdo(?:\s*\|[^|]*\|)?$/, outdent: /^(?:end|else|elsif|when|rescue|ensure)\b/ },
  bash: { ...HASH, quotes: '"\'`', word: '$', size: 2, indent: /(?:\b(?:then|do|else|in)|\{)$/, outdent: /^(?:fi|done|esac|else|elif)\b/ }, powershell: { ...HASH, block: ['<#', '#>'], word: '$-' },
  yaml: { ...HASH, size: 2, indent: /:$/ }, toml: { ...HASH, size: 2 }, ini: { ...base, line: ';' }, dockerfile: HASH, makefile: { ...HASH, hard: true, indent: /^[^\s=#][^=]*:$/ }, cmake: { ...HASH, size: 2 },
  sql: { ...base, line: '--', block: ['/*', '*/'] }, lua: { ...base, line: '--', block: ['--[[', ']]'], size: 2, indent: /(?:\b(?:then|do|else|repeat)|\bfunction\b.*\))$/, outdent: /^(?:end|else|elseif|until)\b/ }, haskell: { ...base, line: '--', block: ['{-', '-}'], size: 2 },
  xml: MARKUP, markdown: { ...base, block: ['<!--', '-->'], quotes: '"`', size: 2 },
  elixir: { ...HASH, size: 2, indent: /(?:\bdo|->)$/, outdent: /^(?:end|else|rescue|catch|after)\b/ }, erl: { ...base, line: '%' }, ml: { ...base, block: ['(*', '*)'], quotes: '"', size: 2 }, fs: { ...base, line: '//', block: ['(*', '*)'], quotes: '"' },
  clj: { ...base, line: ';', quotes: '"', word: '-?!*', size: 2 }, perl: { ...HASH, word: '$' }, r: { ...HASH, size: 2 }, jl: { ...HASH, block: ['#=', '=#'], indent: /^(?:function|if|for|while|begin|struct|module|let|else|elseif|try|do)\b(?!.*\bend$)/, outdent: /^(?:end|else|elseif|catch|finally)\b/ },
  nix: { ...HASH, block: ['/*', '*/'], size: 2 }, tf: { ...HASH, block: ['/*', '*/'], size: 2 }, graphql: { ...HASH, size: 2 },
}
/** 没有语法着色、只有编辑规则的语言：名字和扩展名。 */
const NAMES: Record<string, string> = { terraform: 'tf', hcl: 'tf', julia: 'jl', ocaml: 'ml', mli: 'ml', 'f#': 'fs', fsharp: 'fs', fsx: 'fs', clojure: 'clj', cljs: 'clj', edn: 'clj', erlang: 'erl', hrl: 'erl', 'cmakelists.txt': 'cmake' }
export const rulesOf = (language: string | null | undefined): Rules => {
  const name = String(language || '').toLowerCase().split('/').pop()
  const extension = name.split('.').pop()
  for (const key of [name, NAMES[name], extension, NAMES[extension], languageOf(language), languageOf(language).split('/')[0]]) if (key && TABLE[key]) return TABLE[key]
  return base
}

export const BRACKETS: Record<string, string> = { '(': ')', '[': ']', '{': '}' }
export const CLOSERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
export const closing = (r: Rules, open: string): string | undefined => BRACKETS[open] || (r.quotes.includes(open) ? open : undefined)
/** 去掉行尾注释和两边的空白。 */
export function codeOf(r: Rules, line: string): string {
  if (r.line) {
    let quote = ''
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = ''
      } else if (r.quotes.includes(c)) quote = c
      else if (line.startsWith(r.line, i)) {
        line = line.slice(0, i)
        break
      }
    }
  }
  if (r.block && line.trimEnd().endsWith(r.block[1])) {
    const at = line.lastIndexOf(r.block[0])
    if (at >= 0) line = line.slice(0, at)
  }
  return line.trim()
}
export const indentsAfter = (r: Rules, line: string) => {
  const code = codeOf(r, line)
  return !!code && (code[code.length - 1] in BRACKETS || !!r.indent?.test(code))
}
export const outdents = (r: Rules, line: string) => {
  const text = line.trim()
  return !!text && (text[0] in CLOSERS || !!r.outdent?.test(text))
}
