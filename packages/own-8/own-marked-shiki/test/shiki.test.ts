// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { Marked } from "@zyraxon-ai/own-marked"
import { createHighlighterSync } from "@zyraxon-ai/own-shiki"
import { renderCodeBlock, shikiExtension, shikiHighlight } from "../src/index"

const highlighter = createHighlighterSync({ themes: [], langs: ["typescript", "json"] })
const markdown = (options = {}) => {
  const instance = new Marked()
  instance.use(shikiExtension({ highlighter, theme: "zyraxon-dark", ...options }))
  return (src: string) => instance.parse(src)
}

describe("shikiExtension", () => {
  test("highlights fenced code", () => {
    const html = markdown()("```ts\nconst x = 1\n```")
    expect(html).toContain('class="language-ts shiki zyraxon-dark"')
    expect(html).toContain("color:#ff8f40")
    expect(html).not.toContain("&lt;")
  })

  test("falls back to plaintext for unknown languages", () => {
    const html = markdown()("```unknownlang\nconst x = 1\n```")
    expect(html).toContain("shiki")
    expect(html).toContain("const")
  })

  test("escapes code when no grammar matches", () => {
    const result = renderCodeBlock("<script>x</script>", "nope", {
      highlighter,
      theme: "zyraxon-dark",
      fallbackLang: "",
    })
    expect(result.highlighted).toBe(false)
    expect(result.html).not.toContain("<script>")
    expect(result.html).toContain("&lt;script&gt;")
  })

  test("maps fence languages through the langs option", () => {
    const html = markdown({ langs: { tsx: "typescript" } })("```tsx\nconst x = 1\n```")
    expect(html).toContain("color:#ff8f40")
  })

  test("addLanguageClass false keeps only the shiki class", () => {
    const html = markdown({ addLanguageClass: false })("```ts\nx\n```")
    expect(html).toContain('<pre class="shiki')
    expect(html).not.toContain("language-ts")
  })

  test("transformers are applied", () => {
    const html = markdown({
      transformers: [{ line(node: { index: number; className: string[] }) { if (node.index === 0) node.className.push("first") } }],
    })("```ts\nconst x = 1\n```")
    expect(html).toContain("first")
  })

  test("code blocks without a language still highlight", () => {
    const html = markdown()("```\nplain text\n```")
    expect(html).toContain("shiki")
  })
})

describe("shikiHighlight", () => {
  test("returns inner HTML for known languages", () => {
    const highlight = shikiHighlight({ highlighter, theme: "zyraxon-dark" })
    const inner = highlight("const x = 1", "ts")
    expect(inner).toContain("color:#ff8f40")
    expect(inner).not.toContain("<pre")
  })

  test("returns null for unknown languages", () => {
    const highlight = shikiHighlight({ highlighter, theme: "zyraxon-dark", fallbackLang: "" })
    expect(highlight("x", "nope")).toBeNull()
  })

  test("plugs into marked's highlight option", () => {
    const html = new Marked({ highlight: shikiHighlight({ highlighter, theme: "zyraxon-dark" }) }).parse("```ts\nconst x = 1\n```")
    expect(html).toContain("color:#ff8f40")
  })
})
