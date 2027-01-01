// Copyright (c) 2027 onelpawarai. All rights reserved.

export * from "./ast"
export { parse, walk, findAll, textContent } from "./parser"
export { render, escapeXml, escapeUrl } from "./renderer"
export type { ParseOptions } from "./parser"
export type { RenderOptions } from "./renderer"

import { parse as parseMarkdown, type ParseOptions } from "./parser"
import { render as renderAst, type RenderOptions } from "./renderer"

export const commonmarkVersion = "0.31.2"

/** Parse and render in one call. */
export function toHtml(markdown: string, options: ParseOptions & RenderOptions = {}): string {
  return renderAst(parseMarkdown(markdown, options), options)
}

export const commonmark = { parse: parseMarkdown, render: renderAst, toHtml, version: commonmarkVersion }
export default commonmark
