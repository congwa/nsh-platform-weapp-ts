// 读文档。

import { htmlBlocks } from './html.ts'
import { readMarkdown } from './markdown.ts'
import { Reading, type Document, type Extension, type Options } from './model.ts'

export * from './model.ts'
export const parseMarkdown = (source: string, options?: Options | null, extensions?: Extension[] | null): Document => readMarkdown(new Reading(options, extensions), source)
export const parseHtml = (source: string, extensions?: Extension[] | null): Document => ({ blocks: htmlBlocks(new Reading(null, extensions), source) })
