// 代码着色：语言的名字、扩展名、文件名 → 语法；代码 → 每行的记号；记号 → 颜色（主题的 `syntax` 盖得过）。

import { colorScheme } from '../../core/env.ts'
import { themeVersion, tokenValue } from '../../style/theme.ts'
import type { Sheet } from '../../style/css.ts'
import { script } from './script.ts'

export type Token = 'comment' | 'keyword' | 'string' | 'number' | 'title' | 'attr' | 'built' | 'deletion' | 'bold' | 'italic' | 'operator'
/** 一行里的一段：`[起, 止, 记号]`。 */
export type Mark = [number, number, Token]
export type Lines = Mark[][]

/** 太长的代码不着色：逻辑层是单线程的。 */
const LIMIT = 300_000

// 语法的名字：扩展名和别名。
const NAMES: Record<string, string> = {}
for (const line of `script/js: javascript js node mjs cjs es6
script/ts: typescript ts mts cts
script/tsx: tsx jsx typescriptreact javascriptreact
bibtex: bibtex bib
bash: shell sh bash zsh fish shellscript shell-script shellsession console ksh .bashrc .zshrc .profile .bash_profile .zprofile .env
c: c h
cpp: c++ cpp cc cxx hpp hh hxx h++ ipp inl ino
csharp: c# csharp cs csx
css: css
dart: dart
diff: diff patch udiff rej
dockerfile: dockerfile docker containerfile
elixir: elixir ex exs
go: go golang
graphql: graphql graphqls gql
haskell: haskell hs hs-boot
ini: toml ini cfg conf properties editorconfig .gitconfig .npmrc cargo.lock poetry.lock uv.lock pipfile
java: java
json: json jsonc json5 jsonl geojson webmanifest .babelrc .eslintrc .prettierrc composer.lock
kotlin: kotlin kt kts gradle.kts
latex: latex tex ltx sty cls dtx ins bbx cbx
less: less
lua: lua
makefile: makefile make mk mak gnumakefile
markdown: markdown md gfm mdown mkd mkdown mkdn mdx
nginx: nginx nginxconf nginx.conf
objectivec: objective-c objectivec objc obj-c m mm objective-c++ objc++ objcpp obj-c++
perl: perl pl pm
php: php phtml php-template
powershell: powershell pwsh ps ps1 psm1 psd1
protobuf: protobuf proto
python: python py python3 pyw pyi py3 ipython
r: r rprofile
ruby: ruby rb rake gemspec ru erb gemfile rakefile podfile fastfile
rust: rust rs
scala: scala sc sbt
scss: scss sass
sql: sql mysql postgres postgresql sqlite plsql tsql ddl dml
swift: swift
xml: html htm xhtml shtml xml xsd xsl xslt svg plist atom rss vue svelte
yaml: yaml yml .clang-format`.split('\n')) {
  const [id, names] = line.split(': ')
  for (const name of names.split(' ')) NAMES[name] = id
}

/** 语言的名字、扩展名或整个路径 → 语法；认不出来是 `''`。 */
export function languageOf(name: string | null | undefined): string {
  const text = (name || '').trim().toLowerCase()
  if (!text) return ''
  if (NAMES[text]) return NAMES[text]
  const base = text.split(/[\\/]/).pop()
  if (NAMES[base]) return NAMES[base]
  for (let at = base.indexOf('.'); at >= 0; at = base.indexOf('.', at + 1)) if (NAMES[base.slice(at + 1)]) return NAMES[base.slice(at + 1)]
  const stem = base.split('.')[0]
  return /^(dockerfile|containerfile|makefile)$/.test(stem) ? NAMES[stem] : ''
}
/** 代码块的信息串：整个认不出来时用第一个词（`ts title="a.ts"`、`ts{1,3}`、`{.python}`）。 */
export const fenceLanguage = (info: string | null | undefined) => languageOf(info) || languageOf((info || '').trim().replace(/^\{\.?/, '').split(/[\s,{}]/)[0])

type Grammars = typeof import('./languages.ts')
let grammars: Grammars | null = null
let loading: Promise<void> | null = null
/** 加载这种语法；已经能用时返回 null。 */
export const loadLanguage = (id: string): Promise<void> | null =>
  !id || id.startsWith('script/') || grammars ? null : (loading ||= import('./languages.ts').then((m) => void (grammars = m)))

/** 是单词的运算符。主题没有单独写颜色时和关键字一样，看不出区别。 */
const OPERATORS: Record<string, Set<string>> = {
  script: new Set('typeof instanceof in of new delete void keyof infer is'.split(' ')), rust: new Set(['as']), python: new Set('and or not in is'.split(' ')),
}

/** 每行的记号。语法还没有加载或代码太长时为 null。 */
export function highlight(id: string, code: string): Lines | null {
  if (!id || code.length > LIMIT) return null
  const starts = [0]
  for (let at = code.indexOf('\n'); at >= 0; at = code.indexOf('\n', at + 1)) starts.push(at + 1)
  const lines: Lines = starts.map(() => [])
  let line = 0
  const words = OPERATORS[id.split('/')[0]]
  const out = (start: number, end: number, token: Token) => {
    if (token === 'keyword' && words?.has(code.slice(start, end))) token = 'operator'
    while (line + 1 < starts.length && starts[line + 1] <= start) line++
    for (let l = line; start < end; l++) {
      const stop = Math.min(end, (starts[l + 1] ?? code.length + 1) - 1)
      const last = lines[l][lines[l].length - 1]
      if (stop > start) {
        if (last && last[2] === token && last[1] === start - starts[l]) last[1] = stop - starts[l]
        else lines[l].push([start - starts[l], stop - starts[l], token])
      }
      start = stop + 1
    }
  }
  if (id.startsWith('script/')) script(code, id !== 'script/ts', out)
  else if (grammars) {
    let at = 0
    const shell = /^(bash|php|perl|powershell|makefile)$/.test(id)
    const visit = (node: any, token: Token | null) => {
      if (typeof node === 'string') {
        if (token) out(at, at + node.length, token)
        at += node.length
        return
      }
      const own = node.scope ? tokenOf(node.scope, shell) : null
      for (const child of node.children) visit(child, own === undefined ? null : own || token)
    }
    try {
      visit(grammars.parse(id, code), null)
    } catch {
      return null
    }
    if (id === 'bash') code.split('\n').forEach((text, i) => commands(text, lines[i]))
  } else return null
  return lines
}

/** 命令名：一行、一段管道开头的词。highlight.js 只认内置命令。 */
function commands(text: string, line: Mark[]) {
  for (const m of text.matchAll(/(^\s*(?:[$%]\s+)?|[|;&]\s*|\$\(\s*)([A-Za-z_.~/][\w./-]*)(?=\s|$|[;|&)])/g)) {
    const start = m.index + m[1].length
    const end = start + m[2].length
    if (line.some(([from, to]) => from < end && to > start)) continue
    const at = line.findIndex(([from]) => from >= end)
    line.splice(at < 0 ? line.length : at, 0, [start, end, 'title'])
  }
}

const SCOPES: Record<string, Token> = {
  comment: 'comment', keyword: 'keyword', doctag: 'keyword', section: 'keyword', string: 'string', regexp: 'string', 'char.escape': 'string', addition: 'string', number: 'number', literal: 'number', symbol: 'number', 'variable.constant': 'number',
  title: 'title', attr: 'attr', attribute: 'attr', property: 'attr', 'variable.language': 'attr', 'selector-class': 'attr', 'selector-id': 'attr', 'selector-attr': 'attr', 'selector-pseudo': 'attr', 'template-variable': 'attr',
  built_in: 'built', type: 'built', name: 'built', 'selector-tag': 'built', deletion: 'deletion', strong: 'bold', emphasis: 'italic',
}
/** highlight.js 的范围 → 记号；`undefined` 表示里面不着色。 */
function tokenOf(scope: string, shell: boolean): Token | null | undefined {
  if (scope === 'subst') return undefined
  if (scope === 'variable') return shell ? 'attr' : null
  return SCOPES[scope] || SCOPES[scope.split('.')[0]] || null
}

const COLORS: Record<Token, [light: string, dark: string, key: string] | null> = {
  comment: ['#6e7781', '#7d7a72', 'comment'], keyword: ['#8250df', '#c4a7ff', 'keyword'], string: ['#116329', '#9fd68a', 'string'], number: ['#953800', '#f5b27a', 'number'],
  title: ['#0550ae', '#82b8ff', 'title'], attr: ['#7d4e00', '#f0c674', 'attribute'], built: ['#0a7285', '#6fd3d8', 'type'], deletion: ['#cf222e', '#f87171', ''], bold: null, italic: null, operator: ['#8250df', '#c4a7ff', 'operator'],
}
/** 记号的样式；跟着主题和深浅色变。 */
export function tokenStyle(token: Token): Sheet {
  const color = COLORS[token]
  if (!color) return token === 'bold' ? { fontWeight: 'bold' } : { fontStyle: 'italic' }
  themeVersion()
  const dark = colorScheme() === 'dark'
  // 主题没有写运算符的样式时，和关键字一样。
  const keys = token === 'operator' ? ['operator', 'keyword'] : color[2] ? [color[2]] : []
  const read = (suffix: string) => keys.map((key) => tokenValue(`syntax-${key}${suffix}`, dark)).find((v) => v !== undefined)
  const italic = read('-italic')
  const weight = read('-font-weight')
  const out: Sheet = { color: read('') ?? color[dark ? 1 : 0] }
  if (italic === undefined ? token === 'comment' : Number(italic)) out.fontStyle = 'italic'
  if (weight !== undefined) out.fontWeight = weight
  return out
}
