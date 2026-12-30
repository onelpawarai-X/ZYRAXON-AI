// Copyright (c) 2026 onelpawarai. All rights reserved.

import { comparePositions, type EditOperation, type Position, type Range } from "./buffer.ts"
import type { TextModel } from "./model.ts"

export const OPEN_BRACKETS = "([{"
export const CLOSE_BRACKETS = ")]}"
export const BRACKET_PAIRS: Record<string, string> = { "(": ")", "[": "]", "{": "}", ")": "(", "]": "[", "}": "{" }
export const AUTO_CLOSING: Record<string, string> = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'", "`": "`" }

/** Finds the matching bracket for the bracket at or next to `position`. */
export function findMatchingBracket(model: TextModel, position: Position): Position | null {
  const line = model.getLineContent(position.line)
  const index = position.column - 1
  const candidates = [line[index], line[index - 1]]
  let char = candidates.find((candidate) => candidate && BRACKET_PAIRS[candidate])
  if (!char) return null
  const forward = OPEN_BRACKETS.includes(char)
  const match = BRACKET_PAIRS[char]!
  const startLine = line[index] === char ? position.line : position.line
  const startColumn = line[index] === char ? index : index - 1
  let depth = 0
  if (forward) {
    for (let currentLine = startLine; currentLine <= model.lineCount; currentLine++) {
      const text = model.getLineContent(currentLine)
      const from = currentLine === startLine ? startColumn : 0
      for (let column = from; column < text.length; column++) {
        const current = text[column]
        if (current === char) depth++
        else if (current === match) {
          depth--
          if (depth === 0) return { line: currentLine, column: column + 1 }
        }
      }
    }
    return null
  }
  for (let currentLine = startLine; currentLine >= 1; currentLine--) {
    const text = model.getLineContent(currentLine)
    const from = currentLine === startLine ? startColumn : text.length - 1
    for (let column = from; column >= 0; column--) {
      const current = text[column]
      if (current === char) depth++
      else if (current === match) {
        depth--
        if (depth === 0) return { line: currentLine, column: column + 1 }
      }
    }
  }
  return null
}

export function shouldAutoClose(model: TextModel, position: Position, char: string): boolean {
  const close = AUTO_CLOSING[char]
  if (!close) return false
  const line = model.getLineContent(position.line)
  const before = line[position.column - 2] ?? ""
  const after = line[position.column - 1] ?? ""
  if (/\w/.test(after)) return false
  if ((char === '"' || char === "'" || char === "`") && /[\w]/.test(before)) return false
  return true
}

export function indentationUnit(tabSize: number, insertSpaces: boolean): string {
  return insertSpaces ? " ".repeat(tabSize) : "\t"
}

export function leadingWhitespace(text: string): string {
  return /^[ \t]*/.exec(text)![0]
}

/** Indentation for a new line based on the previous line and bracket depth. */
export function computeIndentation(model: TextModel, position: Position, tabSize = 2, insertSpaces = true): string {
  const line = model.getLineContent(position.line)
  const base = leadingWhitespace(line)
  const before = line.slice(0, position.column - 1).trimEnd()
  const unit = indentationUnit(tabSize, insertSpaces)
  if (/[([{]$/.test(before)) return base + unit
  if (/^[)\]}]/.test(line.slice(position.column - 1).trimStart())) {
    return base.startsWith(unit) ? base.slice(unit.length) : base
  }
  return base
}

export interface Completion {
  label: string
  kind: "keyword" | "word" | "snippet" | "property"
  detail?: string
  insertText: string
}

/** Word-based completion from the document plus language keywords. */
export function computeCompletions(
  model: TextModel,
  position: Position,
  keywords: readonly string[] = [],
  options: { maxSuggestions?: number; minPrefix?: number } = {},
): Completion[] {
  const line = model.getLineContent(position.line)
  const before = line.slice(0, position.column - 1)
  const prefix = /[\w$]*$/.exec(before)?.[0] ?? ""
  const minPrefix = options.minPrefix ?? 1
  if (prefix.length < minPrefix) return []
  const seen = new Map<string, Completion>()
  for (const keyword of keywords) {
    if (keyword.startsWith(prefix) && keyword !== prefix)
      seen.set(keyword, { label: keyword, kind: "keyword", insertText: keyword })
  }
  const wordPattern = /[A-Za-z_$][\w$]{1,}/g
  for (let lineNumber = 1; lineNumber <= model.lineCount; lineNumber++) {
    const text = model.getLineContent(lineNumber)
    let match: RegExpExecArray | null
    while ((match = wordPattern.exec(text))) {
      const word = match[0]
      if (word.startsWith(prefix) && word !== prefix && !seen.has(word))
        seen.set(word, { label: word, kind: "word", insertText: word })
    }
  }
  return [...seen.values()].slice(0, options.maxSuggestions ?? 50)
}

export interface FindOptions {
  regex?: boolean
  caseSensitive?: boolean
  wholeWord?: boolean
  limit?: number
}

export function findMatches(model: TextModel, query: string, options: FindOptions = {}): Range[] {
  if (!query) return []
  const flags = `${options.caseSensitive ? "" : "i"}g`
  const source = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const pattern = new RegExp(options.wholeWord ? `\\b(?:${source})\\b` : source, flags)
  const matches: Range[] = []
  const limit = options.limit ?? 10_000
  for (let line = 1; line <= model.lineCount && matches.length < limit; line++) {
    const text = model.getLineContent(line)
    let match: RegExpExecArray | null
    while ((match = pattern.exec(text))) {
      if (match[0].length === 0) {
        pattern.lastIndex++
        continue
      }
      matches.push({
        start: { line, column: match.index + 1 },
        end: { line, column: match.index + match[0].length + 1 },
      })
      if (matches.length >= limit) break
    }
  }
  return matches
}

export function replaceAllEdits(
  model: TextModel,
  query: string,
  replacement: string,
  options: FindOptions = {},
): EditOperation[] {
  return findMatches(model, query, options).map((range) => ({ range, text: replacement }))
}

export function toggleCommentEdits(model: TextModel, range: Range, lineComment = "//"): EditOperation[] {
  const first = Math.min(range.start.line, range.end.line)
  const last = Math.max(range.start.line, range.end.line)
  const lines: string[] = []
  for (let line = first; line <= last; line++) lines.push(model.getLineContent(line))
  const nonEmpty = lines.filter((line) => line.trim().length > 0)
  const allCommented = nonEmpty.length > 0 && nonEmpty.every((line) => line.trimStart().startsWith(lineComment))
  const edits: EditOperation[] = []
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const lineNumber = first + index
    if (line.trim().length === 0) continue
    if (allCommented) {
      const start = line.indexOf(lineComment)
      const removeLength = line[start + lineComment.length] === " " ? lineComment.length + 1 : lineComment.length
      edits.push({
        range: {
          start: { line: lineNumber, column: start + 1 },
          end: { line: lineNumber, column: start + 1 + removeLength },
        },
        text: "",
      })
    } else {
      const indent = leadingWhitespace(line).length
      edits.push({
        range: { start: { line: lineNumber, column: indent + 1 }, end: { line: lineNumber, column: indent + 1 } },
        text: `${lineComment} `,
      })
    }
  }
  return edits
}

export function indentEdits(
  model: TextModel,
  range: Range,
  delta: number,
  tabSize = 2,
  insertSpaces = true,
): EditOperation[] {
  const first = Math.min(range.start.line, range.end.line)
  const last = Math.max(range.start.line, range.end.line)
  const unit = indentationUnit(tabSize, insertSpaces)
  const edits: EditOperation[] = []
  for (let line = first; line <= last; line++) {
    const text = model.getLineContent(line)
    if (text.length === 0 && delta > 0) {
      edits.push({ range: { start: { line, column: 1 }, end: { line, column: 1 } }, text: unit.repeat(delta) })
      continue
    }
    if (delta > 0)
      edits.push({ range: { start: { line, column: 1 }, end: { line, column: 1 } }, text: unit.repeat(delta) })
    else {
      let remove = 0
      while (remove < Math.abs(delta) * unit.length && remove < text.length && /[ \t]/.test(text[remove]!)) remove++
      if (remove > 0) edits.push({ range: { start: { line, column: 1 }, end: { line, column: remove + 1 } }, text: "" })
    }
  }
  return edits
}

export interface FormatOptions {
  trimTrailingWhitespace?: boolean
  insertFinalNewline?: boolean
  tabSize?: number
  insertSpaces?: boolean
  convertTabs?: boolean
}

export function formatEdits(model: TextModel, options: FormatOptions = {}): EditOperation[] {
  const edits: EditOperation[] = []
  const unit = indentationUnit(options.tabSize ?? 2, options.insertSpaces ?? true)
  for (let line = 1; line <= model.lineCount; line++) {
    const text = model.getLineContent(line)
    if (options.trimTrailingWhitespace !== false) {
      const trimmed = text.replace(/[ \t]+$/, "")
      if (trimmed !== text)
        edits.push({
          range: { start: { line, column: trimmed.length + 1 }, end: { line, column: text.length + 1 } },
          text: "",
        })
    }
    if (options.convertTabs) {
      const converted = text.replace(/\t/g, unit)
      if (converted !== text)
        edits.push({ range: { start: { line, column: 1 }, end: { line, column: text.length + 1 } }, text: converted })
    }
  }
  if (options.insertFinalNewline) {
    const lastLine = model.getLineContent(model.lineCount)
    if (lastLine.trim().length > 0)
      edits.push({
        range: {
          start: { line: model.lineCount, column: lastLine.length + 1 },
          end: { line: model.lineCount, column: lastLine.length + 1 },
        },
        text: model.eol,
      })
  }
  return edits
}

export function nextMatch(matches: readonly Range[], position: Position, direction: 1 | -1 = 1): Range | null {
  if (matches.length === 0) return null
  if (direction === 1) return matches.find((range) => comparePositions(range.start, position) > 0) ?? matches[0]!
  const reversed = [...matches].reverse()
  return reversed.find((range) => comparePositions(range.start, position) < 0) ?? reversed[0]!
}
