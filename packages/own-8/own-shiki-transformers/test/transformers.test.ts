// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createHighlighterSync } from "@zyraxon-ai/own-shiki"
import {
  parseRanges,
  transformerDefaultSet,
  transformerMergeTokens,
  transformerMetaHighlight,
  transformerMetaWordHighlight,
  transformerNotationDiff,
  transformerNotationErrorLevel,
  transformerNotationFocus,
  transformerNotationHighlight,
  transformerNotationWordHighlight,
  transformerRemoveLineBreak,
  transformerRemoveNotationEscape,
  transformerRenderWhitespace,
  transformerTrimEmptyLines,
} from "../src/index"

const highlighter = createHighlighterSync({ themes: [], langs: ["typescript"] })

const textOf = (html: string): string =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")

const render = (code: string, transformers: Parameters<typeof highlighter.codeToHtml>[1]["transformers"], meta = {}) =>
  highlighter.codeToHtml(code, { lang: "ts", theme: "zyraxon-dark", transformers, meta })

describe("transformerNotationDiff", () => {
  test("marks additions and removals and strips the notation", () => {
    const html = render("const a = 1 // [!code ++]\nconst b = 2 // [!code --]", [transformerNotationDiff()])
    expect(html).toContain("diff add")
    expect(html).toContain("diff remove")
    expect(html).not.toContain("[!code")
  })

  test("keeps the notation when asked", () => {
    const html = render("const a = 1 // [!code ++]", [transformerNotationDiff({ removeNotation: false })])
    expect(html).toContain("add")
    expect(html).toContain("[!code ++]")
  })

  test("custom class names", () => {
    const html = render("const a = 1 // [!code ++]", [
      transformerNotationDiff({ className: "delta", classAdd: "inserted", classRemove: "deleted" }),
    ])
    expect(html).toContain("delta inserted")
  })
})

describe("transformerNotationHighlight", () => {
  test("adds the highlighted class", () => {
    const html = render("const a = 1 // [!code highlight]", [transformerNotationHighlight()])
    expect(html).toContain("highlighted")
    expect(html).not.toContain("[!code")
  })

  test("ignores lines without the marker", () => {
    const html = render("const a = 1", [transformerNotationHighlight()])
    expect(html).not.toContain("highlighted")
  })
})

describe("transformerNotationFocus", () => {
  test("dims unmarked lines when a focus marker exists", () => {
    const html = render("const a = 1\nconst b = 2 // [!code focus]\nconst c = 3", [transformerNotationFocus()])
    expect(html).toContain("focused")
    expect(html).toContain("dimmed")
  })

  test("does nothing when no line is focused", () => {
    const html = render("const a = 1", [transformerNotationFocus()])
    expect(html).not.toContain("dimmed")
  })
})

describe("transformerNotationErrorLevel", () => {
  test("marks error and warning lines", () => {
    const html = render("throw new Error() // [!code error]\nwarn() // [!code warning]", [
      transformerNotationErrorLevel(),
    ])
    expect(html).toContain("error-level error")
    expect(html).toContain("error-level warning")
  })
})

describe("word highlight", () => {
  test("splits tokens around the highlighted word", () => {
    const html = render("const total = total + 1 // [!code word:total]", [transformerNotationWordHighlight()])
    const matches = html.match(/highlighted-word/g) ?? []
    expect(matches.length).toBe(2)
    expect(html).toContain("total")
    expect(html).not.toContain("[!code")
  })

  test("supports multiple words", () => {
    const html = render("foo(bar, baz) // [!code word:bar word:baz]", [transformerNotationWordHighlight()])
    expect((html.match(/highlighted-word/g) ?? []).length).toBe(2)
  })

  test("leaves lines without markers untouched", () => {
    const html = render("const x = 1", [transformerNotationWordHighlight()])
    expect(html).not.toContain("highlighted-word")
  })
})

describe("meta transformers", () => {
  test("transformerMetaHighlight highlights ranges", () => {
    const html = render("a\nb\nc\nd", [transformerMetaHighlight()], { highlight: "1,3-4" })
    expect((html.match(/class="line highlighted"/g) ?? []).length).toBe(3)
  })

  test("parseRanges parses single lines and ranges", () => {
    expect(parseRanges("1,3-5,9")).toEqual([[1, 1], [3, 5], [9, 9]])
    expect(parseRanges("bad, 0, 4-2")).toEqual([])
  })

  test("transformerMetaWordHighlight highlights words from meta", () => {
    const html = render("const foo = bar", [transformerMetaWordHighlight()], { highlightWords: "foo bar" })
    expect((html.match(/highlighted-word/g) ?? []).length).toBe(2)
  })
})

describe("whitespace rendering", () => {
  test("renders all whitespace", () => {
    const html = render("const  x = 1", [transformerRenderWhitespace()])
    expect(html).toContain("·")
    expect(html).not.toContain("const  x")
  })

  test("renders tabs", () => {
    const html = render("\tconst x = 1", [transformerRenderWhitespace()])
    expect(html).toContain("→")
  })

  test("trailing mode only touches trailing whitespace", () => {
    const html = textOf(render("a b   ", [transformerRenderWhitespace({ position: "trailing" })]))
    expect(html).toBe("a b···")
  })

  test("boundary mode touches both ends", () => {
    const html = textOf(render("  a b  ", [transformerRenderWhitespace({ position: "boundary" })]))
    expect(html).toBe("··a b··")
  })

  test("custom glyphs", () => {
    const html = textOf(render("a b", [transformerRenderWhitespace({ space: "_" })]))
    expect(html).toBe("a_b")
  })
})

describe("utility transformers", () => {
  test("transformerRemoveLineBreak strips trailing newlines", () => {
    const html = render("const a = 1\n", [transformerRemoveLineBreak()])
    expect(html).not.toContain("1\n</span>")
  })

  test("transformerRemoveNotationEscape unescapes notation", () => {
    const html = render("// \\[!code ++]", [transformerRemoveNotationEscape()])
    expect(html).toContain("[!code ++]")
    expect(html).not.toContain("\\[!code")
  })

  test("transformerTrimEmptyLines removes blank edges", () => {
    const html = render("\n\nconst a = 1\n\n", [transformerTrimEmptyLines()])
    expect((html.match(/class="line"/g) ?? []).length).toBe(1)
  })

  test("transformerMergeTokens merges identical neighbours", () => {
    const html = render("const a = 1", [transformerMergeTokens()])
    expect(html).toContain("const")
  })

  test("transformerDefaultSet exposes factories", () => {
    expect(transformerDefaultSet).toHaveLength(4)
    expect(typeof transformerDefaultSet[0]).toBe("function")
  })
})

describe("combined transformers", () => {
  test("diff and focus work together", () => {
    const html = render(
      "const a = 1 // [!code ++]\nconst b = 2 // [!code focus]",
      [transformerNotationDiff(), transformerNotationFocus()],
    )
    expect(html).toContain("diff add")
    expect(html).toContain("focused")
    expect(html).not.toContain("[!code")
  })

  test("whitespace rendering runs after notation stripping", () => {
    const html = render("const a = 1 // [!code highlight]", [
      transformerNotationHighlight(),
      transformerRenderWhitespace(),
    ])
    expect(html).toContain("highlighted")
    expect(html).not.toContain("[!code")
  })
})
