// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { toHtml } from "@zyraxon-ai/own-commonmark"
import {
  checkExample,
  filterExamples,
  formatReport,
  getExample,
  runSpec,
  specExamples,
  specSections,
  specVersion,
} from "../src/index"

describe("spec corpus", () => {
  test("examples are unique and well formed", () => {
    const ids = new Set(specExamples.map((example) => example.id))
    expect(ids.size).toBe(specExamples.length)
    for (const example of specExamples) {
      expect(example.markdown.length).toBeGreaterThan(0)
      expect(example.html.length).toBeGreaterThan(0)
      expect(example.section.length).toBeGreaterThan(0)
    }
  })

  test("sections are derived from the corpus", () => {
    expect(specSections.length).toBeGreaterThan(10)
    expect(specSections).toContain("emphasis")
    expect(specSections).toContain("gfm tables")
  })

  test("getExample and filterExamples", () => {
    expect(getExample(1)?.section).toBe("thematic breaks")
    expect(getExample(9999)).toBeUndefined()
    expect(filterExamples((example) => example.section === "emphasis").length).toBeGreaterThan(3)
  })

  test("specVersion matches CommonMark", () => {
    expect(specVersion).toBe("0.31.2")
  })
})

describe("runSpec", () => {
  test("own-commonmark passes the whole corpus", () => {
    const report = runSpec(toHtml)
    if (report.failed.length > 0) console.error(formatReport(report))
    expect(report.failed).toEqual([])
    expect(report.passed).toBe(report.total)
    expect(report.passRate).toBe(1)
  })

  test("skipSections excludes examples", () => {
    const report = runSpec(toHtml, { skipSections: ["gfm tables", "gfm task lists"] })
    expect(report.skipped).toBeGreaterThan(0)
    expect(report.failed).toEqual([])
  })

  test("skipIds excludes examples", () => {
    const report = runSpec(toHtml, { skipIds: [1, 2] })
    expect(report.skipped).toBe(2)
  })

  test("a broken renderer is reported with actual output", () => {
    const report = runSpec(() => "")
    expect(report.passed).toBe(0)
    expect(report.failed.length).toBe(report.total)
    expect(report.failed[0]!.actual).toBe("")
  })

  test("checkExample flags mismatches", () => {
    const example = getExample(1)!
    expect(checkExample(example, toHtml).passed).toBe(true)
    const failing = checkExample(example, () => "<hr>")
    expect(failing.passed).toBe(false)
    expect(failing.actual).toBe("<hr>")
  })

  test("formatReport summarises and truncates", () => {
    const report = runSpec(() => "")
    const text = formatReport(report)
    expect(text).toContain("0/")
    expect(text).toContain("more failures")
  })
})
