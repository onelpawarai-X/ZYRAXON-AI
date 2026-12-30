// Copyright (c) 2026 onelpawarai. All rights reserved.

export * from "./types"
export * from "./themes"
export * from "./grammars"
export * from "./tokenizer"
export {
  createHighlighter,
  createHighlighterSync,
  getSingletonHighlighter,
  escapeHtml,
  HighlightError,
  HighlighterImpl,
  IncrementalHighlighter,
  tokensToHtml,
} from "./highlighter"
export type { IncrementalUpdate } from "./highlighter"
