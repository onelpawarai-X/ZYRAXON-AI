// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { Marked } from "@zyraxon-ai/own-marked"
import { katexExtension, renderMarkedKatex } from "../src/index"

const markdown = (options = {}) => {
  const instance = new Marked()
  instance.use(katexExtension(options))
  return (src: string) => instance.parse(src)
}

describe("inline math", () => {
  test("renders dollar delimited math", () => {
    const html = markdown()("The value $x^2$ is positive.")
    expect(html).toContain('class="math math-inline"')
    expect(html).toContain("katex")
    expect(html).toContain("The value ")
  })

  test("supports bracket delimiters", () => {
    const html = markdown()("Area \\(\\pi r^2\\) here")
    expect(html).toContain("math-inline")
    expect(html).toContain("π")
  })

  test("leaves currency amounts alone", () => {
    const html = markdown()("It costs $5 and $10 today.")
    expect(html).not.toContain("katex")
    expect(html).toContain("$5 and $10")
  })

  test("does not match across newlines", () => {
    const html = markdown()("a $x\nb$ c")
    expect(html).not.toContain("katex")
  })
})

describe("block math", () => {
  test("renders display math", () => {
    const html = markdown()("$$\n\\frac{a}{b}\n$$")
    expect(html).toContain('class="math math-display"')
    expect(html).toContain("mfrac")
  })

  test("supports bracket display delimiters", () => {
    const html = markdown()("\\[\n\\sum_{i=1}^n i\n\\]")
    expect(html).toContain("math-display")
    expect(html).toContain("∑")
  })

  test("inline double dollars render as display", () => {
    const html = markdown()("before $$a+b$$ after")
    expect(html).toContain("math-display")
  })
})

describe("options", () => {
  test("throwOnError false keeps an error span", () => {
    const html = markdown({ throwOnError: false })("$\\frac{a}$")
    expect(html).toContain("katex-error")
  })

  test("custom class names", () => {
    const html = markdown({ className: "tex" })("$x$")
    expect(html).toContain('class="tex math-inline"')
  })

  test("macros are forwarded", () => {
    const html = markdown({ macros: { "\\R": "\\mathbb{R}" } })("$\\R$")
    expect(html).toContain("mord")
  })

  test("renderMarkedKatex renders standalone math", () => {
    expect(renderMarkedKatex("x^2", true)).toContain("math-display")
    expect(renderMarkedKatex("x^2")).toContain("math-inline")
  })
})
