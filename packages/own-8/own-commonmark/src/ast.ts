// Copyright (c) 2026 onelpawarai. All rights reserved.

/** CommonMark AST node definitions. */

export interface SourcePosition {
  readonly line: number
  readonly column: number
}

export interface SourceRange {
  readonly start: SourcePosition
  readonly end: SourcePosition
}

export interface NodeBase {
  readonly type: string
  readonly sourcepos: SourceRange
  children: CmNode[]
}

export interface DocumentNode extends NodeBase {
  readonly type: "document"
}

export interface ParagraphNode extends NodeBase {
  readonly type: "paragraph"
}

export interface HeadingNode extends NodeBase {
  readonly type: "heading"
  readonly level: number
}

export interface ThematicBreakNode extends NodeBase {
  readonly type: "thematic_break"
}

export interface BlockQuoteNode extends NodeBase {
  readonly type: "block_quote"
}

export interface ListNode extends NodeBase {
  readonly type: "list"
  readonly listType: "bullet" | "ordered"
  readonly start: number
  readonly tight: boolean
  readonly bulletChar?: string
  readonly delimiter?: string
}

export interface ItemNode extends NodeBase {
  readonly type: "item"
  readonly task?: boolean
  readonly checked?: boolean
}

export interface CodeBlockNode extends NodeBase {
  readonly type: "code_block"
  readonly literal: string
  readonly info: string
  readonly fenced: boolean
}

export interface HtmlBlockNode extends NodeBase {
  readonly type: "html_block"
  readonly literal: string
}

export interface TextNode extends NodeBase {
  readonly type: "text"
  readonly literal: string
}

export interface CodeNode extends NodeBase {
  readonly type: "code"
  readonly literal: string
}

export interface HtmlInlineNode extends NodeBase {
  readonly type: "html_inline"
  readonly literal: string
}

export interface EmphasisNode extends NodeBase {
  readonly type: "emph"
}

export interface StrongNode extends NodeBase {
  readonly type: "strong"
}

export interface StrikethroughNode extends NodeBase {
  readonly type: "strikethrough"
}

export interface LinkNode extends NodeBase {
  readonly type: "link"
  readonly destination: string
  readonly title: string
}

export interface ImageNode extends NodeBase {
  readonly type: "image"
  readonly destination: string
  readonly title: string
}

export interface SoftbreakNode extends NodeBase {
  readonly type: "softbreak"
}

export interface LinebreakNode extends NodeBase {
  readonly type: "linebreak"
}

export interface TableNode extends NodeBase {
  readonly type: "table"
  readonly align: Array<"left" | "center" | "right" | null>
}

export interface TableRowNode extends NodeBase {
  readonly type: "table_row"
  readonly header: boolean
}

export interface TableCellNode extends NodeBase {
  readonly type: "table_cell"
  readonly align: "left" | "center" | "right" | null
  readonly header: boolean
}

export type CmNode =
  | DocumentNode
  | ParagraphNode
  | HeadingNode
  | ThematicBreakNode
  | BlockQuoteNode
  | ListNode
  | ItemNode
  | CodeBlockNode
  | HtmlBlockNode
  | TextNode
  | CodeNode
  | HtmlInlineNode
  | EmphasisNode
  | StrongNode
  | StrikethroughNode
  | LinkNode
  | ImageNode
  | SoftbreakNode
  | LinebreakNode
  | TableNode
  | TableRowNode
  | TableCellNode

export type NodeType = CmNode["type"]

export type Visitor = (node: CmNode, entering: boolean) => boolean | void

export const BLOCK_TYPES = new Set<NodeType>([
  "document",
  "paragraph",
  "heading",
  "thematic_break",
  "block_quote",
  "list",
  "item",
  "code_block",
  "html_block",
  "table",
  "table_row",
  "table_cell",
])

export function isBlock(node: CmNode): boolean {
  return BLOCK_TYPES.has(node.type)
}
