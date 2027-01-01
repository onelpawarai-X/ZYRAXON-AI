// Copyright (c) 2027 onelpawarai. All rights reserved.

import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Browser, Page } from "@zyraxon-ai/own-browser"
import { chromium, type LaunchOptionsWithContext } from "@zyraxon-ai/own-playwright"
import { expectPage, type PageAssertions } from "./assertions"
import { startFixtureServer, type FixtureServer, type FixtureServerOptions } from "./server"

export interface HarnessOptions {
  launch?: LaunchOptionsWithContext
  viewport?: { width: number; height: number }
  timeoutMs?: number
  /** Directory for failure artifacts; defaults to ./test-results/<timestamp>. */
  artifactsDir?: string
  captureArtifacts?: boolean
  fixtures?: FixtureServerOptions & { enabled?: boolean }
}

export interface StepContext {
  page: Page
  harness: BrowserTestHarness
  expect: PageAssertions
}

export interface Step {
  name: string
  run: (context: StepContext) => Promise<void> | void
}

export interface StepResult {
  name: string
  status: "passed" | "failed"
  durationMs: number
  error?: string
  artifacts?: Record<string, string>
}

export interface ScenarioResult {
  name: string
  status: "passed" | "failed"
  durationMs: number
  steps: StepResult[]
}

export interface CaptureResult {
  screenshot?: string
  html?: string
  console?: string
  network?: string
}

/** Browser test harness with fixture server, assertions and failure artifacts. */
export class BrowserTestHarness {
  readonly browser: Browser
  readonly artifactsDir: string
  readonly fixtures?: FixtureServer
  readonly timeoutMs: number
  #page?: Page

  private constructor(browser: Browser, artifactsDir: string, fixtures: FixtureServer | undefined, timeoutMs: number) {
    this.browser = browser
    this.artifactsDir = artifactsDir
    this.fixtures = fixtures
    this.timeoutMs = timeoutMs
  }

  static async create(options: HarnessOptions = {}): Promise<BrowserTestHarness> {
    const browser = await chromium.launch({
      headless: true,
      timeoutMs: options.launch?.timeoutMs ?? 45_000,
      viewport: options.viewport ?? { width: 1024, height: 768 },
      ...options.launch,
    })
    const fixtures = options.fixtures?.enabled === false ? undefined : startFixtureServer(options.fixtures ?? {})
    const artifactsDir = resolve(options.artifactsDir ?? join(process.cwd(), "test-results", `run-${Date.now()}`))
    mkdirSync(artifactsDir, { recursive: true })
    return new BrowserTestHarness(browser, artifactsDir, fixtures, options.timeoutMs ?? 10_000)
  }

  get page(): Page {
    if (!this.#page) throw new Error("harness.page is not available before newPage()")
    return this.#page
  }

  get url(): string | undefined {
    return this.fixtures?.url
  }

  async newPage(): Promise<Page> {
    this.#page = await this.browser.newPage()
    return this.#page
  }

  expect(page: Page = this.page): PageAssertions {
    return expectPage(page, { timeoutMs: this.timeoutMs })
  }

  /** Captures a screenshot, DOM snapshot, console log and network log. */
  async capture(page: Page = this.page, label = "capture"): Promise<CaptureResult> {
    const safe = label.replace(/[^a-z0-9-_]+/gi, "-").slice(0, 80)
    const result: CaptureResult = {}
    try {
      const screenshot = await page.screenshot()
      const path = join(this.artifactsDir, `${safe}.png`)
      writeFileSync(path, screenshot)
      result.screenshot = path
    } catch {
      // Screenshots can fail if the page crashed; keep going.
    }
    try {
      const html = await page.content()
      const path = join(this.artifactsDir, `${safe}.html`)
      writeFileSync(path, html)
      result.html = path
    } catch {
      // ignore
    }
    try {
      const console = page.consoleMessages().map((message) => `[${message.type}] ${message.text}`).join("\n")
      const path = join(this.artifactsDir, `${safe}.console.txt`)
      writeFileSync(path, console)
      result.console = path
    } catch {
      // ignore
    }
    try {
      const network = page.requests().map((record) => `${record.method} ${record.url} -> ${record.response?.status ?? record.failed ?? "pending"}`).join("\n")
      const path = join(this.artifactsDir, `${safe}.network.txt`)
      writeFileSync(path, network)
      result.network = path
    } catch {
      // ignore
    }
    return result
  }

  async step(name: string, run: (context: StepContext) => Promise<void> | void): Promise<StepResult> {
    const page = this.page
    const started = Date.now()
    try {
      await run({ page, harness: this, expect: this.expect(page) })
      return { name, status: "passed", durationMs: Date.now() - started }
    } catch (error) {
      const capture = await this.capture(page, name)
      const artifacts: Record<string, string> = {}
      for (const [kind, path] of Object.entries(capture)) if (path) artifacts[kind] = path
      return { name, status: "failed", durationMs: Date.now() - started, error: (error as Error).message, artifacts }
    }
  }

  async scenario(name: string, steps: Step[]): Promise<ScenarioResult> {
    const started = Date.now()
    const results: StepResult[] = []
    for (const step of steps) {
      const result = await this.step(step.name, step.run)
      results.push(result)
      if (result.status === "failed") break
    }
    return { name, status: results.every((result) => result.status === "passed") ? "passed" : "failed", durationMs: Date.now() - started, steps: results }
  }

  /** Markdown report for a scenario result. */
  report(result: ScenarioResult): string {
    const lines = [`# ${result.name}`, "", `Status: **${result.status}** (${result.durationMs}ms)`, "", "| Step | Status | Duration | Error |", "| --- | --- | --- | --- |"]
    for (const step of result.steps) {
      lines.push(`| ${step.name} | ${step.status} | ${step.durationMs}ms | ${step.error ?? ""} |`)
    }
    const artifacts = result.steps.flatMap((step) => Object.entries(step.artifacts ?? {}).map(([kind, path]) => `- ${step.name}: ${kind} → ${path}`))
    if (artifacts.length > 0) lines.push("", "## Artifacts", ...artifacts)
    return lines.join("\n")
  }

  async close(): Promise<void> {
    await this.fixtures?.close()
    await this.browser.close()
  }
}

export async function createHarness(options: HarnessOptions = {}): Promise<BrowserTestHarness> {
  return BrowserTestHarness.create(options)
}
