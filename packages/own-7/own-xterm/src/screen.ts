// Copyright (c) 2027 onelpawarai. All rights reserved.

export type ColorMode = "default" | "indexed" | "rgb"

export interface CellColor {
  mode: ColorMode
  value: number
}

export const DEFAULT_FG: CellColor = { mode: "default", value: 0 }
export const DEFAULT_BG: CellColor = { mode: "default", value: 0 }

export interface CellAttributes {
  bold: boolean
  dim: boolean
  italic: boolean
  underline: boolean
  blink: boolean
  inverse: boolean
  strikethrough: boolean
  fg: CellColor
  bg: CellColor
}

export interface Cell {
  char: string
  width: number
  attrs: CellAttributes
}

export function defaultAttributes(): CellAttributes {
  return {
    bold: false,
    dim: false,
    italic: false,
    underline: false,
    blink: false,
    inverse: false,
    strikethrough: false,
    fg: DEFAULT_FG,
    bg: DEFAULT_BG,
  }
}

export function blankCell(attrs: CellAttributes = defaultAttributes()): Cell {
  return {
    char: " ",
    width: 1,
    attrs: { ...attrs, inverse: false, underline: false, strikethrough: false, blink: false },
  }
}

export interface CursorState {
  row: number
  col: number
  visible: boolean
  blinking: boolean
  style: "block" | "underline" | "bar"
}

export interface ScrollRegion {
  top: number
  bottom: number
}

export interface ScreenOptions {
  rows: number
  cols: number
  scrollback?: number
  tabWidth?: number
}

/** Grid of cells with scrollback, scroll regions and an alternate screen. */
export class Screen {
  rows: number
  cols: number
  cursor: CursorState = { row: 0, col: 0, visible: true, blinking: true, style: "block" }
  savedCursor: { row: number; col: number; attrs: CellAttributes } | null = null
  scrollRegion: ScrollRegion | null = null
  tabWidth: number
  private grid: Cell[][]
  private alternateGrid: Cell[][] | null = null
  private scrollback: Cell[][]
  private scrollbackLimit: number
  private currentAttrs: CellAttributes = defaultAttributes()
  private wrapPending = false
  private autoWrap = true
  private originMode = false
  private insertMode = false
  private lastChar: { char: string; row: number; col: number } | null = null

  constructor(options: ScreenOptions) {
    this.rows = Math.max(1, options.rows)
    this.cols = Math.max(1, options.cols)
    this.tabWidth = options.tabWidth ?? 8
    this.scrollbackLimit = options.scrollback ?? 1000
    this.scrollback = []
    this.grid = this.createGrid()
  }

  private createGrid(): Cell[][] {
    return Array.from({ length: this.rows }, () => Array.from({ length: this.cols }, () => blankCell()))
  }

  get attributes(): CellAttributes {
    return this.currentAttrs
  }

  setAttributes(attrs: CellAttributes): void {
    this.currentAttrs = attrs
  }

  resetAttributes(): void {
    this.currentAttrs = defaultAttributes()
  }

  get alternateActive(): boolean {
    return this.alternateGrid !== null
  }

  get isWrapping(): boolean {
    return this.autoWrap
  }

  setAutoWrap(enabled: boolean): void {
    this.autoWrap = enabled
  }

  setOriginMode(enabled: boolean): void {
    this.originMode = enabled
  }

  setInsertMode(enabled: boolean): void {
    this.insertMode = enabled
  }

  getInsertMode(): boolean {
    return this.insertMode
  }

  cellAt(row: number, col: number): Cell | undefined {
    return this.grid[row]?.[col]
  }

  lineAt(row: number): Cell[] {
    return this.grid[row] ?? []
  }

  get history(): Cell[][] {
    return this.scrollback
  }

  get lineCount(): number {
    return this.scrollback.length + this.rows
  }

  allLines(): Cell[][] {
    return [...this.scrollback, ...this.grid]
  }

  writeChar(char: string, width = 1): void {
    if (this.wrapPending) {
      this.cursor.col = 0
      this.lineFeed()
      this.wrapPending = false
    }
    if (this.insertMode) this.insertChars(width)
    const row = this.grid[this.cursor.row]
    if (!row) return
    row[this.cursor.col] = { char, width, attrs: { ...this.currentAttrs } }
    if (width === 2 && this.cursor.col + 1 < this.cols)
      row[this.cursor.col + 1] = { char: "", width: 0, attrs: { ...this.currentAttrs } }
    this.lastChar = { char, row: this.cursor.row, col: this.cursor.col }
    const next = this.cursor.col + width
    if (next >= this.cols) {
      if (this.autoWrap) {
        this.cursor.col = this.cols - 1
        this.wrapPending = true
      } else this.cursor.col = this.cols - 1
    } else this.cursor.col = next
  }

  /** Repaints the last written character (used for wide chars and combining marks). */
  replaceLastChar(char: string): void {
    if (!this.lastChar) return
    const row = this.grid[this.lastChar.row]
    const cell = row?.[this.lastChar.col]
    if (cell) cell.char = char
  }

  lineFeed(): void {
    const bottom = this.scrollRegion ? this.scrollRegion.bottom : this.rows - 1
    const top = this.scrollRegion ? this.scrollRegion.top : 0
    if (this.cursor.row === bottom) this.scrollUp(1, top, bottom)
    else this.cursor.row = Math.min(this.rows - 1, this.cursor.row + 1)
  }

  reverseIndex(): void {
    const top = this.scrollRegion ? this.scrollRegion.top : 0
    const bottom = this.scrollRegion ? this.scrollRegion.bottom : this.rows - 1
    if (this.cursor.row === top) this.scrollDown(1, top, bottom)
    else this.cursor.row = Math.max(0, this.cursor.row - 1)
  }

  scrollUp(count: number, top = 0, bottom = this.rows - 1): void {
    for (let index = 0; index < count; index++) {
      const removed = this.grid.splice(top, 1)[0] ?? []
      if (!this.alternateGrid && top === 0) {
        this.scrollback.push(removed)
        if (this.scrollback.length > this.scrollbackLimit) this.scrollback.shift()
      }
      this.grid.splice(
        bottom,
        0,
        Array.from({ length: this.cols }, () => blankCell()),
      )
    }
  }

  scrollDown(count: number, top = 0, bottom = this.rows - 1): void {
    for (let index = 0; index < count; index++) {
      this.grid.splice(bottom, 1)
      this.grid.splice(
        top,
        0,
        Array.from({ length: this.cols }, () => blankCell()),
      )
    }
  }

  setScrollRegion(top: number, bottom: number): void {
    if (top < 0 || bottom >= this.rows || top >= bottom) {
      this.scrollRegion = null
      return
    }
    this.scrollRegion = { top, bottom }
    this.cursor.row = this.originMode ? top : 0
    this.cursor.col = 0
  }

  moveTo(row: number, col: number): void {
    const base = this.originMode && this.scrollRegion ? this.scrollRegion.top : 0
    const maxRow = this.originMode && this.scrollRegion ? this.scrollRegion.bottom : this.rows - 1
    this.cursor.row = Math.min(maxRow, Math.max(base, row))
    this.cursor.col = Math.min(this.cols - 1, Math.max(0, col))
    this.wrapPending = false
  }

  moveRelative(rows: number, cols: number): void {
    this.moveTo(this.cursor.row + rows, this.cursor.col + cols)
  }

  carriageReturn(): void {
    this.cursor.col = 0
    this.wrapPending = false
  }

  backspace(): void {
    this.cursor.col = Math.max(0, this.cursor.col - 1)
    this.wrapPending = false
  }

  tab(forward = true): void {
    if (forward) {
      const next = Math.min(this.cols - 1, (Math.floor(this.cursor.col / this.tabWidth) + 1) * this.tabWidth)
      this.cursor.col = next
    } else {
      const previous = Math.max(0, (Math.ceil(this.cursor.col / this.tabWidth) - 1) * this.tabWidth)
      this.cursor.col = previous
    }
  }

  insertChars(count: number): void {
    const row = this.grid[this.cursor.row]
    if (!row) return
    for (let index = 0; index < count; index++) row.splice(this.cursor.col, 0, blankCell())
    row.length = this.cols
  }

  deleteChars(count: number): void {
    const row = this.grid[this.cursor.row]
    if (!row) return
    row.splice(this.cursor.col, count)
    while (row.length < this.cols) row.push(blankCell())
  }

  insertLines(count: number): void {
    const bottom = this.scrollRegion ? this.scrollRegion.bottom : this.rows - 1
    for (let index = 0; index < count; index++) {
      this.grid.splice(bottom, 1)
      this.grid.splice(
        this.cursor.row,
        0,
        Array.from({ length: this.cols }, () => blankCell()),
      )
    }
  }

  deleteLines(count: number): void {
    const bottom = this.scrollRegion ? this.scrollRegion.bottom : this.rows - 1
    for (let index = 0; index < count; index++) {
      this.grid.splice(this.cursor.row, 1)
      this.grid.splice(
        bottom,
        0,
        Array.from({ length: this.cols }, () => blankCell()),
      )
    }
  }

  eraseInLine(mode: 0 | 1 | 2): void {
    const row = this.grid[this.cursor.row]
    if (!row) return
    const start = mode === 0 ? this.cursor.col : 0
    const end = mode === 1 ? this.cursor.col + 1 : this.cols
    for (let col = start; col < end; col++) row[col] = blankCell(this.currentAttrs)
  }

  eraseInDisplay(mode: 0 | 1 | 2 | 3): void {
    if (mode === 3) {
      this.scrollback = []
      return
    }
    if (mode === 2) {
      this.grid = this.createGrid()
      return
    }
    if (mode === 0) {
      this.eraseInLine(0)
      for (let row = this.cursor.row + 1; row < this.rows; row++)
        this.grid[row] = Array.from({ length: this.cols }, () => blankCell(this.currentAttrs))
      return
    }
    this.eraseInLine(1)
    for (let row = 0; row < this.cursor.row; row++)
      this.grid[row] = Array.from({ length: this.cols }, () => blankCell(this.currentAttrs))
  }

  saveCursor(): void {
    this.savedCursor = { row: this.cursor.row, col: this.cursor.col, attrs: { ...this.currentAttrs } }
  }

  restoreCursor(): void {
    if (!this.savedCursor) return
    this.cursor.row = this.savedCursor.row
    this.cursor.col = this.savedCursor.col
    this.currentAttrs = { ...this.savedCursor.attrs }
  }

  enterAlternateScreen(): void {
    if (this.alternateGrid) return
    this.alternateGrid = this.grid
    this.grid = this.createGrid()
    this.cursor.row = 0
    this.cursor.col = 0
  }

  exitAlternateScreen(): void {
    if (!this.alternateGrid) return
    this.grid = this.alternateGrid
    this.alternateGrid = null
    this.cursor.row = 0
    this.cursor.col = 0
  }

  resize(rows: number, cols: number): void {
    const nextRows = Math.max(1, rows)
    const nextCols = Math.max(1, cols)
    const grid: Cell[][] = []
    for (let row = 0; row < nextRows; row++) {
      const existing = this.grid[row] ?? []
      const line = existing.slice(0, nextCols)
      while (line.length < nextCols) line.push(blankCell())
      grid.push(line)
    }
    if (nextRows < this.rows) {
      const removed = this.grid.slice(nextRows)
      this.scrollback.push(...removed.filter((line) => line.some((cell) => cell.char.trim().length > 0)))
      while (this.scrollback.length > this.scrollbackLimit) this.scrollback.shift()
    }
    this.rows = nextRows
    this.cols = nextCols
    this.grid = grid
    this.cursor.row = Math.min(this.cursor.row, this.rows - 1)
    this.cursor.col = Math.min(this.cursor.col, this.cols - 1)
    this.scrollRegion = null
    this.wrapPending = false
  }

  /** Reflows wrapped lines after a column change (soft-wrap aware). */
  reflow(nextCols: number): void {
    if (nextCols === this.cols) return
    const logicalLines: Cell[][] = []
    let current: Cell[] = []
    for (const line of [...this.scrollback, ...this.grid]) {
      const text = line
        .map((cell) => cell.char)
        .join("")
        .replace(/\s+$/, "")
      current.push(...line)
      if (text.length >= this.cols && line.length === this.cols && line[this.cols - 1]?.char !== " ") continue
      logicalLines.push(current)
      current = []
    }
    if (current.length > 0) logicalLines.push(current)
    const wrapped: Cell[][] = []
    for (const line of logicalLines) {
      for (let offset = 0; offset < line.length; offset += nextCols) {
        const slice = line.slice(offset, offset + nextCols)
        while (slice.length < nextCols) slice.push(blankCell())
        wrapped.push(slice)
      }
      if (line.length === 0) wrapped.push(Array.from({ length: nextCols }, () => blankCell()))
    }
    const rows = Math.max(this.rows, wrapped.length)
    this.cols = nextCols
    this.rows = rows
    this.grid = wrapped.slice(-this.rows)
    while (this.grid.length < this.rows) this.grid.unshift(Array.from({ length: nextCols }, () => blankCell()))
    this.cursor.row = Math.min(this.cursor.row, this.rows - 1)
    this.cursor.col = Math.min(this.cursor.col, this.cols - 1)
  }

  text(row: number, trimRight = true): string {
    const line = this.grid[row]
    if (!line) return ""
    const text = line.map((cell) => (cell.width === 0 ? "" : cell.char)).join("")
    return trimRight ? text.replace(/\s+$/, "") : text
  }

  allText(trimRight = true): string[] {
    return this.allLines().map((line) => {
      const text = line.map((cell) => (cell.width === 0 ? "" : cell.char)).join("")
      return trimRight ? text.replace(/\s+$/, "") : text
    })
  }

  /** Selects text in a rectangular or linear range of cells. */
  selectionText(start: { row: number; col: number }, end: { row: number; col: number }): string {
    const lines = this.allLines()
    const firstRow = Math.min(start.row, end.row)
    const lastRow = Math.max(start.row, end.row)
    const output: string[] = []
    for (let row = firstRow; row <= lastRow; row++) {
      const line = lines[row]
      if (!line) continue
      const from = row === Math.min(start.row, end.row) ? (start.row <= end.row ? start.col : end.col) : 0
      const to = row === lastRow ? (start.row <= end.row ? end.col : start.col) : line.length
      output.push(
        line
          .slice(from, to)
          .map((cell) => (cell.width === 0 ? "" : cell.char))
          .join(""),
      )
    }
    return output.join("\n")
  }
}

export function charWidth(codePoint: number): 1 | 2 {
  if (codePoint === 0) return 1
  if (codePoint < 32 || (codePoint >= 0x7f && codePoint < 0xa0)) return 1
  const wide = [
    [0x1100, 0x115f],
    [0x2e80, 0xa4cf],
    [0xac00, 0xd7a3],
    [0xf900, 0xfaff],
    [0xfe30, 0xfe6f],
    [0xff00, 0xff60],
    [0xffe0, 0xffe6],
    [0x1f300, 0x1f64f],
    [0x1f900, 0x1f9ff],
    [0x20000, 0x3fffd],
  ]
  for (const [from, to] of wide) if (codePoint >= from! && codePoint <= to!) return 2
  return 1
}

export function isCombining(codePoint: number): boolean {
  return (
    (codePoint >= 0x0300 && codePoint <= 0x036f) ||
    (codePoint >= 0x1ab0 && codePoint <= 0x1aff) ||
    (codePoint >= 0x20d0 && codePoint <= 0x20ff)
  )
}
