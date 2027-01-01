// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  commonmark,
  commonmarkVersion,
  escapeUrl,
  escapeXml,
  findAll,
  parse,
  render,
  textContent,
  toHtml,
  walk,
  type CmNode,
} from "../src/index"

describe("AST shape", () => {
  test("parses a document with blocks", () => {
    const ast = parse("# Title\n\nParagraph\n\n- a\n- b")
    expect(ast.type).toBe("document")
    expect(ast.children.map((child) => child.type)).toEqual(["heading", "paragraph", "list"])
    const heading = ast.children[0]!
    expect(heading.type === "heading" && heading.level).toBe(1)
  })

  test("inline nodes are typed", () => {
    const ast = parse("**bold** and `code` and [l](/u)")
    const paragraph = ast.children[0]!
    const types = paragraph.children.map((child) => child.type)
    expect(types).toContain("strong")
    expect(types).toContain("code")
    expect(types).toContain("link")
  })

  test("lists record tightness and item tasks", () => {
    const loose = parse("- a\n\n- b").children[0]!
    expect(loose.type === "list" && loose.tight).toBe(false)
    const tight = parse("- a\n- b").children[0]!
    expect(tight.type === "list" && tight.tight).toBe(true)
    const task = parse("- [x] done").children[0]!
    const item = task.children[0]!
    expect(item.type === "item" && item.task).toBe(true)
    expect(item.type === "item" && item.checked).toBe(true)
  })

  test("code blocks keep info and literal", () => {
    const node = parse("```ts title=x\nconst a = 1\n```").children[0]!
    expect(node.type).toBe("code_block")
    if (node.type === "code_block") {
      expect(node.info).toBe("ts title=x")
      expect(node.literal).toBe("const a = 1")
      expect(node.fenced).toBe(true)
    }
  })

  test("tables expose alignment", () => {
    const table = parse("| a | b |\n| :-: | -: |\n| 1 | 2 |").children[0]!
    expect(table.type).toBe("table")
    if (table.type === "table") {
      expect(table.align).toEqual(["center", "right"])
      expect(table.children[0]!.children[0]!.type).toBe("table_cell")
    }
  })

  test("sourcepos advances across blocks", () => {
    const ast = parse("# a\n\n# b\n\n# c")
    const lines = ast.children.map((child) => child.sourcepos.start.line)
    expect(lines[0]).toBe(1)
    expect(lines[1]!).toBeGreaterThan(lines[0]!)
    expect(lines[2]!).toBeGreaterThan(lines[1]!)
  })

  test("gfm can be disabled", () => {
    const ast = parse("| a |\n| - |\n| 1 |", { gfm: false })
    expect(ast.children.some((child) => child.type === "table")).toBe(false)
    const strike = parse("~~x~~", { gfm: false }).children[0]!
    expect(strike.children[0]!.type).toBe("text")
  })
})

describe("walking", () => {
  test("walk visits entering and exiting", () => {
    const ast = parse("# a *b*")
    const events: string[] = []
    walk(ast, (node, entering) => {
      events.push(`${entering ? "+" : "-"}${node.type}`)
    })
    expect(events[0]).toBe("+document")
    expect(events).toContain("+emph")
    expect(events[events.length - 1]).toBe("-document")
  })

  test("walk can skip subtrees", () => {
    const ast = parse("- a\n- b")
    const visited: string[] = []
    walk(ast, (node, entering) => {
      if (entering) visited.push(node.type)
      if (node.type === "item") return false
    })
    expect(visited).toEqual(["document", "list", "item", "item"])
  })

  test("findAll returns nodes by type", () => {
    const ast = parse("# a\n\n# b\n\n## c")
    expect(findAll(ast, "heading")).toHaveLength(3)
  })

  test("textContent flattens inline nodes", () => {
    const ast = parse("hello **big** world")
    expect(textContent(ast)).toBe("hello big world")
  })
})

describe("rendering", () => {
  test("renders headings, paragraphs and emphasis", () => {
    expect(toHtml("# Hi\n\nA *b* **c**")).toBe("<h1>Hi</h1>\n<p>A <em>b</em> <strong>c</strong></p>\n")
  })

  test("renders code fences with a language class", () => {
    expect(toHtml("```js\nx\n```")).toBe('<pre><code class="language-js">x\n</code></pre>\n')
  })

  test("renders links and images with escaped urls", () => {
    expect(toHtml("[a](</my uri>)")).toBe('<p><a href="/my%20uri">a</a></p>\n')
    expect(toHtml("![a](/x.png)")).toBe('<p><img src="/x.png" alt="a" /></p>\n')
  })

  test("safe mode blanks dangerous urls", () => {
    expect(toHtml("[x](javascript:alert(1))", { safe: true })).toBe('<p><a href="">x</a></p>\n')
    expect(toHtml("![x](javascript:alert(1))", { safe: true })).toBe('<p><img src="" alt="x" /></p>\n')
    expect(toHtml("[x](javascript:alert(1))")).toContain("javascript:alert(1)")
  })

  test("sourcepos attributes are optional", () => {
    expect(toHtml("# a", { sourcepos: true })).toContain("data-sourcepos=")
    expect(toHtml("# a")).not.toContain("data-sourcepos=")
  })

  test("softbreak and hardbreak are configurable", () => {
    expect(toHtml("a\nb", { softbreak: " " })).toBe("<p>a b</p>\n")
    expect(toHtml("a  \nb", { hardbreak: "<br>" })).toBe("<p>a<br>b</p>\n")
  })

  test("render accepts an AST", () => {
    const ast = parse("**x**")
    expect(render(ast)).toBe("<p><strong>x</strong></p>\n")
  })

  test("escape helpers", () => {
    expect(escapeXml("<a> & \"b\"")).toBe("&lt;a&gt; &amp; &quot;b&quot;")
    expect(escapeUrl("a b")).toBe("a%20b")
  })

  test("html blocks are preserved verbatim", () => {
    expect(toHtml("<div>\n*x*\n</div>")).toBe("<div>\n*x*\n</div>\n")
  })

  test("thematic breaks and blockquotes", () => {
    expect(toHtml("---")).toBe("<hr />\n")
    expect(toHtml("> q")).toBe("<blockquote>\n<p>q</p>\n</blockquote>\n")
  })

  test("ordered lists keep their start", () => {
    expect(toHtml("4. four")).toBe('<ol start="4">\n<li>four</li>\n</ol>\n')
  })
})

describe("api", () => {
  test("commonmark namespace", () => {
    expect(commonmark.version).toBe(commonmarkVersion)
    expect(commonmark.toHtml("x")).toBe("<p>x</p>\n")
    expect(typeof commonmark.parse).toBe("function")
  })

  test("parse result is a plain object tree", () => {
    const ast = parse("- a")
    const json = JSON.parse(JSON.stringify(ast)) as CmNode
    expect(json.type).toBe("document")
  })
})
