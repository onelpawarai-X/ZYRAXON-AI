// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import ignore, { Ignore, IgnoreError } from "../src/index.ts"

describe("basic patterns", () => {
  test("matches basenames at any depth", () => {
    const ig = ignore().add("*.log")
    expect(ig.ignores("a.log")).toBe(true)
    expect(ig.ignores("nested/deep/a.log")).toBe(true)
    expect(ig.ignores("a.log.txt")).toBe(false)
  })

  test("anchored patterns only match from the root", () => {
    const ig = ignore().add("/build")
    expect(ig.ignores("build")).toBe(true)
    expect(ig.ignores("build/output.js")).toBe(true)
    expect(ig.ignores("src/build")).toBe(false)
  })

  test("patterns containing a slash are anchored", () => {
    const ig = ignore().add("src/generated")
    expect(ig.ignores("src/generated")).toBe(true)
    expect(ig.ignores("src/generated/file.ts")).toBe(true)
    expect(ig.ignores("other/src/generated")).toBe(false)
  })

  test("directory-only patterns require a directory", () => {
    const ig = ignore().add("temp/")
    expect(ig.ignores("temp/")).toBe(true)
    expect(ig.ignores("temp/file.txt")).toBe(true)
    expect(ig.ignores("temp")).toBe(false)
    expect(ig.ignores("nested/temp/file")).toBe(true)
  })

  test("negation re-includes files", () => {
    const ig = ignore().add(["*.log", "!important.log"])
    expect(ig.ignores("debug.log")).toBe(true)
    expect(ig.ignores("important.log")).toBe(false)
    expect(ig.test("important.log")).toEqual({ ignored: false, unignored: true })
  })

  test("negation cannot resurrect files inside an ignored directory", () => {
    const ig = ignore().add(["build/", "!build/keep.txt"])
    expect(ig.ignores("build/drop.txt")).toBe(true)
    expect(ig.ignores("build/keep.txt")).toBe(true)
  })

  test("re-including the directory allows child negation", () => {
    const ig = ignore().add(["build/", "!build/", "build/*", "!build/keep.txt"])
    expect(ig.ignores("build/drop.txt")).toBe(true)
    expect(ig.ignores("build/keep.txt")).toBe(false)
  })
})

describe("advanced globs", () => {
  test("double star matches any depth", () => {
    const ig = ignore().add("docs/**/*.md")
    expect(ig.ignores("docs/a.md")).toBe(true)
    expect(ig.ignores("docs/a/b/c.md")).toBe(true)
    expect(ig.ignores("docs/a/b/c.txt")).toBe(false)
  })

  test("trailing double star matches everything inside", () => {
    const ig = ignore().add("logs/**")
    expect(ig.ignores("logs/a")).toBe(true)
    expect(ig.ignores("logs/a/b")).toBe(true)
    expect(ig.ignores("other/logs")).toBe(false)
  })

  test("character classes and question marks", () => {
    const ig = ignore().add(["file[0-9].txt", "data?.bin", "notes[!a].md"])
    expect(ig.ignores("file1.txt")).toBe(true)
    expect(ig.ignores("filex.txt")).toBe(false)
    expect(ig.ignores("data1.bin")).toBe(true)
    expect(ig.ignores("data12.bin")).toBe(false)
    expect(ig.ignores("notesb.md")).toBe(true)
    expect(ig.ignores("notesa.md")).toBe(false)
  })

  test("escaped magic characters are literal", () => {
    const ig = ignore().add(["\\!literal", "\\#hash", "star\\*"])
    expect(ig.ignores("!literal")).toBe(true)
    expect(ig.ignores("#hash")).toBe(true)
    expect(ig.ignores("star*")).toBe(true)
    expect(ig.ignores("starX")).toBe(false)
  })

  test("comments and blank lines are skipped", () => {
    const ig = ignore().add(["# comment", "", "*.tmp"])
    expect(ig.patterns).toEqual(["*.tmp"])
  })
})

describe("API", () => {
  test("filter and createFilter", () => {
    const ig = ignore().add("*.log")
    expect(ig.filter(["a.log", "a.txt", "b.log", "b.txt"])).toEqual(["a.txt", "b.txt"])
    const keep = ig.createFilter()
    expect(keep("a.log")).toBe(false)
    expect(keep("a.txt")).toBe(true)
  })

  test("checkIgnore reports the matching patterns", () => {
    const ig = ignore().add(["*.log", "!keep.log", "build/"])
    expect(ig.checkIgnore("a.log")).toEqual(["*.log"])
    expect(ig.checkIgnore("build/x")).toEqual(["build/"])
    expect(ig.checkIgnore("a.txt")).toBeNull()
  })

  test("unignore and clear remove rules", () => {
    const ig = ignore().add(["*.log", "*.tmp"])
    ig.unignore("*.log")
    expect(ig.ignores("a.log")).toBe(false)
    expect(ig.ignores("a.tmp")).toBe(true)
    ig.clear()
    expect(ig.ignores("a.tmp")).toBe(false)
    expect(ig.patterns).toEqual([])
  })

  test("ignorecase folds case", () => {
    const ig = ignore({ ignorecase: true }).add("*.LOG")
    expect(ig.ignores("a.log")).toBe(true)
    const sensitive = ignore().add("*.LOG")
    expect(sensitive.ignores("a.log")).toBe(false)
  })

  test("absolute paths throw unless allowed", () => {
    const ig = ignore().add("*.log")
    expect(() => ig.ignores("/etc/passwd")).toThrow(IgnoreError)
    const lenient = ignore({ allowRelativePaths: true }).add("etc/*.conf")
    expect(lenient.ignores("/etc/app.conf")).toBe(true)
  })

  test("normalises windows separators and dot segments", () => {
    const ig = ignore().add("build/")
    expect(ig.ignores("src\\build\\out.js")).toBe(true)
    expect(ig.ignores("./build/out.js")).toBe(true)
  })

  test("instances are chainable and typed", () => {
    const ig: Ignore = ignore().add("a").add(["b"])
    expect(ig.patterns).toEqual(["a", "b"])
  })
})
