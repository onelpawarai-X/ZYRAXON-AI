// Copyright (c) 2026 onelpawarai. All rights reserved.

import { comparePositions, positionEquals, type EditOperation, type Position, type Range } from "./buffer.ts"
import { TextModel } from "./model.ts"
import {
  AUTO_CLOSING,
  computeCompletions,
  computeIndentation,
  findMatchingBracket,
  findMatches,
  indentEdits,
  leadingWhitespace,
  nextMatch,
  replaceAllEdits,
  shouldAutoClose,
  toggleCommentEdits,
  type Completion,
  type FindOptions,
} from "./language.ts"
import { LANGUAGE_REGISTRY } from "./tokenizer.ts"

export type CursorDirection =
  "left" | "right" | "up" | "down" | "wordLeft" | "wordRight" | "lineStart" | "lineEnd" | "docStart" | "docEnd"

export interface EditorSelection {
  anchor: Position
  head: Position
}

export interface EditorOptions {
  tabSize?: number
  insertSpaces?: boolean
  readOnly?: boolean
  lineHeight?: number
  folding?: boolean
}

export interface VisibleLine {
  line: number
  text: string
  tokens: Array<{ type: string; start: number; end: number; text: string }>
  folded: boolean
  top: number
  height: number
}

export interface FoldRange {
  startLine: number
  endLine: number
}

export interface SearchState {
  query: string
  matches: Range[]
  index: number
}

export interface CursorChangeEvent {
  position: Position
  selection: EditorSelection
  selections: EditorSelection[]
}

/**
 * Editor controller: cursor/selection, editing commands, folding, search and
 * viewport math. It never touches the DOM, so it runs in workers and on the server.
 */
export class EditorController {
  readonly model: TextModel
  private options: Required<EditorOptions>
  private primary: EditorSelection
  private extraSelections: EditorSelection[] = []
  private folded = new Set<number>()
  private foldRanges: FoldRange[] | null = null
  private search: SearchState = { query: "", matches: [], index: -1 }
  private scrollTop = 0
  private viewportHeight = 0
  private cursorListeners = new Set<(event: CursorChangeEvent) => void>()
  private contentListeners = new Set<() => void>()
  private viewListeners = new Set<() => void>()

  constructor(model: TextModel, options: EditorOptions = {}) {
    this.model = model
    this.options = {
      tabSize: options.tabSize ?? model.tabSize,
      insertSpaces: options.insertSpaces ?? model.insertSpaces,
      readOnly: options.readOnly ?? false,
      lineHeight: options.lineHeight ?? 20,
      folding: options.folding ?? true,
    }
    this.primary = { anchor: { line: 1, column: 1 }, head: { line: 1, column: 1 } }
    this.model.onDidChangeContent(() => {
      this.foldRanges = null
      for (const listener of [...this.contentListeners]) listener()
      this.emitView()
    })
  }

  get position(): Position {
    return this.primary.head
  }

  get selection(): EditorSelection {
    return this.primary
  }

  get selections(): EditorSelection[] {
    return [this.primary, ...this.extraSelections]
  }

  get readOnly(): boolean {
    return this.options.readOnly
  }

  get lineHeight(): number {
    return this.options.lineHeight
  }

  get searchState(): SearchState {
    return { ...this.search, matches: [...this.search.matches] }
  }

  setPosition(position: Position, options: { select?: boolean } = {}): void {
    const head = this.model.validatePosition(position)
    this.primary = options.select ? { anchor: this.primary.anchor, head } : { anchor: head, head }
    this.extraSelections = []
    this.emitCursor()
  }

  setSelection(range: Range, options: { add?: boolean } = {}): void {
    const selection = { anchor: this.model.validatePosition(range.start), head: this.model.validatePosition(range.end) }
    if (options.add) this.extraSelections.push(selection)
    else {
      this.primary = selection
      this.extraSelections = []
    }
    this.emitCursor()
  }

  setSelections(selections: readonly EditorSelection[]): void {
    if (selections.length === 0) return
    this.primary = selections[0]!
    this.extraSelections = selections.slice(1)
    this.emitCursor()
  }

  selectAll(): void {
    this.setSelection({
      start: { line: 1, column: 1 },
      end: { line: this.model.lineCount, column: this.model.getLineMaxColumn(this.model.lineCount) },
    })
  }

  selectLine(line = this.position.line): void {
    const target = Math.min(Math.max(1, line), this.model.lineCount)
    this.setSelection({
      start: { line: target, column: 1 },
      end: { line: target, column: this.model.getLineMaxColumn(target) },
    })
  }

  selectWord(): void {
    const before = this.model.getLineContent(this.position.line).slice(0, this.position.column - 1)
    const match = /[\w$]+$/.exec(before)
    if (!match) return
    const start = { line: this.position.line, column: this.position.column - match[0].length }
    this.setSelection({ start, end: this.position })
  }

  private selectionRange(): Range {
    const { anchor, head } = this.primary
    return comparePositions(anchor, head) <= 0 ? { start: anchor, end: head } : { start: head, end: anchor }
  }

  private hasSelection(): boolean {
    return !positionEquals(this.primary.anchor, this.primary.head)
  }

  private apply(edits: readonly EditOperation[], cursor?: Position): void {
    if (this.options.readOnly || edits.length === 0) return
    this.model.applyEdits(edits, { selectionsBefore: [this.primary.head], selectionsAfter: cursor ? [cursor] : [] })
    if (cursor) this.primary = { anchor: cursor, head: cursor }
    this.emitCursor()
  }

  type(text: string): void {
    if (this.options.readOnly) return
    const char = text.length === 1 ? text : null
    const edits: EditOperation[] = []
    for (const selection of this.selections) {
      const range =
        comparePositions(selection.anchor, selection.head) <= 0
          ? { start: selection.anchor, end: selection.head }
          : { start: selection.head, end: selection.anchor }
      let insert = text
      if (char && !this.hasSelection() && shouldAutoClose(this.model, selection.head, char))
        insert = char + AUTO_CLOSING[char]!
      edits.push({ range, text: insert })
    }
    this.apply(edits, { line: this.primary.head.line, column: this.primary.head.column + text.length })
  }

  newline(): void {
    if (this.options.readOnly) return
    const indent = computeIndentation(this.model, this.primary.head, this.options.tabSize, this.options.insertSpaces)
    this.type(`${this.model.eol}${indent}`)
  }

  backspace(): void {
    if (this.options.readOnly) return
    if (this.hasSelection()) {
      const range = this.selectionRange()
      this.apply([{ range, text: "" }], range.start)
      return
    }
    const { line, column } = this.primary.head
    if (column === 1 && line === 1) return
    const start =
      column === 1 ? { line: line - 1, column: this.model.getLineMaxColumn(line - 1) } : { line, column: column - 1 }
    this.apply([{ range: { start, end: this.primary.head }, text: "" }], start)
  }

  deleteForward(): void {
    if (this.options.readOnly) return
    if (this.hasSelection()) {
      const range = this.selectionRange()
      this.apply([{ range, text: "" }], range.start)
      return
    }
    const { line, column } = this.primary.head
    if (line === this.model.lineCount && column === this.model.getLineMaxColumn(line)) return
    const end =
      column === this.model.getLineMaxColumn(line) ? { line: line + 1, column: 1 } : { line, column: column + 1 }
    this.apply([{ range: { start: this.primary.head, end }, text: "" }], this.primary.head)
  }

  deleteWordBackward(): void {
    const word = this.wordBefore(this.primary.head)
    if (!word) return
    this.apply([{ range: { start: word, end: this.primary.head }, text: "" }], word)
  }

  private wordBefore(position: Position): Position | null {
    const line = this.model.getLineContent(position.line)
    let index = position.column - 2
    while (index >= 0 && /\s/.test(line[index]!)) index--
    while (index >= 0 && /[\w$]/.test(line[index]!)) index--
    if (index === position.column - 2) return null
    return { line: position.line, column: index + 2 }
  }

  private wordAfter(position: Position): Position | null {
    const line = this.model.getLineContent(position.line)
    let index = position.column - 1
    while (index < line.length && /\s/.test(line[index]!)) index++
    while (index < line.length && /[\w$]/.test(line[index]!)) index++
    if (index === position.column - 1) return null
    return { line: position.line, column: index + 1 }
  }

  indent(): void {
    if (this.hasSelection())
      this.apply(indentEdits(this.model, this.selectionRange(), 1, this.options.tabSize, this.options.insertSpaces))
    else this.type(this.options.insertSpaces ? " ".repeat(this.options.tabSize) : "\t")
  }

  outdent(): void {
    this.apply(indentEdits(this.model, this.selectionRange(), -1, this.options.tabSize, this.options.insertSpaces))
  }

  toggleComment(): void {
    const language = LANGUAGE_REGISTRY[this.model.language]
    this.apply(toggleCommentEdits(this.model, this.selectionRange(), language?.lineComment ?? "//"))
  }

  duplicateLine(): void {
    const line = this.primary.head.line
    const text = this.model.getLineContent(line)
    const end = { line, column: this.model.getLineMaxColumn(line) }
    this.apply([{ range: { start: end, end }, text: `${this.model.eol}${text}` }], {
      line: line + 1,
      column: this.primary.head.column,
    })
  }

  deleteLine(): void {
    const line = this.primary.head.line
    if (this.model.lineCount === 1) {
      this.apply(
        [
          {
            range: { start: { line: 1, column: 1 }, end: { line: 1, column: this.model.getLineMaxColumn(1) } },
            text: "",
          },
        ],
        { line: 1, column: 1 },
      )
      return
    }
    const end =
      line === this.model.lineCount
        ? { line: line, column: this.model.getLineMaxColumn(line) }
        : { line: line + 1, column: 1 }
    const start =
      line === this.model.lineCount
        ? { line: line - 1, column: this.model.getLineMaxColumn(line - 1) }
        : { line, column: 1 }
    this.apply([{ range: { start, end }, text: "" }], start)
  }

  moveLines(direction: -1 | 1): void {
    const line = this.primary.head.line
    const target = line + direction
    if (target < 1 || target > this.model.lineCount) return
    const current = this.model.getLineContent(line)
    const other = this.model.getLineContent(target)
    this.apply(
      [
        {
          range: { start: { line: target, column: 1 }, end: { line: target, column: other.length + 1 } },
          text: current,
        },
        { range: { start: { line, column: 1 }, end: { line, column: current.length + 1 } }, text: other },
      ],
      { line: target, column: this.primary.head.column },
    )
  }

  moveCursor(direction: CursorDirection, options: { select?: boolean } = {}): void {
    const head = this.primary.head
    let next: Position = head
    switch (direction) {
      case "left":
        if (this.hasSelection() && !options.select) next = this.selectionRange().start
        else
          next =
            head.column > 1
              ? { line: head.line, column: head.column - 1 }
              : head.line > 1
                ? { line: head.line - 1, column: this.model.getLineMaxColumn(head.line - 1) }
                : head
        break
      case "right":
        if (this.hasSelection() && !options.select) next = this.selectionRange().end
        else
          next =
            head.column < this.model.getLineMaxColumn(head.line)
              ? { line: head.line, column: head.column + 1 }
              : head.line < this.model.lineCount
                ? { line: head.line + 1, column: 1 }
                : head
        break
      case "up":
        next = { line: Math.max(1, head.line - 1), column: head.column }
        break
      case "down":
        next = { line: Math.min(this.model.lineCount, head.line + 1), column: head.column }
        break
      case "wordLeft":
        next = this.wordBefore(head) ?? { line: head.line, column: 1 }
        break
      case "wordRight":
        next = this.wordAfter(head) ?? { line: head.line, column: this.model.getLineMaxColumn(head.line) }
        break
      case "lineStart":
        next = { line: head.line, column: leadingWhitespace(this.model.getLineContent(head.line)).length + 1 }
        break
      case "lineEnd":
        next = { line: head.line, column: this.model.getLineMaxColumn(head.line) }
        break
      case "docStart":
        next = { line: 1, column: 1 }
        break
      case "docEnd":
        next = { line: this.model.lineCount, column: this.model.getLineMaxColumn(this.model.lineCount) }
        break
    }
    this.setPosition(this.model.validatePosition(next), { select: options.select })
  }

  undo(): void {
    if (this.options.readOnly) return
    this.model.undo()
    this.emitCursor()
  }

  redo(): void {
    if (this.options.readOnly) return
    this.model.redo()
    this.emitCursor()
  }

  find(query: string, options: FindOptions = {}): Range[] {
    const matches = findMatches(this.model, query, options)
    this.search = { query, matches, index: matches.length > 0 ? 0 : -1 }
    if (matches[0]) this.setSelection(matches[0])
    this.emitView()
    return matches
  }

  findNext(): Range | null {
    if (this.search.matches.length === 0) return null
    const match = nextMatch(this.search.matches, this.selectionRange().end, 1)
    if (!match) return null
    this.search.index = this.search.matches.indexOf(match)
    this.setSelection(match)
    return match
  }

  findPrevious(): Range | null {
    if (this.search.matches.length === 0) return null
    const match = nextMatch(this.search.matches, this.selectionRange().start, -1)
    if (!match) return null
    this.search.index = this.search.matches.indexOf(match)
    this.setSelection(match)
    return match
  }

  replaceCurrent(replacement: string): boolean {
    const match = this.search.matches[this.search.index]
    if (!match) return false
    this.apply([{ range: match, text: replacement }], {
      line: match.start.line,
      column: match.start.column + replacement.length,
    })
    return true
  }

  replaceAll(replacement: string, options: FindOptions = {}): number {
    const edits = replaceAllEdits(this.model, this.search.query, replacement, options)
    if (edits.length === 0) return 0
    this.apply(edits)
    return edits.length
  }

  completions(keywords: readonly string[] = []): Completion[] {
    const language = LANGUAGE_REGISTRY[this.model.language]
    return computeCompletions(this.model, this.primary.head, [...(language?.keywords ?? []), ...keywords])
  }

  bracketMatch(): Position | null {
    return findMatchingBracket(this.model, this.primary.head)
  }

  computeFoldRanges(): FoldRange[] {
    if (this.foldRanges) return this.foldRanges
    const ranges: FoldRange[] = []
    for (let line = 1; line < this.model.lineCount; line++) {
      const text = this.model.getLineContent(line)
      if (!/[([{]\s*$/.test(text.trimEnd())) continue
      const indent = leadingWhitespace(text).length
      let end = line
      for (let next = line + 1; next <= this.model.lineCount; next++) {
        const candidate = this.model.getLineContent(next)
        if (candidate.trim().length === 0) continue
        if (leadingWhitespace(candidate).length <= indent) break
        end = next
      }
      if (end > line) ranges.push({ startLine: line, endLine: end })
    }
    this.foldRanges = ranges
    return ranges
  }

  fold(line = this.primary.head.line): boolean {
    if (!this.options.folding) return false
    const range = this.computeFoldRanges().find((entry) => entry.startLine === line)
    if (!range) return false
    this.folded.add(line)
    this.emitView()
    return true
  }

  unfold(line = this.primary.head.line): boolean {
    if (!this.folded.delete(line)) return false
    this.emitView()
    return true
  }

  toggleFold(line = this.primary.head.line): boolean {
    return this.folded.has(line) ? this.unfold(line) : this.fold(line)
  }

  get foldedLines(): number[] {
    return [...this.folded].sort((a, b) => a - b)
  }

  isLineVisible(line: number): boolean {
    for (const start of this.folded) {
      const range = this.computeFoldRanges().find((entry) => entry.startLine === start)
      if (range && line > range.startLine && line <= range.endLine) return false
    }
    return true
  }

  getVisibleLines(): VisibleLine[] {
    const tokens = this.model.tokens()
    const visible: VisibleLine[] = []
    const ranges = this.computeFoldRanges()
    let top = 0
    for (let line = 1; line <= this.model.lineCount; line++) {
      if (!this.isLineVisible(line)) continue
      const foldRange = ranges.find((entry) => entry.startLine === line)
      visible.push({
        line,
        text: this.model.getLineContent(line),
        tokens: tokens[line - 1] ?? [],
        folded: foldRange ? this.folded.has(line) : false,
        top,
        height: this.options.lineHeight,
      })
      top += this.options.lineHeight
    }
    return visible
  }

  setScroll(scrollTop: number, viewportHeight: number): void {
    this.scrollTop = Math.max(0, scrollTop)
    this.viewportHeight = Math.max(0, viewportHeight)
    this.emitView()
  }

  getVisibleRange(): { firstLine: number; lastLine: number } {
    const lines = this.getVisibleLines()
    if (lines.length === 0) return { firstLine: 1, lastLine: 1 }
    const first = Math.floor(this.scrollTop / this.options.lineHeight)
    const count = Math.ceil(this.viewportHeight / this.options.lineHeight) || 1
    const firstVisible = lines[Math.min(first, lines.length - 1)]!
    const lastVisible = lines[Math.min(first + count - 1, lines.length - 1)]!
    return { firstLine: firstVisible.line, lastLine: lastVisible.line }
  }

  getContentHeight(): number {
    return this.getVisibleLines().length * this.options.lineHeight
  }

  revealLine(line: number): number {
    const lines = this.getVisibleLines()
    const index = lines.findIndex((entry) => entry.line === line)
    if (index === -1) return this.scrollTop
    const top = index * this.options.lineHeight
    if (top < this.scrollTop) this.scrollTop = top
    else if (top + this.options.lineHeight > this.scrollTop + this.viewportHeight)
      this.scrollTop = top + this.options.lineHeight - this.viewportHeight
    this.emitView()
    return this.scrollTop
  }

  handleKey(key: string, modifiers: { shift?: boolean; meta?: boolean; alt?: boolean; ctrl?: boolean } = {}): boolean {
    const select = modifiers.shift
    switch (key) {
      case "ArrowLeft":
        this.moveCursor(modifiers.ctrl || modifiers.alt ? "wordLeft" : "left", { select })
        return true
      case "ArrowRight":
        this.moveCursor(modifiers.ctrl || modifiers.alt ? "wordRight" : "right", { select })
        return true
      case "ArrowUp":
        this.moveCursor("up", { select })
        return true
      case "ArrowDown":
        this.moveCursor("down", { select })
        return true
      case "Home":
        this.moveCursor("lineStart", { select })
        return true
      case "End":
        this.moveCursor("lineEnd", { select })
        return true
      case "Backspace":
        this.backspace()
        return true
      case "Delete":
        this.deleteForward()
        return true
      case "Enter":
        this.newline()
        return true
      case "Tab":
        if (select) this.outdent()
        else this.indent()
        return true
      case "z":
        if (modifiers.meta || modifiers.ctrl) {
          if (modifiers.shift) this.redo()
          else this.undo()
          return true
        }
        return false
      case "a":
        if (modifiers.meta || modifiers.ctrl) {
          this.selectAll()
          return true
        }
        return false
      case "/":
        if (modifiers.meta || modifiers.ctrl) {
          this.toggleComment()
          return true
        }
        return false
      case "d":
        if (modifiers.meta || modifiers.ctrl) {
          this.duplicateLine()
          return true
        }
        return false
      default:
        if (key.length === 1 && !modifiers.meta && !modifiers.ctrl) {
          this.type(key)
          return true
        }
        return false
    }
  }

  onDidChangeCursor(listener: (event: CursorChangeEvent) => void): () => void {
    this.cursorListeners.add(listener)
    return () => this.cursorListeners.delete(listener)
  }

  onDidChangeContent(listener: () => void): () => void {
    this.contentListeners.add(listener)
    return () => this.contentListeners.delete(listener)
  }

  onDidChangeView(listener: () => void): () => void {
    this.viewListeners.add(listener)
    return () => this.viewListeners.delete(listener)
  }

  private emitCursor(): void {
    const event: CursorChangeEvent = {
      position: this.primary.head,
      selection: this.primary,
      selections: this.selections,
    }
    for (const listener of [...this.cursorListeners]) listener(event)
  }

  private emitView(): void {
    for (const listener of [...this.viewListeners]) listener()
  }
}

export function createEditor(model: TextModel, options?: EditorOptions): EditorController {
  return new EditorController(model, options)
}
