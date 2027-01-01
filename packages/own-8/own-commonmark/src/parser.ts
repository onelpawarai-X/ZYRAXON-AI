// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Lexer, type MarkedOptions, type Token } from "@zyraxon-ai/own-marked"
import type {
  CmNode,
  Visitor,
  CodeBlockNode,
  DocumentNode,
  HeadingNode,
  HtmlBlockNode,
  ItemNode,
  LinkNode,
  ListNode,
  SourcePosition,
  SourceRange,
  TableNode,
  TableRowNode,
} from "./ast"

export interface ParseOptions {
  /** Enable GFM tables, task lists, strikethrough and autolinks. Default true. */
  readonly gfm?: boolean
}

class PositionTracker {
  line = 1
  column = 1

  position(): SourcePosition {
    return { line: this.line, column: this.column }
  }

  advance(raw: string): SourceRange {
    const start = this.position()
    for (const char of raw) {
      if (char === "\n") {
        this.line++
        this.column = 1
      } else {
        this.column++
      }
    }
    return { start, end: this.position() }
  }
}

function emptyRange(): SourceRange {
  return { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } }
}

interface NodeInit {
  type: string
  children?: CmNode[]
  [key: string]: unknown
}

function createNode<T extends CmNode = CmNode>(node: NodeInit): T {
  return { ...node, children: node.children ?? [] } as unknown as T
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™",
  hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body.startsWith("#")) {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1))
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match
  })
}

function inlineNodes(
  tokens: readonly Token[],
  sourcepos: SourceRange,
  gfm: boolean,
  lexInline: (src: string) => Token[],
  depth = 0,
): CmNode[] {
  const nodes: CmNode[] = []
  for (const token of tokens) {
    switch (token.type) {
      case "text":
        if (token.text === "\n") {
          nodes.push(createNode({ type: "softbreak", sourcepos }))
          break
        }
        nodes.push(createNode({ type: "text", literal: decodeEntities(token.text ?? ""), sourcepos }))
        break
      case "escape":
        nodes.push(createNode({ type: "text", literal: token.text ?? "", sourcepos }))
        break
      case "strong":
        nodes.push(createNode({ type: "strong", sourcepos, children: inlineNodes(token.tokens ?? [], sourcepos, gfm, lexInline) }))
        break
      case "em":
        nodes.push(createNode({ type: "emph", sourcepos, children: inlineNodes(token.tokens ?? [], sourcepos, gfm, lexInline) }))
        break
      case "emstrong":
        nodes.push(
          createNode({
            type: "emph",
            sourcepos,
            children: [
              createNode({
                type: "strong",
                sourcepos,
                children: inlineNodes(token.tokens ?? [], sourcepos, gfm, lexInline),
              }),
            ],
          }),
        )
        break
      case "del":
        if (gfm) nodes.push(createNode({ type: "strikethrough", sourcepos, children: inlineNodes(token.tokens ?? [], sourcepos, gfm, lexInline) }))
        else nodes.push(createNode({ type: "text", literal: token.raw, sourcepos }))
        break
      case "codespan":
        nodes.push(createNode({ type: "code", literal: token.text ?? "", sourcepos }))
        break
      case "br":
        nodes.push(createNode({ type: token.hard ? "linebreak" : "softbreak", sourcepos }))
        break
      case "link": {
        const childTokens: Token[] = token.tokens ?? lexInline(token.text ?? "")
        const children: CmNode[] = token.autolink
          ? [createNode({ type: "text", literal: token.text ?? "", sourcepos })]
          : depth < 8
            ? inlineNodes(childTokens, sourcepos, gfm, lexInline, depth + 1)
            : []
        nodes.push(
          createNode({
            type: "link",
            destination: token.href ?? "",
            title: token.title ?? "",
            sourcepos,
            children,
          }) as LinkNode,
        )
        break
      }
      case "image":
        nodes.push(
          createNode({
            type: "image",
            destination: token.href ?? "",
            title: token.title ?? "",
            sourcepos,
            children:
              depth < 8 ? inlineNodes(lexInline(token.text ?? ""), sourcepos, gfm, lexInline, depth + 1) : [],
          }),
        )
        break
      case "html":
        nodes.push(createNode({ type: "html_inline", literal: token.text ?? token.raw, sourcepos }))
        break
      default:
        if (token.text) nodes.push(createNode({ type: "text", literal: token.text, sourcepos }))
        else if (token.tokens) nodes.push(...inlineNodes(token.tokens, sourcepos, gfm, lexInline))
    }
  }
  return nodes
}

function blockNodes(
  tokens: readonly Token[],
  tracker: PositionTracker,
  gfm: boolean,
  lexInline: (src: string) => Token[],
  track = true,
): CmNode[] {
  const nodes: CmNode[] = []
  let inherited: SourceRange = { start: tracker.position(), end: tracker.position() }
  for (const token of tokens) {
    const sourcepos = track ? tracker.advance(token.raw) : inherited
    inherited = sourcepos
    switch (token.type) {
      case "heading":
        nodes.push(
          createNode({
            type: "heading",
            level: token.depth ?? 1,
            sourcepos,
            children: inlineNodes(token.tokens ?? [], sourcepos, gfm, lexInline),
          }) as HeadingNode,
        )
        break
      case "paragraph":
        nodes.push(createNode({ type: "paragraph", sourcepos, children: inlineNodes(token.tokens ?? [], sourcepos, gfm, lexInline) }))
        break
      case "blockquote":
        nodes.push(
          createNode({ type: "block_quote", sourcepos, children: blockNodes(token.tokens ?? [], tracker, gfm, lexInline, false) }),
        )
        break
      case "list": {
        const items: ItemNode[] = (token.items ?? []).map((item) => {
          return createNode({
            type: "item",
            sourcepos,
            children: blockNodes(item.tokens ?? [], tracker, gfm, lexInline, false),
            ...(item.task ? { task: true, checked: Boolean(item.checked) } : {}),
          }) as ItemNode
        })
        nodes.push(
          createNode({
            type: "list",
            listType: token.ordered ? "ordered" : "bullet",
            start: token.start ?? 1,
            tight: !token.loose,
            sourcepos,
            children: items,
          }) as ListNode,
        )
        break
      }
      case "code":
        nodes.push(
          createNode({
            type: "code_block",
            literal: token.text ?? "",
            info: token.meta ? `${token.lang ?? ""} ${token.meta}`.trim() : (token.lang ?? ""),
            fenced: token.codeBlockStyle === "fenced",
            sourcepos,
          }) as CodeBlockNode,
        )
        break
      case "html":
        nodes.push(createNode({ type: "html_block", literal: token.text ?? token.raw, sourcepos }) as HtmlBlockNode)
        break
      case "hr":
        nodes.push(createNode({ type: "thematic_break", sourcepos }))
        break
      case "table": {
        const align = (token.align ?? []) as Array<"left" | "center" | "right" | null>
        const rows: TableRowNode[] = []
        const header: TableRowNode = createNode({
          type: "table_row",
          header: true,
          sourcepos,
          children: (token.header ?? []).map((cell, index) =>
            createNode({
              type: "table_cell",
              header: true,
              align: align[index] ?? null,
              sourcepos,
              children: inlineNodes(cell.tokens ?? [], sourcepos, gfm, lexInline),
            }),
          ),
        })
        rows.push(header)
        for (const row of token.rows ?? []) {
          rows.push(
            createNode({
              type: "table_row",
              header: false,
              sourcepos,
              children: row.map((cell, index) =>
                createNode({
                  type: "table_cell",
                  header: false,
                  align: align[index] ?? null,
                  sourcepos,
                  children: inlineNodes(cell.tokens ?? [], sourcepos, gfm, lexInline),
                }),
              ),
            }),
          )
        }
        nodes.push(createNode({ type: "table", align, sourcepos, children: rows }) as TableNode)
        break
      }
      case "def":
      case "space":
        break
      default:
        if (token.tokens) nodes.push(...blockNodes(token.tokens, tracker, gfm, lexInline, track))
        else if (token.text) nodes.push(createNode({ type: "paragraph", sourcepos, children: inlineNodes([token], sourcepos, gfm, lexInline) }))
    }
  }
  return nodes
}

/** Parse CommonMark (with optional GFM extensions) into an AST. */
export function parse(markdown: string, options: ParseOptions = {}): DocumentNode {
  const gfm = options.gfm ?? true
  const lexerOptions: MarkedOptions = {
    gfm,
    breaks: false,
    headerIds: false,
    headerPrefix: "",
    mangle: false,
    smartypants: false,
    xhtml: true,
    silent: true,
  }
  const lexer = new Lexer(lexerOptions)
  const tokens = lexer.lex(markdown)
  const tracker = new PositionTracker()
  const lexInline = (src: string): Token[] => lexer.lexInline(src)
  return createNode({
    type: "document",
    sourcepos: emptyRange(),
    children: blockNodes(tokens, tracker, gfm, lexInline),
  }) as DocumentNode
}

export function walk(root: CmNode, visitor: Visitor): void {
  const visit = (node: CmNode): void => {
    if (visitor(node, true) === false) return
    for (const child of node.children) visit(child)
    visitor(node, false)
  }
  visit(root)
}

export function findAll(root: CmNode, type: string): CmNode[] {
  const found: CmNode[] = []
  walk(root, (node, entering) => {
    if (entering && node.type === type) found.push(node)
  })
  return found
}

export function textContent(node: CmNode): string {
  if (node.type === "text" || node.type === "code" || node.type === "html_inline" || node.type === "code_block" || node.type === "html_block") {
    return (node as { literal: string }).literal
  }
  return node.children.map((child) => textContent(child)).join("")
}

export { Lexer }
export type { CmNode }
