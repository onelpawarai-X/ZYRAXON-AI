// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Parser, type TerminalEvents } from "./parser.ts"
import { Screen, type Cell, type CellAttributes, type CursorState, type ScreenOptions } from "./screen.ts"

export interface TerminalTheme {
  defaultFg: string
  defaultBg: string
  cursor: string
  selection: string
  black: string
  red: string
  green: string
  yellow: string
  blue: string
  magenta: string
  cyan: string
  white: string
}

export const DEFAULT_THEME: TerminalTheme = {
  defaultFg: "#d6deeb",
  defaultBg: "#0b0f1a",
  cursor: "#82aaff",
  selection: "#2d3f6b",
  black: "#1b1f2b",
  red: "#ef5350",
  green: "#7ee787",
  yellow: "#e3b341",
  blue: "#79b8ff",
  magenta: "#d2a8ff",
  cyan: "#56d4dd",
  white: "#e6edf3",
}

export interface TerminalOptions {
  rows?: number
  cols?: number
  scrollback?: number
  tabWidth?: number
  theme?: Partial<TerminalTheme>
  onTitleChange?(title: string): void
  onBell?(): void
  onResponse?(data: string): void
  onScrollback?(): void
  onCursorChange?(): void
  onModeChange?(mode: number, enabled: boolean): void
}

export interface BufferLine {
  text: string
  cells: Cell[]
  wrapped: boolean
}

export interface TerminalBuffer {
  lines: BufferLine[]
  cursor: CursorState
  rows: number
  cols: number
  alternate: boolean
}

export interface TerminalLink {
  text: string
  href: string
  row: number
  col: number
  length: number
}

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/g

/**
 * Terminal emulator: screen + parser + input encoding. Rendering is left to the
 * adapter, which receives plain buffer snapshots.
 */
export class Terminal {
  readonly screen: Screen
  private readonly parser: Parser
  private options: TerminalOptions
  private theme: TerminalTheme
  private title = ""
  private modes = new Set<number>()
  private events: TerminalEvents

  constructor(options: TerminalOptions = {}) {
    this.options = { rows: 24, cols: 80, scrollback: 1000, tabWidth: 8, ...options }
    this.theme = { ...DEFAULT_THEME, ...options.theme }
    const screenOptions: ScreenOptions = {
      rows: this.options.rows!,
      cols: this.options.cols!,
      scrollback: this.options.scrollback,
      tabWidth: this.options.tabWidth,
    }
    this.screen = new Screen(screenOptions)
    this.events = {
      onTitle: (title) => {
        this.title = title
        this.options.onTitleChange?.(title)
      },
      onBell: () => this.options.onBell?.(),
      onResponse: (data) => this.options.onResponse?.(data),
      onScrollbackChange: () => this.options.onScrollback?.(),
      onCursorChange: () => this.options.onCursorChange?.(),
      onModeChange: (mode, enabled) => {
        if (enabled) this.modes.add(mode)
        else this.modes.delete(mode)
        this.options.onModeChange?.(mode, enabled)
      },
    }
    this.parser = new Parser(this.screen, this.events)
  }

  get rows(): number {
    return this.screen.rows
  }

  get cols(): number {
    return this.screen.cols
  }

  get currentTitle(): string {
    return this.title
  }

  get palette(): TerminalTheme {
    return this.theme
  }

  get attributes(): CellAttributes {
    return this.screen.attributes
  }

  isModeEnabled(mode: number): boolean {
    return this.modes.has(mode)
  }

  write(data: string): void {
    this.parser.write(data)
  }

  writeln(data = ""): void {
    this.write(`${data}\r\n`)
  }

  resize(rows: number, cols: number, options: { reflow?: boolean } = {}): void {
    if (options.reflow) this.screen.reflow(cols)
    this.screen.resize(rows, cols)
  }

  reset(): void {
    this.screen.eraseInDisplay(2)
    this.screen.eraseInDisplay(3)
    this.screen.moveTo(0, 0)
    this.screen.resetAttributes()
    this.screen.exitAlternateScreen()
    this.modes.clear()
  }

  buffer(): TerminalBuffer {
    const lines = this.screen.allLines().map((cells, index) => {
      const text = cells
        .map((cell) => (cell.width === 0 ? "" : cell.char))
        .join("")
        .replace(/\s+$/, "")
      const next = this.screen.allLines()[index + 1]
      const wrapped = cells.length === this.screen.cols && cells[this.screen.cols - 1]?.char !== " " && Boolean(next)
      return { text, cells, wrapped }
    })
    return {
      lines,
      cursor: { ...this.screen.cursor },
      rows: this.screen.rows,
      cols: this.screen.cols,
      alternate: this.screen.alternateActive,
    }
  }

  line(row: number): string {
    return this.screen.text(row)
  }

  text(): string[] {
    return this.screen.allText()
  }

  getSelection(start: { row: number; col: number }, end: { row: number; col: number }): string {
    return this.screen.selectionText(start, end)
  }

  findLinks(row: number): TerminalLink[] {
    const text = this.screen.text(row, false)
    const links: TerminalLink[] = []
    let match: RegExpExecArray | null
    URL_PATTERN.lastIndex = 0
    while ((match = URL_PATTERN.exec(text))) {
      const raw = match[0].replace(/[),.;:!?]+$/, "")
      links.push({
        text: raw,
        href: raw.startsWith("www.") ? `https://${raw}` : raw,
        row,
        col: match.index,
        length: raw.length,
      })
    }
    return links
  }

  /** Serialises the buffer for reconnecting clients. */
  serialize(): string {
    return JSON.stringify({
      rows: this.rows,
      cols: this.cols,
      lines: this.buffer().lines.map((line) => line.text),
      title: this.title,
    })
  }

  static deserialize(payload: string): Terminal {
    const parsed = JSON.parse(payload) as { rows: number; cols: number; lines: string[]; title: string }
    const terminal = new Terminal({ rows: parsed.rows, cols: parsed.cols })
    terminal.write(parsed.lines.join("\r\n"))
    return terminal
  }
}

export interface KeyModifiers {
  ctrl?: boolean
  alt?: boolean
  shift?: boolean
  meta?: boolean
}

const ARROWS: Record<string, { normal: string; application: string }> = {
  ArrowUp: { normal: "\x1b[A", application: "\x1bOA" },
  ArrowDown: { normal: "\x1b[B", application: "\x1bOB" },
  ArrowRight: { normal: "\x1b[C", application: "\x1bOC" },
  ArrowLeft: { normal: "\x1b[D", application: "\x1bOD" },
  Home: { normal: "\x1b[H", application: "\x1bOH" },
  End: { normal: "\x1b[F", application: "\x1bOF" },
}

const FUNCTION_KEYS: Record<string, string> = {
  F1: "\x1bOP",
  F2: "\x1bOQ",
  F3: "\x1bOR",
  F4: "\x1bOS",
  F5: "\x1b[15~",
  F6: "\x1b[17~",
  F7: "\x1b[18~",
  F8: "\x1b[19~",
  F9: "\x1b[20~",
  F10: "\x1b[21~",
  F11: "\x1b[23~",
  F12: "\x1b[24~",
}

/** Encodes a key event into the byte sequence a PTY expects. */
export function encodeKey(key: string, modifiers: KeyModifiers = {}, applicationCursor = false): string {
  const modifierCode =
    1 + (modifiers.shift ? 1 : 0) + (modifiers.alt ? 2 : 0) + (modifiers.ctrl ? 4 : 0) + (modifiers.meta ? 8 : 0)
  const arrow = ARROWS[key]
  if (arrow) {
    const base = applicationCursor ? arrow.application : arrow.normal
    if (modifierCode === 1) return base
    const final = base[base.length - 1]!
    return `${base.slice(0, -1)}1;${modifierCode}${final}`
  }
  if (FUNCTION_KEYS[key]) return FUNCTION_KEYS[key]!
  switch (key) {
    case "Enter":
      return modifiers.alt ? "\x1b\r" : "\r"
    case "Tab":
      return modifiers.shift ? "\x1b[Z" : "\t"
    case "Backspace":
      return modifiers.ctrl ? "\x08" : "\x7f"
    case "Escape":
      return "\x1b"
    case "Delete":
      return modifierCode === 1 ? "\x1b[3~" : `\x1b[3;${modifierCode}~`
    case "Insert":
      return "\x1b[2~"
    case "PageUp":
      return "\x1b[5~"
    case "PageDown":
      return "\x1b[6~"
    case " ":
      return modifiers.ctrl ? "\x00" : " "
    case "ArrowUp":
      return "\x1b[A"
  }
  if (key.length === 1) {
    if (modifiers.ctrl) {
      const code = key.toUpperCase().charCodeAt(0)
      if (code >= 64 && code <= 95) return String.fromCharCode(code - 64)
    }
    return modifiers.alt ? `\x1b${key}` : key
  }
  return ""
}

export type MouseEventType = "press" | "release" | "move" | "wheelUp" | "wheelDown"

export interface MouseEventInput {
  type: MouseEventType
  x: number
  y: number
  button?: number
  modifiers?: KeyModifiers
}

/** Encodes mouse input using SGR (1006) or legacy X10 reporting. */
export function encodeMouse(event: MouseEventInput, protocol: "sgr" | "x10" = "sgr"): string {
  const modifierBits =
    (event.modifiers?.shift ? 4 : 0) | (event.modifiers?.alt ? 8 : 0) | (event.modifiers?.ctrl ? 16 : 0)
  const wheel = event.type === "wheelUp" ? 64 : event.type === "wheelDown" ? 65 : 0
  const motion = event.type === "move" ? 32 : 0
  const button = wheel || motion || (event.button ?? 0)
  const column = Math.max(1, event.x + 1)
  const row = Math.max(1, event.y + 1)
  if (protocol === "sgr") {
    const final = event.type === "release" ? "m" : "M"
    const pressed = event.type === "release" ? 3 : button
    return `\x1b[<${pressed + modifierBits};${column};${row}${final}`
  }
  const code = 32 + (event.type === "release" ? 3 : button) + modifierBits
  return `\x1b[M${String.fromCharCode(code)}${String.fromCharCode(32 + column)}${String.fromCharCode(32 + row)}`
}

export function encodePaste(text: string, bracketed = false): string {
  return bracketed ? `\x1b[200~${text}\x1b[201~` : text
}

export function encodeFocus(focused: boolean): string {
  return focused ? "\x1b[I" : "\x1b[O"
}

/** Converts a buffer row into styled spans for rendering. */
export function rowToSpans(
  cells: readonly Cell[],
  theme: TerminalTheme,
): Array<{ text: string; fg: string; bg: string; attrs: CellAttributes }> {
  const spans: Array<{ text: string; fg: string; bg: string; attrs: CellAttributes }> = []
  for (const cell of cells) {
    if (cell.width === 0) continue
    const attrs = cell.attrs
    const fgIndex = attrs.fg.mode === "indexed" ? attrs.fg.value : -1
    const bgIndex = attrs.bg.mode === "indexed" ? attrs.bg.value : -1
    const palette: string[] = [
      theme.black,
      theme.red,
      theme.green,
      theme.yellow,
      theme.blue,
      theme.magenta,
      theme.cyan,
      theme.white,
    ]
    const fg =
      attrs.fg.mode === "default"
        ? theme.defaultFg
        : attrs.fg.mode === "rgb"
          ? `#${attrs.fg.value.toString(16).padStart(6, "0")}`
          : (palette[fgIndex % 8] ?? theme.defaultFg)
    const bg =
      attrs.bg.mode === "default"
        ? theme.defaultBg
        : attrs.bg.mode === "rgb"
          ? `#${attrs.bg.value.toString(16).padStart(6, "0")}`
          : (palette[bgIndex % 8] ?? theme.defaultBg)
    spans.push({ text: cell.char, fg: attrs.inverse ? bg : fg, bg: attrs.inverse ? fg : bg, attrs })
  }
  return spans
}

export { Parser, Screen }
