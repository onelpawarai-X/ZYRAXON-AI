// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Browser automation client over the Chrome DevTools Protocol.
 *
 * Replaces `playwright` for ZYRAXON's own automation stack: connection with
 * session attachment, pages, locators with auto-waiting, evaluation, input,
 * screenshots, console capture and metrics. Transports are injectable so the
 * same code runs against a real Chromium or an in-process CDP endpoint.
 */
import { EventEmitter } from 'node:events'
import { createWebSocket } from '@zyraxon-ai/own-desktop-ws'

export interface CdpTransport {
  send(data: string): void
  close(): void
  onMessage(handler: (data: string) => void): void
  onClose(handler: () => void): void
}

export class WebSocketCdpTransport implements CdpTransport {
  private readonly socket
  constructor(url: string) {
    this.socket = createWebSocket(url)
  }

  send(data: string): void {
    this.socket.send(data)
  }

  close(): void {
    this.socket.close()
  }

  onMessage(handler: (data: string) => void): void {
    this.socket.on('message', (raw: unknown, isBinary: boolean) => {
      handler(isBinary ? new TextDecoder().decode(raw as Uint8Array) : typeof raw === 'string' ? raw : new TextDecoder().decode(raw as Uint8Array))
    })
  }

  onClose(handler: () => void): void {
    this.socket.on('close', () => handler())
  }
}

export interface CdpResult {
  result?: { type: string; value?: unknown; description?: string; subtype?: string; objectId?: string }
  exceptionDetails?: { text: string; exception?: { description?: string; value?: unknown } }
  [key: string]: unknown
}

export class PlaywrightError extends Error {
  constructor(message: string, readonly code = 'Error') {
    super(message)
    this.name = 'PlaywrightError'
  }
}

export interface CdpConnectionOptions {
  transport?: CdpTransport
  wsEndpoint?: string
  timeoutMs?: number
}

export interface CdpMetrics {
  commands: number
  events: number
  errors: number
  timeouts: number
}

export class CdpConnection extends EventEmitter {
  readonly metrics: CdpMetrics = { commands: 0, events: 0, errors: 0, timeouts: 0 }
  private nextId = 1
  private readonly pending = new Map<number, { resolve: (value: CdpResult) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
  private closed = false

  constructor(
    private readonly transport: CdpTransport,
    private readonly timeoutMs = 30_000,
  ) {
    super()
    transport.onMessage((data) => this.handleMessage(data))
    transport.onClose(() => this.handleClose())
  }

  static async connect(options: CdpConnectionOptions): Promise<CdpConnection> {
    const transport = options.transport ?? new WebSocketCdpTransport(options.wsEndpoint ?? 'ws://127.0.0.1:9222/devtools/browser')
    const connection = new CdpConnection(transport, options.timeoutMs)
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    return connection
  }

  private handleMessage(data: string): void {
    let message: { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message: string; code?: number } }
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (typeof message.id === 'number') {
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      clearTimeout(entry.timer)
      if (message.error) {
        this.metrics.errors++
        entry.reject(new PlaywrightError(message.error.message, `CDP-${message.error.code ?? 0}`))
      } else {
        entry.resolve((message.result ?? {}) as CdpResult)
      }
      return
    }
    if (typeof message.method === 'string') {
      this.metrics.events++
      this.emit(message.method, message.params)
      this.emit('event', message)
    }
  }

  private handleClose(): void {
    if (this.closed) return
    this.closed = true
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(new PlaywrightError('browser connection closed', 'TargetClosed'))
    }
    this.pending.clear()
    this.emit('disconnected')
  }

  send<T extends CdpResult = CdpResult>(method: string, params: Record<string, unknown> = {}, sessionId?: string, timeoutMs = this.timeoutMs): Promise<T> {
    if (this.closed) return Promise.reject(new PlaywrightError('browser connection closed', 'TargetClosed'))
    const id = this.nextId++
    const payload: Record<string, unknown> = { id, method, params }
    if (sessionId) payload.sessionId = sessionId
    this.metrics.commands++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.metrics.timeouts++
        reject(new PlaywrightError(`CDP command ${method} timed out after ${timeoutMs}ms`, 'Timeout'))
      }, timeoutMs)
      this.pending.set(id, { resolve: resolve as (value: CdpResult) => void, reject, timer })
      try {
        this.transport.send(JSON.stringify(payload))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  close(): void {
    this.transport.close()
    this.handleClose()
  }
}

export interface Viewport {
  width: number
  height: number
  deviceScaleFactor?: number
}

export interface ScreenshotOptions {
  path?: string
  format?: 'png' | 'jpeg'
  quality?: number
  fullPage?: boolean
}

export interface PageOptions {
  viewport?: Viewport
  timeoutMs?: number
}

export class Locator {
  constructor(
    private readonly page: Page,
    readonly selector: string,
  ) {}

  private async query<T>(operation: string): Promise<T> {
    return this.page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(this.selector)}); if (!el) return null; return ${operation} })()`) as Promise<T>
  }

  async count(): Promise<number> {
    return this.page.evaluate(`document.querySelectorAll(${JSON.stringify(this.selector)}).length`) as Promise<number>
  }

  async textContent(): Promise<string | null> {
    return this.query<string | null>('el.textContent')
  }

  async isVisible(): Promise<boolean> {
    return (await this.query<boolean | null>('!!(el && el.offsetParent != null)')) ?? false
  }

  async click(): Promise<void> {
    await this.waitFor()
    const clicked = await this.query<boolean | null>('(el.click(), true)')
    if (!clicked) throw new PlaywrightError(`element not found: ${this.selector}`, 'NoSuchElement')
  }

  async fill(value: string): Promise<void> {
    await this.waitFor()
    const filled = await this.query<boolean | null>(`(el.value = ${JSON.stringify(value)}, true)`)
    if (!filled) throw new PlaywrightError(`element not found: ${this.selector}`, 'NoSuchElement')
  }

  async waitFor(options: { timeoutMs?: number; state?: 'attached' | 'visible' } = {}): Promise<void> {
    const timeout = options.timeoutMs ?? this.page.defaultTimeout
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const present = await this.query<boolean | null>(options.state === 'visible' ? '!!(el && el.offsetParent != null)' : 'true')
      if (present) return
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new PlaywrightError(`timed out waiting for ${this.selector}`, 'Timeout')
  }
}

export interface ConsoleMessage {
  type: string
  text: string
}

export class Page extends EventEmitter {
  readonly locatorCache = new Map<string, Locator>()
  readonly consoleMessages: ConsoleMessage[] = []
  viewport: Viewport = { width: 1280, height: 720 }
  defaultTimeout = 5_000
  private closed = false

  constructor(
    private readonly connection: CdpConnection,
    readonly targetId: string,
    readonly sessionId: string,
  ) {
    super()
    connection.on('Runtime.consoleAPICalled', (params: { type?: string; args?: { value?: unknown }[] }) => {
      const text = (params.args ?? []).map((arg) => String(arg.value ?? '')).join(' ')
      const message: ConsoleMessage = { type: params.type ?? 'log', text }
      this.consoleMessages.push(message)
      this.emit('console', message)
    })
    connection.on('Page.frameNavigated', (params: { frame?: { url?: string } }) => {
      if (params.frame?.url) this.emit('framenavigated', params.frame.url)
    })
  }

  private send<T extends CdpResult = CdpResult>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.closed) return Promise.reject(new PlaywrightError('page is closed', 'TargetClosed'))
    return this.connection.send<T>(method, params, this.sessionId)
  }

  static async create(connection: CdpConnection, options: PageOptions = {}): Promise<Page> {
    const created = await connection.send<{ targetId: string } & CdpResult>('Target.createTarget', { url: 'about:blank' })
    const attached = await connection.send<{ sessionId: string } & CdpResult>('Target.attachToTarget', {
      targetId: created.targetId,
      flatten: true,
    })
    const page = new Page(connection, created.targetId, attached.sessionId)
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    if (options.viewport) await page.setViewport(options.viewport)
    if (options.timeoutMs) page.defaultTimeout = options.timeoutMs
    return page
  }

  async goto(url: string, options: { timeoutMs?: number; waitUntil?: 'load' | 'none' } = {}): Promise<void> {
    await this.send('Page.navigate', { url })
    if (options.waitUntil === 'none') return
    await this.waitForLoadState(options.timeoutMs)
  }

  private async waitForLoadState(timeoutMs?: number): Promise<void> {
    const timeout = timeoutMs ?? this.defaultTimeout
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const state = (await this.evaluate('document.readyState')) as string
      if (state === 'complete' || state === 'interactive') return
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }

  async url(): Promise<string> {
    return (await this.evaluate('location.href')) as string
  }

  async title(): Promise<string> {
    return (await this.evaluate('document.title')) as string
  }

  async content(): Promise<string> {
    return (await this.evaluate('document.documentElement.outerHTML')) as string
  }

  async evaluate<T = unknown>(expression: string | ((...args: never[]) => T)): Promise<T> {
    const source = typeof expression === 'function' ? `(${expression.toString()})()` : expression
    const response = await this.send<CdpResult>('Runtime.evaluate', {
      expression: source,
      returnByValue: true,
      awaitPromise: true,
    })
    if (response.exceptionDetails) {
      const description = response.exceptionDetails.exception?.description ?? response.exceptionDetails.text
      throw new PlaywrightError(`evaluation failed: ${description}`, 'EvaluationError')
    }
    return (response.result?.value ?? null) as T
  }

  locator(selector: string): Locator {
    let locator = this.locatorCache.get(selector)
    if (!locator) {
      locator = new Locator(this, selector)
      this.locatorCache.set(selector, locator)
    }
    return locator
  }

  async click(selector: string): Promise<void> {
    await this.locator(selector).click()
  }

  async fill(selector: string, value: string): Promise<void> {
    await this.locator(selector).fill(value)
  }

  async textContent(selector: string): Promise<string | null> {
    return this.locator(selector).textContent()
  }

  async isVisible(selector: string): Promise<boolean> {
    return this.locator(selector).isVisible()
  }

  async waitForSelector(selector: string, options: { timeoutMs?: number; state?: 'attached' | 'visible' } = {}): Promise<Locator> {
    const locator = this.locator(selector)
    await locator.waitFor(options)
    return locator
  }

  async setViewport(viewport: Viewport): Promise<void> {
    this.viewport = viewport
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
      mobile: false,
    })
  }

  async screenshot(options: ScreenshotOptions = {}): Promise<Uint8Array> {
    const response = await this.send<{ data: string } & CdpResult>('Page.captureScreenshot', {
      format: options.format ?? 'png',
      ...(options.quality !== undefined ? { quality: options.quality } : {}),
      ...(options.fullPage ? { captureBeyondViewport: true } : {}),
    })
    const bytes = new Uint8Array(Buffer.from(response.data, 'base64'))
    if (options.path) await Bun.write(options.path, bytes)
    return bytes
  }

  async press(key: string): Promise<void> {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key })
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key })
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.connection.send('Target.closeTarget', { targetId: this.targetId }).catch(() => undefined)
    this.emit('close')
  }

  get isClosed(): boolean {
    return this.closed
  }
}

export interface BrowserMetrics {
  pagesCreated: number
  pagesClosed: number
  navigations: number
  screenshots: number
}

export class Browser extends EventEmitter {
  readonly metrics: BrowserMetrics = { pagesCreated: 0, pagesClosed: 0, navigations: 0, screenshots: 0 }
  private readonly pages = new Set<Page>()

  private constructor(
    readonly connection: CdpConnection,
    readonly version: string,
  ) {
    super()
    connection.on('disconnected', () => this.emit('disconnected'))
  }

  static async connect(options: CdpConnectionOptions): Promise<Browser> {
    const connection = await CdpConnection.connect(options)
    let version = 'unknown'
    try {
      const info = await connection.send<{ product: string } & CdpResult>('Browser.getVersion', {})
      version = (info as unknown as { product: string }).product
    } catch {
      // Non-Chromium endpoints may not implement Browser.getVersion.
    }
    return new Browser(connection, version)
  }

  async newPage(options: PageOptions = {}): Promise<Page> {
    const page = await Page.create(this.connection, options)
    this.pages.add(page)
    this.metrics.pagesCreated++
    page.on('close', () => {
      this.pages.delete(page)
      this.metrics.pagesClosed++
    })
    const goto = page.goto.bind(page)
    page.goto = async (url, gotoOptions) => {
      this.metrics.navigations++
      return goto(url, gotoOptions)
    }
    const screenshot = page.screenshot.bind(page)
    page.screenshot = async (screenshotOptions) => {
      this.metrics.screenshots++
      return screenshot(screenshotOptions)
    }
    return page
  }

  get contexts(): { pages: () => Page[] } {
    return { pages: () => [...this.pages] }
  }

  pagesList(): Page[] {
    return [...this.pages]
  }

  async close(): Promise<void> {
    for (const page of [...this.pages]) await page.close()
    this.connection.close()
  }
}

export async function chromium(options: CdpConnectionOptions): Promise<Browser> {
  return Browser.connect(options)
}
