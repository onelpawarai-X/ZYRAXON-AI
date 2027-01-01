// Copyright (c) 2027 onelpawarai. All rights reserved.

export type TokenType =
  | "keyword"
  | "string"
  | "number"
  | "comment"
  | "regexp"
  | "operator"
  | "punctuation"
  | "identifier"
  | "type"
  | "function"
  | "constant"
  | "tag"
  | "attribute"
  | "property"
  | "plain"

export interface Token {
  type: TokenType
  start: number
  end: number
  text: string
}

export interface TokenizerState {
  /** Open multi-line construct, e.g. block comment or template literal. */
  block: "comment" | "string" | "template" | null
  /** Quote character of an open multi-line string. */
  quote?: string
  /** Nesting depth for template expressions. */
  depth?: number
}

export interface TokenizerRule {
  type: TokenType
  regex: RegExp
  /** Continues onto the next line while this state is active. */
  opensBlock?: TokenizerState["block"]
  /** Only applies while a block is open and closes it. */
  closesBlock?: boolean
}

export interface LanguageDefinition {
  id: string
  keywords: readonly string[]
  constants?: readonly string[]
  types?: readonly string[]
  lineComment?: string
  blockComment?: [string, string]
  strings?: readonly string[]
  extraRules?: readonly TokenizerRule[]
  caseInsensitive?: boolean
}

export interface TokenizeResult {
  tokens: Token[]
  state: TokenizerState
}

const EMPTY_STATE: TokenizerState = { block: null }

export const javascriptLanguage: LanguageDefinition = {
  id: "javascript",
  keywords: [
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "debugger",
    "default",
    "delete",
    "do",
    "else",
    "export",
    "extends",
    "finally",
    "for",
    "from",
    "function",
    "get",
    "if",
    "import",
    "in",
    "instanceof",
    "let",
    "new",
    "of",
    "return",
    "set",
    "static",
    "super",
    "switch",
    "this",
    "throw",
    "try",
    "typeof",
    "var",
    "void",
    "while",
    "with",
    "yield",
    "async",
    "await",
    "as",
  ],
  constants: ["true", "false", "null", "undefined", "NaN", "Infinity"],
  types: ["string", "number", "boolean", "object", "symbol", "bigint", "any", "unknown", "never", "void"],
  lineComment: "//",
  blockComment: ["/*", "*/"],
  strings: ["'", '"', "`"],
}

export const typescriptLanguage: LanguageDefinition = {
  ...javascriptLanguage,
  id: "typescript",
  keywords: [
    ...javascriptLanguage.keywords,
    "interface",
    "type",
    "enum",
    "implements",
    "declare",
    "namespace",
    "abstract",
    "readonly",
    "keyof",
    "infer",
    "satisfies",
    "override",
    "public",
    "private",
    "protected",
  ],
}

export const jsonLanguage: LanguageDefinition = {
  id: "json",
  keywords: [],
  constants: ["true", "false", "null"],
  strings: ['"'],
  extraRules: [{ type: "property", regex: /"(?:[^"\\]|\\.)*"(?=\s*:)/ }],
}

export const cssLanguage: LanguageDefinition = {
  id: "css",
  keywords: ["important", "media", "supports", "keyframes", "import", "charset", "font-face", "from", "to"],
  constants: ["inherit", "initial", "unset", "none", "auto", "transparent"],
  blockComment: ["/*", "*/"],
  strings: ["'", '"'],
  extraRules: [
    { type: "tag", regex: /[.#][\w-]+/ },
    { type: "property", regex: /[a-z-]+(?=\s*:)/ },
    { type: "number", regex: /-?\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?/ },
  ],
}

export const pythonLanguage: LanguageDefinition = {
  id: "python",
  keywords: [
    "and",
    "as",
    "assert",
    "async",
    "await",
    "break",
    "class",
    "continue",
    "def",
    "del",
    "elif",
    "else",
    "except",
    "finally",
    "for",
    "from",
    "global",
    "if",
    "import",
    "in",
    "is",
    "lambda",
    "nonlocal",
    "not",
    "or",
    "pass",
    "raise",
    "return",
    "try",
    "while",
    "with",
    "yield",
  ],
  constants: ["True", "False", "None", "self", "cls"],
  lineComment: "#",
  strings: ["'", '"'],
}

export const markdownLanguage: LanguageDefinition = {
  id: "markdown",
  keywords: [],
  extraRules: [
    { type: "keyword", regex: /^#{1,6}\s.*$/ },
    { type: "string", regex: /`[^`]*`/ },
    { type: "type", regex: /\*\*[^*]+\*\*/ },
    { type: "tag", regex: /^\s*[-*+]\s/ },
    { type: "attribute", regex: /\[[^\]]*\]\([^)]*\)/ },
  ],
}

export const LANGUAGE_REGISTRY: Record<string, LanguageDefinition> = {
  javascript: javascriptLanguage,
  js: javascriptLanguage,
  mjs: javascriptLanguage,
  cjs: javascriptLanguage,
  jsx: javascriptLanguage,
  typescript: typescriptLanguage,
  ts: typescriptLanguage,
  mts: typescriptLanguage,
  cts: typescriptLanguage,
  tsx: typescriptLanguage,
  json: jsonLanguage,
  css: cssLanguage,
  scss: cssLanguage,
  python: pythonLanguage,
  py: pythonLanguage,
  markdown: markdownLanguage,
  md: markdownLanguage,
}

export function languageForExtension(extension: string): LanguageDefinition | undefined {
  return LANGUAGE_REGISTRY[extension.replace(/^\./, "").toLowerCase()]
}

/**
 * Line tokenizer driven by a language definition. Multi-line comments and strings
 * carry state across lines so highlighting stays correct in large files.
 */
export function tokenizeLine(
  text: string,
  language: LanguageDefinition,
  incoming: TokenizerState = EMPTY_STATE,
): TokenizeResult {
  const tokens: Token[] = []
  let state: TokenizerState = { ...incoming }
  let index = 0

  const push = (type: TokenType, start: number, end: number): void => {
    if (end <= start) return
    tokens.push({ type, start, end, text: text.slice(start, end) })
  }

  if (state.block === "comment") {
    const close = language.blockComment?.[1] ?? "*/"
    const end = text.indexOf(close)
    if (end === -1) {
      push("comment", 0, text.length)
      return { tokens, state }
    }
    push("comment", 0, end + close.length)
    index = end + close.length
    state = { block: null }
  } else if (state.block === "string") {
    const quote = state.quote ?? '"'
    const end = findUnescaped(text, quote, 0)
    if (end === -1) {
      push("string", 0, text.length)
      return { tokens, state }
    }
    push("string", 0, end + 1)
    index = end + 1
    state = { block: null }
  }

  const lowerKeywords = new Set(
    (language.caseInsensitive ? language.keywords.map((word) => word.toLowerCase()) : language.keywords) as string[],
  )
  const constants = new Set((language.constants ?? []) as string[])
  const types = new Set((language.types ?? []) as string[])
  const quoteChars = language.strings ?? ['"', "'"]

  while (index < text.length) {
    const rest = text.slice(index)

    if (language.lineComment && rest.startsWith(language.lineComment)) {
      push("comment", index, text.length)
      break
    }

    if (language.blockComment && rest.startsWith(language.blockComment[0])) {
      const close = text.indexOf(language.blockComment[1], index + language.blockComment[0].length)
      if (close === -1) {
        push("comment", index, text.length)
        state = { block: "comment" }
        break
      }
      push("comment", index, close + language.blockComment[1].length)
      index = close + language.blockComment[1].length
      continue
    }

    const extra = language.extraRules?.find((rule) => {
      const match = new RegExp(rule.regex.source, rule.regex.flags.replace("g", "")).exec(rest)
      return match !== null && match.index === 0
    })
    if (extra) {
      const match = new RegExp(extra.regex.source, extra.regex.flags.replace("g", "")).exec(rest)!
      push(extra.type, index, index + match[0].length)
      index += match[0].length
      continue
    }

    const char = text[index]!
    if (quoteChars.includes(char)) {
      const end = findUnescaped(text, char, index + 1)
      if (end === -1) {
        push("string", index, text.length)
        state = { block: "string", quote: char }
        break
      }
      push("string", index, end + 1)
      index = end + 1
      continue
    }

    if (/\s/.test(char)) {
      let end = index
      while (end < text.length && /\s/.test(text[end]!)) end++
      index = end
      continue
    }

    if (/[0-9]/.test(char) || (char === "." && /[0-9]/.test(text[index + 1] ?? ""))) {
      const match = /^(?:0[xX][\da-fA-F]+|0[bB][01]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(rest)!
      push("number", index, index + match[0].length)
      index += match[0].length
      continue
    }

    if (/[A-Za-z_$]/.test(char)) {
      const match = /^[A-Za-z_$][\w$]*/.exec(rest)!
      const word = match[0]
      const lookup = language.caseInsensitive ? word.toLowerCase() : word
      const after = text.slice(index + word.length)
      let type: TokenType = "identifier"
      if (lowerKeywords.has(lookup)) type = "keyword"
      else if (constants.has(word)) type = "constant"
      else if (types.has(word)) type = "type"
      else if (/^\s*\(/.test(after)) type = "function"
      else if (/^\s*:/.test(after)) type = "property"
      push(type, index, index + word.length)
      index += word.length
      continue
    }

    if (/[+\-*/%=<>!&|^~?:]/.test(char)) {
      const match = /^(?:=>|===|!==|==|!=|<=|>=|&&|\|\||\?\?|\?\.|\*\*|<<|>>|[+\-*/%=<>!&|^~?:])/.exec(rest)!
      push("operator", index, index + match[0].length)
      index += match[0].length
      continue
    }

    if (/[{}[\]();,.]/.test(char)) {
      push("punctuation", index, index + 1)
      index++
      continue
    }

    push("plain", index, index + 1)
    index++
  }

  return { tokens, state }
}

function findUnescaped(text: string, quote: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === "\\") {
      i++
      continue
    }
    if (text[i] === quote) return i
  }
  return -1
}

export interface TokenizedDocument {
  lines: Token[][]
  finalState: TokenizerState
}

export function tokenizeDocument(text: string, language: LanguageDefinition): TokenizedDocument {
  const lines = text.split("\n")
  let state: TokenizerState = EMPTY_STATE
  const tokenized: Token[][] = []
  for (const line of lines) {
    const result = tokenizeLine(line, language, state)
    tokenized.push(result.tokens)
    state = result.state
  }
  return { lines: tokenized, finalState: state }
}

/** Maps token types to theme colors so renderers stay theme-agnostic. */
export function tokenColor(type: TokenType, theme: "light" | "dark" = "dark"): string {
  const palettes = {
    dark: {
      keyword: "#c792ea",
      string: "#c3e88d",
      number: "#f78c6c",
      comment: "#697098",
      regexp: "#f78c6c",
      operator: "#89ddff",
      punctuation: "#89ddff",
      identifier: "#d6deeb",
      type: "#ffcb6b",
      function: "#82aaff",
      constant: "#f78c6c",
      tag: "#ff5370",
      attribute: "#ffcb6b",
      property: "#80cbc4",
      plain: "#d6deeb",
    },
    light: {
      keyword: "#7c3aed",
      string: "#15803d",
      number: "#b45309",
      comment: "#6b7280",
      regexp: "#b45309",
      operator: "#0369a1",
      punctuation: "#0369a1",
      identifier: "#111827",
      type: "#a16207",
      function: "#1d4ed8",
      constant: "#b45309",
      tag: "#be123c",
      attribute: "#a16207",
      property: "#0f766e",
      plain: "#111827",
    },
  } as const
  return palettes[theme][type]
}
