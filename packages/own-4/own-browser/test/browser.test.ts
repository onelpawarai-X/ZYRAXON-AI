// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ArtifactStore, Browser, BrowserError, BrowserSandbox, parseSelector } from "../src/index.ts"
import { findChromiumExecutable } from "@zyraxon-ai/own-browser-core"
import { startApp, type TestApp } from "./app.ts"

const executable = findChromiumExecutable()
const describeBrowser = executable ? describe : describe.skip

let app: TestApp
let browser: Browser
let artifactsDir: string

beforeAll(async () => {
  app = startApp()
  artifactsDir = mkdtempSync(join(tmpdir(), "zyraxon-artifacts-"))
})
afterAll(() => {
  app.stop()
  rmSync(artifactsDir, { recursive: true, force: true })
})
afterEach(async () => {
  await browser?.close().catch(() => {})
})

async function launch(sandbox = new BrowserSandbox({ allowEvaluate: true })): Promise<Browser> {
  const artifacts = new ArtifactStore(artifactsDir)
  await artifacts.init()
  browser = await Browser.launch({
    headless: true,
    timeoutMs: 45_000,
    artifacts,
    sandbox,
    defaultTimeoutMs: 15_000,
  })
  return browser
}

describeBrowser("browser automation", () => {
  test("navigates, reads the DOM and evaluates in-page code", async () => {
    const b = await launch()
    const page = await b.newPage()
    const response = await page.goto(app.url)
    expect(response?.status).toBe(200)
    expect(response?.ok).toBe(true)
    expect(await page.title()).toBe("Zyraxon Test App")
    expect(await page.url()).toBe(`${app.url}/`)
    expect(await page.content()).toContain("Zyraxon Browser Test")
    expect(await page.evaluate<number>("1 + 41")).toBe(42)
    expect(await page.evaluate<number>(([a, c]: number[]) => a + c, [2, 3])).toBe(5)
    expect(await b.version()).toMatchObject({ product: expect.stringContaining("Chrome/") })
  }, 120_000)

  test("resolves role, text, label and testid selectors and clicks by real mouse events", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.goto(app.url)
    await page.click("role=button[name=\"Increment\"]")
    await page.click("text=Increment")
    expect(await page.getAttribute("#counter", "data-count")).toBe("2")
    expect(await page.getByTestId("submit-login").innerText()).toBe("Sign in")
    expect(await page.getByLabel("Email").getAttribute("id")).toBe("email")
    expect(await page.getByRole("heading", { name: "Zyraxon Browser Test" }).count()).toBe(1)
    expect(await page.getByText("Gamma").count()).toBe(1)
  }, 120_000)

  test("fills and submits a form, selects options and toggles checkboxes", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.goto(app.url)
    await page.fill("#email", "dev@zyraxon.ai")
    await page.type("#password", "s3cret", { delayMs: 1 })
    await page.selectOption("#role", ["admin"])
    await page.check("#terms")
    expect(await page.evaluate<boolean>("document.querySelector('#terms').checked")).toBe(true)
    await page.uncheck("#terms")
    expect(await page.evaluate<boolean>("document.querySelector('#terms').checked")).toBe(false)
    await page.click("testid=submit-login")
    await page.waitForFunction('document.querySelector("#result").textContent !== "idle"')
    expect(await page.innerText("#result")).toBe("submitted:dev@zyraxon.ai")
  }, 120_000)

  test("self-heals a renamed test id and reports the strategy used", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.goto(app.url)
    await page.evaluate(`document.querySelector('[data-testid="submit-login"]').setAttribute('data-test', 'submit-login'); document.querySelector('[data-test="submit-login"]').removeAttribute('data-testid')`)
    const healed = await page.resolve("testid=submit-login")
    expect(healed.healed).toBe(true)
    expect(healed.strategy).toBe("css")
    expect(healed.matches[0]!.id_attr).toBe("submit-btn")

    await page.evaluate(`document.querySelector('[data-test="submit-login"]').removeAttribute('data-test')`)
    const byId = await page.resolve("testid=submit-btn")
    expect(byId.healed).toBe(true)
    expect(byId.strategy).toBe("id")
    expect(byId.matches[0]!.tag).toBe("button")
    expect(b.metrics.snapshot().counters['selector.healed{strategy="id"}']).toBeGreaterThanOrEqual(1)
  }, 120_000)

  test("throws a strict-mode error that lists candidates", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.goto(app.url)
    try {
      await page.resolveOne("css=li.item", { timeoutMs: 3_000 })
      throw new Error("expected strictness failure")
    } catch (error) {
      expect(error).toBeInstanceOf(BrowserError)
      expect((error as BrowserError).code).toBe("strictness")
      expect(((error as BrowserError).details.candidates as unknown[]).length).toBe(3)
    }
  }, 120_000)

  test("supports chained locators, filters and nth selection", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.goto(app.url)
    expect(await page.locator("#list").locator("li").count()).toBe(3)
    expect(await page.locator("li.item").filter({ hasText: "Beta" }).innerText()).toBe("Beta")
    expect(await page.locator("li.item").nth(2).innerText()).toBe("Gamma")
    expect(await page.locator("li.item").allTextContents()).toEqual(["Alpha", "Beta", "Gamma"])
    await page.locator("#list").locator("li").first().click()
  }, 120_000)

  test("captures console output, page errors and network traffic with bodies", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.goto(app.url)
    await page.evaluate("fetch('/api/data').then((response) => response.json())")
    const apiRecord = await page.waitForResponse("/api/data")
    expect(apiRecord.status).toBe(200)
    expect(JSON.parse(Buffer.from(await apiRecord.body()).toString("utf8"))).toEqual({ ok: true, items: [1, 2, 3] })
    await Bun.sleep(200)
    const messages = page.consoleMessages()
    expect(messages.some((message) => message.text.includes("app-ready"))).toBe(true)
    expect(page.errors().some((message) => message.text.includes("boom-from-app"))).toBe(true)
    const document = page.requests().find((request) => request.resourceType === "Document")
    expect(document?.response?.status).toBe(200)
    expect(document?.finished).toBe(true)
    expect(document?.encodedBytes).toBeGreaterThan(0)
  }, 120_000)

  test("intercepts requests: fulfils one route and aborts another", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.route("**/api/data", async (route) => {
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ mocked: true }) })
    })
    await page.route("/api/text", async (route) => {
      await route.abort("failed")
    })
    await page.goto(app.url)
    const mocked = await page.evaluate<{ status: number; body: string }>(`fetch('/api/data').then(async (r) => ({ status: r.status, body: await r.text() }))`)
    expect(mocked.status).toBe(201)
    expect(JSON.parse(mocked.body)).toEqual({ mocked: true })
    const aborted = await page.evaluate<boolean>(`fetch('/api/text').then(() => false).catch(() => true)`)
    expect(aborted).toBe(true)
  }, 120_000)

  test("captures screenshots and stores hashed artifacts with an index", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.goto(app.url)
    const viewportShot = await page.screenshot()
    expect(viewportShot.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
    const fullShot = await page.screenshot({ fullPage: true, path: "full-page.png" })
    expect(fullShot.byteLength).toBeGreaterThan(viewportShot.byteLength / 2)
    const elementShot = await page.locator("#title").screenshot()
    expect(elementShot.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
    const index = b.artifacts!.index()
    const entry = index.entries.find((item) => item.name === "full-page.png")
    expect(entry?.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(entry?.kind).toBe("screenshot")
    const onDisk = readFileSync(join(artifactsDir, "index.json"), "utf8")
    expect(onDisk).toContain("full-page.png")
  }, 120_000)

  test("produces an accessibility snapshot with stable refs", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.goto(app.url)
    const snapshot = await page.accessibilitySnapshot()
    const serialized = JSON.stringify(snapshot.tree)
    expect(serialized).toContain("Sign in")
    expect(snapshot.count).toBeGreaterThan(3)
    expect(Object.values(snapshot.refs).some((ref) => ref.role === "button" && ref.name === "Sign in")).toBe(true)
  }, 120_000)

  test("runs tabs in parallel and tracks popups", async () => {
    const b = await launch()
    const context = b.defaultContext()
    const results = await context.runParallel(
      [1, 2, 3].map((index) => async (page) => {
        await page.goto(index % 2 === 0 ? `${app.url}/second` : app.url)
        return `${index}:${await page.title()}`
      }),
      { concurrency: 3 },
    )
    expect(results.every((result) => result.ok)).toBe(true)
    const titles = results.map((result) => (result.ok ? result.value : "failed"))
    expect(titles).toContain("2:Second")
    expect(context.pages().length).toBe(0)

    const page = await context.newPage()
    await page.goto(app.url)
    const popupPromise = context.waitForPage((candidate) => candidate !== page, { timeoutMs: 15_000 })
    await page.click("#popup")
    const popup = await popupPromise
    await popup.waitForLoadState("load")
    expect(await popup.title()).toBe("Second")
    expect(b.metrics.snapshot().counters["browser.popup.attached"]).toBe(1)
  }, 120_000)

  test("records a chrome trace with annotations and screenshots", async () => {
    const b = await launch()
    const page = await b.newPage()
    await page.startTracing({ screenshots: true, name: "flow" })
    await page.goto(app.url)
    page.annotateTrace("step:assert", { expected: "title" })
    await page.traceScreenshot("after-load")
    const trace = await page.stopTracing()
    expect(trace.events).toBeGreaterThan(0)
    expect(trace.artifact?.name).toBe("flow.json")
    const parsed = JSON.parse(readFileSync(trace.artifact!.path, "utf8"))
    expect(parsed.traceEvents.some((event: { name: string }) => event.name === "step:assert")).toBe(true)
    expect(parsed.traceEvents.some((event: { name: string }) => event.name === "screenshot:after-load")).toBe(true)
  }, 120_000)

  test("enforces the navigation sandbox and records violations", async () => {
    const sandbox = new BrowserSandbox({ allow: [`${"http://127.0.0.1"}*`] })
    const b = await launch(sandbox)
    const page = await b.newPage()
    await expect(page.goto("https://example.com/")).rejects.toThrow(/not-in-allow-list/)
    expect(sandbox.violations.length).toBe(1)
    await page.goto(app.url)
    expect(await page.title()).toBe("Zyraxon Test App")
  }, 120_000)

  test("closes pages and contexts without leaking targets", async () => {
    const b = await launch()
    const context = await b.newContext()
    const page = await context.newPage()
    await page.goto(app.url)
    expect(b.pages().length).toBe(1)
    await page.close()
    expect(b.pages().length).toBe(0)
    await context.close()
    expect(context.closed).toBe(true)
    expect(b.contexts().some((entry) => entry === context)).toBe(false)
  }, 120_000)
})

describe("selector parsing", () => {
  test("builds resilience strategies for test ids, ids, roles and text", () => {
    const testid = parseSelector("testid=save")
    expect(testid.strategies[0]!.steps).toEqual([{ kind: "testid", value: "save" }])
    expect(testid.strategies.map((strategy) => strategy.name)).toContain("css")
    const role = parseSelector('role=button[name="Save"]')
    expect(role.strategies[0]!.steps).toEqual([{ kind: "role", role: "button", name: "Save", exact: true }])
    const chain = parseSelector("css=#list >> text=Beta")
    expect(chain.strategies[0]!.steps).toHaveLength(2)
    expect(parseSelector("//div[@id='x']").strategies[0]!.steps[0]).toEqual({ kind: "xpath", value: "//div[@id='x']" })
    expect(() => parseSelector("   ")).toThrow(/non-empty/)
  })
})
