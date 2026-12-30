// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import minimatch, {
  GLOBSTAR,
  Minimatch,
  braceExpand,
  escape,
  filter,
  hasMagic,
  makeRe,
  match,
  unescape,
} from "../src/index.ts"

const m = (pattern: string, path: string, options = {}): boolean => new Minimatch(pattern, options).match(path)

describe("star and globstar", () => {
  test("single star stays within a segment", () => {
    expect(m("*.js", "a.js")).toBe(true)
    expect(m("*.js", "a/b.js")).toBe(false)
    expect(m("a*b", "axxb")).toBe(true)
    expect(m("a*b", "a/b")).toBe(false)
  })

  test("question mark matches one non-separator character", () => {
    expect(m("a?c", "abc")).toBe(true)
    expect(m("a?c", "a/c")).toBe(false)
    expect(m("a?c", "ac")).toBe(false)
  })

  test("globstar matches zero or more segments", () => {
    expect(m("**/*.js", "a.js")).toBe(true)
    expect(m("**/*.js", "a/b/c.js")).toBe(true)
    expect(m("a/**/b", "a/b")).toBe(true)
    expect(m("a/**/b", "a/x/y/b")).toBe(true)
    expect(m("a/**/b", "a/x/y/c")).toBe(false)
    expect(m("a/**", "a/x/y")).toBe(true)
    expect(m("**", "anything/at/all")).toBe(true)
  })

  test("globstar respects dotfiles", () => {
    expect(m("**/*.js", ".hidden/a.js")).toBe(false)
    expect(m("**/*.js", ".hidden/a.js", { dot: true })).toBe(true)
    expect(m("a/**/b", "a/.hidden/b")).toBe(false)
  })
})

describe("braces and extglobs", () => {
  test("brace alternatives and ranges", () => {
    expect(m("{a,b}/*.js", "a/x.js")).toBe(true)
    expect(m("{a,b}/*.js", "c/x.js")).toBe(false)
    expect(braceExpand("file{1..3}.txt")).toEqual(["file1.txt", "file2.txt", "file3.txt"])
    expect(braceExpand("file{01..03}.txt")).toEqual(["file01.txt", "file02.txt", "file03.txt"])
    expect(braceExpand("{a,{b,c}}")).toEqual(["a", "b", "c"])
    expect(braceExpand("nope")).toEqual(["nope"])
    expect(braceExpand("{a,b}", { nobrace: true })).toEqual(["{a,b}"])
  })

  test("extglob operators", () => {
    expect(m("@(a|b).js", "a.js")).toBe(true)
    expect(m("@(a|b).js", "c.js")).toBe(false)
    expect(m("?(a).js", "a.js")).toBe(true)
    expect(m("?(a).js", ".js")).toBe(false)
    expect(m("?(a).js", ".js", { dot: true })).toBe(true)
    expect(m("*(a).js", "aaa.js")).toBe(true)
    expect(m("+(a|b).js", "ab.js")).toBe(true)
    expect(m("+(a|b).js", "c.js")).toBe(false)
    expect(m("!(a).js", "a.js")).toBe(false)
    expect(m("!(a).js", "b.js")).toBe(true)
    expect(m("!(a|b).js", "c.js")).toBe(true)
    expect(m("!(a|b).js", "b.js")).toBe(false)
  })
})

describe("character classes and escapes", () => {
  test("classes and negation", () => {
    expect(m("file[0-9].txt", "file7.txt")).toBe(true)
    expect(m("file[0-9].txt", "filex.txt")).toBe(false)
    expect(m("file[!0-9].txt", "filex.txt")).toBe(true)
    expect(m("file[!0-9].txt", "file7.txt")).toBe(false)
  })

  test("escaping", () => {
    expect(m("\\*.js", "*.js")).toBe(true)
    expect(m("\\*.js", "a.js")).toBe(false)
    expect(escape("a*b?c[d]")).toBe("a\\*b\\?c\\[d\\]")
    expect(unescape("a\\*b\\?c")).toBe("a*b?c")
    expect(m("a\\?b", "a?b")).toBe(true)
  })
})

describe("options", () => {
  test("dot, nocase, matchBase", () => {
    expect(m("*", ".env")).toBe(false)
    expect(m("*", ".env", { dot: true })).toBe(true)
    expect(m("*.JS", "a.js")).toBe(false)
    expect(m("*.JS", "a.js", { nocase: true })).toBe(true)
    expect(m("*.js", "deep/dir/a.js", { matchBase: true })).toBe(true)
  })

  test("negation and nonegate", () => {
    expect(m("!*.js", "a.txt")).toBe(true)
    expect(m("!*.js", "a.js")).toBe(false)
    expect(m("!*.js", "a.js", { nonegate: true })).toBe(false)
    expect(m("!!*.js", "a.js")).toBe(true)
  })

  test("comments and empty patterns", () => {
    expect(m("#comment", "#comment")).toBe(false)
    expect(m("#comment", "x", { nocomment: true })).toBe(false)
    expect(m("", "")).toBe(true)
    expect(m("", "x")).toBe(false)
  })

  test("partial matching", () => {
    expect(m("a/b/c", "a/b", { partial: true })).toBe(true)
    expect(m("a/b/c", "a", { partial: true })).toBe(true)
    expect(m("a/b/c", "a/x", { partial: true })).toBe(false)
    expect(m("a/b/c", "a/b")).toBe(false)
  })

  test("windows separators", () => {
    expect(m("a/b", "a\\b", { windowsPathsNoEscape: true })).toBe(true)
  })
})

describe("helpers", () => {
  test("match and filter", () => {
    const paths = ["a.js", "b.ts", "c.js"]
    expect(match(paths, "*.js")).toEqual(["a.js", "c.js"])
    const keep = filter("*.js")
    expect(paths.filter(keep)).toEqual(["a.js", "c.js"])
  })

  test("makeRe and hasMagic", () => {
    const re = makeRe("*.js")
    expect(re && re.test("a.js")).toBe(true)
    expect(makeRe("#comment")).toBe(false)
    expect(hasMagic("*.js")).toBe(true)
    expect(hasMagic("a/b.js")).toBe(false)
    expect(hasMagic("a/b.js", { partial: false })).toBe(false)
  })

  test("exposes the set and GLOBSTAR", () => {
    const matcher = new Minimatch("a/**/b")
    expect(matcher.set[0]![1]).toBe(GLOBSTAR)
    expect(minimatch("*.js").match("a.js")).toBe(true)
    expect(minimatch.GLOBSTAR).toBe(GLOBSTAR)
  })
})
