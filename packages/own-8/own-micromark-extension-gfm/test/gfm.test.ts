// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { Marked } from "@zyraxon-ai/own-marked"
import { micromark, toHtml } from "@zyraxon-ai/own-micromark"
import {
  autolinkLiteral,
  filterTags,
  gfm,
  gfmConstructNames,
  gfmHtml,
  gfmMarked,
  gfmOptions,
  renderGfm,
  strikethrough,
  table,
  tagfilter,
  taskList,
} from "../src/index"

describe("constructs", () => {
  test("each construct has the gfm name", () => {
    expect(table().name).toBe("table")
    expect(strikethrough().name).toBe("strikethrough")
    expect(taskList().name).toBe("taskList")
    expect(autolinkLiteral().name).toBe("autolinkLiteral")
    expect(tagfilter().name).toBe("tagfilter")
  })

  test("gfm bundles all constructs", () => {
    const bundle = gfm()
    expect(bundle.extensions.map((extension) => extension.name)).toEqual([...gfmConstructNames])
    expect(bundle.html).toEqual(gfmHtml)
    expect(gfmHtml.clobberPrefix).toBe("user-content-")
    expect(gfmHtml.tagfilter).toBe(true)
  })

  test("gfmOptions enables micromark extensions", () => {
    const options = gfmOptions()
    expect(options.gfm).toBe(true)
    expect(options.extensions).toHaveLength(5)
  })
})

describe("filterTags", () => {
  test("escapes disallowed tags", () => {
    expect(filterTags("<script>x</script>")).toBe("&lt;script>x&lt;/script>")
    expect(filterTags("<iframe src=x>")).toBe("&lt;iframe src=x>")
    expect(filterTags("<style>")).toBe("&lt;style>")
  })

  test("keeps safe tags", () => {
    expect(filterTags("<div><b>x</b></div>")).toBe("<div><b>x</b></div>")
    expect(filterTags("<table><tr><td>x</td></tr></table>")).toBe("<table><tr><td>x</td></tr></table>")
  })

  test("is case insensitive and handles attributes", () => {
    expect(filterTags("<SCRIPT type=text/javascript>")).toBe("&lt;SCRIPT type=text/javascript>")
    expect(filterTags("<plaintext>")).toBe("&lt;plaintext>")
  })
})

describe("micromark integration", () => {
  test("tables are tokenized when gfm extensions are on", () => {
    const types = micromark("| a |\n| - |\n| 1 |", gfmOptions()).map(([, token]) => token.type)
    expect(types).toContain("table")
  })

  test("renderGfm renders tables, strikethrough and task lists", () => {
    const html = renderGfm("| a |\n| :- |\n| 1 |\n\n~~gone~~\n\n- [x] done")
    expect(html).toContain("<table>")
    expect(html).toContain("<del>gone</del>")
    expect(html).toContain('checked=""')
  })

  test("renderGfm filters script tags", () => {
    const html = renderGfm("<script>alert(1)</script>")
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script>")
  })

  test("literal autolinks are linked", () => {
    expect(renderGfm("see https://example.com/x")).toContain('<a href="https://example.com/x">')
  })

  test("tagfilter can be disabled on plain micromark", () => {
    expect(toHtml("<script>x</script>")).toContain("<script>")
  })
})

describe("marked integration", () => {
  test("gfmMarked filters html blocks", () => {
    const instance = new Marked()
    instance.use(gfmMarked())
    const html = instance.parse("<script>alert(1)</script>")
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script>")
  })

  test("gfmMarked keeps safe html", () => {
    const instance = new Marked()
    instance.use(gfmMarked())
    expect(instance.parse("<div>x</div>")).toContain("<div>x</div>")
  })

  test("marked's built-in gfm features still work", () => {
    const instance = new Marked()
    instance.use(gfmMarked())
    const html = instance.parse("~~a~~\n\n- [x] b\n\n| c |\n| - |\n| d |")
    expect(html).toContain("<del>a</del>")
    expect(html).toContain("checked")
    expect(html).toContain("<table>")
  })
})
