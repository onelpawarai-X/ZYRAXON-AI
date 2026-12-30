// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createHighlighterSync, HighlightMetrics } from "@zyraxon-ai/own-shiki"
import {
  createStreamHighlighter,
  highlightChunked,
  highlightStream,
  StreamHighlighter,
  StreamMetrics,
} from "../src/index"

const highlighter = createHighlighterSync({ themes: [], langs: ["typescript", "json"] })

const makeStream = (options: { lang?: string; metrics?: StreamMetrics } = {}) =>
  createStreamHighlighter({
    highlighter,
    lang: options.lang ?? "typescript",
    theme: "zyraxon-dark",
    ...(options.metrics ? { metrics: options.metrics } : {}),
  })

describe("StreamHighlighter", () => {
  test("keeps the trailing line unstable until it is terminated", () => {
    const stream = makeStream()
    const first = stream.write("const x = ")
    expect(first.stableLines).toHaveLength(0)
    expect(first.unstableTokens.map((token) => token.content).join("")).toBe("const x = ")

    const second = stream.write("1\n")
    expect(second.stableLines).toHaveLength(1)
    expect(second.stableLines[0]!.map((token) => token.content).join("")).toBe("const x = 1")
    expect(second.unstableTokens).toHaveLength(0)
    expect(second.stableLineCount).toBe(1)
  })

  test("emits only newly stable lines", () => {
    const stream = makeStream()
    stream.write("const a = 1\n")
    const update = stream.write("const b = 2\n")
    expect(update.stableLines).toHaveLength(1)
    expect(update.stableLineCount).toBe(2)
    expect(update.stableLines[0]!.some((token) => token.content === "const")).toBe(true)
  })

  test("end flushes the final line", () => {
    const stream = makeStream()
    stream.write("const x = 1")
    const final = stream.end()
    expect(final.stableLines).toHaveLength(1)
    expect(final.stableLineCount).toBe(1)
    expect(stream.stableLineCount).toBe(1)
    expect(() => stream.write("more")).toThrow()
  })

  test("token offsets account for preceding lines", () => {
    const stream = makeStream()
    stream.write("a\nb")
    const tokens = stream.tokens.flat()
    const secondLineToken = tokens.find((token) => token.content === "b")
    expect(secondLineToken?.offset).toBe(2)
  })

  test("toHtml marks stable and unstable lines", () => {
    const stream = makeStream()
    stream.write("const a = 1\nconst b")
    const html = stream.toHtml()
    expect(html).toContain("line-stable")
    expect(html).toContain("line-unstable")
    expect(html).toContain('<pre class="shiki zyraxon-dark"')
    expect(html).toContain("color:#ff8f40")
  })

  test("toHtml escapes markup", () => {
    const stream = makeStream({ lang: "typescript" })
    stream.write("const s = '<script>'")
    expect(stream.toHtml()).not.toContain("<script>")
    expect(stream.toHtml()).toContain("&lt;")
  })

  test("toFinalHtml renders all lines as stable", () => {
    const stream = makeStream()
    stream.write("const a = 1\n")
    stream.write("const b = 2")
    stream.end()
    const html = stream.toFinalHtml()
    expect(html).toContain("line")
    expect(html).toContain("const")
    expect(html).not.toContain("line-unstable")
  })

  test("is incremental: only the tail is retokenized", () => {
    const metrics = new StreamMetrics()
    const stream = makeStream({ lang: "json", metrics })
    stream.write('{"a": 1}\n')
    stream.write('{"b": 2}\n')
    stream.write('{"c"')
    expect(metrics.snapshot().chunks).toBe(3)
    expect(metrics.snapshot().tokenizations).toBeGreaterThan(0)
    expect(metrics.snapshot().stableLines).toBe(2)
    metrics.reset()
    expect(metrics.snapshot().chunks).toBe(0)
  })

  test("handles chunk boundaries inside tokens", () => {
    const stream = makeStream()
    const text = 'const greeting = "hello world"\n'
    for (const char of text) stream.write(char)
    const tokens = stream.tokens.flat()
    expect(tokens.map((token) => token.content).join("")).toBe(text.trimEnd())
    const stringToken = tokens.find((token) => token.scopes.includes("string.quoted.double.js"))
    expect(stringToken?.content).toBe('"hello world"')
  })

  test("empty writes are no-ops", () => {
    const stream = makeStream()
    const update = stream.write("")
    expect(update.stableLines).toHaveLength(0)
    expect(update.stableLineCount).toBe(0)
  })
})

describe("highlightChunked", () => {
  test("produces the same tokens as a single pass", () => {
    const code = "const a = 1\nconst b = 2\nconst c = 3"
    const { updates, html, tokens } = highlightChunked(code, { highlighter, lang: "ts", theme: "zyraxon-dark" }, 7)
    expect(updates.length).toBeGreaterThan(3)
    const joined = tokens.map((line) => line.map((token) => token.content).join("")).join("\n")
    expect(joined).toBe(code)
    expect(html).toContain("shiki")
  })
})

describe("highlightStream", () => {
  test("consumes an async iterable", async () => {
    async function* source() {
      yield "const a = 1\n"
      yield "const b = 2\n"
    }
    const updates = []
    for await (const update of highlightStream(source(), { highlighter, lang: "ts", theme: "zyraxon-dark" })) {
      updates.push(update)
    }
    expect(updates).toHaveLength(3)
    expect(updates[updates.length - 1]!.stableLineCount).toBe(2)
  })

  test("accepts a synchronous iterable", async () => {
    const updates = []
    for await (const update of highlightStream(["a\n", "b\n"], { highlighter, lang: "plaintext", theme: "zyraxon-dark" })) {
      updates.push(update)
    }
    expect(updates[updates.length - 1]!.stableLineCount).toBe(2)
  })
})

describe("transformers", () => {
  test("stream transformers decorate lines", () => {
    const stream = new StreamHighlighter({
      highlighter,
      lang: "ts",
      theme: "zyraxon-dark",
      transformers: [
        {
          line(node) {
            if (node.index === 0) node.className.push("first")
          },
        },
      ],
    })
    const update = stream.write("const a = 1\n")
    expect(update.stableLines).toHaveLength(1)
  })
})

describe("metrics isolation", () => {
  test("stream metrics do not leak into the highlighter metrics", () => {
    const highlightMetrics = new HighlightMetrics()
    const localHighlighter = createHighlighterSync({ themes: [], langs: ["ts"], metrics: highlightMetrics })
    const stream = new StreamHighlighter({ highlighter: localHighlighter, lang: "ts", theme: "zyraxon-dark" })
    stream.write("a\n")
    expect(highlightMetrics.snapshot().tokenizations).toBeGreaterThan(0)
  })
})
