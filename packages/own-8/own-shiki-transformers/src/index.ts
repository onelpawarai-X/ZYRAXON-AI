// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Transformers for the own-shiki highlighter.
 *
 * All transformers work on the `line` hook so they can both decorate the line
 * element and rewrite the tokens that will be rendered for it (notation
 * stripping, word splitting, whitespace rendering).
 */

import type { ShikiTransformer, ThemedToken, TransformerContext } from "@zyraxon-ai/own-shiki"

export interface NotationOptions {
  /** Remove the `// [!code ...]` comment from the output. Default true. */
  readonly removeNotation?: boolean
}

export interface DiffTransformerOptions extends NotationOptions {
  readonly className?: string
  readonly classAdd?: string
  readonly classRemove?: string
}

export interface FocusOptions extends NotationOptions {
  readonly className?: string
  readonly classDimmed?: string
}

export interface WordHighlightOptions extends NotationOptions {
  readonly className?: string
}

export interface ErrorLevelOptions extends NotationOptions {
  readonly className?: string
}

export interface WhitespaceOptions {
  readonly position?: "all" | "boundary" | "trailing"
  readonly space?: string
  readonly tab?: string
}

type MutableToken = { -readonly [Key in keyof ThemedToken]: ThemedToken[Key] }

const NOTATION_PATTERN = /(?:\/\/|\/\*|#|<!--)\s*\[!code([^\]]*)\]\s*(?:\*\/|-->)?\s*$/

function lineText(line: readonly ThemedToken[]): string {
  return line.map((token) => token.content).join("")
}

function notation(line: readonly ThemedToken[]): string | null {
  const match = NOTATION_PATTERN.exec(lineText(line))
  return match ? match[1]!.trim() : null
}

function stripNotation(line: ThemedToken[]): ThemedToken[] {
  return line
    .map((token) => {
      const match = NOTATION_PATTERN.exec(token.content)
      if (!match) return token
      const stripped = token.content.slice(0, match.index)
      return { ...token, content: stripped }
    })
    .filter((token) => token.content.length > 0)
}

function mutateLine(context: TransformerContext, index: number, next: ThemedToken[]): void {
  ;(context.lines as ThemedToken[][])[index] = next
}

function withClasses(node: { className: string[] }, ...classes: string[]): void {
  for (const className of classes) if (!node.className.includes(className)) node.className.push(className)
}

function hasNotation(value: string | null, kind: string): boolean {
  return value !== null && value.split(/\s+/).includes(kind)
}

/** Mark `// [!code ++]` and `// [!code --]` lines as diff additions/removals. */
export function transformerNotationDiff(options: DiffTransformerOptions = {}): ShikiTransformer {
  const className = options.className ?? "diff"
  const classAdd = options.classAdd ?? "add"
  const classRemove = options.classRemove ?? "remove"
  const removeNotation = options.removeNotation ?? true
  return {
    name: "transformerNotationDiff",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      const marker = notation(line)
      if (hasNotation(marker, "++")) withClasses(node, className, classAdd)
      else if (hasNotation(marker, "--")) withClasses(node, className, classRemove)
      else return
      if (removeNotation) mutateLine(context, node.index, stripNotation(line))
    },
  }
}

/** Mark `// [!code highlight]` lines. */
export function transformerNotationHighlight(options: NotationOptions & { className?: string } = {}): ShikiTransformer {
  const className = options.className ?? "highlighted"
  const removeNotation = options.removeNotation ?? true
  return {
    name: "transformerNotationHighlight",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      const marker = notation(line)
      if (!hasNotation(marker, "highlight")) return
      withClasses(node, className)
      if (removeNotation) mutateLine(context, node.index, stripNotation(line))
    },
  }
}

/** Focus the marked lines and dim the rest (`// [!code focus]`). */
export function transformerNotationFocus(options: FocusOptions = {}): ShikiTransformer {
  const className = options.className ?? "focused"
  const classDimmed = options.classDimmed ?? "dimmed"
  const removeNotation = options.removeNotation ?? true
  return {
    name: "transformerNotationFocus",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      const marker = notation(line)
      if (hasNotation(marker, "focus")) {
        withClasses(node, className)
        if (removeNotation) mutateLine(context, node.index, stripNotation(line))
        return
      }
      const focused = context.lines.some((candidate) => hasNotation(notation(candidate), "focus"))
      if (focused) withClasses(node, classDimmed)
    },
  }
}

/** Error and warning levels via `// [!code error]` / `// [!code warning]`. */
export function transformerNotationErrorLevel(options: ErrorLevelOptions = {}): ShikiTransformer {
  const className = options.className ?? "error-level"
  const removeNotation = options.removeNotation ?? true
  return {
    name: "transformerNotationErrorLevel",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      const marker = notation(line)
      const level = hasNotation(marker, "error") ? "error" : hasNotation(marker, "warning") ? "warning" : null
      if (!level) return
      withClasses(node, className, level)
      if (removeNotation) mutateLine(context, node.index, stripNotation(line))
    },
  }
}

function splitByWord(tokens: ThemedToken[], word: string, className: string): ThemedToken[] {
  if (!word) return tokens
  const out: ThemedToken[] = []
  for (const token of tokens) {
    if (!token.content.includes(word)) {
      out.push(token)
      continue
    }
    const parts: ThemedToken[] = []
    let index = 0
    let searchFrom = 0
    while (true) {
      const found = token.content.indexOf(word, searchFrom)
      if (found === -1) break
      if (found > index) parts.push({ ...token, content: token.content.slice(index, found), offset: token.offset + index })
      parts.push({
        ...token,
        content: word,
        offset: token.offset + found,
        className: [token.className, className].filter(Boolean).join(" "),
      })
      index = found + word.length
      searchFrom = index
    }
    if (index < token.content.length) parts.push({ ...token, content: token.content.slice(index), offset: token.offset + index })
    out.push(...parts)
  }
  return out
}

/** Highlight words declared with `// [!code word:term]` on the same line. */
export function transformerNotationWordHighlight(options: WordHighlightOptions = {}): ShikiTransformer {
  const className = options.className ?? "highlighted-word"
  const removeNotation = options.removeNotation ?? true
  return {
    name: "transformerNotationWordHighlight",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      const marker = notation(line)
      if (marker === null) return
      const words = marker
        .split(/\s+/)
        .filter((part) => part.startsWith("word:"))
        .map((part) => part.slice("word:".length))
        .filter(Boolean)
      if (words.length === 0) return
      let next = line
      if (removeNotation) next = stripNotation(next)
      for (const word of words) next = splitByWord(next, word, className)
      mutateLine(context, node.index, next)
    },
  }
}

/** Highlight lines listed in the code fence meta, e.g. ```ts {1,3-4}. */
export function transformerMetaHighlight(options: { className?: string } = {}): ShikiTransformer {
  const className = options.className ?? "highlighted"
  return {
    name: "transformerMetaHighlight",
    line(node, context) {
      const spec = context.meta.highlight
      if (typeof spec !== "string") return
      const ranges = parseRanges(spec)
      if (ranges.some(([start, end]) => node.index + 1 >= start && node.index + 1 <= end)) withClasses(node, className)
    },
  }
}

/** Highlight words listed in meta, e.g. ```ts /foo/ (passed as `highlightWords`). */
export function transformerMetaWordHighlight(options: { className?: string } = {}): ShikiTransformer {
  const className = options.className ?? "highlighted-word"
  return {
    name: "transformerMetaWordHighlight",
    line(node, context) {
      const spec = context.meta.highlightWords
      if (typeof spec !== "string") return
      const line = context.lines[node.index]
      if (!line) return
      const words = spec.split(/[,\s]+/).filter(Boolean)
      if (words.length === 0) return
      let next = line
      for (const word of words) next = splitByWord(next, word, className)
      mutateLine(context, node.index, next)
    },
  }
}

export function parseRanges(spec: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  for (const part of spec.split(",")) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(trimmed)
    if (range) {
      const start = Number(range[1])
      const end = Number(range[2])
      if (start > 0 && end >= start) ranges.push([start, end])
      continue
    }
    const single = Number(trimmed)
    if (Number.isInteger(single) && single > 0) ranges.push([single, single])
  }
  return ranges
}

/** Render spaces and tabs as visible glyphs. */
export function transformerRenderWhitespace(options: WhitespaceOptions = {}): ShikiTransformer {
  const position = options.position ?? "all"
  const space = options.space ?? "·"
  const tab = options.tab ?? "→"
  const render = (char: string) => (char === "\t" ? tab : space)

  return {
    name: "transformerRenderWhitespace",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      const next: MutableToken[] = line.map((token) => ({ ...token }))
      if (position === "all") {
        for (const token of next) token.content = token.content.replace(/\t/g, tab).replace(/ /g, space)
        mutateLine(context, node.index, next)
        return
      }
      if (position === "trailing") {
        let done = false
        for (let i = next.length - 1; i >= 0 && !done; i--) {
          const chars = [...next[i]!.content]
          for (let j = chars.length - 1; j >= 0; j--) {
            const char = chars[j]!
            if (char === " " || char === "\t") chars[j] = render(char)
            else {
              done = true
              break
            }
          }
          next[i]!.content = chars.join("")
        }
        mutateLine(context, node.index, next)
        return
      }
      let leading = true
      for (let i = 0; i < next.length; i++) {
        if (!leading) break
        const chars = [...next[i]!.content]
        for (let j = 0; j < chars.length; j++) {
          const char = chars[j]!
          if (char === " " || char === "\t") chars[j] = render(char)
          else {
            leading = false
            break
          }
        }
        next[i]!.content = chars.join("")
      }
      let trailing = true
      for (let i = next.length - 1; i >= 0 && trailing; i--) {
        const chars = [...next[i]!.content]
        for (let j = chars.length - 1; j >= 0; j--) {
          const char = chars[j]!
          if (char === " " || char === "\t") chars[j] = render(char)
          else {
            trailing = false
            break
          }
        }
        next[i]!.content = chars.join("")
      }
      mutateLine(context, node.index, next)
    },
  }
}

/** Remove the trailing newline token emitted by some grammars. */
export function transformerRemoveLineBreak(): ShikiTransformer {
  return {
    name: "transformerRemoveLineBreak",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      const last = line[line.length - 1]
      if (!last || !last.content.endsWith("\n")) return
      const content = last.content.replace(/\n$/, "")
      mutateLine(
        context,
        node.index,
        content.length > 0 ? [...line.slice(0, -1), { ...last, content }] : line.slice(0, -1),
      )
    },
  }
}

/** Turn escaped notations (`\[!code ...]`) back into plain text. */
export function transformerRemoveNotationEscape(): ShikiTransformer {
  return {
    name: "transformerRemoveNotationEscape",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      mutateLine(
        context,
        node.index,
        line.map((token) => (token.content.includes("\\[!code") ? { ...token, content: token.content.replace(/\\\[!code/g, "[!code") } : token)),
      )
    },
  }
}

/** Drop empty leading and trailing lines (useful for pasted snippets). */
export function transformerTrimEmptyLines(): ShikiTransformer {
  return {
    name: "transformerTrimEmptyLines",
    pre(node, context) {
      const lines = context.lines
      let start = 0
      let end = lines.length
      while (start < end && lineText(lines[start]!).trim() === "") start++
      while (end > start && lineText(lines[end - 1]!).trim() === "") end--
      if (start === 0 && end === lines.length) return
      const trimmed = lines.slice(start, end)
      ;(context.lines as ThemedToken[][]).length = 0
      ;(context.lines as ThemedToken[][]).push(...trimmed)
      void node
    },
  }
}

/** Merge consecutive tokens with identical styling into a single token. */
export function transformerMergeTokens(): ShikiTransformer {
  return {
    name: "transformerMergeTokens",
    line(node, context) {
      const line = context.lines[node.index]
      if (!line) return
      const merged: ThemedToken[] = []
      for (const token of line) {
        const last = merged[merged.length - 1]
        if (
          last &&
          last.color === token.color &&
          last.fontStyle === token.fontStyle &&
          last.className === token.className &&
          last.offset + last.content.length === token.offset
        ) {
          merged[merged.length - 1] = { ...last, content: last.content + token.content }
          continue
        }
        merged.push(token)
      }
      mutateLine(context, node.index, merged)
    },
  }
}

export const transformerDefaultSet = [
  transformerNotationDiff,
  transformerNotationHighlight,
  transformerNotationFocus,
  transformerNotationErrorLevel,
] as const
