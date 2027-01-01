// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  escapeHtml,
  katex,
  MathMetrics,
  parse,
  ParseError,
  render,
  renderToResult,
  renderToString,
  supportedCommands,
} from "../src/index"

describe("renderToString", () => {
  test("emits a katex wrapper with HTML and MathML", () => {
    const html = renderToString("x^2")
    expect(html).toContain('<span class="katex">')
    expect(html).toContain("katex-mathml")
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain("<math")
  })

  test("display mode adds the display wrapper", () => {
    const html = renderToString("\\frac{1}{2}", { displayMode: true })
    expect(html).toContain('class="katex-display"')
  })

  test("html-only and mathml-only outputs", () => {
    expect(renderToString("a+b", { output: "html" })).not.toContain("<math")
    const mathml = renderToString("a+b", { output: "mathml" })
    expect(mathml.startsWith("<math")).toBe(true)
    expect(mathml).toContain("<mo>+</mo>")
    expect(mathml).toContain('annotation encoding="application/x-tex"')
  })

  test("fractions carry numerator and denominator", () => {
    const html = renderToString("\\frac{a}{b}", { output: "html" })
    expect(html).toContain("mfrac-num")
    expect(html).toContain("mfrac-den")
    expect(html).toContain("frac-line")
  })

  test("square roots with and without an index", () => {
    expect(renderToString("\\sqrt{x}", { output: "html" })).toContain("sqrt-sign")
    const withIndex = renderToString("\\sqrt[3]{x}", { output: "mathml" })
    expect(withIndex).toContain("<mroot>")
  })

  test("scripts render sup and sub", () => {
    const both = renderToString("x_i^2", { output: "html" })
    expect(both).toContain("msupsub-sup")
    expect(both).toContain("msupsub-sub")
    expect(both).toContain("msupsub-both")
    const mathml = renderToString("x_i^2", { output: "mathml" })
    expect(mathml).toContain("<msubsup>")
  })

  test("greek letters and relations map to unicode", () => {
    const html = renderToString("\\alpha \\le \\beta", { output: "html" })
    expect(html).toContain("α")
    expect(html).toContain("≤")
    expect(html).toContain("β")
  })

  test("big operators become mop nodes", () => {
    const html = renderToString("\\sum_{i=0}^{n} i", { output: "html" })
    expect(html).toContain("mop")
    expect(html).toContain("∑")
  })

  test("text groups escape HTML", () => {
    const html = renderToString("\\text{<script>alert(1)</script>}", { output: "html" })
    expect(html).not.toContain("<script>")
    expect(html).toContain("&lt;script&gt;")
  })

  test("left/right delimiters are preserved", () => {
    const html = renderToString("\\left(\\frac{a}{b}\\right]", { output: "html" })
    expect(html).toContain("delimsizing left")
    expect(html).toContain("delimsizing right")
  })

  test("matrices and cases build tables", () => {
    const matrix = renderToString("\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}", { output: "html" })
    expect(matrix).toContain("mtable")
    expect(matrix).toContain("mtr")
    expect(matrix.match(/mtd/g)?.length).toBe(4)
    const cases = renderToString("\\begin{cases} x & x>0 \\\\ 0 & \\text{else} \\end{cases}", { output: "html" })
    expect(cases).toContain("mtable")
  })

  test("array column alignment is honoured", () => {
    const html = renderToString("\\begin{array}{lr} a & b \\end{array}", { output: "html" })
    expect(html).toContain("text-align:left")
    expect(html).toContain("text-align:right")
  })

  test("spacing commands become mspace", () => {
    const html = renderToString("a\\quad b\\,c", { output: "html" })
    expect(html).toContain('class="mspace"')
    expect(html).toContain("1em")
  })

  test("accents wrap their body", () => {
    const html = renderToString("\\hat{x}", { output: "html" })
    expect(html).toContain("accent")
    expect(renderToString("\\hat{x}", { output: "mathml" })).toContain("<mover")
  })

  test("colors and styling", () => {
    expect(renderToString("\\textcolor{red}{x}", { output: "html" })).toContain("color:red")
    expect(renderToString("\\mathbb{R}", { output: "mathml" })).toContain('mathvariant="double-struck"')
  })

  test("macros expand with a limit", () => {
    expect(renderToString("\\R", { output: "html", macros: { "\\R": "\\mathbb{R}" } })).toContain("mord")
    expect(() =>
      renderToString("\\loop", { output: "html", macros: { "\\loop": "\\loop" }, maxExpand: 10 }),
    ).toThrow(ParseError)
  })

  test("throwOnError=false renders a katex-error span", () => {
    const html = renderToString("\\frac{a}", { throwOnError: false })
    expect(html).toContain("katex-error")
    expect(html).toContain("color:#cc0000")
    expect(html).toContain("title=")
  })

  test("throwOnError defaults to throwing", () => {
    expect(() => renderToString("\\frac{a}")).toThrow(ParseError)
  })

  test("unknown commands warn by default and fail in strict mode", () => {
    const metrics = new MathMetrics()
    renderToString("\\notacommand", { metrics, output: "html" })
    expect(metrics.snapshot().warnings).toBe(1)
    expect(() => renderToString("\\notacommand", { strict: "error" })).toThrow(ParseError)
    const quiet = new MathMetrics()
    renderToString("\\notacommand", { metrics: quiet, strict: "ignore", output: "html" })
    expect(quiet.snapshot().warnings).toBe(0)
  })

  test("strict can be a function", () => {
    const codes: string[] = []
    renderToString("\\nope", {
      strict: (code) => {
        codes.push(code)
        return "ignore"
      },
      output: "html",
    })
    expect(codes).toEqual(["unknownSymbol"])
  })
})

describe("metrics", () => {
  test("counts expressions, nodes and time", () => {
    const metrics = new MathMetrics()
    renderToString("a + b", { metrics })
    const snapshot = metrics.snapshot()
    expect(snapshot.expressions).toBe(1)
    expect(snapshot.nodes).toBeGreaterThan(2)
    expect(snapshot.errors).toBe(0)
    expect(snapshot.durationMs).toBeGreaterThanOrEqual(0)
    metrics.reset()
    expect(metrics.snapshot().nodes).toBe(0)
  })

  test("counts errors when errors are not thrown", () => {
    const metrics = new MathMetrics()
    renderToString("\\frac{a}", { metrics, throwOnError: false })
    expect(metrics.snapshot().errors).toBe(1)
  })
})

describe("AST", () => {
  test("parse produces typed nodes", () => {
    const tree = parse("\\frac{a}{b} + x^2")
    expect(tree[0]!.type).toBe("frac")
    expect(tree.some((node) => node.type === "supsub")).toBe(true)
  })

  test("parse errors carry a position", () => {
    try {
      parse("\\frac{a}{b")
      throw new Error("expected failure")
    } catch (error) {
      expect(error).toBeInstanceOf(ParseError)
      expect((error as ParseError).position).toBeGreaterThanOrEqual(0)
    }
  })

  test("renderToResult exposes tree, html and mathml", () => {
    const result = renderToResult("x")
    expect(result.tree).toHaveLength(1)
    expect(result.html).toContain("mathnormal")
    expect(result.mathml).toContain("<mi>x</mi>")
  })

  test("render writes into an innerHTML sink", () => {
    const sink = { innerHTML: "" }
    render("a", sink)
    expect(sink.innerHTML).toContain("katex")
  })
})

describe("helpers", () => {
  test("escapeHtml escapes the five entities", () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#x27;")
  })

  test("supportedCommands lists core commands", () => {
    const commands = supportedCommands()
    expect(commands).toContain("frac")
    expect(commands).toContain("alpha")
    expect(commands).toContain("sqrt")
  })

  test("katex namespace mirrors the module", () => {
    expect(katex.renderToString("x")).toContain("katex")
    expect(katex.version).toBe("1.0.0")
  })
})
