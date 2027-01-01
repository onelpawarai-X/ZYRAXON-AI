// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Cell grid buffer with wide-character support, damage tracking and ANSI frame
 * encoding.
 */
import { stringWidth } from '@zyraxon-ai/own-string-width'
import { DEFAULT_STYLE, styleToSgr, stylesEqual, type Style, type SgrOptions } from './style.ts'

export interface Cell {
  char: string
  style: Style
  /** 1 for a normal cell, 2 for the leading cell of a wide character, 0 for its continuation. */
  width: 0 | 1 | 2
}

export interface DiffOptions {
  /** Redraw the whole frame even when nothing changed. */
  force?: boolean
}

export interface FrameStats {
  changedCells: number
  changedRows: number
  bytes: number
}

export class CellBuffer {
  readonly width: number
  readonly height: number
  private readonly cells: Cell[]
  /** Monotonic counter bumped on every mutation. */
  version = 0

  constructor(width: number, height: number, fill?: Partial<Style>) {
    if (width < 0 || height < 0) throw new RangeError('CellBuffer: width and height must be >= 0')
    this.width = width
    this.height = height
    const style: Style = fill ? { ...DEFAULT_STYLE, ...fill } : DEFAULT_STYLE
    this.cells = Array.from({ length: width * height }, () => ({ char: ' ', style, width: 1 as const }))
  }

  clone(): CellBuffer {
    const copy = new CellBuffer(this.width, this.height)
    for (let index = 0; index < this.cells.length; index++) copy.cells[index] = { ...this.cells[index]! }
    copy.version = this.version
    return copy
  }

  index(x: number, y: number): number {
    return y * this.width + x
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
  }

  getCell(x: number, y: number): Cell | undefined {
    if (!this.inBounds(x, y)) return undefined
    return this.cells[this.index(x, y)]
  }

  clear(style: Partial<Style> = {}): void {
    const resolved: Style = { ...DEFAULT_STYLE, ...style }
    for (const cell of this.cells) {
      cell.char = ' '
      cell.style = resolved
      cell.width = 1
    }
    this.version++
  }

  setCell(x: number, y: number, char: string, style: Style): void {
    if (!this.inBounds(x, y)) return
    const width = stringWidth(char) as number
    if (width === 0) return
    const cell = this.cells[this.index(x, y)]!
    const previousWidth = cell.width
    cell.char = char
    cell.style = style
    cell.width = width > 1 ? 2 : 1
    if (width > 1) {
      if (this.inBounds(x + 1, y)) {
        const next = this.cells[this.index(x + 1, y)]!
        next.char = ''
        next.style = style
        next.width = 0
      }
    } else if (previousWidth === 0 && this.inBounds(x - 1, y)) {
      const previous = this.cells[this.index(x - 1, y)]!
      if (previous.width === 2) {
        previous.char = ' '
        previous.width = 1
      }
    }
    this.version++
  }

  /**
   * Draw text at `x`,`y`. Returns the number of cells consumed. Wide characters
   * that would straddle `maxWidth` are replaced by spaces so the grid stays
   * rectangular.
   */
  drawText(x: number, y: number, text: string, style: Style, maxWidth?: number): number {
    const limit = maxWidth ?? this.width - x
    let column = 0
    for (const char of Array.from(text)) {
      const width = stringWidth(char)
      if (width === 0) continue
      if (column + width > limit) break
      if (char === '\n') break
      this.setCell(x + column, y, char, style)
      column += width
    }
    return column
  }

  fillRect(x: number, y: number, width: number, height: number, char: string, style: Style): void {
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) this.setCell(x + column, y + row, char, style)
    }
  }

  /** Plain text rows with trailing whitespace removed. */
  toLines(): string[] {
    const lines: string[] = []
    for (let y = 0; y < this.height; y++) {
      let line = ''
      for (let x = 0; x < this.width; x++) {
        const cell = this.cells[this.index(x, y)]!
        if (cell.width === 0) continue
        line += cell.char
      }
      lines.push(line.replace(/\s+$/, ''))
    }
    return lines
  }

  /** Serialise one row to an ANSI string without cursor positioning. */
  rowToAnsi(y: number, options: SgrOptions = {}): string {
    if (y < 0 || y >= this.height) throw new RangeError(`rowToAnsi: row ${y} out of range`)
    let output = ''
    let current: Style | undefined
    for (let x = 0; x < this.width; x++) {
      const cell = this.cells[this.index(x, y)]!
      if (cell.width === 0) continue
      if (!current || !stylesEqual(current, cell.style)) {
        const sgr = styleToSgr(cell.style, options)
        output += sgr === '' ? '\u001b[0m' : `\u001b[0m${sgr}`
        current = cell.style
      }
      output += cell.char
    }
    if (current) output += '\u001b[0m'
    return output
  }

  /** Cells that differ from `previous`, as `[x, y]` pairs. */
  diffCells(previous: CellBuffer): Array<[number, number]> {
    if (previous.width !== this.width || previous.height !== this.height) {
      const all: Array<[number, number]> = []
      for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) all.push([x, y])
      return all
    }
    const changed: Array<[number, number]> = []
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const next = this.cells[this.index(x, y)]!
        const prev = previous.cells[this.index(x, y)]!
        if (next.char !== prev.char || next.width !== prev.width || !stylesEqual(next.style, prev.style)) {
          changed.push([x, y])
        }
      }
    }
    return changed
  }

  /** Rows that contain at least one changed cell. */
  diffRows(previous: CellBuffer): number[] {
    const rows = new Set<number>()
    for (const [, y] of this.diffCells(previous)) rows.add(y)
    return [...rows].sort((a, b) => a - b)
  }

  /**
   * Encode this buffer as a terminal frame. Only changed rows are emitted, each
   * prefixed with an absolute cursor move. Cursor ends up on the last row.
   */
  encodeFrame(previous: CellBuffer | undefined, options: SgrOptions & DiffOptions = {}): { output: string; stats: FrameStats } {
    const rows = previous && !options.force ? this.diffRows(previous) : Array.from({ length: this.height }, (_, index) => index)
    let output = ''
    for (const row of rows) output += `\u001b[${row + 1};1H${this.rowToAnsi(row, options)}`
    const changedCells = previous ? this.diffCells(previous).length : this.width * this.height
    return {
      output,
      stats: { changedCells, changedRows: rows.length, bytes: Buffer.byteLength(output) },
    }
  }
}

/** Convenience: build a buffer from plain lines (for tests and fixtures). */
export function bufferFromLines(lines: string[], style?: Style): CellBuffer {
  const width = Math.max(0, ...lines.map((line) => stringWidth(line)))
  const buffer = new CellBuffer(width, lines.length)
  lines.forEach((line, y) => buffer.drawText(0, y, line, style ?? DEFAULT_STYLE))
  return buffer
}
