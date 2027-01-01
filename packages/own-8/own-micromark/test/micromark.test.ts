// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { compile, micromark, postprocess, tagfilter, toHtml, micromarkVersion, type MicromarkEvent } from "../src/index"

describe("events", () => {
  test("document wraps the token stream", () => {
    const events = micromark("# a")
    expect(events[0]![0]).toBe("enter")
    expect(events[0]![1].type).toBe("document")
    expect(events[events.length - 1]![0]).toBe("exit")
    expect(events[events.length - 1]![1].type).toBe("document")
  })

  test("enter and exit share the same token object", () => {
    const events = micromark("hello *world*")
    const enters = events.filter(([kind]) => kind === "enter")
    for (const [, token] of enters) {
      const exits = events.filter(([kind, other]) => kind === "exit" && other === token)
      expect(exits).toHaveLength(1)
    }
  })

  test("block token types match micromark names", () => {
    const types = micromark("# h\n\np\n\n- i\n\n> q\n\n```js\nx\n```").map(([, token]) => token.type)
    expect(types).toContain("atxHeading")
    expect(types).toContain("paragraph")
    expect(types).toContain("list")
    expect(types).toContain("listItem")
    expect(types).toContain("blockQuote")
    expect(types).toContain("codeFenced")
    expect(types).toContain("codeFlowValue")
  })

  test("inline token types", () => {
    const types = micromark("**a** *b* `c` ~~d~~ [e](/f) ![g](/h)").map(([, token]) => token.type)
    expect(types).toContain("strong")
    expect(types).toContain("emphasis")
    expect(types).toContain("codeText")
    expect(types).toContain("strikethrough")
    expect(types).toContain("link")
    expect(types).toContain("image")
    expect(types).toContain("data")
  })

  test("positions are absolute and ordered", () => {
    const events = micromark("# a\n\nb")
    const heading = events.find(([kind, token]) => kind === "enter" && token.type === "atxHeading")![1]
    expect(heading.start).toEqual({ line: 1, column: 1, offset: 0 })
    expect(heading.end.line).toBe(2)
    const paragraph = events.find(([kind, token]) => kind === "enter" && token.type === "paragraph")![1]
    expect(paragraph.start.line).toBe(3)
    expect(paragraph.start.offset).toBeGreaterThan(heading.start.offset)
  })

  test("link and image carry resource data", () => {
    const link = micromark("[a](/u \"t\")").find(([kind, token]) => kind === "enter" && token.type === "link")![1]
    expect(link.data).toMatchObject({ href: "/u", title: "t" })
    const image = micromark("![a](/i.png)").find(([kind, token]) => kind === "enter" && token.type === "image")![1]
    expect(image.data).toMatchObject({ href: "/i.png" })
  })

  test("task list items expose task data", () => {
    const item = micromark("- [x] done").find(([kind, token]) => kind === "enter" && token.type === "listItem")![1]
    expect(item.data).toMatchObject({ task: true, checked: true })
  })

  test("gfm can be disabled", () => {
    const types = micromark("| a |\n| - |\n| 1 |", { gfm: false }).map(([, token]) => token.type)
    expect(types).not.toContain("table")
  })

  test("postprocess returns a copy", () => {
    const events = micromark("x")
    const processed = postprocess(events)
    expect(processed).toEqual(events)
    expect(processed).not.toBe(events)
  })

  test("version constant", () => {
    expect(micromarkVersion).toMatch(/^\d+\.\d+\.\d+$/)
  })
})

describe("compile", () => {
  const render = (source: string, options = {}) => compile(micromark(source, options), options)

  test("headings and paragraphs", () => {
    expect(render("# a\n\nb *c*")).toBe("<h1>a</h1>\n<p>b <em>c</em></p>\n")
  })

  test("code fences carry the language", () => {
    expect(render("```ts\nconst x = 1\n```")).toBe('<pre><code class="language-ts">const x = 1\n</code></pre>\n')
  })

  test("tight and loose lists", () => {
    expect(render("- a\n- b")).toBe("<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n")
    expect(render("- a\n\n- b")).toBe("<ul>\n<li><p>a</p>\n</li>\n<li><p>b</p>\n</li>\n</ul>\n")
    expect(render("2. a")).toBe('<ol start="2">\n<li>a</li>\n</ol>\n')
  })

  test("nested lists", () => {
    expect(render("- a\n  - b")).toContain("<ul>\n<li>b</li>\n</ul>")
  })

  test("block quotes", () => {
    expect(render("> a\n>\n> b")).toBe("<blockquote>\n<p>a</p>\n<p>b</p>\n</blockquote>\n")
  })

  test("tables", () => {
    expect(render("| a |\n| :- |\n| 1 |")).toBe(
      '<table>\n<thead>\n<tr>\n<th align="left">a</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td align="left">1</td>\n</tr>\n</tbody>\n</table>\n',
    )
  })

  test("task lists", () => {
    expect(render("- [x] a\n- [ ] b")).toContain('<input type="checkbox" disabled="" checked="" />')
  })

  test("links, images and code spans", () => {
    expect(render("[a](/u)")).toBe('<p><a href="/u">a</a></p>\n')
    expect(render("![a](/i.png \"t\")")).toBe('<p><img src="/i.png" alt="a" title="t" /></p>\n')
    expect(render("`x`")).toBe("<p><code>x</code></p>\n")
  })

  test("hard and soft breaks", () => {
    expect(render("a  \nb")).toBe("<p>a<br />\nb</p>\n")
    expect(render("a\nb")).toBe("<p>a\nb</p>\n")
  })

  test("html flows and text", () => {
    expect(render("<div>x</div>")).toBe("<div>x</div>\n")
    expect(render("a <span>b</span>")).toBe("<p>a <span>b</span></p>\n")
  })

  test("allowDangerousHtml false escapes html", () => {
    expect(render("<div>x</div>", { allowDangerousHtml: false })).toBe("&lt;div&gt;x&lt;/div&gt;\n")
    expect(render("a <b>c</b>", { allowDangerousHtml: false })).toContain("&lt;b&gt;")
  })

  test("tagfilter escapes script tags", () => {
    expect(render("<script>alert(1)</script>", { tagfilter: true })).toContain("&lt;script>")
    expect(tagfilter("<iframe src=x>")).toBe("&lt;iframe src=x>")
    expect(tagfilter("<div>")).toBe("<div>")
  })

  test("thematic breaks", () => {
    expect(render("***")).toBe("<hr />\n")
  })
})

describe("toHtml", () => {
  test("round trips a mixed document", () => {
    const html = toHtml("# Title\n\n- **a**\n- `b`\n\n> quote")
    expect(html).toContain("<h1>Title</h1>")
    expect(html).toContain("<strong>a</strong>")
    expect(html).toContain("<code>b</code>")
    expect(html).toContain("<blockquote>")
  })

  test("compile accepts hand-written events", () => {
    const events: MicromarkEvent[] = [
      ["enter", { type: "document", start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 1, offset: 0 } }],
      ["enter", { type: "paragraph", start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 2, offset: 1 } }],
      ["enter", { type: "data", start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 2, offset: 1 }, content: "<x>" }],
      ["exit", { type: "data", start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 2, offset: 1 }, content: "<x>" }],
      ["exit", { type: "paragraph", start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 2, offset: 1 } }],
      ["exit", { type: "document", start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 1, offset: 0 } }],
    ]
    expect(compile(events)).toBe("<p>&lt;x&gt;</p>\n")
  })
})
