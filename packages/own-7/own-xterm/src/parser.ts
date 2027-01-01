// Copyright (c) 2027 onelpawarai. All rights reserved.

import { charWidth, defaultAttributes, isCombining, type CellColor, type Screen } from "./screen.ts"

export type ParserState = "ground" | "escape" | "csi" | "osc" | "dcs" | "charset"

export interface TerminalEvents {
  onTitle?(title: string): void
  onBell?(): void
  onResponse?(response: string): void
  onCursorChange?(): void
  onScrollbackChange?(): void
  onModeChange?(mode: number, enabled: boolean): void
}

const CSI_FINAL = /[@-~]/

/** Incremental VT100/xterm control sequence parser driving a Screen. */
export class Parser {
  state: ParserState = "ground"
  private params = ""
  private privateMarker = ""
  private intermediate = ""
  private oscBuffer = ""
  private utf8Buffer: number[] = []
  private lastPrinted = ""
  events: TerminalEvents

  constructor(
    private screen: Screen,
    events: TerminalEvents = {},
  ) {
    this.events = events
  }

  write(data: string): void {
    for (const char of data) this.feed(char)
  }

  private feed(char: string): void {
    if (this.state === "osc") {
      if (char === "\x07" || char === "\x1b") {
        this.handleOsc(this.oscBuffer)
        this.oscBuffer = ""
        this.state = char === "\x1b" ? "escape" : "ground"
      } else this.oscBuffer += char
      return
    }
    if (this.state === "csi") {
      if (char === "\x1b") {
        this.state = "escape"
        this.params = ""
        this.intermediate = ""
        this.privateMarker = ""
        return
      }
      if (CSI_FINAL.test(char)) {
        this.handleCsi(char)
        this.state = "ground"
        this.params = ""
        this.intermediate = ""
        this.privateMarker = ""
        return
      }
      if (char >= "0" && char <= "9") this.params += char
      else if (char === ";") this.params += ";"
      else if (char === "?") this.privateMarker = "?"
      else if (char === ">" || char === "=" || char === "!") this.privateMarker = char
      else if (char === " " || char === "$" || char === "'") this.intermediate += char
      return
    }
    if (this.state === "escape") {
      this.handleEscape(char)
      return
    }
    this.handleControl(char)
  }

  private handleControl(char: string): void {
    switch (char) {
      case "\x1b":
        this.state = "escape"
        return
      case "\r":
        this.screen.carriageReturn()
        return
      case "\n":
      case "\v":
      case "\f":
        this.screen.lineFeed()
        this.events.onScrollbackChange?.()
        return
      case "\b":
        this.screen.backspace()
        return
      case "\t":
        this.screen.tab()
        return
      case "\x07":
        this.events.onBell?.()
        return
      case "\x00":
        return
      case "\x0e":
      case "\x0f":
        return
      case "\x7f":
        return
    }
    const codePoint = char.codePointAt(0) ?? 0
    if (isCombining(codePoint)) {
      this.screen.replaceLastChar((this.lastPrinted || "") + char)
      return
    }
    if (codePoint < 32) return
    this.lastPrinted = char
    this.screen.writeChar(char, charWidth(codePoint))
  }

  private handleEscape(char: string): void {
    this.state = "ground"
    switch (char) {
      case "[":
        this.state = "csi"
        return
      case "]":
        this.state = "osc"
        this.oscBuffer = ""
        return
      case "P":
        this.state = "dcs"
        return
      case "7":
        this.screen.saveCursor()
        return
      case "8":
        this.screen.restoreCursor()
        return
      case "D":
        this.screen.lineFeed()
        this.events.onScrollbackChange?.()
        return
      case "E":
        this.screen.lineFeed()
        this.screen.carriageReturn()
        return
      case "M":
        this.screen.reverseIndex()
        return
      case "H":
        return
      case "c":
        this.screen.eraseInDisplay(2)
        this.screen.moveTo(0, 0)
        this.screen.resetAttributes()
        return
      case "(":
      case ")":
      case "*":
      case "+":
        this.state = "charset"
        return
      case "=":
      case ">":
        return
      default:
        return
    }
  }

  private numbers(): number[] {
    if (this.params === "") return []
    return this.params.split(";").map((value) => (value === "" ? 0 : Number.parseInt(value, 10)))
  }

  private handleCsi(final: string): void {
    const values = this.numbers()
    const first = values[0] ?? 0
    const arg = (index: number, fallback = 1): number => {
      const value = values[index]
      return value === undefined || value === 0 ? fallback : value
    }
    switch (final) {
      case "A":
        this.screen.moveRelative(-arg(0), 0)
        break
      case "B":
        this.screen.moveRelative(arg(0), 0)
        break
      case "C":
        this.screen.moveRelative(0, arg(0))
        break
      case "D":
        this.screen.moveRelative(0, -arg(0))
        break
      case "E":
        this.screen.moveRelative(arg(0), 0)
        this.screen.carriageReturn()
        break
      case "F":
        this.screen.moveRelative(-arg(0), 0)
        this.screen.carriageReturn()
        break
      case "G":
        this.screen.moveTo(this.screen.cursor.row, arg(0) - 1)
        break
      case "H":
      case "f":
        this.screen.moveTo(arg(0) - 1, arg(1) - 1)
        break
      case "d":
        this.screen.moveTo(arg(0) - 1, this.screen.cursor.col)
        break
      case "J":
        this.screen.eraseInDisplay((first as 0 | 1 | 2 | 3) ?? 0)
        break
      case "K":
        this.screen.eraseInLine((first as 0 | 1 | 2) ?? 0)
        break
      case "L":
        this.screen.insertLines(arg(0))
        break
      case "M":
        this.screen.deleteLines(arg(0))
        break
      case "P":
        this.screen.deleteChars(arg(0))
        break
      case "@":
        this.screen.insertChars(arg(0))
        break
      case "S":
        this.screen.scrollUp(arg(0))
        this.events.onScrollbackChange?.()
        break
      case "T":
        this.screen.scrollDown(arg(0))
        break
      case "X":
        this.eraseChars(arg(0))
        break
      case "r":
        this.screen.setScrollRegion((values[0] ?? 1) - 1, (values[1] ?? this.screen.rows) - 1)
        break
      case "s":
        this.screen.saveCursor()
        break
      case "u":
        this.screen.restoreCursor()
        break
      case "m":
        this.handleSgr(values.length === 0 ? [0] : values)
        break
      case "h":
      case "l":
        this.handleMode(values, final === "h")
        break
      case "n":
        if (first === 5) this.events.onResponse?.("\x1b[0n")
        else if (first === 6)
          this.events.onResponse?.(`\x1b[${this.screen.cursor.row + 1};${this.screen.cursor.col + 1}R`)
        break
      case "c":
        this.events.onResponse?.("\x1b[?62;c")
        break
      case "t":
        break
      case "q":
        break
      case "p":
      case "g":
        break
      default:
        break
    }
    this.events.onCursorChange?.()
  }

  private eraseChars(count: number): void {
    const row = this.screen.lineAt(this.screen.cursor.row)
    const attrs = this.screen.attributes
    for (let index = 0; index < count && this.screen.cursor.col + index < row.length; index++) {
      row[this.screen.cursor.col + index] = { char: " ", width: 1, attrs: { ...attrs } }
    }
  }

  private handleSgr(values: number[]): void {
    const attrs = { ...this.screen.attributes }
    for (let index = 0; index < values.length; index++) {
      const code = values[index]!
      if (code === 0) Object.assign(attrs, defaultAttributes())
      else if (code === 1) attrs.bold = true
      else if (code === 2) attrs.dim = true
      else if (code === 3) attrs.italic = true
      else if (code === 4) attrs.underline = true
      else if (code === 5) attrs.blink = true
      else if (code === 7) attrs.inverse = true
      else if (code === 9) attrs.strikethrough = true
      else if (code === 22) ((attrs.bold = false), (attrs.dim = false))
      else if (code === 23) attrs.italic = false
      else if (code === 24) attrs.underline = false
      else if (code === 25) attrs.blink = false
      else if (code === 27) attrs.inverse = false
      else if (code === 29) attrs.strikethrough = false
      else if (code >= 30 && code <= 37) attrs.fg = { mode: "indexed", value: code - 30 }
      else if (code === 38 || code === 48) {
        const target = code === 38 ? "fg" : "bg"
        const mode = values[index + 1]
        if (mode === 5) {
          attrs[target] = { mode: "indexed", value: values[index + 2] ?? 0 }
          index += 2
        } else if (mode === 2) {
          const r = values[index + 2] ?? 0
          const g = values[index + 3] ?? 0
          const b = values[index + 4] ?? 0
          attrs[target] = { mode: "rgb", value: (r << 16) | (g << 8) | b }
          index += 4
        }
      } else if (code === 39) attrs.fg = { mode: "default", value: 0 }
      else if (code >= 40 && code <= 47) attrs.bg = { mode: "indexed", value: code - 40 }
      else if (code === 49) attrs.bg = { mode: "default", value: 0 }
      else if (code >= 90 && code <= 97) attrs.fg = { mode: "indexed", value: code - 90 + 8 }
      else if (code >= 100 && code <= 107) attrs.bg = { mode: "indexed", value: code - 100 + 8 }
    }
    this.screen.setAttributes(attrs)
  }

  private handleMode(values: number[], enabled: boolean): void {
    for (const value of values) {
      if (this.privateMarker === "?") {
        if (value === 25) this.screen.cursor.visible = enabled
        else if (value === 7) this.screen.setAutoWrap(enabled)
        else if (value === 6) this.screen.setOriginMode(enabled)
        else if (value === 47 || value === 1047 || value === 1049) {
          if (enabled) this.screen.enterAlternateScreen()
          else this.screen.exitAlternateScreen()
        } else if (value === 12) this.screen.cursor.blinking = enabled
        else if (value === 2004) this.events.onModeChange?.(2004, enabled)
      } else if (value === 4) this.screen.setInsertMode(enabled)
      else if (value === 20) this.events.onModeChange?.(20, enabled)
    }
  }

  private handleOsc(payload: string): void {
    const separator = payload.indexOf(";")
    if (separator === -1) return
    const command = payload.slice(0, separator)
    const value = payload.slice(separator + 1)
    if (command === "0" || command === "1" || command === "2") this.events.onTitle?.(value)
    else if (command === "52") {
      const [kind, data] = value.split(";")
      if (kind && data && kind !== "?") {
        try {
          this.events.onResponse?.(`\x1b]52;${kind};${data}\x07`)
        } catch {
          // ignore malformed clipboard payloads
        }
      }
    }
  }
}

/** Encodes a 256-colour index as RGB using the xterm palette. */
export function indexedColor(index: number): number {
  if (index < 16) {
    const base = [
      0x000000, 0xcd0000, 0x00cd00, 0xcdcd00, 0x0000ee, 0xcd00cd, 0x00cdcd, 0xe5e5e5, 0x7f7f7f, 0xff0000, 0x00ff00,
      0xffff00, 0x5c5cff, 0xff00ff, 0x00ffff, 0xffffff,
    ]
    return base[index] ?? 0
  }
  if (index < 232) {
    const offset = index - 16
    const r = Math.floor(offset / 36)
    const g = Math.floor((offset % 36) / 6)
    const b = offset % 6
    const level = (value: number): number => (value === 0 ? 0 : value * 40 + 55)
    return (level(r) << 16) | (level(g) << 8) | level(b)
  }
  const gray = (index - 232) * 10 + 8
  return (gray << 16) | (gray << 8) | gray
}

export function colorToCss(color: CellColor, theme: { defaultFg: string; defaultBg: string }): string {
  if (color.mode === "default") return color.value === 0 ? theme.defaultFg : theme.defaultBg
  const rgb = color.mode === "rgb" ? color.value : indexedColor(color.value)
  return `#${rgb.toString(16).padStart(6, "0")}`
}
