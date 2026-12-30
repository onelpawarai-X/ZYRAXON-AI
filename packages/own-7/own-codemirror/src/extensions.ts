// Copyright (c) 2026 onelpawarai. All rights reserved.

import { ChangeSet, type ChangeSpec } from "./change.ts"
import {
  Annotation,
  EditorSelection,
  EditorState,
  EditorStateFacets,
  Facet,
  StateField,
  Transaction,
  type Extension,
  type KeyBinding,
  type StateCommand,
  type TransactionSpec,
} from "./state.ts"
import type { Text } from "./state.ts"

export interface HistoryEvent {
  undoChanges: ChangeSet
  redoChanges: ChangeSet
  selectionBefore: EditorSelection
  selectionAfter: EditorSelection
  timestamp: number
}

export interface HistoryState {
  undo: HistoryEvent[]
  redo: HistoryEvent[]
}

const historyLimit = 200

export const undoAnnotation = Annotation.define<boolean>()
export const redoAnnotation = Annotation.define<boolean>()

export const historyField = StateField.define<HistoryState>({
  create: () => ({ undo: [], redo: [] }),
  update(value, tr) {
    if (tr.annotation(undoAnnotation) !== undefined) {
      const last = value.undo[value.undo.length - 1]
      if (!last) return value
      return { undo: value.undo.slice(0, -1), redo: [...value.redo, last].slice(-historyLimit) }
    }
    if (tr.annotation(redoAnnotation) !== undefined) {
      const last = value.redo[value.redo.length - 1]
      if (!last) return value
      return { undo: [...value.undo, last].slice(-historyLimit), redo: value.redo.slice(0, -1) }
    }
    if (!tr.docChanged) return value
    if (tr.annotation(Transaction.addToHistory) === false) return value
    const event: HistoryEvent = {
      undoChanges: tr.changes.invert(tr.startState.doc.toString()),
      redoChanges: tr.changes,
      selectionBefore: tr.startState.selection,
      selectionAfter: tr.selection,
      timestamp: tr.annotation(Transaction.time) ?? Date.now(),
    }
    return { undo: [...value.undo, event].slice(-historyLimit), redo: [] }
  },
})

export function history(): Extension {
  return historyField
}

export const undo: StateCommand = ({ state, dispatch }) => {
  const historyState = state.field(historyField, false)
  if (!historyState || historyState.undo.length === 0) return false
  const event = historyState.undo[historyState.undo.length - 1]!
  dispatch({
    changes: event.undoChanges,
    selection: event.selectionBefore,
    annotations: [undoAnnotation.of(true), Transaction.addToHistory.of(false)],
    scrollIntoView: true,
  })
  return true
}

export const redo: StateCommand = ({ state, dispatch }) => {
  const historyState = state.field(historyField, false)
  if (!historyState || historyState.redo.length === 0) return false
  const event = historyState.redo[historyState.redo.length - 1]!
  dispatch({
    changes: event.redoChanges,
    selection: event.selectionAfter,
    annotations: [redoAnnotation.of(true), Transaction.addToHistory.of(false)],
    scrollIntoView: true,
  })
  return true
}

export function keymap(bindings: readonly KeyBinding[]): Extension {
  return EditorStateFacets.keymap.of(...bindings)
}

export function runKeymap(state: EditorState, key: string): KeyBinding | undefined {
  const normalized = key.toLowerCase()
  return state.keymaps.find((binding) => binding.key.toLowerCase() === normalized)
}

export function executeKey(state: EditorState, dispatch: (spec: TransactionSpec) => void, key: string): boolean {
  const binding = runKeymap(state, key)
  if (!binding) return false
  return binding.run({ state, dispatch })
}

export function changeBySelection(
  state: EditorState,
  compute: (range: { from: number; to: number; head: number; empty: boolean }) => ChangeSpec | null,
): ChangeSpec[] {
  const specs: ChangeSpec[] = []
  for (const range of state.selection.ranges) {
    const spec = compute({ from: range.from, to: range.to, head: range.head, empty: range.empty })
    if (spec) specs.push(spec)
  }
  return specs
}

function selectedLines(state: EditorState): Array<{ from: number; to: number; text: string; number: number }> {
  const lines = []
  const first = state.doc.lineAt(state.selection.main.from).number
  const last = state.doc.lineAt(state.selection.main.to).number
  for (let number = first; number <= last; number++) lines.push(state.doc.line(number))
  return lines
}

export const insertNewline: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head)
  const indent = /^[ \t]*/.exec(line.text)![0]
  const extra = /[([{]\s*$/.test(line.text.slice(0, state.selection.main.head - line.from)) ? "  " : ""
  dispatch({
    changes: changeBySelection(state, (range) => ({ from: range.from, to: range.to, insert: `\n${indent}${extra}` })),
    userEvent: "input",
  })
  return true
}

export const deleteCharBackward: StateCommand = ({ state, dispatch }) => {
  const changes = changeBySelection(state, (range) => {
    if (!range.empty) return { from: range.from, to: range.to, insert: "" }
    if (range.head === 0) return null
    return { from: range.head - 1, to: range.head, insert: "" }
  })
  if (changes.length === 0) return false
  dispatch({ changes, userEvent: "delete" })
  return true
}

export const deleteCharForward: StateCommand = ({ state, dispatch }) => {
  const changes = changeBySelection(state, (range) => {
    if (!range.empty) return { from: range.from, to: range.to, insert: "" }
    if (range.head >= state.doc.length) return null
    return { from: range.head, to: range.head + 1, insert: "" }
  })
  if (changes.length === 0) return false
  dispatch({ changes, userEvent: "delete" })
  return true
}

export const selectAllCommand: StateCommand = ({ state, dispatch }) => {
  dispatch({ selection: EditorSelection.single(0, state.doc.length) })
  return true
}

export const indentMore: StateCommand = ({ state, dispatch }) => {
  const changes = selectedLines(state).map((line) => ({ from: line.from, to: line.from, insert: "  " }))
  dispatch({ changes, userEvent: "input.indent" })
  return true
}

export const indentLess: StateCommand = ({ state, dispatch }) => {
  const changes = selectedLines(state)
    .map((line) => {
      const match = /^[ \t]{1,2}/.exec(line.text)
      return match ? { from: line.from, to: line.from + match[0].length, insert: "" } : null
    })
    .filter((change): change is { from: number; to: number; insert: string } => change !== null)
  if (changes.length === 0) return false
  dispatch({ changes, userEvent: "input.dedent" })
  return true
}

export const toggleComment: StateCommand = ({ state, dispatch }) => {
  const lines = selectedLines(state)
  const commented = lines
    .filter((line) => line.text.trim().length > 0)
    .every((line) => line.text.trimStart().startsWith("//"))
  const changes: ChangeSpec[] = []
  for (const line of lines) {
    if (line.text.trim().length === 0) continue
    if (commented) {
      const index = line.text.indexOf("//")
      const extra = line.text[index + 2] === " " ? 3 : 2
      changes.push({ from: line.from + index, to: line.from + index + extra, insert: "" })
    } else {
      const indent = /^[ \t]*/.exec(line.text)![0].length
      changes.push({ from: line.from + indent, to: line.from + indent, insert: "// " })
    }
  }
  if (changes.length === 0) return false
  dispatch({ changes, userEvent: "input.comment" })
  return true
}

export const moveLineUp: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head)
  if (line.number === 1) return false
  const previous = state.doc.line(line.number - 1)
  dispatch({
    changes: [
      { from: previous.from, to: previous.to, insert: line.text },
      { from: line.from, to: line.to, insert: previous.text },
    ],
    selection: EditorSelection.single(previous.from + (state.selection.main.head - line.from)),
    userEvent: "move.line",
  })
  return true
}

export const moveLineDown: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head)
  if (line.number === state.doc.lines) return false
  const next = state.doc.line(line.number + 1)
  dispatch({
    changes: [
      { from: line.from, to: line.to, insert: next.text },
      { from: next.from, to: next.to, insert: line.text },
    ],
    selection: EditorSelection.single(next.from + (state.selection.main.head - line.from)),
    userEvent: "move.line",
  })
  return true
}

export const copyLineDown: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head)
  dispatch({
    changes: [{ from: line.to, to: line.to, insert: `\n${line.text}` }],
    selection: EditorSelection.single(line.to + 1 + (state.selection.main.head - line.from)),
    userEvent: "input.copyline",
  })
  return true
}

export const deleteLineCommand: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head)
  const from = line.from === 0 ? 0 : line.from - 1
  const to = line.number === state.doc.lines ? line.to : line.to + 1
  dispatch({
    changes: [{ from, to, insert: "" }],
    selection: EditorSelection.single(Math.max(0, from)),
    userEvent: "delete.line",
  })
  return true
}

export const cursorCharLeft: StateCommand = ({ state, dispatch }) => {
  dispatch({ selection: EditorSelection.single(Math.max(0, state.selection.main.head - 1)) })
  return true
}

export const cursorCharRight: StateCommand = ({ state, dispatch }) => {
  dispatch({ selection: EditorSelection.single(Math.min(state.doc.length, state.selection.main.head + 1)) })
  return true
}

export const cursorLineStart: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head)
  dispatch({ selection: EditorSelection.single(line.from + /^[ \t]*/.exec(line.text)![0].length) })
  return true
}

export const cursorLineEnd: StateCommand = ({ state, dispatch }) => {
  const line = state.doc.lineAt(state.selection.main.head)
  dispatch({ selection: EditorSelection.single(line.to) })
  return true
}

export const cursorDocStart: StateCommand = ({ dispatch }) => {
  dispatch({ selection: EditorSelection.single(0) })
  return true
}

export const cursorDocEnd: StateCommand = ({ state, dispatch }) => {
  dispatch({ selection: EditorSelection.single(state.doc.length) })
  return true
}

export function defaultKeymap(): KeyBinding[] {
  return [
    { key: "Mod-z", run: undo },
    { key: "Mod-Shift-z", run: redo },
    { key: "Mod-y", run: redo },
    { key: "Enter", run: insertNewline },
    { key: "Backspace", run: deleteCharBackward },
    { key: "Delete", run: deleteCharForward },
    { key: "Mod-a", run: selectAllCommand },
    { key: "Tab", run: indentMore, shift: indentLess },
    { key: "Mod-/", run: toggleComment },
    { key: "Alt-ArrowUp", run: moveLineUp },
    { key: "Alt-ArrowDown", run: moveLineDown },
    { key: "Shift-Mod-k", run: deleteLineCommand },
    { key: "Shift-Alt-ArrowDown", run: copyLineDown },
    { key: "ArrowLeft", run: cursorCharLeft },
    { key: "ArrowRight", run: cursorCharRight },
    { key: "Home", run: cursorLineStart },
    { key: "End", run: cursorLineEnd },
    { key: "Mod-Home", run: cursorDocStart },
    { key: "Mod-End", run: cursorDocEnd },
  ]
}

export interface SearchConfig {
  query: string
  caseSensitive?: boolean
  regex?: boolean
  wholeWord?: boolean
}

export interface SearchMatch {
  from: number
  to: number
}

export const searchFacet = Facet.define<SearchConfig, SearchConfig | null>({
  combine: (values) => values[values.length - 1] ?? null,
  default: null,
})

export function computeSearchMatches(doc: Text | string, config: SearchConfig | null): SearchMatch[] {
  if (!config || !config.query) return []
  const source = config.regex ? config.query : config.query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const pattern = new RegExp(config.wholeWord ? `\\b(?:${source})\\b` : source, `${config.caseSensitive ? "" : "i"}g`)
  const text = doc.toString()
  const matches: SearchMatch[] = []
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    if (match[0].length === 0) {
      pattern.lastIndex++
      continue
    }
    matches.push({ from: match.index, to: match.index + match[0].length })
    if (matches.length > 5000) break
  }
  return matches
}

export const searchField = StateField.define<SearchMatch[]>({
  create: (state) => computeSearchMatches(state.doc, state.facet(searchFacet)),
  update(value, tr) {
    if (!tr.docChanged) return value
    return computeSearchMatches(tr.newDoc, tr.startState.facet(searchFacet))
  },
})

export function search(config: SearchConfig): Extension {
  return [searchFacet.of(config), searchField]
}

export function findNext(state: EditorState): SearchMatch | null {
  const matches = state.field(searchField, false)
  if (!matches || matches.length === 0) return null
  const head = state.selection.main.to
  return matches.find((match) => match.from >= head) ?? matches[0]!
}

export function findPrevious(state: EditorState): SearchMatch | null {
  const matches = state.field(searchField, false)
  if (!matches || matches.length === 0) return null
  const head = state.selection.main.from
  const reversed = [...matches].reverse()
  return reversed.find((match) => match.to <= head) ?? reversed[0]!
}

export const findNextCommand: StateCommand = ({ state, dispatch }) => {
  const match = findNext(state)
  if (!match) return false
  dispatch({ selection: EditorSelection.single(match.from, match.to), scrollIntoView: true })
  return true
}

export const findPreviousCommand: StateCommand = ({ state, dispatch }) => {
  const match = findPrevious(state)
  if (!match) return false
  dispatch({ selection: EditorSelection.single(match.from, match.to), scrollIntoView: true })
  return true
}

export function replaceAllCommand(replacement: string): StateCommand {
  return ({ state, dispatch }) => {
    const matches = state.field(searchField, false)
    if (!matches || matches.length === 0) return false
    dispatch({
      changes: matches.map((match) => ({ from: match.from, to: match.to, insert: replacement })),
      userEvent: "input.replace.all",
    })
    return true
  }
}

export type TokenType = "keyword" | "string" | "number" | "comment" | "operator" | "identifier" | "property" | "plain"

export interface Token {
  type: TokenType
  from: number
  to: number
  text: string
}

const KEYWORDS = new Set([
  "const",
  "let",
  "var",
  "function",
  "return",
  "if",
  "else",
  "for",
  "while",
  "class",
  "new",
  "import",
  "export",
  "from",
  "async",
  "await",
  "interface",
  "type",
  "extends",
  "implements",
  "throw",
  "try",
  "catch",
  "finally",
  "switch",
  "case",
  "break",
  "continue",
  "default",
  "null",
  "undefined",
  "true",
  "false",
  "this",
  "super",
  "typeof",
  "instanceof",
  "in",
  "of",
])

/** Compact line tokenizer used for syntax highlighting decorations. */
export function tokenizeLineText(text: string, offset: number): Token[] {
  const tokens: Token[] = []
  const push = (type: TokenType, start: number, end: number): void => {
    if (end > start) tokens.push({ type, from: offset + start, to: offset + end, text: text.slice(start, end) })
  }
  let index = 0
  while (index < text.length) {
    const rest = text.slice(index)
    if (rest.startsWith("//")) {
      push("comment", index, text.length)
      break
    }
    if (rest.startsWith("/*")) {
      const end = text.indexOf("*/", index + 2)
      const stop = end === -1 ? text.length : end + 2
      push("comment", index, stop)
      index = stop
      continue
    }
    const char = text[index]!
    if (char === '"' || char === "'" || char === "`") {
      let end = index + 1
      while (end < text.length && text[end] !== char) end += text[end] === "\\" ? 2 : 1
      push("string", index, Math.min(end + 1, text.length))
      index = end + 1
      continue
    }
    if (/[0-9]/.test(char)) {
      const match = /^\d+(?:\.\d+)?/.exec(rest)!
      push("number", index, index + match[0].length)
      index += match[0].length
      continue
    }
    if (/[A-Za-z_$]/.test(char)) {
      const match = /^[A-Za-z_$][\w$]*/.exec(rest)!
      const word = match[0]
      const after = text.slice(index + word.length)
      push(KEYWORDS.has(word) ? "keyword" : /^\s*:/.test(after) ? "property" : "identifier", index, index + word.length)
      index += word.length
      continue
    }
    if (/\s/.test(char)) {
      index++
      continue
    }
    if (/[+\-*/%=<>!&|^~?:]/.test(char)) {
      push("operator", index, index + 1)
      index++
      continue
    }
    index++
  }
  return tokens
}

export const highlightFacet = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
  default: false,
})

export const highlightField = StateField.define<Map<number, Token[]>>({
  create: (state) => computeHighlight(state.doc),
  update(value, tr) {
    if (!tr.docChanged) return value
    return computeHighlight(tr.newDoc)
  },
})

function computeHighlight(doc: Text): Map<number, Token[]> {
  const result = new Map<number, Token[]>()
  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number)
    result.set(number, tokenizeLineText(line.text, line.from))
  }
  return result
}

export function syntaxHighlight(): Extension {
  return [highlightFacet.of(true), highlightField]
}

export const bracketMatchingFacet = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
  default: false,
})

export interface BracketPair {
  open: number
  close: number
}

export const bracketField = StateField.define<BracketPair | null>({
  create: () => null,
  update(value, tr) {
    if (!tr.docChanged && tr.selection.main.head === tr.startState.selection.main.head) return value
    if (!tr.startState.facet(bracketMatchingFacet)) return null
    const position = tr.selection.main.head
    const text = tr.newDoc.toString()
    const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" }
    const at = text[position] && pairs[text[position]!] ? position : position - 1
    const char = text[at]
    if (!char) return null
    if (pairs[char]) {
      const close = findClosing(text, at, char, pairs[char]!)
      return close === -1 ? null : { open: at, close }
    }
    const open = Object.entries(pairs).find(([, value]) => value === char)?.[0]
    if (!open) return null
    const found = findOpening(text, at, open, char)
    return found === -1 ? null : { open: found, close: at }
  },
})

function findClosing(text: string, from: number, open: string, close: string): number {
  let depth = 0
  for (let index = from; index < text.length; index++) {
    if (text[index] === open) depth++
    else if (text[index] === close) {
      depth--
      if (depth === 0) return index
    }
  }
  return -1
}

function findOpening(text: string, from: number, open: string, close: string): number {
  let depth = 0
  for (let index = from; index >= 0; index--) {
    if (text[index] === close) depth++
    else if (text[index] === open) {
      depth--
      if (depth === 0) return index
    }
  }
  return -1
}

export function bracketMatching(): Extension {
  return [bracketMatchingFacet.of(true), bracketField]
}

export const lineNumbersFacet = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
  default: false,
})

export function lineNumbers(): Extension {
  return lineNumbersFacet.of(true)
}

export function tabSize(size: number): Extension {
  return EditorStateFacets.tabSize.of(size)
}

export function readOnly(readOnly = true): Extension {
  return EditorStateFacets.readOnly.of(readOnly)
}

export function keymapExtension(bindings: readonly KeyBinding[]): Extension {
  return EditorStateFacets.keymap.of(...bindings)
}

export function editorBundle(): Extension[] {
  return [history(), keymap(defaultKeymap()), bracketMatching(), syntaxHighlight(), lineNumbers()]
}
