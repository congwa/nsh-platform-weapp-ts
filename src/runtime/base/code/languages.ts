// 着色用的语法。体积大，第一次用到时才加载（`index.ts`）。

import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import dart from 'highlight.js/lib/languages/dart'
import diff from 'highlight.js/lib/languages/diff'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import elixir from 'highlight.js/lib/languages/elixir'
import go from 'highlight.js/lib/languages/go'
import graphql from 'highlight.js/lib/languages/graphql'
import haskell from 'highlight.js/lib/languages/haskell'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import latex from 'highlight.js/lib/languages/latex'
import less from 'highlight.js/lib/languages/less'
import lua from 'highlight.js/lib/languages/lua'
import makefile from 'highlight.js/lib/languages/makefile'
import markdown from 'highlight.js/lib/languages/markdown'
import nginx from 'highlight.js/lib/languages/nginx'
import objectivec from 'highlight.js/lib/languages/objectivec'
import perl from 'highlight.js/lib/languages/perl'
import php from 'highlight.js/lib/languages/php'
import powershell from 'highlight.js/lib/languages/powershell'
import protobuf from 'highlight.js/lib/languages/protobuf'
import python from 'highlight.js/lib/languages/python'
import r from 'highlight.js/lib/languages/r'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scala from 'highlight.js/lib/languages/scala'
import scss from 'highlight.js/lib/languages/scss'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

/** highlight.js 没有 BibTeX：条目的类型、引用名、字段名、字符串和数字。 */
const bibtex = (h: any) => {
  const braces: any = { begin: /\{/, end: /\}/, contains: ['self'] }
  return {
    name: 'BibTeX', case_insensitive: true,
    contains: [
      h.COMMENT('%', '$'),
      { begin: [/@[a-z]+/, /\s*[{(]\s*/, /[^\s,{}()="]+/, /(?=\s*,)/], beginScope: { 1: 'keyword', 3: 'title' } },
      { begin: [/@[a-z]+/, /\s*[{(]/], beginScope: { 1: 'keyword' } },
      { scope: 'attr', begin: /[a-z][\w:-]*(?=\s*=)/ },
      { scope: 'string', ...braces, contains: [braces] },
      { scope: 'string', begin: /"/, end: /"/, contains: [braces] },
      h.NUMBER_MODE,
    ],
  }
}
const LANGUAGES = { bash, bibtex, c, cpp, csharp, css, dart, diff, dockerfile, elixir, go, graphql, haskell, ini, java, javascript, json, kotlin, latex, less, lua, makefile, markdown, nginx, objectivec, perl, php, powershell, protobuf, python, r, ruby, rust, scala, scss, sql, swift, typescript, xml, yaml }
for (const [name, language] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, language)

export interface Scoped { scope?: string; children: (Scoped | string)[] }
/** 代码 → 套着语法范围的片段。 */
export const parse = (language: string, code: string): Scoped => (hljs.highlight(code, { language, ignoreIllegals: true }) as any)._emitter.rootNode
