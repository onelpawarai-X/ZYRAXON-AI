// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  bundledGrammars,
  bundledThemes,
  createHighlighter,
  createHighlighterSync,
  escapeHtml,
  grammarFor,
  HighlightError,
  HighlightMetrics,
  IncrementalHighlighter,
  normalizeTheme,
  resolveStyle,
  RuleResolver,
  tokenizeRaw,
  tokensToHtml,
} from "../src/index"

const makeHighlighter = () =>
  createHighlighterSync({
    themes: [bundledThemes["zyraxon-dark"]!, bundledThemes["zyraxon-light"]!],
    langs: ["typescript", "json", "html", "diff", "markdown", "bash", "python", "yaml", "sql"],
  })

describe("highlighter setup", () => {
  test("loads bundled grammars and themes", () => {
    const highlighter = makeHighlighter()
    expect(highlighter.getLoadedLanguages()).toContain("typescript")
    expect(highlighter.getLoadedThemes()).toContain("zyraxon-dark")
    expect(highlighter.getLoadedThemes()).toContain("paper")
  })

  test("resolves aliases", () => {
    const highlighter = makeHighlighter()
    expect(highlighter.getGrammar("ts").name).toBe("typescript")
    expect(highlighter.getGrammar("js").name).toBe("javascript")
    expect(highlighter.getGrammar("yml").name).toBe("yaml")
  })

  test("rejects unknown languages and themes", () => {
    const highlighter = makeHighlighter()
    expect(() => highlighter.getGrammar("brainfuck")).toThrow(HighlightError)
    expect(() => highlighter.getTheme("solarized")).toThrow(HighlightError)
    expect(() => highlighter.loadLanguage("nope")).toThrow(HighlightError)
  })

  test("createHighlighter is async and returns a working instance", async () => {
    const highlighter = await createHighlighter({ themes: [], langs: ["json"] })
    expect(highlighter.codeToTokens("{}", { lang: "json", theme: "zyraxon-dark" }).tokens).toHaveLength(1)
  })

  test("custom grammars can be registered", () => {
    const highlighter = makeHighlighter()
    highlighter.loadLanguage({
      name: "toy",
      scopeName: "source.toy",
      patterns: [{ match: "\\b(?:let|be)\\b", name: "keyword.control.toy" }],
    })
    const { tokens } = highlighter.codeToTokens("let x", { lang: "toy", theme: "zyraxon-dark" })
    expect(tokens[0]![0]!.scopes).toContain("keyword.control.toy")
  })
})

describe("codeToTokens", () => {
  test("classifies keywords, numbers and comments", () => {
    const highlighter = makeHighlighter()
    const { tokens, fg, bg } = highlighter.codeToTokens("const x = 42 // note", { lang: "ts", theme: "zyraxon-dark" })
    const line = tokens[0]!
    expect(line.find((token) => token.content === "const")?.scopes).toContain("keyword.control.js")
    expect(line.find((token) => token.content === "42")?.scopes).toContain("constant.numeric.js")
    expect(line.find((token) => token.content.includes("note"))?.fontStyle).toBe(1)
    expect(fg).toBe("#bfbdb6")
    expect(bg).toBe("#0b0e14")
  })

  test("splits tokens across lines and keeps offsets", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("const a = 1\nconst b = 2", { lang: "ts", theme: "zyraxon-dark" })
    expect(tokens).toHaveLength(2)
    expect(tokens[1]![0]!.content).toBe("const")
    expect(tokens[1]![0]!.offset).toBe(12)
  })

  test("handles an empty final line", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("a\n", { lang: "plaintext", theme: "zyraxon-dark" })
    expect(tokens).toHaveLength(2)
    expect(tokens[1]).toEqual([])
  })

  test("strings include their escapes", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens('const s = "a\\"b"', { lang: "ts", theme: "zyraxon-dark" })
    const scopes = tokens[0]!.flatMap((token) => token.scopes)
    expect(scopes).toContain("string.quoted.double.js")
    expect(scopes).toContain("constant.character.escape.js")
  })

  test("block comments continue across lines", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("/* one\ntwo */ const x = 1", { lang: "ts", theme: "zyraxon-dark" })
    expect(tokens[0]![0]!.scopes).toContain("comment.block.js")
    const secondLineComment = tokens[1]!.find((token) => token.content.includes("two"))
    expect(secondLineComment?.scopes).toContain("comment.block.js")
    expect(tokens[1]!.some((token) => token.content === "const")).toBe(true)
  })

  test("json distinguishes keys from string values", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens('{"key": "value", "n": 1, "ok": true}', {
      lang: "json",
      theme: "zyraxon-dark",
    })
    const line = tokens[0]!
    expect(line.find((token) => token.content === '"key"')?.scopes).toContain("support.type.property-name.json")
    expect(line.find((token) => token.content === '"value"')?.scopes).toContain("string.quoted.double.json")
    expect(line.find((token) => token.content === "true")?.scopes).toContain("constant.language.json")
  })

  test("diff grammar marks insertions and deletions", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("+added\n-removed\n context", { lang: "diff", theme: "zyraxon-dark" })
    expect(tokens[0]![0]!.scopes).toContain("markup.inserted.diff")
    expect(tokens[1]![0]!.scopes).toContain("markup.deleted.diff")
    expect(tokens[2]![0]!.scopes).toContain("meta.diff.context")
  })

  test("markdown headings and inline code", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("# Title\n\n`code`", { lang: "md", theme: "zyraxon-dark" })
    expect(tokens[0]![0]!.scopes).toContain("markup.heading.markdown")
    expect(tokens[2]![0]!.scopes).toContain("markup.inline.raw.markdown")
  })

  test("unterminated blocks consume the rest without throwing", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("/* never closed", { lang: "ts", theme: "zyraxon-dark" })
    expect(tokens[0]![0]!.scopes).toContain("comment.block.js")
  })

  test("html tags, attributes and embedded CSS", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens('<a href="x">link</a>', { lang: "html", theme: "zyraxon-dark" })
    const scopes = tokens[0]!.flatMap((token) => token.scopes)
    expect(scopes).toContain("entity.name.tag.html")
    expect(scopes).toContain("entity.other.attribute-name.html")
    expect(scopes).toContain("string.quoted.double.html")
  })

  test("bash variables and keywords", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens('if [ -f "$FILE" ]; then echo $FILE; fi', {
      lang: "bash",
      theme: "zyraxon-dark",
    })
    const scopes = tokens[0]!.flatMap((token) => token.scopes)
    expect(scopes).toContain("keyword.control.shell")
    expect(scopes).toContain("variable.other.shell")
  })

  test("python decorators and keywords", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("@decorator\ndef fn(x):\n    return None", {
      lang: "python",
      theme: "zyraxon-dark",
    })
    expect(tokens[0]![0]!.scopes).toContain("meta.decorator.python")
    expect(tokens[1]!.some((token) => token.content === "def")).toBe(true)
  })

  test("yaml keys and booleans", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("enabled: true\nname: app", { lang: "yaml", theme: "zyraxon-dark" })
    expect(tokens[0]!.some((token) => token.scopes.includes("support.type.property-name.yaml"))).toBe(true)
    expect(tokens[0]!.some((token) => token.scopes.includes("constant.language.yaml"))).toBe(true)
  })

  test("sql keywords and strings", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("SELECT * FROM users WHERE name = 'ada'", {
      lang: "sql",
      theme: "zyraxon-dark",
    })
    const scopes = tokens[0]!.flatMap((token) => token.scopes)
    expect(scopes).toContain("keyword.control.sql")
    expect(scopes).toContain("string.quoted.single.sql")
  })
})

describe("themes", () => {
  test("resolveStyle prefers the most specific scope", () => {
    const theme = normalizeTheme({
      name: "custom",
      type: "dark",
      tokenColors: [
        { scope: "keyword", settings: { color: "#111111" } },
        { scope: "keyword.control", settings: { color: "#222222" } },
        { scope: "variable.other", settings: { color: "#333333" } },
      ],
    })
    expect(resolveStyle(theme, ["source.ts", "keyword.control.ts"]).color).toBe("#222222")
    expect(resolveStyle(theme, ["source.ts", "keyword.operator.ts"]).color).toBe("#111111")
    expect(resolveStyle(theme, ["source.ts", "variable.other.ts"]).color).toBe("#333333")
    expect(resolveStyle(theme, ["source.ts"]).color).toBeUndefined()
  })

  test("later rules win on equal specificity", () => {
    const theme = normalizeTheme({
      name: "custom",
      type: "dark",
      tokenColors: [
        { scope: "entity.name.tag", settings: { color: "#111111" } },
        { scope: "entity.name.tag", settings: { color: "#222222" } },
      ],
    })
    expect(resolveStyle(theme, ["entity.name.tag.html"]).color).toBe("#222222")
  })

  test("fontStyle is encoded as a bitmask", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("// comment", { lang: "ts", theme: "zyraxon-dark" })
    expect(tokens[0]![0]!.fontStyle).toBe(1)
  })

  test("custom themes can be loaded", () => {
    const highlighter = makeHighlighter()
    highlighter.loadTheme({
      name: "custom",
      type: "dark",
      fg: "#eeeeee",
      bg: "#000000",
      tokenColors: [{ scope: "keyword", settings: { color: "#ff0000" } }],
    })
    const result = highlighter.codeToTokens("const x = 1", { lang: "ts", theme: "custom" })
    expect(result.bg).toBe("#000000")
    expect(result.tokens[0]!.find((token) => token.content === "const")?.color).toBe("#ff0000")
  })
})

describe("codeToHtml", () => {
  test("renders a shiki pre with themed lines", () => {
    const highlighter = makeHighlighter()
    const html = highlighter.codeToHtml("const x = 1", { lang: "ts", theme: "zyraxon-dark" })
    expect(html).toContain('<pre class="shiki zyraxon-dark"')
    expect(html).toContain("background-color:#0b0e14")
    expect(html).toContain('<span class="line">')
    expect(html).toContain("color:#ff8f40")
    expect(html).toContain("</code></pre>")
  })

  test("escapes HTML in code", () => {
    const highlighter = makeHighlighter()
    const html = highlighter.codeToHtml('<script>alert("x")</script>', { lang: "html", theme: "zyraxon-dark" })
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;")
    expect(html).toContain("&gt;")
    expect(html).toContain("&quot;x&quot;")
  })

  test("multi-line output contains newlines between line spans", () => {
    const highlighter = makeHighlighter()
    const html = highlighter.codeToHtml("a\nb", { lang: "plaintext", theme: "zyraxon-dark" })
    expect(html).toContain('<span class="line">a\n</span><span class="line">b</span>')
  })

  test("transformers can decorate lines, tokens and output", () => {
    const highlighter = makeHighlighter()
    const html = highlighter.codeToHtml("const x = 1\nlet y = 2", {
      lang: "ts",
      theme: "zyraxon-dark",
      transformers: [
        {
          line(node) {
            if (node.index === 0) node.className.push("highlighted")
          },
          token(token) {
            if (token.content === "x") return { ...token, color: "#123456" }
            return undefined
          },
          postprocess(html) {
            return `${html}<!-- transformed -->`
          },
        },
      ],
    })
    expect(html).toContain("highlighted")
    expect(html).toContain("color:#123456")
    expect(html.endsWith("<!-- transformed -->")).toBe(true)
  })

  test("tokensToHtml renders token arrays", () => {
    const highlighter = makeHighlighter()
    const { tokens } = highlighter.codeToTokens("const x = 1", { lang: "ts", theme: "zyraxon-dark" })
    const html = tokensToHtml(tokens, { theme: "zyraxon-dark", bg: "#000", fg: "#fff" })
    expect(html).toContain("background-color:#000")
    expect(html).toContain('class="line"')
  })

  test("escapeHtml covers the dangerous characters", () => {
    expect(escapeHtml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#39;")
  })
})

describe("caching and metrics", () => {
  test("repeated tokenization hits the cache", () => {
    const metrics = new HighlightMetrics()
    const highlighter = createHighlighterSync({ themes: [], langs: ["ts"], metrics })
    highlighter.codeToTokens("const x = 1", { lang: "ts", theme: "zyraxon-dark" })
    highlighter.codeToTokens("const x = 1", { lang: "ts", theme: "zyraxon-dark" })
    const snapshot = metrics.snapshot()
    expect(snapshot.tokenizations).toBe(1)
    expect(snapshot.cacheHits).toBe(1)
    expect(snapshot.tokens).toBeGreaterThan(0)
    expect(snapshot.lines).toBe(2)
    metrics.reset()
    expect(metrics.snapshot().cacheHits).toBe(0)
  })

  test("transformers bypass the cache", () => {
    const metrics = new HighlightMetrics()
    const highlighter = createHighlighterSync({ themes: [], langs: ["ts"], metrics })
    const transformer = { token: (token: { content: string }) => ({ ...token }) }
    highlighter.codeToTokens("a", { lang: "ts", theme: "zyraxon-dark", transformers: [transformer as never] })
    highlighter.codeToTokens("a", { lang: "ts", theme: "zyraxon-dark", transformers: [transformer as never] })
    expect(metrics.snapshot().cacheHits).toBe(0)
    expect(metrics.snapshot().tokenizations).toBe(2)
  })
})

describe("incremental highlighting", () => {
  test("reuses unchanged prefix and suffix for line-safe grammars", () => {
    const highlighter = makeHighlighter()
    const incremental = new IncrementalHighlighter(highlighter, { lang: "json", theme: "zyraxon-dark" })
    incremental.update('{\n  "a": 1,\n  "b": 2,\n  "c": 3\n}')
    const update = incremental.update('{\n  "a": 1,\n  "b": 20,\n  "c": 3\n}')
    expect(update.fullRepaint).toBe(false)
    expect(update.reusedLines).toBeGreaterThanOrEqual(4)
    expect(update.changedLines).toBeLessThan(3)
    expect(incremental.tokens).toHaveLength(5)
    expect(incremental.toHtml()).toContain("shiki")
  })

  test("re-tokenizes fully for grammars with multi-line constructs", () => {
    const highlighter = makeHighlighter()
    const incremental = new IncrementalHighlighter(highlighter, { lang: "ts", theme: "zyraxon-dark" })
    incremental.update("const a = 1\nconst b = 2")
    const update = incremental.update("const a = 1\nconst b = 3")
    expect(update.fullRepaint).toBe(true)
    expect(update.reusedLines).toBe(0)
  })

  test("identical updates are free", () => {
    const highlighter = makeHighlighter()
    const incremental = new IncrementalHighlighter(highlighter, { lang: "json", theme: "zyraxon-dark" })
    incremental.update('{"a":1}')
    const update = incremental.update('{"a":1}')
    expect(update.changedLines).toBe(0)
    expect(update.reusedLines).toBe(1)
  })
})

describe("tokenizer internals", () => {
  test("RuleResolver expands self and repository includes", () => {
    const resolver = new RuleResolver(new Map([["toy", bundledGrammars.plaintext!]]))
    const grammar = {
      name: "toy",
      scopeName: "source.toy",
      patterns: [{ include: "#numbers" }, { include: "$self" }],
      repository: { numbers: [{ match: "\\d+", name: "constant.numeric.toy" }] },
    }
    const resolved = resolver.flatten(grammar.patterns, grammar)
    expect(resolved.some((rule) => rule.name === "constant.numeric.toy")).toBe(true)
  })

  test("tokenizeRaw returns contiguous offsets", () => {
    const grammar = grammarFor("json")!
    const resolver = new RuleResolver(new Map([["json", grammar]]))
    const tokens = tokenizeRaw('{"a":1}', grammar, resolver)
    let expected = 0
    for (const token of tokens) {
      expect(token.offset).toBe(expected)
      expected += token.content.length
    }
    expect(expected).toBe(7)
  })
})

describe("performance", () => {
  test("highlights a 500 line file quickly", () => {
    const highlighter = makeHighlighter()
    const code = Array.from({ length: 500 }, (_, index) => `const value${index} = ${index} // line ${index}`).join("\n")
    const started = performance.now()
    const { tokens } = highlighter.codeToTokens(code, { lang: "ts", theme: "zyraxon-dark" })
    const elapsed = performance.now() - started
    expect(tokens).toHaveLength(500)
    expect(elapsed).toBeLessThan(2000)
  })
})
