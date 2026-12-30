// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createRemendStream, remend, RemendMetrics, RemendStream } from "../src/index"

describe("emphasis completion", () => {
  test("closes bold", () => {
    expect(remend("this is **bold")).toBe("this is **bold**")
  })

  test("closes underscores bold", () => {
    expect(remend("this is __bold")).toBe("this is __bold__")
  })

  test("closes italic", () => {
    expect(remend("this is *italic")).toBe("this is *italic*")
    expect(remend("this is _italic")).toBe("this is _italic_")
  })

  test("closes strikethrough", () => {
    expect(remend("this is ~~gone")).toBe("this is ~~gone~~")
  })

  test("closes triple emphasis", () => {
    expect(remend("***both")).toBe("***both***")
  })

  test("leaves balanced text untouched", () => {
    const text = "**bold** and *italic* and ~~gone~~"
    expect(remend(text)).toBe(text)
  })

  test("ignores escaped delimiters", () => {
    expect(remend("a \\* b")).toBe("a \\* b")
  })

  test("multiplication is not italic", () => {
    expect(remend("2 * 3 = 6")).toBe("2 * 3 = 6")
  })
})

describe("code completion", () => {
  test("closes inline code", () => {
    expect(remend("run `npm test")).toBe("run `npm test`")
  })

  test("closes double backtick code", () => {
    expect(remend("a ``b ` c")).toBe("a ``b ` c``")
  })

  test("closes an open fence with the same marker", () => {
    expect(remend("```ts\nconst x = 1")).toBe("```ts\nconst x = 1\n```")
    expect(remend("~~~\ncode")).toBe("~~~\ncode\n~~~")
  })

  test("does not touch inline code inside fences", () => {
    const text = "```\nconst s = `x\n```"
    expect(remend(text)).toBe(text)
  })

  test("does not complete delimiters inside fences", () => {
    expect(remend("```\n**bold")).toBe("```\n**bold\n```")
  })
})

describe("link completion", () => {
  test("closes an unfinished url", () => {
    expect(remend("[docs](https://x.test/guide")).toBe("[docs](https://x.test/guide)")
  })

  test("opens an empty target in protocol mode", () => {
    expect(remend("see [docs")).toBe("see [docs](https://")
  })

  test("text-only mode closes the label", () => {
    expect(remend("see [docs", { linkMode: "text-only" })).toBe("see [docs]")
  })

  test("closes images", () => {
    expect(remend("![alt](img.png")).toBe("![alt](img.png)")
    expect(remend("![alt", { images: true })).toBe("![alt](https://")
  })

  test("leaves complete links alone", () => {
    const text = "[a](https://x.test) and [b](https://y.test)"
    expect(remend(text)).toBe(text)
  })

  test("images can be disabled", () => {
    expect(remend("![alt", { images: false, linkMode: "text-only" })).toBe("![alt")
  })
})

describe("math completion", () => {
  test("closes display math", () => {
    expect(remend("$$\nx + y")).toBe("$$\nx + y$$")
  })

  test("closes inline math", () => {
    expect(remend("value $x + y")).toBe("value $x + y$")
  })

  test("leaves balanced math alone", () => {
    expect(remend("$x$ and $$y$$")).toBe("$x$ and $$y$$")
  })

  test("math can be disabled", () => {
    expect(remend("value $x", { katex: false })).toBe("value $x")
  })
})

describe("options", () => {
  test("features can be disabled individually", () => {
    expect(remend("**bold", { bold: false })).toBe("**bold")
    expect(remend("~~gone", { strikethrough: false })).toBe("~~gone")
    expect(remend("`code", { inlineCode: false })).toBe("`code")
    expect(remend("```\ncode", { codeBlock: false })).toBe("```\ncode")
    expect(remend("*em", { italic: false })).toBe("*em")
  })

  test("custom link protocol", () => {
    expect(remend("[docs", { linkProtocol: "http://" })).toBe("[docs](http://")
  })

  test("empty input stays empty", () => {
    expect(remend("")).toBe("")
  })
})

describe("streaming", () => {
  test("every prefix renders completed markdown", () => {
    const stream = new RemendStream()
    expect(stream.write("**bo")).toBe("**bo**")
    expect(stream.write("ld")).toBe("**bold**")
  })

  test("stream completion matches one-shot completion", () => {
    const source = "A **bold** claim with `code` and [a link](https://x.test) plus $$math$$"
    const stream = new RemendStream()
    for (const char of source) stream.write(char)
    expect(stream.completed).toBe(remend(source))
  })

  test("reset clears the buffer", () => {
    const stream = createRemendStream()
    stream.write("**x")
    stream.reset()
    expect(stream.text).toBe("")
  })

  test("metrics count writes and completions", () => {
    const metrics = new RemendMetrics()
    const stream = new RemendStream({}, metrics)
    stream.write("**a")
    stream.write("b**")
    const snapshot = metrics.snapshot()
    expect(snapshot.writes).toBe(2)
    expect(snapshot.completions).toBeGreaterThanOrEqual(1)
    expect(snapshot.characters).toBe(6)
    metrics.reset()
    expect(metrics.snapshot().writes).toBe(0)
  })
})
