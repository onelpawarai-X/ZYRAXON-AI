// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chromiumArgs, findChromiumExecutable, launchChromium, type LaunchedBrowser } from "../src/index.ts"

const executable = findChromiumExecutable()
const describeBrowser = executable ? describe : describe.skip
const launched: LaunchedBrowser[] = []

afterEach(async () => {
  while (launched.length) await launched.pop()!.close()
})

describeBrowser("chromium launcher", () => {
  test("launches over websocket, navigates a real page and screenshots it", async () => {
    const browser = await launchChromium({ headless: true, timeoutMs: 45_000 })
    launched.push(browser)
    expect(browser.wsEndpoint).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\//)
    expect(browser.temporaryUserDataDir).toBe(true)
    expect(existsSync(browser.userDataDir)).toBe(true)

    const version = await browser.cdp.version()
    expect(version.product).toMatch(/Chrome\//)

    const { targetId } = await browser.cdp.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" })
    const session = await browser.cdp.attachToTarget(targetId)
    await session.send("Page.enable")
    await session.send("Runtime.enable")
    await session.send("Page.navigate", { url: "data:text/html,<title>zyraxon</title><h1 id=heading>Hello</h1>" })
    await session.waitForEvent("Page.loadEventFired", { timeoutMs: 15_000 })
    const evaluated = await session.send<{ result: { value: unknown } }>("Runtime.evaluate", {
      expression: "document.querySelector('#heading').textContent",
      returnByValue: true,
    })
    expect(evaluated.result.value).toBe("Hello")

    const shot = await session.send<{ data: string }>("Page.captureScreenshot", { format: "png" })
    const bytes = Buffer.from(shot.data, "base64")
    expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
    expect(bytes.length).toBeGreaterThan(500)
    const userDataDir = browser.userDataDir
    await browser.close()
    expect(existsSync(userDataDir)).toBe(false)
  }, 90_000)

  test("launches over the pipe transport without opening a TCP debug port", async () => {
    const browser = await launchChromium({ headless: true, transport: "pipe", timeoutMs: 45_000 })
    launched.push(browser)
    expect(browser.wsEndpoint).toBeNull()
    const version = await browser.cdp.version()
    expect(version.product).toMatch(/Chrome\//)
    const { targetInfos } = await browser.cdp.send<{ targetInfos: Array<{ type: string }> }>("Target.getTargets")
    expect(Array.isArray(targetInfos)).toBe(true)
  }, 90_000)

  test("builds hardened default arguments", () => {
    const args = chromiumArgs({ userDataDir: "/tmp/profile", headless: true, proxy: "http://proxy:8080" })
    expect(args).toContain("--user-data-dir=/tmp/profile")
    expect(args).toContain("--headless=new")
    expect(args).toContain("--remote-debugging-port=0")
    expect(args).toContain("--proxy-server=http://proxy:8080")
    expect(args.some((arg) => arg.startsWith("--disable-features="))).toBe(true)
    expect(chromiumArgs({ userDataDir: "/tmp/p", transport: "pipe" })).toContain("--remote-debugging-pipe")
    expect(chromiumArgs({ userDataDir: "/tmp/p", ignoreDefaultArgs: ["--disable-gpu"] })).not.toContain("--disable-gpu")
  })

  test("reports a clear error for a missing executable", async () => {
    await expect(launchChromium({ executablePath: "/nonexistent/chrome" })).rejects.toThrow(/executable not found/)
  })
})
