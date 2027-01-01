// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import open, { buildOpenCommand, detectPlatform, getApps, openApp, OpenError } from "../src/index.ts"

let dir: string
let bin: string
let logFile: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "own-open-"))
  bin = join(dir, "bin")
  mkdirSync(bin)
  logFile = join(dir, "opened.log")
  const script = join(bin, "xdg-open")
  writeFileSync(script, `#!/bin/sh\necho "$@" >> "${logFile}"\nexit 0\n`)
  chmodSync(script, 0o755)
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe("command building", () => {
  test("macOS", () => {
    expect(buildOpenCommand("https://example.com", {}, "darwin")).toEqual({
      command: "open",
      args: ["https://example.com"],
    })
    expect(
      buildOpenCommand("file.pdf", { app: "Preview", newInstance: true, background: true, wait: true }, "darwin"),
    ).toEqual({ command: "open", args: ["-a", "Preview", "-n", "-g", "-W", "file.pdf"] })
    expect(buildOpenCommand("x", { app: { name: "Safari", arguments: ["--private"] } }, "darwin").args).toEqual([
      "-a",
      "Safari",
      "--private",
      "x",
    ])
  })

  test("Windows and WSL", () => {
    const win = buildOpenCommand("C:\\temp\\a.txt", {}, "win32")
    expect(win.args.join(" ")).toContain('start "" "C:\\temp\\a.txt"')
    expect(win.options?.windowsVerbatimArguments).toBe(true)
    const wsl = buildOpenCommand("https://example.com", {}, "wsl")
    expect(["wslview", "cmd.exe"]).toContain(wsl.command)
  })

  test("Linux uses xdg-open and app launching", () => {
    const linux = buildOpenCommand("https://example.com", {}, "linux")
    expect(["xdg-open", "gio"]).toContain(linux.command)
    if (linux.command === "xdg-open") expect(linux.args).toEqual(["https://example.com"])
    const withApp = buildOpenCommand("file.txt", { app: "gvim" }, "linux")
    expect(withApp).toEqual({ command: "gtk-launch", args: ["gvim"] })
  })

  test("rejects invalid targets", () => {
    expect(() => buildOpenCommand("")).toThrow(TypeError)
    expect(() => buildOpenCommand(undefined as unknown as string)).toThrow(TypeError)
  })
})

describe("opening for real", () => {
  test("spawns the platform handler and returns a child process", async () => {
    if (detectPlatform() !== "linux") return
    const originalPath = process.env.PATH
    process.env.PATH = `${bin}:${originalPath}`
    try {
      const child = await open("https://zyraxon.example/test")
      expect(child.pid).toBeGreaterThan(0)
      await Bun.sleep(50)
      expect(readFileSync(logFile, "utf8").trim()).toBe("https://zyraxon.example/test")
    } finally {
      process.env.PATH = originalPath
    }
  })

  test("wait mode resolves on success and rejects on failure", async () => {
    if (detectPlatform() !== "linux") return
    const originalPath = process.env.PATH
    process.env.PATH = `${bin}:${originalPath}`
    try {
      const child = await open("https://zyraxon.example/wait", { wait: true })
      expect(child.pid).toBeGreaterThan(0)

      const failing = join(bin, "xdg-open")
      writeFileSync(failing, "#!/bin/sh\nexit 4\n")
      chmodSync(failing, 0o755)
      await expect(open("https://zyraxon.example/fail", { wait: true })).rejects.toBeInstanceOf(OpenError)
      await open("https://zyraxon.example/fail", { wait: true, allowNonzeroExitCode: true })
    } finally {
      process.env.PATH = originalPath
    }
  })

  test("openApp on Linux launches through gtk-launch", async () => {
    if (detectPlatform() !== "linux") return
    const gtk = join(bin, "gtk-launch")
    writeFileSync(gtk, `#!/bin/sh\necho "app:$@" >> "${logFile}"\n`)
    chmodSync(gtk, 0o755)
    const originalPath = process.env.PATH
    process.env.PATH = `${bin}:${originalPath}`
    try {
      await openApp("zyraxon-editor")
      await Bun.sleep(50)
      expect(readFileSync(logFile, "utf8")).toContain("app:zyraxon-editor")
    } finally {
      process.env.PATH = originalPath
    }
  })
})

describe("application discovery", () => {
  test("parses platform application entries", () => {
    const appsDir = join(dir, "applications")
    mkdirSync(appsDir)
    writeFileSync(join(appsDir, "editor.desktop"), "[Desktop Entry]\nName=Zyraxon Editor\nExec=zed %F\n")
    writeFileSync(join(appsDir, "ignored.txt"), "not a desktop file")

    if (detectPlatform() === "darwin") {
      mkdirSync(join(appsDir, "Zyraxon Editor.app"))
      expect(getApps([appsDir])).toEqual([{ name: "Zyraxon Editor", path: join(appsDir, "Zyraxon Editor.app") }])
    } else {
      expect(getApps([appsDir])).toEqual([{ name: "Zyraxon Editor", path: join(appsDir, "editor.desktop") }])
    }
    expect(getApps([join(dir, "missing")])).toEqual([])
  })
})
