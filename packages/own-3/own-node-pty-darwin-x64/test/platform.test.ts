// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { DbError } from "@zyraxon-ai/own-db"
import { arch, backend, binaryName, isAvailable, loadPty, platform, target } from "../src/index.ts"

describe("darwin-x64 pty package", () => {
  test("reports metadata", () => {
    expect(platform).toBe("darwin")
    expect(arch).toBe("x64")
    expect(target).toBe("darwin-x64")
    expect(backend).toBe("posix_spawn")
    expect(binaryName).toBe("zyraxon_pty.node")
    expect(typeof isAvailable()).toBe("boolean")
  })

  test("loads on macOS and rejects elsewhere", () => {
    if (!isAvailable()) {
      expect(() => loadPty()).toThrow(DbError)
      return
    }
    const native = loadPty()
    expect(typeof native.spawn).toBe("function")
    const pty = native.spawn("/bin/sh", ["-c", "echo native-x64"])
    let output = ""
    pty.onData((data) => (output += data))
    const done = new Promise((resolve) => pty.onExit(() => resolve(undefined)))
    return done.then(() => expect(output).toContain("native-x64"))
  })
})
