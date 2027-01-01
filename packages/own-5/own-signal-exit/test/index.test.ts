// Copyright (c) 2027 onelpawarai. All rights reserved.

import { beforeEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { emitter, listenerCount, load, onExit, reset, signals, unload } from "../src/index.ts"

const fixtures = join(import.meta.dir, "fixtures")

async function run(script: string): Promise<{ stdout: string; exitCode: number | null; signalCode: string | null }> {
  const child = Bun.spawn([process.execPath, join(fixtures, script)], { stdout: "pipe", stderr: "pipe" })
  const stdout = await new Response(child.stdout).text()
  const code = await child.exited
  return { stdout, exitCode: code, signalCode: child.signalCode ?? null }
}

beforeEach(() => reset())

describe("signals", () => {
  test("exposes the standard termination signals", () => {
    expect(signals).toContain("SIGINT")
    expect(signals).toContain("SIGTERM")
  })
})

describe("onExit", () => {
  test("runs cleanup before process.exit", async () => {
    const result = await run("exit.ts")
    expect(result.stdout).toContain("cleanup code=3 signal=null")
    expect(result.exitCode).toBe(3)
  })

  test("runs cleanup on a termination signal and preserves the signal", async () => {
    const result = await run("signal.ts")
    expect(result.stdout).toContain("cleanup code=null signal=SIGTERM")
    expect(result.stdout).not.toContain("still alive")
    expect(result.exitCode === 143 || result.signalCode === "SIGTERM").toBe(true)
  })

  test("unload removes the handlers", async () => {
    const result = await run("unload.ts")
    expect(result.stdout).not.toContain("should-not-run")
    expect(result.exitCode).toBe(0)
  })

  test("returns an unsubscribe function and refcounts load()", () => {
    const calls: Array<[number | null, string | null]> = []
    const off = onExit((code, signal) => calls.push([code, signal]))
    expect(listenerCount()).toBe(1)
    load()
    unload()
    expect(listenerCount()).toBe(1)
    off()
    expect(listenerCount()).toBe(0)
  })

  test("alwaysLast callbacks run after regular ones", () => {
    const order: string[] = []
    onExit(() => order.push("last"), { alwaysLast: true })
    onExit(() => order.push("first"))
    process.emit("exit", 0 as never)
    expect(order).toEqual(["first", "last"])
  })

  test("emits exit and signal events on the shared emitter", () => {
    const events: string[] = []
    onExit(() => {})
    emitter.on("exit", (code) => events.push(`exit:${code}`))
    emitter.on("signal", (signal) => events.push(`signal:${signal}`))
    process.emit("exit", 0 as never)
    expect(events).toContain("exit:0")
  })

  test("isolates callback failures and reports them", () => {
    const errors: unknown[] = []
    emitter.on("error", (error) => errors.push(error))
    onExit(() => {
      throw new Error("boom")
    })
    process.emit("exit", 1 as never)
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe("boom")
  })
})
