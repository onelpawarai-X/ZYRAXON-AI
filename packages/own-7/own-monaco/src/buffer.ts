// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface Position {
  line: number
  column: number
}

export interface Range {
  start: Position
  end: Position
}

export interface EditOperation {
  range: Range
  text: string
}

export const EOL_LF = "\n"
export const EOL_CRLF = "\r\n"

/**
 * Line-array text buffer with O(lines) splices and O(1) line access.
 * Columns are 1-based to match editor conventions; offsets are 0-based.
 */
export class TextBuffer {
  private lines: string[]
  private eol: string
  private cachedLength = -1

  constructor(text = "", eol = EOL_LF) {
    this.eol = eol
    this.lines = splitLines(text, eol)
  }

  get lineCount(): number {
    return this.lines.length
  }

  get eolSequence(): string {
    return this.eol
  }

  setEol(eol: string): void {
    this.eol = eol
  }

  getLine(line: number): string {
    return this.lines[line - 1] ?? ""
  }

  getLines(first = 1, last = this.lines.length): string[] {
    return this.lines.slice(Math.max(0, first - 1), Math.max(0, last))
  }

  get lineMaxColumn(): number {
    return (this.lines[this.lines.length - 1]?.length ?? 0) + 1
  }

  get length(): number {
    if (this.cachedLength === -1) this.cachedLength = this.computeLength()
    return this.cachedLength
  }

  private computeLength(): number {
    let total = 0
    for (let i = 0; i < this.lines.length; i++)
      total += this.lines[i]!.length + (i < this.lines.length - 1 ? this.eol.length : 0)
    return total
  }

  getText(range?: Range): string {
    if (!range) return this.lines.join(this.eol)
    const start = clampPosition(range.start, this.lineCount, (line) => this.getLine(line).length + 1)
    const end = clampPosition(range.end, this.lineCount, (line) => this.getLine(line).length + 1)
    if (start.line === end.line) return this.getLine(start.line).slice(start.column - 1, end.column - 1)
    const parts = [this.getLine(start.line).slice(start.column - 1)]
    for (let line = start.line + 1; line < end.line; line++) parts.push(this.getLine(line))
    parts.push(this.getLine(end.line).slice(0, end.column - 1))
    return parts.join(this.eol)
  }

  offsetAt(position: Position): number {
    const line = Math.min(Math.max(1, position.line), this.lineCount)
    let offset = 0
    for (let i = 1; i < line; i++) offset += this.getLine(i).length + this.eol.length
    return offset + Math.min(Math.max(0, position.column - 1), this.getLine(line).length)
  }

  positionAt(offset: number): Position {
    let remaining = Math.max(0, Math.min(offset, this.length))
    for (let line = 1; line <= this.lineCount; line++) {
      const length = this.getLine(line).length
      if (remaining <= length) return { line, column: remaining + 1 }
      remaining -= length + this.eol.length
    }
    return { line: this.lineCount, column: this.lineMaxColumn }
  }

  validatePosition(position: Position): Position {
    const line = Math.min(Math.max(1, position.line), this.lineCount)
    const column = Math.min(Math.max(1, position.column), this.getLine(line).length + 1)
    return { line, column }
  }

  insert(offset: number, text: string): void {
    const position = this.positionAt(offset)
    this.insertAt(position, text)
  }

  insertAt(position: Position, text: string): void {
    const { line, column } = this.validatePosition(position)
    const current = this.getLine(line)
    const inserted = splitLines(text, this.eol)
    if (inserted.length === 1) {
      this.lines[line - 1] = current.slice(0, column - 1) + inserted[0]! + current.slice(column - 1)
    } else {
      const before = current.slice(0, column - 1)
      const after = current.slice(column - 1)
      const middle = inserted.slice(0, -1)
      this.lines.splice(line - 1, 1, before + middle[0]!, ...middle.slice(1), inserted[inserted.length - 1]! + after)
    }
    this.cachedLength = -1
  }

  delete(range: Range): string {
    const start = this.validatePosition(range.start)
    const end = this.validatePosition(range.end)
    const removed = this.getText({ start, end })
    if (start.line === end.line) {
      const current = this.getLine(start.line)
      this.lines[start.line - 1] = current.slice(0, start.column - 1) + current.slice(end.column - 1)
    } else {
      const first = this.getLine(start.line).slice(0, start.column - 1)
      const last = this.getLine(end.line).slice(end.column - 1)
      this.lines.splice(start.line - 1, end.line - start.line + 1, first + last)
    }
    this.cachedLength = -1
    return removed
  }

  replace(range: Range, text: string): { removed: string; insertedAt: Position; end: Position } {
    const start = this.validatePosition(range.start)
    const removed = this.delete({ start, end: this.validatePosition(range.end) })
    this.insertAt(start, text)
    const insertedLines = splitLines(text, this.eol)
    const end =
      insertedLines.length === 1
        ? { line: start.line, column: start.column + text.length }
        : { line: start.line + insertedLines.length - 1, column: insertedLines[insertedLines.length - 1]!.length + 1 }
    return { removed, insertedAt: start, end }
  }

  applyEdits(edits: readonly EditOperation[]): void {
    const sorted = [...edits].sort((a, b) => this.offsetAt(b.range.start) - this.offsetAt(a.range.start))
    for (const edit of sorted) this.replace(edit.range, edit.text)
  }

  getFullRange(): Range {
    return { start: { line: 1, column: 1 }, end: { line: this.lineCount, column: this.lineMaxColumn } }
  }

  getWordAt(position: Position): { word: string; start: Position; end: Position } | null {
    const line = this.getLine(position.line)
    let start = position.column - 1
    let end = start
    const isWordChar = (char: string | undefined): boolean => Boolean(char && /[\w$]/.test(char))
    while (start > 0 && isWordChar(line[start - 1])) start--
    while (end < line.length && isWordChar(line[end])) end++
    if (start === end) return null
    return {
      word: line.slice(start, end),
      start: { line: position.line, column: start + 1 },
      end: { line: position.line, column: end + 1 },
    }
  }

  clone(): TextBuffer {
    return new TextBuffer(this.getText(), this.eol)
  }
}

export function splitLines(text: string, eol = EOL_LF): string[] {
  if (text.length === 0) return [""]
  return text.split(/\r\n|\r|\n/)
}

export function clampPosition(position: Position, lineCount: number, maxColumn: (line: number) => number): Position {
  const line = Math.min(Math.max(1, position.line), Math.max(1, lineCount))
  return { line, column: Math.min(Math.max(1, position.column), maxColumn(line)) }
}

export function positionEquals(a: Position, b: Position): boolean {
  return a.line === b.line && a.column === b.column
}

export function comparePositions(a: Position, b: Position): number {
  if (a.line !== b.line) return a.line - b.line
  return a.column - b.column
}

export function rangeContainsPosition(range: Range, position: Position): boolean {
  return comparePositions(range.start, position) <= 0 && comparePositions(range.end, position) >= 0
}

export function rangeIsEmpty(range: Range): boolean {
  return positionEquals(range.start, range.end)
}

/** Detects the dominant line ending so round-trips preserve the file's style. */
export function detectEol(text: string): string {
  const crlf = (text.match(/\r\n/g) ?? []).length
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length
  return crlf > lf ? EOL_CRLF : EOL_LF
}
