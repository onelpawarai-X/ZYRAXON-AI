// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import crossSpawn, {
  escapeArgument,
  escapeCommand,
  getShebang,
  parseShebang,
  resolveCommand,
  spawn,
  spawnSync,
} from "../src/index.ts"

let dir: string
let script: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "own-cross-spawn-"))
  script = join(dir, "hello")
  writeFileSync(script, "#!/bin/sh\necho \"hello $1\"\n")
  chmodSync(script, 0o755)
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe("shebang parsing", () => {
  test("parses interpreters and flags", () => {
    expect(parseShebang("#!/usr/bin/env node")).toEqual({ command: "/usr/bin/env", args: ["node"] })
    expect(parseShebang("#!/bin/bash -e")).toEqual({ command: "/bin/bash", args: ["-e"] })
    expect(parseShebang("#!/usr/bin/env -S node --enable-source-maps")).toEqual({
      command: "/usr/bin/env",
      args: ["node", "--enable-source-maps"],
    })
    expect(parseShebang("#!/bin/sh\nrest")).toEqual({ command: "/bin/sh", args: [] })
    expect(parseShebang("no shebang")).toBeNull()
    expect(parseShebang("#!")).toBeNull()
  })

  test("reads shebangs from files", () => {
    expect(getShebang(script)).toEqual({ command: "/bin/sh", args: [] })
    expect(getShebang(join(dir, "missing"))).toBeNull()
  })
})

describe("command resolution", () => {
  test("uses the shebang interpreter on POSIX", () => {
    if (process.platform === "win32") return
    const resolved = resolveCommand(script, ["world"])
    expect(resolved.command).toBe("/bin/sh")
    expect(resolved.args).toEqual([script, "world"])
  })

  test("resolves PATH commands", () => {
    if (process.platform === "win32") return
    const resolved = resolveCommand("sh", ["-c", "true"])
    expect(resolved.command.endsWith("/sh")).toBe(true)
  })
})

describe("spawning", () => {
  test("runs a shebang script and captures stdout", async () => {
    if (process.platform === "win32") return
    const child = spawn(script, ["world"])
    const chunks: Buffer[] = []
    for await (const chunk of child.stdout!) chunks.push(Buffer.from(chunk))
    const output = Buffer.concat(chunks).toString("utf8")
    const code = await new Promise<number | null>((resolve) => child.on("close", resolve))
    expect(output.trim()).toBe("hello world")
    expect(code).toBe(0)
  })

  test("spawnSync returns status and output", () => {
    if (process.platform === "win32") return
    const result = spawnSync(script, ["sync"])
    expect(result.status).toBe(0)
    expect(result.stdout.toString().trim()).toBe("hello sync")
  })

  test("surfaces ENOENT for missing commands", async () => {
    const child = spawn("definitely-not-a-real-command-xyz")
    const error = await new Promise<NodeJS.ErrnoException>((resolve) => child.on("error", (err) => resolve(err)))
    expect(error.code).toBe("ENOENT")
  })

  test("default export exposes the helper surface", () => {
    expect(crossSpawn.spawn).toBe(spawn)
    expect(crossSpawn.escapeArgument).toBe(escapeArgument)
    expect(typeof crossSpawn.resolveCommand).toBe("function")
  })
})

describe("windows escaping", () => {
  test("quotes and escapes arguments", () => {
    expect(escapeArgument("simple")).toBe('"simple"')
    expect(escapeArgument("with space")).toBe('"with space"')
    expect(escapeArgument('has"quote')).toBe('"has\\"quote"')
    expect(escapeArgument("a&b")).toBe('"a^&b"')
    expect(escapeArgument("a|b", true)).toBe('"a^^^|b"')
    expect(escapeCommand("C:\\Program Files\\tool.cmd")).toBe("C:\\Program Files\\tool.cmd")
    expect(escapeCommand("a&b.cmd")).toBe("a^&b.cmd")
  })
})
