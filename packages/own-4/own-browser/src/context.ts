// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  BrowserError,
  Metrics,
  poll,
  type BrowserSandbox,
  type CdpClient,
} from "@zyraxon-ai/own-browser-core"
import type { ArtifactStore } from "./artifacts"
import { Page, type PageHost } from "./page"
import type { RouteHandler } from "./network"
import type { TracingOptions, TraceResult } from "./tracing"

export interface ContextOptions {
  viewport?: { width: number; height: number; deviceScaleFactor?: number }
  deviceScaleFactor?: number
  isMobile?: boolean
  hasTouch?: boolean
  userAgent?: string
  locale?: string
  timezone?: string
  colorScheme?: "light" | "dark"
  extraHTTPHeaders?: Record<string, string>
  initScripts?: string[]
  offline?: boolean
  downloadDir?: string
  storageState?: { cookies?: Array<Record<string, unknown>> }
}

/**
 * An isolated browsing context. Maps 1:1 onto a CDP browser context
 * (`Target.createBrowserContext`) when incognito storage is requested, and owns
 * page lifecycle, shared init scripts, routing and artifacts.
 */
export class BrowserContext implements PageHost {
  readonly browser: { attachPage(targetId: string, context: BrowserContext): Promise<Page>; releasePage(page: Page): void }
  readonly metrics: Metrics
  readonly artifacts?: ArtifactStore
  readonly sandbox: BrowserSandbox
  readonly defaultTimeoutMs: number
  readonly cdp: CdpClient
  readonly browserContextId?: string
  readonly options: ContextOptions
  #pages: Page[] = []
  #routes: Array<{ pattern: string | RegExp | ((url: string) => boolean); handler: RouteHandler }> = []
  #closed = false

  constructor(
    browser: { attachPage(targetId: string, context: BrowserContext): Promise<Page>; releasePage(page: Page): void },
    cdp: CdpClient,
    options: ContextOptions & { metrics: Metrics; artifacts?: ArtifactStore; sandbox: BrowserSandbox; defaultTimeoutMs: number; browserContextId?: string },
  ) {
    this.browser = browser
    this.cdp = cdp
    this.metrics = options.metrics
    this.artifacts = options.artifacts
    this.sandbox = options.sandbox
    this.defaultTimeoutMs = options.defaultTimeoutMs
    this.browserContextId = options.browserContextId
    this.options = options
  }

  get closed(): boolean {
    return this.#closed
  }

  pages(): Page[] {
    return this.#pages.filter((page) => !page.closed)
  }

  /** Creates a page and applies context-level emulation, headers and routes. */
  async newPage(options: { viewport?: { width: number; height: number; deviceScaleFactor?: number } } = {}): Promise<Page> {
    if (this.#closed) throw new BrowserError("context is closed", { code: "closed" })
    this.sandbox.checkPageBudget(this.pages().length)
    const params: Record<string, unknown> = { url: "about:blank" }
    if (this.browserContextId) params.browserContextId = this.browserContextId
    const { targetId } = await this.cdp.send<{ targetId: string }>("Target.createTarget", params)
    const page = await this.browser.attachPage(targetId, this)
    await this.#applyContextSettings(page)
    const viewport = options.viewport ?? this.options.viewport
    const deviceMetrics = this.options.deviceScaleFactor !== undefined || this.options.isMobile || this.options.hasTouch
    if (viewport && !deviceMetrics) await page.setViewportSize(viewport)
    this.#pages.push(page)
    this.metrics.increment("context.page.created")
    return page
  }

  /** Registers an already-attached page (used for popups discovered by the browser). */
  adoptPage(page: Page): void {
    if (this.#pages.includes(page)) return
    this.#pages.push(page)
  }

  async #applyContextSettings(page: Page): Promise<void> {
    if (this.options.userAgent) {
      await page.session.send("Emulation.setUserAgentOverride", { userAgent: this.options.userAgent })
    }
    if (this.options.locale) {
      await page.session.send("Emulation.setLocaleOverride", { locale: this.options.locale }).catch(() => {})
    }
    if (this.options.timezone) {
      await page.session.send("Emulation.setTimezoneOverride", { timezoneId: this.options.timezone }).catch(() => {})
    }
    const viewport = this.options.viewport
    if (this.options.deviceScaleFactor !== undefined || this.options.isMobile || this.options.hasTouch) {
      await page.setViewportSize({
        width: viewport?.width ?? 1280,
        height: viewport?.height ?? 800,
        deviceScaleFactor: this.options.deviceScaleFactor ?? viewport?.deviceScaleFactor ?? 1,
        mobile: this.options.isMobile ?? false,
      })
      if (this.options.hasTouch) await page.session.send("Emulation.setTouchEmulationEnabled", { enabled: true })
    }
    if (this.options.colorScheme) {
      await page.emulateMedia({ colorScheme: this.options.colorScheme })
    }
    if (this.options.extraHTTPHeaders) {
      await page.setExtraHTTPHeaders(this.options.extraHTTPHeaders)
    }
    if (this.options.offline) {
      await page.session.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
    }
    for (const script of this.options.initScripts ?? []) {
      await page.addInitScript(script)
    }
    for (const route of this.#routes) {
      await page.route(route.pattern, route.handler)
    }
    if (this.options.storageState?.cookies?.length) {
      for (const cookie of this.options.storageState.cookies) {
        await page.setCookie(cookie as Parameters<Page["setCookie"]>[0]).catch(() => {})
      }
    }
  }

  /** Applies a route to every current and future page in this context. */
  async route(pattern: string | RegExp | ((url: string) => boolean), handler: RouteHandler): Promise<void> {
    this.#routes.push({ pattern, handler })
    for (const page of this.pages()) await page.route(pattern, handler)
  }

  async unrouteAll(): Promise<void> {
    this.#routes = []
    for (const page of this.pages()) await page.unrouteAll()
  }

  async addInitScript(source: string): Promise<void> {
    this.options.initScripts = [...(this.options.initScripts ?? []), source]
    for (const page of this.pages()) await page.addInitScript(source)
  }

  async setExtraHTTPHeaders(headers: Record<string, string>): Promise<void> {
    this.options.extraHTTPHeaders = headers
    for (const page of this.pages()) await page.setExtraHTTPHeaders(headers)
  }

  async cookies(urls?: string[]): Promise<Array<Record<string, unknown>>> {
    const pages = this.pages()
    if (pages.length === 0) {
      const page = await this.newPage()
      return page.cookies(urls)
    }
    return pages[0]!.cookies(urls)
  }

  async addCookies(cookies: Array<Record<string, unknown>>): Promise<void> {
    const pages = this.pages()
    if (pages.length === 0) throw new BrowserError("no page available to set cookies", { code: "action" })
    for (const cookie of cookies) await pages[0]!.setCookie(cookie as Parameters<Page["setCookie"]>[0])
  }

  async clearCookies(): Promise<void> {
    for (const page of this.pages()) await page.clearCookies()
  }

  async storageState(): Promise<{ cookies: Array<Record<string, unknown>>; origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }> }> {
    const pages = this.pages()
    if (pages.length === 0) return { cookies: [], origins: [] }
    return pages[0]!.storageState()
  }

  async grantPermissions(permissions: string[], origin?: string): Promise<void> {
    const params: Record<string, unknown> = { permissions }
    if (origin) params.origin = origin
    if (this.browserContextId) params.browserContextId = this.browserContextId
    await this.cdp.send("Browser.grantPermissions", params)
  }

  async resetPermissions(): Promise<void> {
    const params: Record<string, unknown> = {}
    if (this.browserContextId) params.browserContextId = this.browserContextId
    await this.cdp.send("Browser.resetPermissions", params)
  }

  /** Waits for a popup page matching the predicate. */
  async waitForPage(predicate: (page: Page) => boolean = () => true, options: { timeoutMs?: number } = {}): Promise<Page> {
    return poll(
      () => {
        const existing = this.pages().find(predicate)
        return existing ?? false
      },
      { timeoutMs: options.timeoutMs ?? this.defaultTimeoutMs, intervalMs: 100, message: "no matching page appeared" },
    )
  }

  /**
   * Runs independent tasks across N parallel pages with bounded concurrency,
   * closing the extra pages afterwards. Failures are collected, not swallowed.
   */
  async runParallel<T>(
    tasks: Array<(page: Page, index: number) => Promise<T>>,
    options: { concurrency?: number; closePages?: boolean; onPageError?: (error: unknown, index: number) => void } = {},
  ): Promise<Array<{ ok: true; value: T } | { ok: false; error: unknown }>> {
    const concurrency = Math.max(1, options.concurrency ?? Math.min(4, tasks.length))
    const results: Array<{ ok: true; value: T } | { ok: false; error: unknown }> = new Array(tasks.length)
    const created: Page[] = []
    let cursor = 0
    const workers = Array.from({ length: concurrency }, async () => {
      while (cursor < tasks.length) {
        const index = cursor++
        const task = tasks[index]!
        const page = await this.newPage()
        created.push(page)
        try {
          results[index] = { ok: true, value: await task(page, index) }
        } catch (error) {
          results[index] = { ok: false, error }
          options.onPageError?.(error, index)
        }
      }
    })
    await Promise.all(workers)
    if (options.closePages !== false) {
      await Promise.all(created.map((page) => page.close().catch(() => {})))
    }
    return results
  }

  async startTracing(options: TracingOptions = {}): Promise<void> {
    for (const page of this.pages()) await page.startTracing(options)
  }

  async stopTracing(): Promise<TraceResult[]> {
    return Promise.all(this.pages().map((page) => page.stopTracing().catch(() => ({ events: 0 }))))
  }

  onPageClosed(page: Page): void {
    this.#pages = this.#pages.filter((entry) => entry !== page)
    this.browser.releasePage(page)
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    await Promise.all(this.pages().map((page) => page.close().catch(() => {})))
    this.#pages = []
    if (this.browserContextId) {
      await this.cdp.send("Target.disposeBrowserContext", { browserContextId: this.browserContextId }).catch(() => {})
    }
    this.metrics.increment("context.closed")
  }
}
