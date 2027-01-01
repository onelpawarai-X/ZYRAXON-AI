// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { DbError } from "@zyraxon-ai/own-db"
import { PtySession, detectPtySupport, openSession, spawn } from "../src/index.ts"

const isWindows = process.platform === "win32"

describe("pty support", () => {
  test("detects an allocator", () => {
    const support = detectPtySupport()
    expect(typeof support.available).toBe("boolean")
    expect(["pty", "pipe"]).toContain(support.backend)
  })
})

describe("spawn", () => {
  test("captures output and exit codes", async () => {
    const session = openSession("sh", ["-c", "echo hello-pty; exit 3"], { cols: 100, rows: 30 })
    expect(session.pid).toBeGreaterThan(0)
    await session.waitFor("hello-pty")
    expect(session.output()).toContain("hello-pty")
    expect(await session.waitForExit()).toBe(3)
    expect(session.isRunning).toBe(false)
  })

  test("supports interactive input and resize", async () => {
    const session = new PtySession("sh", [], { cols: 80, rows: 24, scrollback: 8_192 })
    session.write("echo $((6*7))\n")
    await session.waitFor(/\b42\b/)
    session.resize(120, 40)
    expect(session.pty.cols).toBe(120)
    expect(session.pty.rows).toBe(40)
    session.write("echo resized\n")
    await session.waitFor("resized")
    session.kill()
    await session.waitForExit()
  })

  test("waitFor reports timeouts with output context", async () => {
    const session = openSession("sh", ["-c", "echo never-matches; sleep 2"])
    const error = await session.waitFor("absent-token", 150).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DbError)
    expect((error as DbError).code).toBe("PTY_TIMEOUT")
    expect((error as DbError).details?.output).toContain("never-matches")
    session.kill()
  })

  test("pipe fallback works when a pty is unavailable", async () => {
    const pty = spawn("sh", ["-c", "echo piped"], { forcePipe: true })
    expect(pty.backend).toBe("pipe")
    let output = ""
    pty.onData((data) => {
      output += data
    })
    await new Promise((resolve) => pty.onExit(() => resolve(undefined)))
    expect(output).toContain("piped")
  })

  test("exposes scrollback helpers", async () => {
    const session = openSession("sh", ["-c", "printf 'one\\ntwo\\nthree\\n'"], { scrollback: 4_096 })
    await session.waitFor("three")
    expect(session.lines(3)).toEqual(["two", "three", ""])
    session.clearBuffer()
    expect(session.output()).toBe("")
  })

  test("emits data disposables", async () => {
    const pty = spawn("sh", ["-c", "sleep 0.1; echo disposed"])
    const chunks: string[] = []
    const disposable = pty.onData((data) => chunks.push(data))
    disposable.dispose()
    await new Promise((resolve) => pty.onExit(() => resolve(undefined)))
    expect(chunks).toEqual([])
  })

  test.skipIf(isWindows)("resize applies the window size inside the pty", async () => {
    const session = openSession("sh", [], { cols: 80, rows: 24 })
    session.write("echo ready\n")
    await session.waitFor("ready")
    session.resize(90, 30)
    session.write("stty size\n")
    await session.waitFor(/30 90/, 3_000)
    session.kill("SIGKILL")
    await session.waitForExit()
  })
})
