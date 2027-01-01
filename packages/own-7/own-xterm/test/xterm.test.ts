// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  DEFAULT_THEME,
  Parser,
  Screen,
  Terminal,
  charWidth,
  colorToCss,
  encodeFocus,
  encodeKey,
  encodeMouse,
  encodePaste,
  indexedColor,
  isCombining,
  rowToSpans,
} from "../src/index.ts"

describe("Screen", () => {
  test("writes characters and wraps", () => {
    const screen = new Screen({ rows: 3, cols: 5 })
    screen.writeChar("h")
    screen.writeChar("i")
    expect(screen.text(0)).toBe("hi")
    expect(screen.cursor.col).toBe(2)
    for (const char of "abc") screen.writeChar(char)
    expect(screen.cursor.col).toBe(4)
    screen.writeChar("d")
    screen.lineFeed()
    expect(screen.text(0)).toBe("hiabc")
    expect(screen.text(1)).toBe("d")
  })

  test("scrolls into scrollback", () => {
    const screen = new Screen({ rows: 2, cols: 4, scrollback: 5 })
    screen.writeChar("a")
    screen.lineFeed()
    screen.carriageReturn()
    screen.writeChar("b")
    screen.lineFeed()
    screen.carriageReturn()
    screen.writeChar("c")
    expect(screen.text(0)).toBe("b")
    expect(screen.text(1)).toBe("c")
    expect(screen.history.length).toBe(1)
    expect(screen.allText()).toEqual(["a", "b", "c"])
  })

  test("erase, insert and delete operations", () => {
    const screen = new Screen({ rows: 2, cols: 6 })
    screen.writeChar("a")
    screen.writeChar("b")
    screen.writeChar("c")
    screen.moveTo(0, 1)
    screen.deleteChars(1)
    expect(screen.text(0)).toBe("ac")
    screen.moveTo(0, 1)
    screen.insertChars(2)
    expect(screen.text(0)).toBe("a  c")
    screen.eraseInLine(0)
    expect(screen.text(0)).toBe("a")
    screen.eraseInDisplay(2)
    expect(screen.text(0)).toBe("")
  })

  test("scroll regions constrain scrolling", () => {
    const screen = new Screen({ rows: 4, cols: 3 })
    for (let row = 0; row < 4; row++) {
      screen.moveTo(row, 0)
      screen.writeChar(String(row))
    }
    screen.setScrollRegion(1, 2)
    screen.moveTo(2, 0)
    screen.lineFeed()
    expect(screen.text(0)).toBe("0")
    expect(screen.text(1)).toBe("2")
    expect(screen.text(2)).toBe("")
  })

  test("alternate screen preserves primary buffer", () => {
    const screen = new Screen({ rows: 2, cols: 4 })
    screen.writeChar("a")
    screen.enterAlternateScreen()
    expect(screen.text(0)).toBe("")
    screen.writeChar("b")
    expect(screen.text(0)).toBe("b")
    screen.exitAlternateScreen()
    expect(screen.text(0)).toBe("a")
    expect(screen.alternateActive).toBe(false)
  })

  test("resize keeps content and trims", () => {
    const screen = new Screen({ rows: 3, cols: 5 })
    for (const char of "hello") screen.writeChar(char)
    screen.resize(2, 3)
    expect(screen.text(0)).toBe("hel")
    expect(screen.rows).toBe(2)
    expect(screen.cols).toBe(3)
    screen.resize(4, 6)
    expect(screen.text(3)).toBe("")
  })

  test("selection and wide characters", () => {
    const screen = new Screen({ rows: 2, cols: 6 })
    screen.writeChar("a")
    screen.writeChar("b")
    screen.writeChar("c")
    expect(screen.selectionText({ row: 0, col: 0 }, { row: 0, col: 3 })).toBe("abc")
    expect(charWidth("世".codePointAt(0)!)).toBe(2)
    expect(charWidth("a".codePointAt(0)!)).toBe(1)
    expect(isCombining(0x0301)).toBe(true)
    screen.writeChar("世", 2)
    expect(screen.text(0)).toContain("世")
  })

  test("saved cursor restores position and attributes", () => {
    const screen = new Screen({ rows: 3, cols: 5 })
    screen.moveTo(1, 2)
    screen.saveCursor()
    screen.moveTo(0, 0)
    screen.restoreCursor()
    expect(screen.cursor).toMatchObject({ row: 1, col: 2 })
  })
})

describe("Parser", () => {
  const create = () => {
    const screen = new Screen({ rows: 4, cols: 10 })
    const responses: string[] = []
    const titles: string[] = []
    let bells = 0
    const parser = new Parser(screen, {
      onResponse: (data) => responses.push(data),
      onTitle: (title) => titles.push(title),
      onBell: () => bells++,
    })
    return { screen, parser, responses, titles, bells: () => bells }
  }

  test("handles text and control characters", () => {
    const { screen, parser } = create()
    parser.write("hello\r\nworld\t!")
    expect(screen.text(0)).toBe("hello")
    expect(screen.text(1)).toBe("world   !")
  })

  test("cursor movement sequences", () => {
    const { screen, parser } = create()
    parser.write("abc\x1b[2D")
    expect(screen.cursor.col).toBe(1)
    parser.write("\x1b[3;4H")
    expect(screen.cursor).toMatchObject({ row: 2, col: 3 })
    parser.write("\x1b[A")
    expect(screen.cursor.row).toBe(1)
    parser.write("\x1b[2C")
    expect(screen.cursor.col).toBe(5)
  })

  test("erase and insert sequences", () => {
    const { screen, parser } = create()
    parser.write("abcdef\x1b[3G\x1b[K")
    expect(screen.text(0)).toBe("ab")
    parser.write("\x1b[2J")
    expect(screen.text(0)).toBe("")
    parser.write("\x1b[Hline1\r\nline2\x1b[1;1H\x1b[L")
    expect(screen.text(1)).toBe("line1")
  })

  test("SGR colours and attributes", () => {
    const { screen, parser } = create()
    parser.write("\x1b[1;31;44mX")
    const cell = screen.cellAt(0, 0)!
    expect(cell.attrs.bold).toBe(true)
    expect(cell.attrs.fg).toEqual({ mode: "indexed", value: 1 })
    expect(cell.attrs.bg).toEqual({ mode: "indexed", value: 4 })
    parser.write("\x1b[0m\x1b[38;2;10;20;30mY")
    expect(screen.cellAt(0, 1)!.attrs.fg).toEqual({ mode: "rgb", value: (10 << 16) | (20 << 8) | 30 })
    parser.write("\x1b[38;5;200mZ")
    expect(screen.cellAt(0, 2)!.attrs.fg).toEqual({ mode: "indexed", value: 200 })
    parser.write("\x1b[7;4;3mI")
    expect(screen.cellAt(0, 3)!.attrs).toMatchObject({ inverse: true, underline: true, italic: true })
  })

  test("private modes toggle cursor and alternate screen", () => {
    const { screen, parser } = create()
    parser.write("\x1b[?25l")
    expect(screen.cursor.visible).toBe(false)
    parser.write("\x1b[?25h")
    expect(screen.cursor.visible).toBe(true)
    parser.write("\x1b[?1049h")
    expect(screen.alternateActive).toBe(true)
    parser.write("\x1b[?1049l")
    expect(screen.alternateActive).toBe(false)
  })

  test("OSC titles, bell and device responses", () => {
    const { parser, titles, responses, bells } = create()
    parser.write("\x1b]0;My Terminal\x07")
    expect(titles).toEqual(["My Terminal"])
    parser.write("\x07")
    expect(bells()).toBe(1)
    parser.write("\x1b[6n")
    expect(responses[0]).toMatch(/^\x1b\[\d+;\d+R$/)
    parser.write("\x1b[c")
    expect(responses[1]).toContain("?62")
  })

  test("scroll region and scroll sequences", () => {
    const { screen, parser } = create()
    parser.write("1\r\n2\r\n3\r\n4")
    parser.write("\x1b[2;3r\x1b[3;1H\n")
    expect(screen.text(0)).toBe("1")
    expect(screen.text(1)).toBe("3")
  })
})

describe("Terminal", () => {
  test("writes output and exposes buffer", () => {
    const terminal = new Terminal({ rows: 3, cols: 20 })
    terminal.write("hello\r\n\x1b[32mgreen\x1b[0m")
    const buffer = terminal.buffer()
    expect(buffer.lines[0]!.text).toBe("hello")
    expect(buffer.lines[1]!.text).toBe("green")
    expect(buffer.cursor.row).toBe(1)
    expect(terminal.line(0)).toBe("hello")
  })

  test("resize with reflow", () => {
    const terminal = new Terminal({ rows: 4, cols: 10 })
    terminal.write("0123456789abcde")
    terminal.resize(4, 5, { reflow: true })
    expect(terminal.cols).toBe(5)
    expect(terminal.text().join("").replace(/\s/g, "")).toContain("0123456789")
  })

  test("serialisation round trip", () => {
    const terminal = new Terminal({ rows: 2, cols: 10 })
    terminal.write("hello\r\nworld")
    const payload = terminal.serialize()
    const restored = Terminal.deserialize(payload)
    expect(restored.text()[0]).toBe("hello")
    expect(restored.text()[1]).toBe("world")
  })

  test("link detection", () => {
    const terminal = new Terminal({ rows: 2, cols: 40 })
    terminal.write("see https://example.com/docs, ok")
    const links = terminal.findLinks(0)
    expect(links[0]).toMatchObject({ href: "https://example.com/docs", col: 4 })
    terminal.write("\r\nwww.example.org")
    expect(terminal.findLinks(1)[0]!.href).toBe("https://www.example.org")
  })

  test("selection and reset", () => {
    const terminal = new Terminal({ rows: 3, cols: 10 })
    terminal.write("abc\r\ndef")
    expect(terminal.getSelection({ row: 0, col: 0 }, { row: 0, col: 3 })).toBe("abc")
    terminal.reset()
    expect(terminal.text()[0]).toBe("")
  })

  test("modes are tracked", () => {
    const modes: Array<[number, boolean]> = []
    const terminal = new Terminal({ rows: 2, cols: 10, onModeChange: (mode, enabled) => modes.push([mode, enabled]) })
    terminal.write("\x1b[?2004h")
    expect(terminal.isModeEnabled(2004)).toBe(true)
    expect(modes).toEqual([[2004, true]])
  })
})

describe("input encoding", () => {
  test("keys", () => {
    expect(encodeKey("ArrowUp")).toBe("\x1b[A")
    expect(encodeKey("ArrowUp", {}, true)).toBe("\x1bOA")
    expect(encodeKey("ArrowUp", { ctrl: true })).toBe("\x1b[1;5A")
    expect(encodeKey("Enter")).toBe("\r")
    expect(encodeKey("Tab", { shift: true })).toBe("\x1b[Z")
    expect(encodeKey("Backspace")).toBe("\x7f")
    expect(encodeKey("a", { ctrl: true })).toBe("\x01")
    expect(encodeKey("a", { alt: true })).toBe("\x1ba")
    expect(encodeKey("F5")).toBe("\x1b[15~")
    expect(encodeKey("Delete")).toBe("\x1b[3~")
    expect(encodeKey("PageUp")).toBe("\x1b[5~")
    expect(encodeKey("Unknown")).toBe("")
  })

  test("mouse and paste", () => {
    expect(encodeMouse({ type: "press", x: 0, y: 0 })).toBe("\x1b[<0;1;1M")
    expect(encodeMouse({ type: "release", x: 2, y: 3 })).toBe("\x1b[<3;3;4m")
    expect(encodeMouse({ type: "wheelUp", x: 1, y: 1 })).toBe("\x1b[<64;2;2M")
    expect(encodeMouse({ type: "press", x: 0, y: 0 }, "x10")).toHaveLength(6)
    expect(encodePaste("hi")).toBe("hi")
    expect(encodePaste("hi", true)).toBe("\x1b[200~hi\x1b[201~")
    expect(encodeFocus(true)).toBe("\x1b[I")
  })
})

describe("colours", () => {
  test("indexed palette and CSS conversion", () => {
    expect(indexedColor(1)).toBe(0xcd0000)
    expect(indexedColor(16)).toBe(0)
    expect(indexedColor(231)).toBe(0xffffff)
    expect(indexedColor(232)).toBe(0x080808)
    expect(colorToCss({ mode: "default", value: 0 }, DEFAULT_THEME)).toBe(DEFAULT_THEME.defaultFg)
    expect(colorToCss({ mode: "rgb", value: 0x102030 }, DEFAULT_THEME)).toBe("#102030")
  })

  test("row spans apply inverse colours", () => {
    const terminal = new Terminal({ rows: 1, cols: 2 })
    terminal.write("\x1b[7mA")
    const spans = rowToSpans(terminal.buffer().lines[0]!.cells, DEFAULT_THEME)
    expect(spans[0]!.fg).toBe(DEFAULT_THEME.defaultBg)
    expect(spans[0]!.bg).toBe(DEFAULT_THEME.defaultFg)
  })
})
