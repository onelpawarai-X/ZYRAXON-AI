// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  Lexer,
  Marked,
  MarkdownMetrics,
  MarkdownStream,
  marked,
  parse,
  parseInline,
  Renderer,
  slugify,
  smartypants,
  use,
} from "../src/index"

describe("block rendering", () => {
  test("atx headings with generated ids", () => {
    expect(parse("# Title")).toBe('<h1 id="title">Title</h1>\n')
    expect(parse("## Sub ###")).toBe('<h2 id="sub">Sub</h2>\n')
  })

  test("duplicate heading ids are deduplicated", () => {
    expect(parse("# A\n\n# A")).toBe('<h1 id="a">A</h1>\n<h1 id="a-1">A</h1>\n')
  })

  test("headerIds and headerPrefix options", () => {
    expect(parse("# Title", { headerIds: false })).toBe("<h1>Title</h1>\n")
    expect(parse("# Title", { headerPrefix: "docs-" })).toBe('<h1 id="docs-title">Title</h1>\n')
  })

  test("setext headings", () => {
    expect(parse("Title\n=====")).toBe('<h1 id="title">Title</h1>\n')
    expect(parse("Sub\n---")).toBe('<h2 id="sub">Sub</h2>\n')
  })

  test("paragraphs and line joining", () => {
    expect(parse("one\ntwo")).toBe("<p>one\ntwo</p>\n")
  })

  test("thematic breaks", () => {
    expect(parse("---")).toBe("<hr>\n")
    expect(parse("***", { xhtml: true })).toBe("<hr/>\n")
  })

  test("fenced code blocks keep the language and info", () => {
    expect(parse("```ts\nconst x = 1\n```")).toBe('<pre><code class="language-ts">const x = 1\n</code></pre>\n')
    expect(parse("```js title=x\ncode\n```")).toContain('class="language-js"')
  })

  test("unclosed fences run to the end of the document", () => {
    expect(parse("```ts\nconst x = 1")).toContain("const x = 1")
  })

  test("indented code blocks", () => {
    expect(parse("    const x = 1")).toBe("<pre><code>const x = 1\n</code></pre>\n")
  })

  test("blockquotes nest", () => {
    expect(parse("> quote")).toBe("<blockquote>\n<p>quote</p>\n</blockquote>\n")
    expect(parse("> outer\n> > inner")).toContain("<blockquote>")
    expect(parse("> quote\n>\n> more")).toContain("<p>more</p>")
  })

  test("blockquote lazy continuation", () => {
    expect(parse("> quoted\ncontinued")).toContain("quoted\ncontinued")
  })

  test("lists: tight, nested, ordered start and loose", () => {
    expect(parse("- a\n- b")).toBe("<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n")
    expect(parse("- a\n  - b")).toBe("<ul>\n<li>a<ul>\n<li>b</li>\n</ul></li>\n</ul>\n")
    expect(parse("3. c")).toBe('<ol start="3">\n<li>c</li>\n</ol>\n')
    expect(parse("- a\n\n- b")).toContain("<p>a</p>")
  })

  test("task list items", () => {
    const html = parse("- [x] done\n- [ ] todo")
    expect(html).toContain('checked disabled type="checkbox"')
    expect(html).toContain("done")
  })

  test("tables with alignment", () => {
    const html = parse("| a | b | c |\n| :- | :-: | -: |\n| 1 | 2 | 3 |")
    expect(html).toContain('<th align="left">a</th>')
    expect(html).toContain('<th align="center">b</th>')
    expect(html).toContain('<th align="right">c</th>')
    expect(html).toContain("<tbody>")
  })

  test("gfm can be disabled", () => {
    const html = parse("| a |\n| - |\n| 1 |", { gfm: false })
    expect(html).not.toContain("<table>")
  })

  test("html blocks pass through", () => {
    expect(parse("<div class=\"x\">hi</div>")).toBe('<div class="x">hi</div>\n')
  })

  test("html blocks can be sanitized", () => {
    expect(parse("<div onclick=\"x\">hi</div>", { sanitize: (html) => html.replace(/onclick="[^"]*"/, "") })).toBe(
      '<div >hi</div>\n',
    )
  })
})

describe("inline rendering", () => {
  test("emphasis and strong", () => {
    expect(parseInline("**bold**")).toBe("<strong>bold</strong>")
    expect(parseInline("*em*")).toBe("<em>em</em>")
    expect(parseInline("__bold__")).toBe("<strong>bold</strong>")
    expect(parseInline("_em_")).toBe("<em>em</em>")
    expect(parseInline("~~gone~~")).toBe("<del>gone</del>")
  })

  test("underscores inside words are literal", () => {
    expect(parseInline("snake_case_name")).toBe("snake_case_name")
  })

  test("code spans", () => {
    expect(parseInline("`code`")).toBe("<code>code</code>")
    expect(parseInline("``a ` b``")).toBe("<code>a ` b</code>")
  })

  test("links, titles and images", () => {
    expect(parseInline("[text](https://x.test)")).toBe('<a href="https://x.test">text</a>')
    expect(parseInline('[text](https://x.test "t")')).toBe('<a href="https://x.test" title="t">text</a>')
    expect(parseInline("![alt](a.png)")).toBe('<img src="a.png" alt="alt">')
  })

  test("reference links resolve definitions", () => {
    expect(parse("[text][id]\n\n[id]: https://x.test \"t\"")).toBe('<p><a href="https://x.test" title="t">text</a></p>\n')
    expect(parse("[id]\n\n[id]: https://x.test")).toBe('<p><a href="https://x.test">id</a></p>\n')
  })

  test("autolinks and bare urls", () => {
    expect(parseInline("<https://x.test>")).toBe('<a href="https://x.test">https://x.test</a>')
    expect(parseInline("<a@b.co>")).toBe('<a href="mailto:a@b.co">a@b.co</a>')
    expect(parseInline("see https://x.test now")).toContain('<a href="https://x.test">')
  })

  test("hard and soft breaks", () => {
    expect(parse("a  \nb")).toBe("<p>a<br>\nb</p>\n")
    expect(parse("a\nb", { breaks: true })).toBe("<p>a<br>\nb</p>\n")
    expect(parse("a\nb")).toBe("<p>a\nb</p>\n")
  })

  test("escapes HTML in text", () => {
    expect(parseInline("5 < 6 & 7 > 3")).toBe("5 &lt; 6 &amp; 7 &gt; 3")
  })

  test("backslash escapes", () => {
    expect(parseInline("\\*not em\\*")).toBe("*not em*")
  })

  test("inline html is preserved", () => {
    expect(parseInline("a <span class=\"x\">b</span>")).toBe('a <span class="x">b</span>')
  })

  test("baseUrl prefixes relative links", () => {
    expect(parseInline("[a](docs/x)", { baseUrl: "https://x.test/" })).toContain('href="https://x.test/docs/x"')
    expect(parseInline("[a](https://y.test)", { baseUrl: "https://x.test/" })).toContain('href="https://y.test"')
  })
})

describe("options", () => {
  test("smartypants transforms punctuation", () => {
    expect(smartypants("\"quoted\" -- and ...")).toBe("“quoted” – and …")
    expect(parseInline("\"quoted\"", { smartypants: true })).toBe("“quoted”")
  })

  test("xhtml output", () => {
    expect(parse("a  \nb", { xhtml: true })).toContain("<br/>")
  })

  test("slugify normalises headings", () => {
    expect(slugify("Hello, World! 2")).toBe("hello-world-2")
    expect(slugify("  --x--  ")).toBe("x")
  })
})

describe("extensions", () => {
  test("inline extension tokenizes custom syntax", () => {
    const instance = new Marked()
    instance.use({
      name: "highlight",
      level: "inline",
      start: (src) => src.indexOf("=="),
      tokenizer(src) {
        const match = /^==([^=]+)==/.exec(src)
        if (!match) return undefined
        return { type: "highlight", raw: match[0], text: match[1]! }
      },
      renderer: (token) => `<mark>${token.text}</mark>`,
    })
    expect(instance.parse("a ==b== c")).toBe("<p>a <mark>b</mark> c</p>\n")
  })

  test("block extension tokenizes custom blocks", () => {
    const instance = new Marked()
    instance.use({
      name: "note",
      level: "block",
      start: (src) => (src.startsWith(":::note") ? 0 : undefined),
      tokenizer(src) {
        const match = /^:::note\n([\s\S]*?)\n:::\n?/.exec(src)
        if (!match) return undefined
        return { type: "note", raw: match[0], text: match[1]!, tokens: [] }
      },
      renderer: (token) => `<aside class="note">${token.text}</aside>\n`,
    })
    expect(instance.parse(":::note\nhello\n:::")).toBe('<aside class="note">hello</aside>\n')
  })

  test("renderer overrides via the renderer map", () => {
    const instance = new Marked()
    instance.use({ renderer: { code: (token) => `<highlight>${token.text}</highlight>\n` } })
    expect(instance.parse("```\nx\n```")).toBe("<highlight>x</highlight>\n")
  })

  test("extensions can be registered through the module-level singleton", () => {
    use({ renderer: { hr: () => "<hr class=\"fancy\">\n" } })
    expect(marked.parse("---")).toContain("fancy")
    use({ renderer: { hr: () => "<hr>\n" } })
    expect(marked.parse("---")).toBe("<hr>\n")
  })

  test("highlight option renders code", () => {
    const html = parse("```js\nconst x = 1\n```", { highlight: (code) => `<em>${code}</em>` })
    expect(html).toBe('<pre><code class="language-js"><em>const x = 1</em></code></pre>\n')
  })
})

describe("lexer and walker", () => {
  test("lexer returns a token list with links", () => {
    const lexer = new Lexer({ gfm: true } as never)
    const tokens = lexer.lex("[a]\n\n[a]: /x")
    expect(tokens.some((token) => token.type === "paragraph")).toBe(true)
    expect(tokens.links["a"]).toEqual({ href: "/x", title: null })
  })

  test("walkTokens visits nested tokens", () => {
    const instance = new Marked()
    const types: string[] = []
    instance.walkTokens("# h\n\n- a\n- b", (token) => types.push(token.type))
    expect(types).toContain("heading")
    expect(types).toContain("list")
    expect(types).toContain("list_item")
    expect(types).toContain("text")
  })

  test("parser accepts a token list", () => {
    const instance = new Marked()
    const tokens = instance.lexer("**bold**")
    expect(instance.parser(tokens)).toBe("<p><strong>bold</strong></p>\n")
  })

  test("Renderer is exported and reusable", () => {
    const renderer = new Renderer({ gfm: true } as never)
    expect(renderer.render([{ type: "paragraph", raw: "x", tokens: [{ type: "text", raw: "x", text: "x" }] }])).toBe(
      "<p>x</p>\n",
    )
  })
})

describe("metrics", () => {
  test("counts blocks, inlines, links and time", () => {
    const metrics = new MarkdownMetrics()
    const instance = new Marked({}, metrics)
    instance.parse("# h\n\n- a\n\n[a]: /x\n\n**b**")
    const snapshot = metrics.snapshot()
    expect(snapshot.blocks).toBeGreaterThan(2)
    expect(snapshot.inlines).toBeGreaterThan(0)
    expect(snapshot.links).toBe(1)
    expect(snapshot.durationMs).toBeGreaterThanOrEqual(0)
    metrics.reset()
    expect(metrics.snapshot().blocks).toBe(0)
  })

  test("stream writes are counted", () => {
    const metrics = new MarkdownMetrics()
    const instance = new Marked({}, metrics)
    const stream = new MarkdownStream(instance)
    stream.write("# a\n\n")
    stream.write("b")
    expect(metrics.snapshot().streamWrites).toBe(2)
  })
})

describe("streaming", () => {
  test("stable boundary stops at the last blank line", () => {
    const instance = new Marked()
    const stream = new MarkdownStream(instance)
    const chunk = stream.write("# Title\n\nfirst para\n\nsecond")
    expect(chunk.stableHtml).toContain("<h1")
    expect(chunk.stableHtml).toContain("first para")
    expect(chunk.unstableHtml).toContain("second")
    expect(chunk.pending).toBe(true)
  })

  test("does not treat blank lines inside fences as stable", () => {
    const instance = new Marked()
    const stream = new MarkdownStream(instance)
    const chunk = stream.write("```ts\nconst a = 1\n\nconst b = 2\n")
    expect(chunk.stableHtml).toBe("")
    expect(chunk.unstableHtml).toContain("const a = 1")
  })

  test("end flushes everything", () => {
    const instance = new Marked()
    const stream = new MarkdownStream(instance)
    stream.write("# a\n\nb")
    const final = stream.end()
    expect(final.stableHtml).toBe(instance.parse("# a\n\nb"))
    expect(final.pending).toBe(false)
  })

  test("incremental chunks converge to the full parse", () => {
    const instance = new Marked()
    const source = "# Title\n\nA paragraph with **bold**.\n\n- one\n- two\n\n```js\ncode()\n```\n"
    const stream = new MarkdownStream(instance)
    for (const char of source) stream.write(char)
    expect(stream.end().html).toBe(instance.parse(source))
  })
})
