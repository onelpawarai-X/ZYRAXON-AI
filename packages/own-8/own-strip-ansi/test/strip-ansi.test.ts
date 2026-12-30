// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  AnsiMetrics,
  AnsiStreamStripper,
  ansiLength,
  ansiRegex,
  hasAnsi,
  sliceAnsi,
  stripAnsi,
  tokenizeAnsi,
  truncateAnsi,
} from "../src/index"

const ESC = "\u001b"
const red = `${ESC}[31m`
const reset = `${ESC}[0m`

describe("stripAnsi", () => {
  test("removes SGR colour sequences", () => {
    expect(stripAnsi(`${red}hello${reset} world`)).toBe("hello world")
  })

  test("returns input unchanged when no escapes are present", () => {
    const plain = "plain text"
    expect(stripAnsi(plain)).toBe(plain)
    expect(hasAnsi(plain)).toBe(false)
  })

  test("removes OSC 8 hyperlinks terminated by BEL and ST", () => {
    const link = `${ESC}]8;;https://example.com${ESC}\\click${ESC}]8;;${ESC}\\`
    expect(stripAnsi(link)).toBe("click")
    expect(stripAnsi(`${ESC}]0;title\u0007body`)).toBe("body")
  })

  test("removes CSI cursor and erase sequences", () => {
    expect(stripAnsi(`${ESC}[2J${ESC}[1;1H${ESC}[Kline`)).toBe("line")
    expect(stripAnsi(`${ESC}[?25lhidden${ESC}[?25h`)).toBe("hidden")
  })

  test("removes two-byte escapes and DCS payloads", () => {
    expect(stripAnsi(`${ESC}(Bbold${ESC}7`)).toBe("bold")
    expect(stripAnsi(`${ESC}P1;2|payload${ESC}\\text`)).toBe("text")
  })

  test("handles C1 single byte controls", () => {
    expect(stripAnsi("\u009b31mred\u009b0m")).toBe("red")
    expect(stripAnsi("a\u009db\u0007c")).toBe("ac")
  })

  test("handles unterminated trailing sequences", () => {
    expect(stripAnsi(`ok${ESC}]8;;https://example.com`)).toBe("ok")
    expect(stripAnsi(`ok${ESC}[38;5;`, { keepUnterminated: true })).toBe(`ok${ESC}[38;5;`)
  })

  test("replacement mode keeps a marker", () => {
    expect(stripAnsi(`${red}x${reset}`, { replacement: "" })).toBe("x")
    expect(stripAnsi(`${red}x`, { replacement: "~" })).toBe("~x")
  })

  test("records metrics", () => {
    const metrics = new AnsiMetrics()
    stripAnsi(`${red}a${reset}${ESC}]0;t\u0007b`, { metrics })
    const snapshot = metrics.snapshot()
    expect(snapshot.sequences).toBe(3)
    expect(snapshot.byKind.csi).toBe(2)
    expect(snapshot.byKind.osc).toBe(1)
    expect(snapshot.removed).toBe(red.length + reset.length + 6)
    metrics.reset()
    expect(metrics.snapshot().sequences).toBe(0)
  })

  test("ansiLength counts visible code units only", () => {
    expect(ansiLength(`${red}abc${reset}`)).toBe(3)
  })

  test("ansiRegex matches the same sequences the scanner strips", () => {
    const input = `a${red}b${reset}${ESC}]8;;u${ESC}\\c`
    expect(input.replace(ansiRegex(), "")).toBe(stripAnsi(input))
  })
})

describe("tokenizeAnsi", () => {
  test("alternates text and escape segments", () => {
    const segments = tokenizeAnsi(`a${red}b${reset}c`)
    expect(segments.map((s) => s.type)).toEqual(["text", "escape", "text", "escape", "text"])
    const firstEscape = segments[1]
    expect(firstEscape.type === "escape" && firstEscape.kind).toBe("csi")
    expect(firstEscape.type === "escape" && firstEscape.detail).toBe("m")
  })
})

describe("truncateAnsi / sliceAnsi", () => {
  test("truncates by visible width and appends ellipsis", () => {
    expect(truncateAnsi(`${red}abcdef${reset}`, 4)).toBe(`${red}abc…${reset}`)
    expect(truncateAnsi("short", 10)).toBe("short")
    expect(truncateAnsi("short", 0)).toBe("")
  })

  test("slices visible columns and keeps escapes", () => {
    expect(sliceAnsi(`0123${red}456789`, 2, 6)).toBe(`23${red}45`)
  })
})

describe("AnsiStreamStripper", () => {
  test("resolves sequences split across chunks", () => {
    const stripper = new AnsiStreamStripper()
    const parts = [`a${ESC}`, "[3", "1mb", `${ESC}[0m`, "c"]
    const output = parts.map((part) => stripper.write(part)).join("")
    expect(output + stripper.end()).toBe("abc")
    expect(stripper.metrics.sequences).toBe(2)
  })

  test("buffers a partial sequence until it is complete", () => {
    const stripper = new AnsiStreamStripper()
    expect(stripper.write("hello\u001b]8;;http")).toBe("hello")
    expect(stripper.write("s://x\u0007world")).toBe("world")
  })

  test("flushes pending text at end", () => {
    const stripper = new AnsiStreamStripper()
    expect(stripper.write(`done${ESC}`)).toBe("done")
    expect(stripper.end()).toBe("")
  })
})
