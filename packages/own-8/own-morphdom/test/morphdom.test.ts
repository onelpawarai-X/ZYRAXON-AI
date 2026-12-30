// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  createDocument,
  DomElement,
  DomText,
  morph,
  MorphMetrics,
  morphdom,
  morphHtml,
  parseFragment,
  serializeNode,
} from "../src/index"

const parse = (html: string): DomElement => parseFragment(html).find((node) => node instanceof DomElement) as DomElement

describe("built-in DOM", () => {
  test("parses and serializes fragments", () => {
    const nodes = parseFragment('<p class="a">hi <b>there</b></p><!-- note -->')
    expect(nodes).toHaveLength(2)
    expect(nodes.map(serializeNode).join("")).toBe('<p class="a">hi <b>there</b></p><!-- note -->')
  })

  test("decodes entities and escapes on output", () => {
    const element = parse("<p title=\"a&amp;b\">&lt;x&gt;</p>")
    expect(element.getAttribute("title")).toBe("a&b")
    expect(element.innerHTML).toBe("&lt;x&gt;")
    expect(element.textContent).toBe("<x>")
  })

  test("document helpers", () => {
    const document = createDocument()
    const div = document.createElement("div")
    div.appendChild(document.createTextNode("text"))
    document.body.appendChild(div)
    expect(document.body.innerHTML).toBe("<div>text</div>")
    expect(document.body.querySelectorAll("div")).toHaveLength(1)
    expect(div.querySelectorAll("span")).toHaveLength(0)
  })

  test("void tags serialize without a closing tag", () => {
    expect(serializeNode(parse("<div><img src=x><br></div>"))).toBe("<div><img src=\"x\"><br></div>")
  })
})

describe("morph", () => {
  test("updates text in place", () => {
    const from = parse("<p>before</p>")
    const textNode = from.firstChild
    morph(from, parse("<p>after</p>"))
    expect(from.innerHTML).toBe("after")
    expect(from.firstChild).toBe(textNode)
  })

  test("syncs attributes in both directions", () => {
    const from = parse('<div class="a" data-old="1"></div>')
    morph(from, parse('<div class="b" data-new="2"></div>'))
    expect(from.getAttribute("class")).toBe("b")
    expect(from.getAttribute("data-new")).toBe("2")
    expect(from.hasAttribute("data-old")).toBe(false)
  })

  test("replaces nodes when the tag changes", () => {
    const from = parse("<div><span>a</span></div>")
    morph(from, parse("<div><b>a</b></div>"))
    expect(from.innerHTML).toBe("<b>a</b>")
  })

  test("reuses unkeyed children by position", () => {
    const from = parse("<ul><li>one</li><li>two</li></ul>")
    const firstLi = from.childNodes[0]
    morph(from, parse("<ul><li>ONE</li><li>two</li></ul>"))
    expect(from.childNodes[0]).toBe(firstLi)
    expect(from.innerHTML).toBe("<li>ONE</li><li>two</li>")
  })

  test("keeps identity for keyed children across reorders", () => {
    const from = parse('<ul><li id="a">A</li><li id="b">B</li><li id="c">C</li></ul>')
    const [a, b, c] = from.childNodes as DomElement[]
    morph(from, parse('<ul><li id="c">C</li><li id="a">A</li><li id="b">B</li></ul>'))
    const order = from.childNodes.map((node) => (node as DomElement).getAttribute("id"))
    expect(order).toEqual(["c", "a", "b"])
    expect(from.childNodes).toContain(a)
    expect(from.childNodes).toContain(b)
    expect(from.childNodes).toContain(c)
  })

  test("adds and removes keyed children", () => {
    const from = parse('<ul><li id="a">A</li><li id="b">B</li></ul>')
    const metrics = new MorphMetrics()
    morph(from, parse('<ul><li id="a">A</li><li id="c">C</li></ul>'), { metrics })
    expect(from.innerHTML).toBe('<li id="a">A</li><li id="c">C</li>')
    const snapshot = metrics.snapshot()
    expect(snapshot.added).toBe(1)
    expect(snapshot.removed).toBe(1)
  })

  test("supports a custom key function", () => {
    const from = parse("<ul><li data-k=1>one</li><li data-k=2>two</li></ul>")
    const first = from.childNodes[0]
    morph(from, parse("<ul><li data-k=2>two</li><li data-k=1>one</li></ul>"), {
      getNodeKey: (node) => (node instanceof DomElement ? node.getAttribute("data-k") ?? undefined : undefined),
    })
    expect(from.childNodes[1]).toBe(first)
  })

  test("syncs form properties", () => {
    const from = parse('<input type="text" value="old">') as DomElement
    const to = parse('<input type="text" value="new">') as DomElement
    to.checked = true
    morph(from, to)
    expect(from.value).toBe("new")
    expect(from.checked).toBe(true)
  })

  test("childrenOnly morphs the children", () => {
    const from = parse("<div><p>old</p></div>")
    morph(from, parse("<section><p>new</p><p>extra</p></section>"), { childrenOnly: true })
    expect(from.tagName).toBe("div")
    expect(from.innerHTML).toBe("<p>new</p><p>extra</p>")
  })

  test("accepts HTML strings", () => {
    const from = parse("<div><p>old</p></div>")
    morph(from, "<div><p>new</p></div>")
    expect(from.innerHTML).toBe("<p>new</p>")
  })

  test("morphHtml returns the resulting markup", () => {
    expect(morphHtml("<div><p>old</p></div>", "<div><p>new</p><span>x</span></div>")).toBe(
      "<div><p>new</p><span>x</span></div>",
    )
  })
})

describe("hooks", () => {
  test("onBeforeElUpdated can skip a subtree", () => {
    const from = parse('<div><p class="keep">old</p><p>old</p></div>')
    let skipped = false
    morph(from, parse('<div><p class="keep">new</p><p>new</p></div>'), {
      onBeforeElUpdated: (fromEl) => {
        if (fromEl.className === "keep") {
          skipped = true
          return false
        }
        return true
      },
    })
    expect(skipped).toBe(true)
    expect(from.innerHTML).toBe('<p class="keep">old</p><p>new</p>')
  })

  test("onBeforeNodeDiscarded can keep nodes", () => {
    const from = parse("<div><p>keep me</p><p>drop</p></div>")
    morph(from, parse("<div><p>keep me</p></div>"), {
      onBeforeNodeDiscarded: (node) => (node instanceof DomElement && node.textContent === "drop" ? false : undefined),
    })
    expect(from.querySelectorAll("p")).toHaveLength(2)
  })

  test("onNodeAdded and onNodeDiscarded fire", () => {
    const added: string[] = []
    const discarded: string[] = []
    const from = parse("<div><p>old</p></div>")
    morph(from, parse("<div><span>new</span></div>"), {
      onNodeAdded: (node) => added.push(node instanceof DomElement ? node.tagName : "text"),
      onNodeDiscarded: (node) => discarded.push(node instanceof DomElement ? node.tagName : "text"),
    })
    expect(added).toContain("span")
    expect(discarded).toContain("p")
  })

  test("onElUpdated fires for updated elements", () => {
    const updated: string[] = []
    const from = parse("<div><p>old</p></div>")
    morph(from, parse("<div><p>new</p></div>"), { onElUpdated: (element) => updated.push(element.tagName) })
    expect(updated).toContain("p")
  })
})

describe("metrics", () => {
  test("counts added, removed, updated and skipped nodes", () => {
    const metrics = new MorphMetrics()
    const from = parse('<div class="old"><p id="a">a</p><p>b</p></div>')
    morph(from, parse('<div class="new"><p id="a">A</p><p>c</p><span>d</span></div>'), { metrics })
    const snapshot = metrics.snapshot()
    expect(snapshot.updated).toBeGreaterThan(0)
    expect(snapshot.added).toBeGreaterThan(0)
    expect(snapshot.attributes).toBeGreaterThan(0)
    metrics.reset()
    expect(metrics.snapshot().updated).toBe(0)
  })

  test("morphdom alias behaves like morph", () => {
    const from = parse("<p>a</p>")
    morphdom(from, parse("<p>b</p>"))
    expect(from.innerHTML).toBe("b")
  })
})
