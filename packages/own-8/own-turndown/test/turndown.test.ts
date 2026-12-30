// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  cleanup,
  decodeEntities,
  defaultRules,
  escapeMarkdown,
  parseHtml,
  turndown,
  TurndownMetrics,
  TurndownService,
} from "../src/index"

describe("escaping and entities", () => {
  test("escapes markdown special characters", () => {
    expect(escapeMarkdown("a *b* _c_ [d]")).toBe("a \\*b\\* \\_c\\_ \\[d\\]")
    expect(escapeMarkdown("# heading")).toBe("\\# heading")
    expect(escapeMarkdown("1. item")).toBe("1\\. item")
  })

  test("decodes HTML entities", () => {
    expect(decodeEntities("a &amp; b &lt;c&gt; &#65;")).toBe("a & b <c> A")
  })

  test("parses nested markup into a tree", () => {
    const root = parseHtml("<div><p>a <b>b</b></p></div>")
    const div = root.children[0]!
    expect(div.type).toBe("element")
    expect(div.type === "element" && div.tag).toBe("div")
  })
})

describe("block conversion", () => {
  test("headings in atx style", () => {
    expect(turndown("<h1>Title</h1><h3>Sub</h3>")).toBe("# Title\n\n### Sub")
  })

  test("headings in setext style", () => {
    expect(turndown("<h1>Title</h1><h2>Sub</h2>", { headingStyle: "setext" })).toBe("Title\n=====\n\nSub\n---")
  })

  test("paragraphs and line breaks", () => {
    expect(turndown("<p>one</p><p>two</p>")).toBe("one\n\ntwo")
    expect(turndown("a<br>b")).toBe("a  \nb")
  })

  test("blockquotes are prefixed", () => {
    expect(turndown("<blockquote><p>quoted</p></blockquote>")).toBe("> quoted")
  })

  test("unordered and ordered lists", () => {
    expect(turndown("<ul><li>a</li><li>b</li></ul>")).toBe("- a\n- b")
    expect(turndown("<ol><li>a</li><li>b</li></ol>")).toBe("1. a\n2. b")
    expect(turndown('<ol start="3"><li>c</li></ol>')).toBe("3. c")
    expect(turndown("<ul><li>a</li><li>b</li></ul>", { bulletListMarker: "*" })).toBe("* a\n* b")
  })

  test("nested lists are indented", () => {
    const markdown = turndown("<ul><li>a<ul><li>b</li></ul></li></ul>")
    expect(markdown).toContain("- a")
    expect(markdown).toContain("  - b")
  })

  test("horizontal rules", () => {
    expect(turndown("<p>a</p><hr><p>b</p>")).toBe("a\n\n* * *\n\nb")
    expect(turndown("<hr>", { hr: "---" })).toBe("---")
  })

  test("fenced and indented code blocks", () => {
    expect(turndown('<pre><code class="language-ts">const x = 1</code></pre>')).toBe("```ts\nconst x = 1\n```")
    expect(turndown("<pre><code>plain</code></pre>", { codeBlockStyle: "indented" })).toBe("    plain")
  })

  test("code fences grow past embedded backticks", () => {
    const markdown = turndown("<pre><code>a ``` b</code></pre>")
    expect(markdown.startsWith("````")).toBe(true)
  })

  test("tables become GFM pipe tables", () => {
    const html =
      "<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>"
    expect(turndown(html)).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |")
  })

  test("table alignment is preserved", () => {
    const html = '<table><tr><th align="left">a</th><th align="right">b</th></tr><tr><td>1</td><td>2</td></tr></table>'
    expect(turndown(html)).toContain("| :--- | ---: |")
  })
})

describe("inline conversion", () => {
  test("emphasis and strong", () => {
    expect(turndown("<em>a</em> <strong>b</strong>")).toBe("*a* **b**")
    expect(turndown("<i>a</i>", { emDelimiter: "_" })).toBe("_a_")
    expect(turndown("<b>a</b>", { strongDelimiter: "__" })).toBe("__a__")
  })

  test("inline code", () => {
    expect(turndown("<code>x = 1</code>")).toBe("`x = 1`")
    expect(turndown("<code>a ` b</code>")).toBe("``a ` b``")
  })

  test("links and images", () => {
    expect(turndown('<a href="https://x.test">text</a>')).toBe("[text](https://x.test)")
    expect(turndown('<a href="https://x.test" title="t">text</a>')).toBe('[text](https://x.test "t")')
    expect(turndown('<img src="a.png" alt="pic">')).toBe("![pic](a.png)")
  })

  test("referenced links", () => {
    const markdown = turndown('<a href="https://x.test">Text</a>', { linkStyle: "referenced" })
    expect(markdown).toContain("[Text][text]")
    expect(markdown).toContain("[text]: https://x.test")
  })

  test("strikethrough and task lists", () => {
    expect(turndown("<del>gone</del>")).toBe("~~gone~~")
    expect(turndown('<ul><li><input type="checkbox" checked> done</li></ul>')).toContain("- [x] done")
    expect(turndown('<ul><li><input type="checkbox"> todo</li></ul>')).toContain("- [ ] todo")
  })

  test("whitespace is normalised inside inline text", () => {
    expect(turndown("<p>a\n   b\t c</p>")).toBe("a b c")
  })
})

describe("service API", () => {
  test("addRule takes precedence", () => {
    const service = new TurndownService()
    service.addRule("highlight", {
      filter: "mark",
      replacement: (content) => `==${content}==`,
    })
    expect(service.turndown("<mark>hi</mark>")).toBe("==hi==")
  })

  test("keep preserves raw HTML", () => {
    const service = new TurndownService()
    service.keep("video")
    expect(service.turndown('<video src="a.mp4"></video>')).toContain("<video")
  })

  test("remove drops elements entirely", () => {
    const service = new TurndownService()
    service.remove("nav")
    expect(service.turndown("<nav>menu</nav><p>body</p>")).toBe("body")
  })

  test("use installs plugins", () => {
    const service = new TurndownService()
    service.use((instance) => {
      instance.addRule("aside", { filter: "aside", replacement: (content) => `\n\nNOTE: ${content.trim()}\n\n` })
    })
    expect(service.turndown("<aside>hint</aside>")).toBe("NOTE: hint")
  })

  test("unsupported elements keep their content", () => {
    expect(turndown("<custom>text</custom>")).toBe("text")
  })

  test("options are exposed and mutable", () => {
    const service = new TurndownService({ bulletListMarker: "+" })
    expect(service.options.bulletListMarker).toBe("+")
    service.options.bulletListMarker = "*"
    expect(service.turndown("<ul><li>a</li></ul>")).toBe("* a")
  })
})

describe("metrics", () => {
  test("counts elements, rules and unsupported nodes", () => {
    const service = new TurndownService()
    service.turndown("<div><p>a <custom>b</custom></p><script>x</script></div>")
    const snapshot = service.metrics.snapshot()
    expect(snapshot.elements).toBeGreaterThan(2)
    expect(snapshot.rulesApplied).toBeGreaterThan(0)
    expect(snapshot.unsupported).toBeGreaterThan(0)
    expect(snapshot.durationMs).toBeGreaterThanOrEqual(0)
    service.metrics.reset()
    expect(service.metrics.snapshot().elements).toBe(0)
  })

  test("TurndownMetrics snapshot is defensive", () => {
    const metrics = new TurndownMetrics()
    metrics.elements = 2
    const snapshot = metrics.snapshot()
    snapshot.elements = 0
    expect(metrics.elements).toBe(2)
  })
})

describe("cleanup", () => {
  test("collapses blank lines and trims", () => {
    expect(cleanup("\n\n\na\n\n\n\nb\n\n")).toBe("a\n\nb")
  })

  test("defaultRules are exported for extension", () => {
    expect(Object.keys(defaultRules)).toContain("paragraph")
    expect(Object.keys(defaultRules)).toContain("table")
  })
})
