// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  AssertionError,
  BrowserTestHarness,
  Recorder,
  defaultChecks,
  expectPage,
  mimeType,
  runBattery,
  startFixtureServer,
  waitFor,
  type FixtureServer,
} from "../src/index.ts"

const PAGE = `<!doctype html>
<html lang="en">
  <head><title>Fixture App</title></head>
  <body>
    <h1>Fixture</h1>
    <img src="/logo.png" alt="Zyraxon logo" />
    <form onsubmit="event.preventDefault(); document.getElementById('output').textContent = document.getElementById('name').value + ':' + document.getElementById('color').value">
      <label for="name">Name</label>
      <input id="name" value="" />
      <select id="color"><option value="red">Red</option><option value="blue">Blue</option></select>
      <button id="submit" type="submit">Save</button>
    </form>
    <p id="output"></p>
    <p id="late" style="display:none">hidden text</p>
    <div id="grow"></div>
    <a href="/next">Next</a>
    <button id="reveal" onclick="document.getElementById('late').style.display='block'">Reveal</button>
    <script>setTimeout(() => { document.getElementById('grow').className = 'ready' }, 150)</script>
  </body>
</html>`

const LOGO_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64")

const ROUTES = {
  "/": { body: PAGE },
  "/next": { body: "<html><head><title>Next</title></head><body><h1>Next page</h1></body></html>" },
  "/logo.png": { body: LOGO_PNG, headers: { "content-type": "image/png" } },
  "/api/data": { json: { items: [1, 2, 3] } },
  "/api/slow": { json: { slow: true }, delayMs: 250 },
  "/redirect": { redirect: "/next" },
  "/missing": { status: 404, body: "gone" },
  "/echo": { body: "echo", headers: { "content-type": "text/plain" } },
}

let server: FixtureServer

beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), "zyraxon-fixtures-"))
  mkdirSync(join(root, "static"), { recursive: true })
  writeFileSync(join(root, "static", "index.html"), "<html><body><h1>Static index</h1></body></html>")
  writeFileSync(join(root, "static", "style.css"), "body{color:#123456}")
  writeFileSync(join(root, "static", "data.json"), JSON.stringify({ ok: true }))
  server = startFixtureServer({ root, routes: ROUTES })
})

afterAll(async () => {
  await server.close()
})

describe("fixture server", () => {
  test("serves static files with mime types and 404s", async () => {
    const index = await fetch(`${server.url}/static/`)
    expect(index.status).toBe(200)
    expect(await index.text()).toContain("Static index")
    expect(index.headers.get("content-type")).toContain("text/html")

    const css = await fetch(`${server.url}/static/style.css`)
    expect(css.headers.get("content-type")).toContain("text/css")

    const json = await fetch(`${server.url}/static/data.json`)
    expect(json.headers.get("content-type")).toContain("application/json")
    expect(await json.json()).toEqual({ ok: true })

    expect((await fetch(`${server.url}/static/nope.txt`)).status).toBe(404)
    expect(mimeType("a.png")).toBe("image/png")
    expect(mimeType("a.unknown")).toBe("application/octet-stream")
  })

  test("serves routes, delays, redirects and records requests", async () => {
    server.reset()
    const api = await fetch(`${server.url}/api/data?page=2`)
    expect(await api.json()).toEqual({ items: [1, 2, 3] })
    expect(api.headers.get("content-type")).toContain("application/json")

    const started = Date.now()
    await fetch(`${server.url}/api/slow`)
    expect(Date.now() - started).toBeGreaterThanOrEqual(200)

    const redirect = await fetch(`${server.url}/redirect`, { redirect: "manual" })
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get("location")).toBe("/next")

    expect((await fetch(`${server.url}/missing`)).status).toBe(404)

    await fetch(`${server.url}/echo`, { method: "POST", body: "payload" })
    const post = server.requests.find((request) => request.path === "/echo")
    expect(post?.method).toBe("POST")
    expect(post?.body).toBe("payload")
    expect(server.requests.find((request) => request.path === "/api/data")?.query).toEqual({ page: "2" })
  })
})

describe("assertions", () => {
  let harness: BrowserTestHarness

  beforeAll(async () => {
    harness = await BrowserTestHarness.create({ viewport: { width: 800, height: 600 }, timeoutMs: 4_000, fixtures: { routes: ROUTES } })
    const page = await harness.newPage()
    await page.goto(`${harness.url}/`)
  })

  afterAll(async () => {
    await harness.close()
  })

  test("passes for matching state", async () => {
    const expect2 = expectPage(harness.page, { timeoutMs: 3_000 })
    await expect2.toHaveTitle("Fixture App")
    await expect2.toHaveTitle(/Fixture/)
    await expect2.toHaveUrl(/127\.0\.0\.1/)
    await expect2.toBeVisible("h1")
    await expect2.toHaveText("h1", "Fixture")
    await expect2.toHaveCount("form select option", 2)
    await expect2.toHaveAttribute("img", "alt", "Zyraxon logo")
    await expect2.toBeEnabled("#submit")
    await expect2.toHaveClass("#grow", "ready")
    await expect2.toBeHidden("#late")
  })

  test("fails with diagnostics and retries until timeout", async () => {
    const started = Date.now()
    let error: unknown
    try {
      await expectPage(harness.page, { timeoutMs: 300 }).toHaveText("h1", "Not the heading")
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(AssertionError)
    expect((error as Error).message).toContain("h1 text to match")
    expect(Date.now() - started).toBeGreaterThanOrEqual(250)
    await expect(waitFor(async () => "value", { timeoutMs: 200 })).resolves.toBe("value")
    await expect(waitFor(async () => "", { timeoutMs: 100, message: "never true" })).rejects.toThrow(/never true/)
  })

  test("asserts input values after interaction", async () => {
    const page = harness.page
    await page.fill("#name", "zyraxon")
    await page.selectOption("#color", ["blue"])
    await expectPage(page, { timeoutMs: 2_000 }).toHaveValue("#name", "zyraxon")
    await page.click("#submit")
    await expectPage(page, { timeoutMs: 2_000 }).toHaveText("#output", "zyraxon:blue")
  })
})

describe("harness scenarios", () => {
  test("runs steps, captures artifacts on failure and reports", async () => {
    const harness = await BrowserTestHarness.create({ viewport: { width: 640, height: 480 }, timeoutMs: 2_000, fixtures: { routes: ROUTES } })
    try {
      const page = await harness.newPage()
      const result = await harness.scenario("fixture flow", [
        {
          name: "opens the fixture",
          run: async ({ page: target, expect: expect2 }) => {
            await target.goto(`${harness.url}/`)
            await expect2.toHaveTitle("Fixture App")
          },
        },
        {
          name: "submits the form",
          run: async ({ page: target, expect: expect2 }) => {
            await target.fill("#name", "agent")
            await target.selectOption("#color", ["red"])
            await target.click("#submit")
            await expect2.toHaveText("#output", "agent:red")
          },
        },
      ])
      expect(result.status).toBe("passed")
      expect(result.steps).toHaveLength(2)

      const failing = await harness.scenario("failing flow", [
        {
          name: "navigates",
          run: async ({ page: target }) => {
            await target.goto(`${harness.url}/`)
          },
        },
        {
          name: "expects the wrong title",
          run: async ({ page: target, expect: expect2 }) => {
            await expectPage(target, { timeoutMs: 200 }).toHaveTitle("Wrong")
          },
        },
        {
          name: "never runs",
          run: () => {
            throw new Error("should not execute")
          },
        },
      ])
      expect(failing.status).toBe("failed")
      expect(failing.steps).toHaveLength(2)
      const artifacts = failing.steps[1]!.artifacts!
      expect(artifacts.screenshot).toBeDefined()
      expect(readFileSync(artifacts.screenshot!, { encoding: "latin1" }).slice(1, 4)).toBe("PNG")
      expect(readFileSync(artifacts.html!, "utf8")).toContain("<h1>Fixture</h1>")
      expect(artifacts.console).toBeDefined()
      expect(artifacts.network).toBeDefined()

      const report = harness.report(failing)
      expect(report).toContain("# failing flow")
      expect(report).toContain("Status: **failed**")
      expect(report).toContain("expects the wrong title")
      expect(report).toContain("## Artifacts")
      void page
    } finally {
      await harness.close()
    }
  }, 120_000)
})

describe("artifact capture", () => {
  test("writes screenshots that decode with the own PNG codec", async () => {
    const { decode } = await import("@zyraxon-ai/own-png")
    const harness = await BrowserTestHarness.create({ viewport: { width: 320, height: 200 }, timeoutMs: 2_000, fixtures: { routes: ROUTES } })
    try {
      const page = await harness.newPage()
      await page.goto(`${harness.url}/`)
      const capture = await harness.capture(page, "artifact shot")
      const image = decode(readFileSync(capture.screenshot!))
      const viewport = await page.evaluate<{ width: number; height: number }>("({ width: innerWidth, height: innerHeight })")
      expect(image.width).toBe(viewport.width)
      expect(image.height).toBe(viewport.height)
      expect(image.data[3]).toBe(255)
    } finally {
      await harness.close()
    }
  }, 120_000)
})

describe("recorder", () => {
  test("records and replays actions", async () => {
    const harness = await BrowserTestHarness.create({ viewport: { width: 640, height: 480 }, timeoutMs: 3_000, fixtures: { routes: ROUTES } })
    try {
      const page = await harness.newPage()
      const recorder = new Recorder(page)
      await recorder.goto(`${harness.url}/`)
      await recorder.fill("#name", "recorded")
      await recorder.selectOption("#color", ["blue"])
      await recorder.click("#submit")
      expect(await page.textContent("#output")).toBe("recorded:blue")
      expect(recorder.actions.map((action) => action.type)).toEqual(["goto", "fill", "select", "click"])

      const json = recorder.toJSON()
      const fresh = await harness.newPage()
      const replay = Recorder.fromJSON(fresh, json)
      await replay.replay(fresh)
      expect(await fresh.textContent("#output")).toBe("recorded:blue")
      expect(replay.actions).toHaveLength(4)
      expect(() => Recorder.fromJSON(fresh, JSON.stringify({ version: 99, actions: [] }))).toThrow(/unsupported recording version/)
    } finally {
      await harness.close()
    }
  }, 120_000)
})

describe("battery", () => {
  test("passes on a clean page and reports problems otherwise", async () => {
    const harness = await BrowserTestHarness.create({ viewport: { width: 800, height: 600 }, timeoutMs: 3_000, fixtures: { routes: ROUTES } })
    try {
      const page = await harness.newPage()
      await page.goto(`${harness.url}/`)
      const clean = await runBattery(page)
      expect(clean.ok).toBe(true)
      expect(clean.errors).toBe(0)
      expect(clean.checks.find((check) => check.id === "title-present")?.ok).toBe(true)
      expect(clean.checks).toHaveLength(defaultChecks().length)

      const broken = await harness.newPage()
      await broken.setContent(`<html><head></head><body><img src="data:image/png;base64,iVBORw0KGgo="><button></button><a>no href</a><script>console.error("boom")</script></body></html>`)
      await Bun.sleep(100)
      const result = await runBattery(broken)
      expect(result.ok).toBe(false)
      expect(result.errors).toBeGreaterThanOrEqual(3)
      expect(result.checks.find((check) => check.id === "title-present")?.ok).toBe(false)
      expect(result.checks.find((check) => check.id === "images-have-alt")?.ok).toBe(false)
      expect(result.checks.find((check) => check.id === "controls-accessible")?.ok).toBe(false)
      expect(result.checks.find((check) => check.id === "no-console-errors")?.ok).toBe(false)
      expect(result.warnings).toBeGreaterThanOrEqual(1)

      const custom = await runBattery(broken, {
        checks: [
          {
            id: "has-body",
            description: "body exists",
            severity: "error",
            run: async (target) => ({ ok: (await target.count("body")) === 1 }),
          },
          {
            id: "always-throws",
            description: "throws",
            severity: "warning",
            run: async () => {
              throw new Error("kaboom")
            },
          },
        ],
      })
      expect(custom.checks.map((check) => check.ok)).toEqual([true, false])
      expect(custom.errors).toBe(0)
      expect(custom.warnings).toBe(1)
    } finally {
      await harness.close()
    }
  }, 120_000)
})
