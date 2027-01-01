// Copyright (c) 2027 onelpawarai. All rights reserved.

import { EditorState, type Extension } from "./state.ts"
import { bracketField, highlightField, lineNumbersFacet, type Token } from "./extensions.ts"

export interface ViewportConfig {
  lineHeight?: number
  viewportHeight?: number
  scrollTop?: number
  charWidth?: number
}

export interface ViewRow {
  line: number
  from: number
  to: number
  text: string
  top: number
  gutter: string | null
  tokens: Token[]
  selection: Array<{ from: number; to: number }>
  bracket: boolean
}

/** Headless viewport: computes visible rows, selections and decorations from state. */
export class EditorViewport {
  private state: EditorState
  private config: Required<ViewportConfig>

  constructor(state: EditorState, config: ViewportConfig = {}) {
    this.state = state
    this.config = {
      lineHeight: config.lineHeight ?? 20,
      viewportHeight: config.viewportHeight ?? 600,
      scrollTop: config.scrollTop ?? 0,
      charWidth: config.charWidth ?? 8,
    }
  }

  get currentState(): EditorState {
    return this.state
  }

  setState(state: EditorState): void {
    this.state = state
  }

  setScroll(scrollTop: number, viewportHeight = this.config.viewportHeight): void {
    this.config = { ...this.config, scrollTop: Math.max(0, scrollTop), viewportHeight: Math.max(0, viewportHeight) }
  }

  get contentHeight(): number {
    return this.state.doc.lines * this.config.lineHeight
  }

  get visibleRange(): { firstLine: number; lastLine: number } {
    const first = Math.floor(this.config.scrollTop / this.config.lineHeight) + 1
    const count = Math.max(1, Math.ceil(this.config.viewportHeight / this.config.lineHeight))
    const last = Math.min(this.state.doc.lines, first + count - 1)
    return { firstLine: Math.min(first, this.state.doc.lines), lastLine: last }
  }

  getVisibleRows(): ViewRow[] {
    const rows: ViewRow[] = []
    const tokens = this.state.field(highlightField, false)
    const showGutter = this.state.facet(lineNumbersFacet)
    const brackets = this.state.field(bracketField, false)
    const { firstLine, lastLine } = this.visibleRange
    for (let number = firstLine; number <= lastLine; number++) {
      const line = this.state.doc.line(number)
      const selection: Array<{ from: number; to: number }> = []
      for (const range of this.state.selection.ranges) {
        if (range.empty) continue
        const from = Math.max(range.from, line.from)
        const to = Math.min(range.to, line.to)
        if (from <= to && (from < to || range.from === range.to)) {
          if (range.to > line.from && range.from <= line.to)
            selection.push({ from: from - line.from, to: to - line.from })
        }
      }
      rows.push({
        line: number,
        from: line.from,
        to: line.to,
        text: line.text,
        top: (number - 1) * this.config.lineHeight,
        gutter: showGutter ? String(number) : null,
        tokens: tokens?.get(number) ?? [],
        selection,
        bracket: brackets ? brackets.open === line.from || brackets.close === line.from : false,
      })
    }
    return rows
  }

  coordsAt(position: number): { top: number; left: number; line: number; column: number } {
    const line = this.state.doc.lineAt(position)
    const column = position - line.from
    return {
      top: (line.number - 1) * this.config.lineHeight,
      left: column * this.config.charWidth,
      line: line.number,
      column,
    }
  }

  posAtCoords(coords: { top: number; left: number }): number {
    const lineNumber = Math.min(this.state.doc.lines, Math.max(1, Math.floor(coords.top / this.config.lineHeight) + 1))
    const line = this.state.doc.line(lineNumber)
    const column = Math.min(line.text.length, Math.max(0, Math.round(coords.left / this.config.charWidth)))
    return line.from + column
  }

  /** Scrolls just enough to make `position` visible. */
  reveal(position: number): number {
    const { top } = this.coordsAt(position)
    if (top < this.config.scrollTop) this.config = { ...this.config, scrollTop: top }
    else if (top + this.config.lineHeight > this.config.scrollTop + this.config.viewportHeight) {
      this.config = { ...this.config, scrollTop: top + this.config.lineHeight - this.config.viewportHeight }
    }
    return this.config.scrollTop
  }

  get scrollTop(): number {
    return this.config.scrollTop
  }

  get viewportHeight(): number {
    return this.config.viewportHeight
  }
}

export function createViewport(state: EditorState, config?: ViewportConfig): EditorViewport {
  return new EditorViewport(state, config)
}

export interface EditorViewConfig extends ViewportConfig {
  extensions?: readonly Extension[]
}
