// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  ArtifactStore,
  Browser,
  BrowserError,
  BrowserSandbox,
  Metrics,
  type BrowserSandboxOptions,
  type ElementDescriptor,
  type LaunchOptions,
  type Page,
  type ScreenshotOptions,
} from "@zyraxon-ai/own-browser"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { chromium } from "@zyraxon-ai/own-playwright"
import type { NetworkRequestRecord } from "@zyraxon-ai/own-browser"

export interface ControllerOptions {
  launch?: LaunchOptions
  sandbox?: BrowserSandboxOptions
  artifactsDir?: string
  headless?: boolean
  viewport?: { width: number; height: number }
  defaultTimeoutMs?: number
  readOnly?: boolean
  device?: string
  metrics?: Metrics
  dialogBehavior?: "accept" | "dismiss" | "defer"
}

export interface SnapshotResult {
  text: string
  refs: Record<string, { id: number; role: string | null; name: string }>
  nodes: number
  url: string
  title: string
}

export interface TargetSpec {
  ref?: string
  selector?: string
  element?: string
}

function renderTree(node: unknown, depth = 0, lines: string[] = []): string[] {
  if (!node || typeof node !== "object") return lines
  const entry = node as Record<string, unknown>
  const indent = "  ".repeat(depth)
  const role = String(entry.role ?? "generic")
  const name = entry.name ? ` "${String(entry.name).replace(/\s+/g, " ").trim()}"` : ""
  const value = entry.value ? ` value="${String(entry.value)}"` : ""
  const checked = entry.checked === true ? " checked" : ""
  const disabled = entry.disabled === true ? " disabled" : ""
  const visible = entry.visible === false ? " hidden" : ""
  const ref = entry.ref ? ` [ref=${String(entry.ref)}]` : ""
  lines.push(`${indent}- ${role}${name}${value}${checked}${disabled}${visible}${ref}`)
  const children = entry.children
  if (Array.isArray(children)) for (const child of children) renderTree(child, depth + 1, lines)
  return lines
}

/**
 * Stateful browser controller shared by every MCP tool. Owns the browser
 * lifecycle, the current page, the ref table produced by snapshots, dialog
 * handling, tracing and artifacts.
 */
export class BrowserController {
  readonly metrics: Metrics
  readonly sandbox: BrowserSandbox
  readonly artifacts: ArtifactStore
  readonly options: ControllerOptions
  #browser?: Browser
  #page?: Page
  #refs = new Map<string, number>()
  #openDialog: { type: string; message: string } | null = null
  #deferDialogs: boolean
  #tracing = false

  constructor(options: ControllerOptions = {}) {
    this.options = options
    this.metrics = options.metrics ?? new Metrics()
    this.sandbox = new BrowserSandbox({ readOnly: options.readOnly, ...options.sandbox })
    this.artifacts = new ArtifactStore(options.artifactsDir ?? process.env.ZYRAXON_ARTIFACTS_DIR ?? join(tmpdir(), "zyraxon-browser-artifacts"))
    this.#deferDialogs = options.dialogBehavior === "defer"
  }

  get browser(): Browser | undefined {
    return this.#browser
  }

  get currentPage(): Page | undefined {
    return this.#page && !this.#page.closed ? this.#page : undefined
  }

  get openDialog(): { type: string; message: string } | null {
    return this.#openDialog
  }

  get tracing(): boolean {
    return this.#tracing
  }

  async ensureBrowser(): Promise<Browser> {
    if (this.#browser && !this.#browser.closed) return this.#browser
    await this.artifacts.init()
    this.#browser = await chromium.launch({
      headless: this.options.headless ?? true,
      timeoutMs: this.options.launch?.timeoutMs ?? 45_000,
      viewport: this.options.viewport ?? { width: 1280, height: 800 },
      device: this.options.device,
      artifacts: this.artifacts,
      sandbox: this.sandbox,
      metrics: this.metrics,
      defaultTimeoutMs: this.options.defaultTimeoutMs ?? 15_000,
      ...this.options.launch,
    })
    return this.#browser
  }

  async page(): Promise<Page> {
    const existing = this.currentPage
    if (existing) return existing
    const browser = await this.ensureBrowser()
    const page = await browser.newPage({ viewport: this.options.viewport ?? { width: 1280, height: 800 } })
    this.#bindPage(page)
    this.#page = page
    return page
  }

  #bindPage(page: Page): void {
    page.onDialog((dialog) => {
      this.#openDialog = { type: dialog.type, message: dialog.message }
      this.metrics.increment("mcp.dialog", 1, { type: dialog.type })
      if (!this.#deferDialogs) {
        const accept = this.options.dialogBehavior !== "dismiss"
        return page.session
          .send("Page.handleJavaScriptDialog", { accept, promptText: dialog.defaultValue })
          .then(() => {
            this.#openDialog = null
          })
          .catch(() => {})
      }
      // Deferred dialogs block the renderer, so auto-accept if nobody answers.
      const timer = setTimeout(() => {
        if (this.#openDialog) {
          this.#openDialog = null
          void page.session.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {})
        }
      }, 30_000)
      timer.unref?.()
    })
  }

  async handleDialog(options: { accept: boolean; promptText?: string }): Promise<void> {
    const page = await this.page()
    if (!this.#openDialog) {
      // Dialogs are auto-handled by default; calling this defensively is a no-op
      // instead of failing the whole agent turn.
      this.metrics.increment("mcp.dialog.noop")
      return
    }
    await page.session.send("Page.handleJavaScriptDialog", { accept: options.accept, ...(options.promptText ? { promptText: options.promptText } : {}) })
    this.#openDialog = null
    this.metrics.increment("mcp.dialog.handled", 1, { accept: options.accept })
  }

  async snapshot(options: { maxNodes?: number } = {}): Promise<SnapshotResult> {
    const page = await this.page()
    const snapshot = await page.accessibilitySnapshot({ maxNodes: options.maxNodes ?? 1200 })
    this.#refs = new Map(Object.entries(snapshot.refs).map(([ref, info]) => [ref, info.id]))
    const text = renderTree(snapshot.tree).join("\n")
    return {
      text,
      refs: snapshot.refs,
      nodes: snapshot.count,
      url: await page.url(),
      title: await page.title(),
    }
  }

  /** Resolves a ref, selector or visible text into an element descriptor. */
  async target(spec: TargetSpec, options: { timeoutMs?: number } = {}): Promise<ElementDescriptor> {
    const page = await this.page()
    if (spec.ref) {
      const id = this.#refs.get(spec.ref)
      if (id === undefined) throw new BrowserError(`unknown ref ${spec.ref}; call browser_snapshot first`, { code: "selector", retryable: false })
      const descriptor = await page.descriptorById(id)
      if (!descriptor) throw new BrowserError(`ref ${spec.ref} is detached; take a new snapshot`, { code: "selector", retryable: false })
      return descriptor
    }
    if (spec.selector) return page.resolveOne(spec.selector, { timeoutMs: options.timeoutMs, strict: false })
    if (spec.element) return page.locator(`text=${spec.element}`).elementHandle({ timeoutMs: options.timeoutMs }).then((handle) => handle.descriptor)
    throw new BrowserError("one of ref, selector or element is required", { code: "action", retryable: false })
  }

  async navigate(url: string, options: { waitUntil?: "load" | "domcontentloaded" | "networkidle" } = {}): Promise<{ url: string; status: number; title: string }> {
    const page = await this.page()
    const response = await page.goto(url, { waitUntil: options.waitUntil ?? "load" })
    return { url: await page.url(), status: response?.status ?? 0, title: await page.title() }
  }

  async goBack(): Promise<{ url: string; title: string }> {
    const page = await this.page()
    await page.goBack()
    return { url: await page.url(), title: await page.title() }
  }

  async goForward(): Promise<{ url: string; title: string }> {
    const page = await this.page()
    await page.goForward()
    return { url: await page.url(), title: await page.title() }
  }

  async click(spec: TargetSpec, options: { button?: "left" | "right" | "middle"; doubleClick?: boolean; modifiers?: Array<"Alt" | "Control" | "ControlOrMeta" | "Meta" | "Shift"> } = {}): Promise<void> {
    const descriptor = await this.target(spec)
    const page = await this.page()
    await page.clickById(descriptor, { button: options.button, clickCount: options.doubleClick ? 2 : 1, modifiers: options.modifiers })
  }

  async type(spec: TargetSpec, value: string, options: { slowly?: boolean; submit?: boolean } = {}): Promise<void> {
    const descriptor = await this.target(spec)
    const page = await this.page()
    await page.fillById(descriptor, "")
    await page.pressById(descriptor, "End")
    await page.fillById(descriptor, value)
    if (options.slowly) {
      await page.fillById(descriptor, "")
      await page.pressById(descriptor, "End")
      for (const char of value) {
        await page.pressById(descriptor, char)
        await Bun.sleep(20)
      }
    }
    if (options.submit) await page.press("Enter")
  }

  async hover(spec: TargetSpec): Promise<void> {
    const descriptor = await this.target(spec)
    const page = await this.page()
    await page.hoverById(descriptor)
  }

  async selectOption(spec: TargetSpec, values: string[]): Promise<string[]> {
    const descriptor = await this.target(spec)
    const page = await this.page()
    return page.selectOptionById(descriptor, values)
  }

  async fillForm(fields: Array<{ name?: string; ref?: string; selector?: string; element?: string; type?: string; value?: string }>): Promise<Array<{ field: string; ok: boolean }>> {
    const page = await this.page()
    const results: Array<{ field: string; ok: boolean }> = []
    for (const field of fields) {
      const descriptor = await this.target({ ref: field.ref, selector: field.selector, element: field.element })
      const label = field.name ?? field.ref ?? field.selector ?? field.element ?? `#${descriptor.id}`
      const kind = field.type ?? (descriptor.role === "checkbox" || descriptor.role === "radio" ? "checkbox" : descriptor.role === "combobox" || descriptor.role === "listbox" ? "combobox" : "text")
      if (kind === "checkbox" || kind === "radio") {
        await page.setCheckedById(descriptor, field.value === "true" || field.value === "checked", {})
      } else if (kind === "combobox" || kind === "listbox") {
        await page.selectOptionById(descriptor, (field.value ?? "").split(",").map((entry) => entry.trim()))
      } else {
        await page.fillById(descriptor, field.value ?? "")
      }
      results.push({ field: label, ok: true })
    }
    return results
  }

  async press(key: string): Promise<void> {
    const page = await this.page()
    await page.press(key)
  }

  async drag(start: TargetSpec, end: TargetSpec): Promise<void> {
    const source = await this.target(start)
    const target = await this.target(end)
    const page = await this.page()
    const from = await page.boundingBoxById(source)
    const to = await page.boundingBoxById(target)
    await page.session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x + from.width / 2, y: from.y + from.height / 2, button: "none" })
    await page.session.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x + from.width / 2, y: from.y + from.height / 2, button: "left", clickCount: 1 })
    for (let step = 1; step <= 8; step += 1) {
      const x = from.x + from.width / 2 + ((to.x - from.x + (to.width - from.width) / 2) * step) / 8
      const y = from.y + from.height / 2 + ((to.y - from.y + (to.height - from.height) / 2) * step) / 8
      await page.session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left" })
    }
    await page.session.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to.x + to.width / 2, y: to.y + to.height / 2, button: "left", clickCount: 1 })
  }

  async screenshot(options: { fullPage?: boolean; type?: "png" | "jpeg"; quality?: number; name?: string } = {}): Promise<{ bytes: Uint8Array; artifact?: string; mimeType: string }> {
    const page = await this.page()
    const type = options.type ?? "png"
    const bytes = await page.screenshot({ fullPage: options.fullPage, type, quality: options.quality })
    const name = options.name ?? `screenshot-${Date.now()}.${type === "jpeg" ? "jpg" : "png"}`
    const artifact = await this.artifacts.write(name, bytes, "screenshot", { url: await page.url(), fullPage: options.fullPage ?? false })
    return { bytes, artifact: artifact.name, mimeType: type === "jpeg" ? "image/jpeg" : "image/png" }
  }

  async consoleMessages(level?: string): Promise<Array<{ type: string; text: string; timestamp: number; location?: unknown }>> {
    const page = await this.page()
    const messages = page.consoleMessages()
    const filtered = level ? messages.filter((message) => message.type === level) : messages
    return filtered.slice(-200)
  }

  async networkRequests(options: { includeStatic?: boolean } = {}): Promise<Array<{ index: number; method: string; url: string; status?: number; resourceType: string; bytes: number; durationMs?: number; failed?: string }>> {
    const page = await this.page()
    const staticTypes = new Set(["Image", "Font", "Stylesheet", "Media", "Manifest"])
    return page
      .requests()
      .filter((record) => options.includeStatic !== false || !staticTypes.has(record.resourceType))
      .map((record, index) => ({
        index,
        method: record.method,
        url: record.url,
        status: record.response?.status,
        resourceType: record.resourceType,
        bytes: record.encodedBytes,
        durationMs: record.durationMs,
        failed: record.failed,
      }))
  }

  async networkRequest(index: number): Promise<Record<string, unknown>> {
    const page = await this.page()
    const record = page.requests()[index]
    if (!record) throw new BrowserError(`no network request at index ${index}`, { code: "action", retryable: false })
    const summary = this.#requestSummary(record)
    try {
      const body = await page.network.body(record)
      const isText = (record.response?.mimeType ?? "").match(/json|text|javascript|xml|x-www-form-urlencoded/)
      return { ...summary, body: isText ? Buffer.from(body).toString("utf8").slice(0, 20_000) : undefined, bodyBase64: isText ? undefined : Buffer.from(body.subarray(0, 20_000)).toString("base64") }
    } catch (error) {
      return { ...summary, bodyError: error instanceof Error ? error.message : String(error) }
    }
  }

  #requestSummary(record: NetworkRequestRecord): Record<string, unknown> {
    return {
      url: record.url,
      method: record.method,
      resourceType: record.resourceType,
      status: record.response?.status,
      statusText: record.response?.statusText,
      mimeType: record.response?.mimeType,
      requestHeaders: record.headers,
      responseHeaders: record.response?.headers,
      postData: record.postData,
      encodedBytes: record.encodedBytes,
      durationMs: record.durationMs,
      failed: record.failed,
      redirects: record.redirects,
    }
  }

  async tabs(action: "list" | "new" | "close" | "select", index?: number): Promise<{ tabs: Array<{ index: number; url: string; title: string; active: boolean }>; active: number }> {
    const browser = await this.ensureBrowser()
    const context = browser.defaultContext()
    let pages = context.pages()
    if (action === "new") {
      this.sandbox.checkPageBudget(pages.length)
      const page = await context.newPage({ viewport: this.options.viewport ?? { width: 1280, height: 800 } })
      this.#bindPage(page)
      this.#page = page
      pages = context.pages()
    } else if (action === "close") {
      const current = this.currentPage
      const target = pages[index ?? (current ? pages.indexOf(current) : 0)]
      if (!target) throw new BrowserError(`no tab at index ${index ?? "current"}`, { code: "action", retryable: false })
      await target.close()
      pages = context.pages()
      if (this.#page === target) this.#page = pages[0]
    } else if (action === "select") {
      const target = pages[index ?? 0]
      if (!target) throw new BrowserError(`no tab at index ${index ?? 0}`, { code: "action", retryable: false })
      await target.bringToFront()
      this.#page = target
    }
    const tabs = await Promise.all(
      pages.map(async (page, position) => ({
        index: position,
        url: page.currentUrl(),
        title: await page.title().catch(() => ""),
        active: page === this.currentPage,
      })),
    )
    return { tabs, active: Math.max(0, pages.indexOf(this.currentPage!)) }
  }

  async resize(width: number, height: number): Promise<void> {
    const page = await this.page()
    await page.setViewportSize({ width, height })
    this.metrics.increment("mcp.resize")
  }

  async waitFor(options: { text?: string; textGone?: string; timeMs?: number; timeoutMs?: number }): Promise<void> {
    const page = await this.page()
    if (options.timeMs) {
      await Bun.sleep(Math.min(options.timeMs, 60_000))
      return
    }
    if (options.text) {
      await page.waitForFunction(`(document.body ? document.body.innerText : "").includes(${JSON.stringify(options.text)})`, undefined, {
        timeoutMs: options.timeoutMs ?? this.options.defaultTimeoutMs ?? 15_000,
      })
    }
    if (options.textGone) {
      await page.waitForFunction(`!(document.body ? document.body.innerText : "").includes(${JSON.stringify(options.textGone)})`, undefined, {
        timeoutMs: options.timeoutMs ?? this.options.defaultTimeoutMs ?? 15_000,
      })
    }
  }

  async evaluate(expression: string, spec?: TargetSpec): Promise<unknown> {
    const page = await this.page()
    if (spec) {
      const descriptor = await this.target(spec)
      const objectId = await page.objectIdFor(descriptor)
      const result = await page.session.send<{ result: { value?: unknown }; exceptionDetails?: Record<string, unknown> }>("Runtime.callFunctionOn", {
        objectId,
        functionDeclaration: expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      })
      if (result.exceptionDetails) throw new BrowserError(`evaluation failed: ${JSON.stringify(result.exceptionDetails)}`, { code: "action", retryable: false })
      return result.result.value
    }
    const isFunctionSource = /^\s*(async\s*)?(\(|function\b|[\w$]+\s*=>)/.test(expression)
    return page.evaluate(isFunctionSource ? `(${expression})()` : expression)
  }

  async upload(paths: string[]): Promise<void> {
    for (const path of paths) this.sandbox.checkUpload(path)
    const page = await this.page()
    await page.setInputFiles("css=input[type=file]", paths)
  }

  async storageState(): Promise<unknown> {
    const page = await this.page()
    return page.storageState()
  }

  async trace(action: "start" | "stop", name?: string): Promise<{ tracing: boolean; artifact?: string; events?: number }> {
    const page = await this.page()
    if (action === "start") {
      await page.startTracing({ screenshots: true, name: name ?? "mcp-trace" })
      this.#tracing = true
      return { tracing: true }
    }
    const result = await page.stopTracing()
    this.#tracing = false
    return { tracing: false, artifact: result.artifact?.name, events: result.events }
  }

  async route(pattern: string, options: { status?: number; body?: string; contentType?: string; abort?: boolean }): Promise<void> {
    const page = await this.page()
    await page.route(pattern, async (route) => {
      if (options.abort) return route.abort()
      await route.fulfill({
        status: options.status ?? 200,
        contentType: options.contentType ?? "application/json",
        body: options.body ?? "{}",
      })
    })
  }

  metricsSnapshot(): Record<string, unknown> {
    return {
      metrics: this.metrics.snapshot(),
      artifacts: this.artifacts.index(),
      pages: this.#browser?.pages().length ?? 0,
      tracing: this.#tracing,
    }
  }

  async close(): Promise<void> {
    if (this.#browser) await this.#browser.close().catch(() => {})
    this.#browser = undefined
    this.#page = undefined
    this.#refs.clear()
  }
}
