// Copyright (c) 2027 onelpawarai. All rights reserved.

import { TextBuffer, detectEol, type EditOperation, type Position, type Range } from "./buffer.ts"
import { LANGUAGE_REGISTRY, tokenizeDocument, type LanguageDefinition, type Token } from "./tokenizer.ts"

export interface TextModelOptions {
  language?: string
  eol?: string
  tabSize?: number
  insertSpaces?: boolean
}

export interface ModelChangeEvent {
  versionId: number
  changes: EditOperation[]
  isUndoing: boolean
  isRedoing: boolean
}

export interface DecorationOptions {
  className?: string
  inlineClassName?: string
  stickiness?: "never" | "always"
  hoverMessage?: string
}

export interface Decoration {
  id: string
  ownerId: number
  range: Range
  options: DecorationOptions
}

export interface Marker {
  severity: "error" | "warning" | "info" | "hint"
  message: string
  range: Range
}

interface UndoEntry {
  forward: EditOperation[]
  inverse: EditOperation[]
  selectionsBefore: Position[]
  selectionsAfter: Position[]
  timestamp: number
}

function endOfEdit(edit: EditOperation): Position {
  const lines = edit.text.split(/\r\n|\r|\n/)
  return lines.length === 1
    ? { line: edit.range.start.line, column: edit.range.start.column + edit.text.length }
    : { line: edit.range.start.line + lines.length - 1, column: lines[lines.length - 1]!.length + 1 }
}

class UndoStack {
  private undoEntries: UndoEntry[] = []
  private redoEntries: UndoEntry[] = []
  private mergeUntil = 0

  push(entry: UndoEntry): void {
    const last = this.undoEntries[this.undoEntries.length - 1]
    const canMerge =
      last &&
      entry.timestamp < this.mergeUntil &&
      last.forward.length === 1 &&
      entry.forward.length === 1 &&
      last.inverse.length === 1
    if (canMerge) {
      const previous = last.forward[0]!
      const next = entry.forward[0]!
      const merged: EditOperation = { range: previous.range, text: previous.text + next.text }
      last.forward = [merged]
      last.inverse = [{ range: { start: merged.range.start, end: endOfEdit(merged) }, text: last.inverse[0]!.text }]
      last.selectionsAfter = entry.selectionsAfter
    } else {
      this.undoEntries.push(entry)
    }
    this.redoEntries = []
  }

  breakGrouping(): void {
    this.mergeUntil = 0
  }

  enableGrouping(durationMs = 400): void {
    this.mergeUntil = Date.now() + durationMs
  }

  undo(): UndoEntry | null {
    const entry = this.undoEntries.pop()
    if (!entry) return null
    this.redoEntries.push(entry)
    this.breakGrouping()
    return entry
  }

  redo(): UndoEntry | null {
    const entry = this.redoEntries.pop()
    if (!entry) return null
    this.undoEntries.push(entry)
    this.breakGrouping()
    return entry
  }

  get canUndo(): boolean {
    return this.undoEntries.length > 0
  }

  get canRedo(): boolean {
    return this.redoEntries.length > 0
  }

  clear(): void {
    this.undoEntries = []
    this.redoEntries = []
  }
}

/** Editor document model: text, language, decorations, markers and undo history. */
export class TextModel {
  private buffer: TextBuffer
  private options: TextModelOptions
  private versionId = 1
  private undoStack = new UndoStack()
  private decorations = new Map<string, Decoration>()
  private markers = new Map<number, Marker[]>()
  private changeListeners = new Set<(event: ModelChangeEvent) => void>()
  private contentListeners = new Set<() => void>()
  private tokenCache: { version: number; tokens: Token[][] } | null = null
  private nextDecorationId = 1

  constructor(text = "", options: TextModelOptions = {}) {
    this.options = { tabSize: 2, insertSpaces: true, language: "plaintext", ...options }
    this.buffer = new TextBuffer(text, options.eol ?? detectEol(text))
  }

  get value(): string {
    return this.buffer.getText()
  }

  get version(): number {
    return this.versionId
  }

  get lineCount(): number {
    return this.buffer.lineCount
  }

  get eol(): string {
    return this.buffer.eolSequence
  }

  get language(): string {
    return this.options.language ?? "plaintext"
  }

  get tabSize(): number {
    return this.options.tabSize ?? 2
  }

  get insertSpaces(): boolean {
    return this.options.insertSpaces ?? true
  }

  get canUndo(): boolean {
    return this.undoStack.canUndo
  }

  get canRedo(): boolean {
    return this.undoStack.canRedo
  }

  getLineContent(line: number): string {
    return this.buffer.getLine(line)
  }

  getLineMaxColumn(line: number): number {
    return this.buffer.getLine(line).length + 1
  }

  getLinesContent(): string[] {
    return this.buffer.getLines()
  }

  getValueInRange(range: Range): string {
    return this.buffer.getText(range)
  }

  offsetAt(position: Position): number {
    return this.buffer.offsetAt(position)
  }

  positionAt(offset: number): Position {
    return this.buffer.positionAt(offset)
  }

  validatePosition(position: Position): Position {
    return this.buffer.validatePosition(position)
  }

  setLanguage(language: string): void {
    this.options = { ...this.options, language }
    this.tokenCache = null
  }

  setValue(text: string): void {
    const fullRange = this.buffer.getFullRange()
    this.applyEdits([{ range: fullRange, text }], { pushUndo: false })
    this.undoStack.clear()
  }

  setEol(eol: string): void {
    this.buffer.setEol(eol)
  }

  applyEdits(
    edits: readonly EditOperation[],
    options: { pushUndo?: boolean; selectionsBefore?: Position[]; selectionsAfter?: Position[] } = {},
  ): ModelChangeEvent | null {
    if (edits.length === 0) return null
    const normalized = edits.map((edit) => ({
      range: {
        start: this.buffer.validatePosition(edit.range.start),
        end: this.buffer.validatePosition(edit.range.end),
      },
      text: edit.text,
    }))
    const inverse: EditOperation[] = normalized.map((edit) => {
      const removed = this.buffer.getText(edit.range)
      const lines = edit.text.split(/\r\n|\r|\n/)
      const end =
        lines.length === 1
          ? { line: edit.range.start.line, column: edit.range.start.column + edit.text.length }
          : { line: edit.range.start.line + lines.length - 1, column: lines[lines.length - 1]!.length + 1 }
      return { range: { start: edit.range.start, end }, text: removed }
    })
    for (const edit of [...normalized].sort(
      (a, b) => this.buffer.offsetAt(b.range.start) - this.buffer.offsetAt(a.range.start),
    )) {
      this.buffer.replace(edit.range, edit.text)
    }
    this.versionId++
    this.tokenCache = null
    if (options.pushUndo !== false) {
      this.undoStack.push({
        forward: normalized,
        inverse,
        selectionsBefore: options.selectionsBefore ?? [],
        selectionsAfter: options.selectionsAfter ?? [],
        timestamp: Date.now(),
      })
    }
    const event: ModelChangeEvent = {
      versionId: this.versionId,
      changes: normalized,
      isUndoing: false,
      isRedoing: false,
    }
    this.emit(event)
    return event
  }

  /** Groups subsequent edits into the current undo entry. */
  startUndoGrouping(): void {
    this.undoStack.enableGrouping()
  }

  pushStackElement(): void {
    this.undoStack.breakGrouping()
  }

  undo(): ModelChangeEvent | null {
    const entry = this.undoStack.undo()
    if (!entry) return null
    for (const edit of entry.inverse) this.buffer.replace(edit.range, edit.text)
    this.versionId++
    this.tokenCache = null
    const event: ModelChangeEvent = {
      versionId: this.versionId,
      changes: entry.inverse,
      isUndoing: true,
      isRedoing: false,
    }
    this.emit(event)
    return event
  }

  redo(): ModelChangeEvent | null {
    const entry = this.undoStack.redo()
    if (!entry) return null
    const redoEdits = entry.forward
    for (const edit of redoEdits) this.buffer.replace(edit.range, edit.text)
    this.versionId++
    this.tokenCache = null
    const event: ModelChangeEvent = { versionId: this.versionId, changes: redoEdits, isUndoing: false, isRedoing: true }
    this.emit(event)
    return event
  }

  addDecoration(ownerId: number, range: Range, options: DecorationOptions = {}): string {
    const id = `decoration-${this.nextDecorationId++}`
    this.decorations.set(id, { id, ownerId, range: this.normalizeRange(range), options })
    return id
  }

  removeDecorations(ownerId?: number): void {
    for (const [id, decoration] of this.decorations)
      if (ownerId === undefined || decoration.ownerId === ownerId) this.decorations.delete(id)
  }

  getDecorations(): Decoration[] {
    return [...this.decorations.values()]
  }

  setMarkers(ownerId: number, markers: readonly Marker[]): void {
    this.markers.set(
      ownerId,
      markers.map((marker) => ({ ...marker, range: this.normalizeRange(marker.range) })),
    )
  }

  getMarkers(): Marker[] {
    return [...this.markers.values()].flat()
  }

  normalizeRange(range: Range): Range {
    const start = this.buffer.validatePosition(range.start)
    const end = this.buffer.validatePosition(range.end)
    if (start.line > end.line || (start.line === end.line && start.column > end.column))
      return { start: end, end: start }
    return { start, end }
  }

  tokens(): Token[][] {
    if (this.tokenCache && this.tokenCache.version === this.versionId) return this.tokenCache.tokens
    const language: LanguageDefinition = LANGUAGE_REGISTRY[this.language] ?? { id: this.language, keywords: [] }
    const result = tokenizeDocument(this.value, language)
    this.tokenCache = { version: this.versionId, tokens: result.lines }
    return result.lines
  }

  onDidChange(listener: (event: ModelChangeEvent) => void): () => void {
    this.changeListeners.add(listener)
    return () => this.changeListeners.delete(listener)
  }

  onDidChangeContent(listener: () => void): () => void {
    this.contentListeners.add(listener)
    return () => this.contentListeners.delete(listener)
  }

  private emit(event: ModelChangeEvent): void {
    for (const listener of [...this.changeListeners]) listener(event)
    for (const listener of [...this.contentListeners]) listener()
  }
}

export function createTextModel(text: string, options?: TextModelOptions): TextModel {
  return new TextModel(text, options)
}
