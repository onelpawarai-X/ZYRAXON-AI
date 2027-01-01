// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  BrowserError,
  BrowserSandbox,
  CdpClient,
  launchChromium,
  Metrics,
  type BrowserSandboxOptions,
  type CdpClientOptions,
  type LaunchOptions,
  type LaunchedBrowser,
} from "@zyraxon-ai/own-browser-core"
import { ArtifactStore } from "./artifacts"
import { BrowserContext, type ContextOptions } from "./context"
import { Page } from "./page"

export interface BrowserOptions {
  metrics?: Metrics
  artifacts?: ArtifactStore
  sandbox?: BrowserSandbox
  sandboxOptions?: BrowserSandboxOptions
  defaultTimeoutMs?: number
  cdp?: CdpClientOptions
  /** Convenience: create an artifact store rooted here. */
  artifactsDir?: string
}

export interface LaunchBrowserOptions extends LaunchOptions, BrowserOptions {
  context?: ContextOptions
}

/**
 * Browser-level API: contexts, pages, popup tracking and process lifecycle.
 * Owns a CDP connection and never leaks targets or browser processes.
 */
export class Browser {
  readonly cdp: CdpClient
  readonly metrics: Metrics
  readonly artifacts?: ArtifactStore
  readonly sandbox: BrowserSandbox
  readonly defaultTimeoutMs: number
  #contexts: BrowserContext[] = []
  #pages = new Map<string, Page>()
  #launched?: LaunchedBrowser
  #closed = false
  #popupHandlers: Array<(page: Page) => void> = []

  private constructor(cdp: CdpClient, options: BrowserOptions = {}) {
    this.cdp = cdp
    this.metrics = options.metrics ?? cdp.metrics
    this.artifacts = options.artifacts
    this.sandbox = options.sandbox ?? new BrowserSandbox(options.sandboxOptions)
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000
  }

  static async launch(options: LaunchBrowserOptions = {}): Promise<Browser> {
    const launched = await launchChromium({ metrics: options.metrics, ...options })
    const artifacts = options.artifacts ?? (options.artifactsDir ? new ArtifactStore(options.artifactsDir) : undefined)
    if (artifacts) await artifacts.init()
    const browser = new Browser(launched.cdp, { ...options, artifacts, metrics: launched.cdp.metrics })
    browser.#launched = launched
    browser.#bindTargets()
    return browser
  }

  static async connect(wsEndpoint: string, options: BrowserOptions = {}): Promise<Browser> {
    const cdp = await CdpClient.connect(wsEndpoint, options.cdp)
    const artifacts = options.artifacts ?? (options.artifactsDir ? new ArtifactStore(options.artifactsDir) : undefined)
    if (artifacts) await artifacts.init()
    const browser = new Browser(cdp, { ...options, artifacts })
    browser.#bindTargets()
    return browser
  }

  /** Accepts either a ws:// endpoint or an http://host:port DevTools endpoint. */
  static async connectOverCDP(endpointUrl: string, options: BrowserOptions = {}): Promise<Browser> {
    if (endpointUrl.startsWith("ws://") || endpointUrl.startsWith("wss://")) return Browser.connect(endpointUrl, options)
    const base = endpointUrl.replace(/\/$/, "")
    const response = await fetch(`${base}/json/version`)
    if (!response.ok) throw new BrowserError(`could not read ${base}/json/version: HTTP ${response.status}`, { code: "transport" })
    const version = (await response.json()) as { webSocketDebuggerUrl?: string }
    if (!version.webSocketDebuggerUrl) throw new BrowserError("DevTools endpoint did not expose webSocketDebuggerUrl", { code: "transport" })
    return Browser.connect(version.webSocketDebuggerUrl, options)
  }

  get closed(): boolean {
    return this.#closed
  }

  get wsEndpoint(): string | null {
    return this.#launched?.wsEndpoint ?? null
  }

  async version(): Promise<{ protocolVersion: string; product: string; revision: string; userAgent: string; jsVersion: string }> {
    return this.cdp.version()
  }

  contexts(): BrowserContext[] {
    return this.#contexts.filter((context) => !context.closed)
  }

  pages(): Page[] {
    return [...this.#pages.values()].filter((page) => !page.closed)
  }

  defaultContext(): BrowserContext {
    const existing = this.#contexts.find((context) => !context.closed && !context.browserContextId)
    if (existing) return existing
    const context = new BrowserContext(this, this.cdp, {
      metrics: this.metrics,
      artifacts: this.artifacts,
      sandbox: this.sandbox,
      defaultTimeoutMs: this.defaultTimeoutMs,
    })
    this.#contexts.push(context)
    return context
  }

  async newContext(options: ContextOptions = {}): Promise<BrowserContext> {
    const { browserContextId } = await this.cdp.send<{ browserContextId: string }>("Target.createBrowserContext", {
      disposeOnDetach: true,
    })
    const context = new BrowserContext(this, this.cdp, {
      ...options,
      metrics: this.metrics,
      artifacts: this.artifacts,
      sandbox: this.sandbox,
      defaultTimeoutMs: this.defaultTimeoutMs,
      browserContextId,
    })
    this.#contexts.push(context)
    this.metrics.increment("browser.context.created")
    return context
  }

  async newPage(options: { viewport?: { width: number; height: number; deviceScaleFactor?: number }; context?: BrowserContext } = {}): Promise<Page> {
    const context = options.context ?? this.defaultContext()
    return context.newPage({ viewport: options.viewport })
  }

  onPage(handler: (page: Page) => void): () => void {
    this.#popupHandlers.push(handler)
    return () => {
      this.#popupHandlers = this.#popupHandlers.filter((entry) => entry !== handler)
    }
  }

  async attachPage(targetId: string, context: BrowserContext): Promise<Page> {
    const session = await this.cdp.attachToTarget(targetId)
    const page = new Page(session, context, { defaultTimeoutMs: this.defaultTimeoutMs })
    await page.init()
    this.#pages.set(targetId, page)
    this.metrics.increment("browser.page.attached")
    return page
  }

  releasePage(page: Page): void {
    for (const [targetId, entry] of this.#pages) {
      if (entry === page) this.#pages.delete(targetId)
    }
  }

  #bindTargets(): void {
    void this.cdp.send("Target.setDiscoverTargets", { discover: true }).catch(() => {})
    this.cdp.on("Target.targetCreated", (params) => {
      const info = (params.targetInfo ?? {}) as Record<string, unknown>
      if (info.type !== "page") return
      const targetId = String(info.targetId)
      const openerId = typeof info.openerId === "string" ? info.openerId : undefined
      if (!openerId || this.#pages.has(targetId)) return
      const opener = this.#pages.get(openerId)
      if (!opener) return
      void (async () => {
        try {
          const context = opener.context as BrowserContext
          const page = await this.attachPage(targetId, context)
          context.adoptPage(page)
          for (const handler of this.#popupHandlers) handler(page)
          this.metrics.increment("browser.popup.attached")
        } catch {
          this.metrics.increment("browser.popup.failed")
        }
      })()
    })
    this.cdp.on("Target.targetDestroyed", (params) => {
      const targetId = String(params.targetId)
      const page = this.#pages.get(targetId)
      if (!page) return
      this.#pages.delete(targetId)
      this.metrics.increment("browser.page.destroyed")
    })
    this.cdp.onDisconnect(() => {
      for (const page of this.#pages.values()) {
        void page.session.detach().catch(() => {})
      }
      this.#pages.clear()
    })
  }

  metricsSnapshot(): ReturnType<Metrics["snapshot"]> {
    return this.metrics.snapshot()
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    await Promise.all(this.#contexts.map((context) => context.close().catch(() => {})))
    this.#contexts = []
    if (this.#launched) await this.#launched.close()
    else await this.cdp.close()
    this.metrics.increment("browser.closed")
  }

  /** Detaches without terminating a remote browser process. */
  async disconnect(): Promise<void> {
    this.#closed = true
    await Promise.all(this.contexts().map((context) => context.close().catch(() => {})))
    await this.cdp.close()
  }
}
