// Copyright (c) 2027 onelpawarai. All rights reserved.

import { beforeEach, describe, expect, test } from "bun:test"
import createDebug, { formatArgs } from "../src/index.ts"

let lines: string[] = []

beforeEach(() => {
  createDebug.reset()
  lines = []
  createDebug.log = (line) => lines.push(line)
})

describe("namespace enabling", () => {
  test("matches wildcards and skips", () => {
    createDebug.enable("app:*, -app:noisy")
    expect(createDebug.enabled("app:db")).toBe(true)
    expect(createDebug.enabled("app:noisy")).toBe(false)
    expect(createDebug.enabled("other")).toBe(false)
    expect(createDebug.names).toEqual(["app:*"])
    expect(createDebug.skips).toEqual(["app:noisy"])
  })

  test("disable silences every namespace", () => {
    createDebug.enable("*")
    createDebug.disable()
    expect(createDebug.enabled("anything")).toBe(false)
    const log = createDebug("anything")
    log("hello")
    expect(lines).toHaveLength(0)
  })

  test("instances react to later enable calls", () => {
    const log = createDebug("late")
    expect(log.enabled).toBe(false)
    createDebug.enable("late")
    expect(log.enabled).toBe(true)
  })
})

describe("output", () => {
  test("writes namespace and message", () => {
    createDebug.enable("svc")
    const log = createDebug("svc")
    log("started %s on port %d", "server", 8080)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain("svc")
    expect(lines[0]).toContain("started server on port 8080")
  })

  test("tracks per-namespace timers", () => {
    createDebug.enable("t")
    createDebug.useColors = false
    let now = 1000
    createDebug.diff = () => now
    const log = createDebug("t")
    log("one")
    now = 1250
    log("two")
    expect(lines[0]).toContain("+0ms")
    expect(lines[1]).toContain("+250ms")
  })

  test("emits JSON lines in json mode", () => {
    createDebug.enable("j")
    createDebug.format = "json"
    const log = createDebug("j")
    log("payload %d", 7)
    const parsed = JSON.parse(lines[0]!)
    expect(parsed.namespace).toBe("j")
    expect(parsed.args).toEqual(["payload %d", 7])
    expect(typeof parsed.diff).toBe("number")
  })

  test("colors are applied only when enabled", () => {
    createDebug.enable("c")
    const log = createDebug("c")
    log("plain")
    expect(lines[0]).not.toContain("\u001b[")
    createDebug.useColors = true
    log("colored")
    expect(lines[1]).toContain("\u001b[")
  })
})

describe("formatters", () => {
  test("supports every token", () => {
    expect(formatArgs(["%s-%d-%i-%f", "a", "2", "3.9", "1.5"])).toBe("a-2-3-1.5")
    expect(formatArgs(["%j", { a: 1 }])).toBe('{"a":1}')
    expect(formatArgs(["%o", { a: 1 }])).toContain("a: 1")
    expect(formatArgs(["100%% done"])).toBe("100% done")
    expect(formatArgs(["%s", "x", "extra"])).toBe("x extra")
    expect(formatArgs([{ a: 1 }])).toContain("a: 1")
    expect(formatArgs([])).toBe("")
  })

  test("handles circular json safely", () => {
    const value: Record<string, unknown> = {}
    value.self = value
    expect(formatArgs(["%j", value])).toBe("[Circular]")
  })
})

describe("extend and destroy", () => {
  test("child inherits namespace and colour", () => {
    createDebug.enable("parent:*")
    const parent = createDebug("parent")
    const child = parent.extend("child")
    expect(child.namespace).toBe("parent:child")
    expect(child.color).toBe(parent.color)
    child("hello")
    expect(lines[0]).toContain("parent:child")
    child.destroy()
    expect(createDebug.instances.has("parent:child")).toBe(false)
  })

  test("humanize uses duration formatting", () => {
    expect(createDebug.humanize(1500)).toBe("2s")
    expect(createDebug.humanize(5)).toBe("5ms")
  })
})
