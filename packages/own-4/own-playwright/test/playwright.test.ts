// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  browserStatus,
  browsersPath,
  chromium,
  DEVICES,
  device,
  firefox,
  installedBrowsers,
  resolveExecutable,
  webkit,
} from "../src/index.ts"
import { parseArgs } from "../src/cli.ts"

const scratch = mkdtempSync(join(tmpdir(), "zyraxon-pw-"))

afterAll(() => rmSync(scratch, { recursive: true, force: true }))

function fakeCache(): string {
  const root = join(scratch, "browsers")
  const revisionDir = join(root, "chromium-1148", "chrome-linux")
  mkdirSync(revisionDir, { recursive: true })
  writeFileSync(join(revisionDir, "chrome"), "#!/bin/sh\n")
  const newerDir = join(root, "chromium-1200", "chrome-linux")
  mkdirSync(newerDir, { recursive: true })
  writeFileSync(join(newerDir, "chrome"), "#!/bin/sh\n")
  const firefoxDir = join(root, "firefox-1490", "firefox")
  mkdirSync(firefoxDir, { recursive: true })
  writeFileSync(join(firefoxDir, "firefox"), "#!/bin/sh\n")
  return root
}

describe("browser registry", () => {
  test("honours PLAYWRIGHT_BROWSERS_PATH and platform defaults", () => {
    expect(browsersPath({ PLAYWRIGHT_BROWSERS_PATH: "/custom/pw" })).toBe("/custom/pw")
    expect(browsersPath({ XDG_CACHE_HOME: "/xdg" })).toBe(join("/xdg", "ms-playwright"))
  })

  test("scans revisions and prefers the newest executable", () => {
    const root = fakeCache()
    const installed = installedBrowsers({ path: root })
    expect(installed.map((entry) => entry.revision)).toEqual([1490, 1200, 1148])
    expect(installed.find((entry) => entry.revision === 1200)?.executable).toBe(join(root, "chromium-1200", "chrome-linux", "chrome"))
    expect(resolveExecutable("chromium", { browsersDir: root })).toBe(join(root, "chromium-1200", "chrome-linux", "chrome"))
    expect(resolveExecutable("chromium", { browsersDir: root, revision: 1148 })).toContain("chromium-1148")
    expect(resolveExecutable("firefox", { browsersDir: root })).toContain("firefox-1490")
    expect(resolveExecutable("webkit", { browsersDir: root })).toBeUndefined()
  })

  test("reports engine status including protocols", () => {
    const status = browserStatus({ browsersDir: fakeCache() })
    expect(status.find((entry) => entry.engine === "chromium")?.protocol).toBe("cdp")
    expect(status.find((entry) => entry.engine === "firefox")?.protocol).toBe("bidi")
    expect(status.find((entry) => entry.engine === "chromium")?.installed.length).toBe(2)
  })

  test("rejects unknown channels with a clear error", () => {
    expect(() => chromium.executablePath({ channel: "netscape" })).toThrow(/unknown browser channel/)
  })
})

describe("devices", () => {
  test("exposes real descriptors with coherent emulation fields", () => {
    expect(Object.keys(DEVICES).length).toBeGreaterThanOrEqual(10)
    const pixel = device("Pixel 7")
    expect(pixel.viewport).toEqual({ width: 412, height: 915 })
    expect(pixel.deviceScaleFactor).toBeGreaterThan(2)
    expect(pixel.isMobile).toBe(true)
    expect(pixel.hasTouch).toBe(true)
    expect(pixel.userAgent).toContain("Android")
    const desktop = device("Desktop Chrome")
    expect(desktop.isMobile).toBe(false)
    expect(desktop.userAgent).toContain("Chrome/")
    expect(() => device("Commodore 64")).toThrow(/unknown device/)
  })
})

describe("launch facade", () => {
  test("launches chromium and applies a device descriptor to new pages", async () => {
    const browser = await chromium.launch({ headless: true, timeoutMs: 45_000, device: "Pixel 7" })
    try {
      const page = await browser.newPage()
      await page.goto("data:text/html,<title>device</title><h1>hi</h1>")
      expect(await page.title()).toBe("device")
      const ua = await page.evaluate<string>("navigator.userAgent")
      expect(ua).toContain("Android")
      expect(page.viewportSize).toEqual({ width: 412, height: 915 })
      // Without a meta viewport the mobile layout viewport stays 980px wide, so
      // assert on the emulated screen instead of innerWidth.
      expect(await page.evaluate<number>("screen.width")).toBe(412)
      expect(await page.evaluate<number>("devicePixelRatio")).toBe(2.625)
      expect(await page.evaluate<boolean>("'ontouchstart' in window")).toBe(true)
    } finally {
      await browser.close()
    }
  }, 120_000)

  test("keeps a persistent profile directory", async () => {
    const userDataDir = join(scratch, "profile")
    mkdirSync(userDataDir, { recursive: true })
    const { browser, pages } = await chromium.launchPersistentContext({ userDataDir, headless: true, timeoutMs: 45_000 })
    try {
      expect(pages.length).toBe(0)
      const page = await browser.newPage()
      await page.goto("data:text/html,<title>persistent</title>")
      expect(await page.title()).toBe("persistent")
    } finally {
      await browser.close()
    }
    expect(resolveExecutable("chromium")).toBeDefined()
  }, 120_000)

  test("connects over CDP to an existing browser", async () => {
    const browser = await chromium.launch({ headless: true, timeoutMs: 45_000 })
    const endpoint = browser.wsEndpoint!
    const httpEndpoint = `http://${endpoint.split("//")[1]!.split("/")[0]}`
    const attached = await chromium.connectOverCDP(httpEndpoint)
    try {
      const version = await attached.version()
      expect(version.product).toContain("Chrome/")
      const page = await attached.newPage()
      await page.goto("data:text/html,<title>attached</title>")
      expect(await page.title()).toBe("attached")
    } finally {
      await attached.disconnect()
      await browser.close()
    }
  }, 120_000)

  test("declares firefox and webkit unsupported with actionable guidance", async () => {
    await expect(firefox.launch()).rejects.toMatchObject({ code: "unsupported" })
    await expect(webkit.launch()).rejects.toThrow(/WebDriver BiDi/)
  })

  test("parses CLI arguments and runs the real CLI", async () => {
    expect(parseArgs(["screenshot", "https://x.test", "out.png", "--full-page", "--device", "Pixel 7"])).toEqual({
      command: "screenshot",
      positional: ["https://x.test", "out.png"],
      flags: { "full-page": true, device: "Pixel 7" },
    })
    const cli = join(import.meta.dir, "..", "src", "cli.ts")
    const status = Bun.spawnSync(["bun", cli, "status"], { stdout: "pipe", stderr: "pipe" })
    expect(status.exitCode).toBe(0)
    const parsed = JSON.parse(status.stdout.toString())
    expect(parsed.map((entry: { engine: string }) => entry.engine)).toEqual(["chromium", "firefox", "webkit"])

    const out = join(scratch, "shot.png")
    const shot = Bun.spawnSync(["bun", cli, "screenshot", "data:text/html,<h1>cli</h1>", out], { stdout: "pipe", stderr: "pipe" })
    expect(shot.exitCode).toBe(0)
    const bytes = new Uint8Array(await Bun.file(out).arrayBuffer())
    expect(Buffer.from(bytes.subarray(0, 8)).toString("hex")).toBe("89504e470d0a1a0a")

    const unknown = Bun.spawnSync(["bun", cli, "bogus"], { stdout: "pipe", stderr: "pipe" })
    expect(unknown.exitCode).toBe(2)
  }, 120_000)
})
