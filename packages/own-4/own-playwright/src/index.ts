// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  Browser,
  BrowserError,
  BrowserSandbox,
  type BrowserOptions,
  type BrowserSandboxOptions,
  type BrowserContext,
  type ContextOptions,
  type LaunchOptions,
  type Page,
} from "@zyraxon-ai/own-browser"
import { ArtifactStore } from "@zyraxon-ai/own-browser"
import { DEVICES, device, type DeviceDescriptor } from "./devices"
import { ENGINE_LAYOUTS, installedBrowsers, requireExecutable, resolveExecutable, browsersPath, type EngineName, type InstalledBrowser } from "./registry"

export * from "./registry"
export * from "./devices"

export interface LaunchOptionsWithContext extends LaunchOptions, BrowserOptions {
  context?: ContextOptions
  device?: string
  /** Installed Chrome/Edge channel: chrome, chrome-beta, chrome-dev, chrome-canary, msedge. */
  channel?: string
}

export interface LaunchPersistentContextOptions extends LaunchOptionsWithContext {
  userDataDir: string
  viewport?: { width: number; height: number; deviceScaleFactor?: number }
}

/**
 * Playwright-compatible browser type facade. Chromium is fully implemented on
 * our own CDP stack; Firefox/WebKit are declared honestly as unsupported
 * because they require WebDriver BiDi, which lives in @zyraxon-ai/own-bidi.
 */
export class BrowserType {
  readonly name: EngineName
  readonly protocol: "cdp" | "bidi"

  constructor(name: EngineName) {
    this.name = name
    this.protocol = ENGINE_LAYOUTS[name].protocol
  }

  executablePath(options: { channel?: string; executablePath?: string; revision?: number; env?: Record<string, string | undefined>; browsersDir?: string } = {}): string {
    return requireExecutable(this.name, options)
  }

  /** Returns undefined instead of throwing when no executable is available. */
  findExecutablePath(options: Parameters<BrowserType["executablePath"]>[0] = {}): string | undefined {
    return resolveExecutable(this.name, options)
  }

  #assertSupported(): void {
    if (this.protocol !== "cdp") {
      throw new BrowserError(
        `${this.name} requires the WebDriver BiDi protocol; use @zyraxon-ai/own-bidi for ${this.name} automation`,
        { code: "unsupported", retryable: false, details: { engine: this.name, protocol: this.protocol } },
      )
    }
  }

  async launch(options: LaunchOptionsWithContext = {}): Promise<Browser> {
    this.#assertSupported()
    const device = options.device ? DEVICES[options.device] : undefined
    if (options.device && !device) throw new BrowserError(`unknown device "${options.device}"`, { code: "launch" })
    const executablePath = options.executablePath ?? (options.channel ? undefined : this.findExecutablePath({ channel: options.channel, env: options.env as Record<string, string | undefined> }))
    const browser = await Browser.launch({
      ...options,
      executablePath: options.executablePath ?? executablePath,
      viewport: options.viewport ?? device?.viewport ?? { width: 1280, height: 800 },
      env: { ...options.env, ...(device?.userAgent ? {} : {}) },
    })
    if (device) {
      const context = browser.defaultContext()
      context.options.userAgent = device.userAgent
      context.options.viewport = device.viewport
      context.options.deviceScaleFactor = device.deviceScaleFactor
      context.options.isMobile = device.isMobile
      context.options.hasTouch = device.hasTouch
    }
    return browser
  }

  /** Launches with a persistent profile directory (returned context keeps it). */
  async launchPersistentContext(options: LaunchPersistentContextOptions): Promise<{ browser: Browser; context: BrowserContext; pages: Page[] }> {
    this.#assertSupported()
    const device = options.device ? DEVICES[options.device] : undefined
    const browser = await Browser.launch({
      ...options,
      userDataDir: options.userDataDir,
      viewport: options.viewport ?? device?.viewport ?? { width: 1280, height: 800 },
      executablePath: options.executablePath ?? this.findExecutablePath({ channel: options.channel, env: options.env as Record<string, string | undefined> }),
    })
    const context = browser.defaultContext()
    if (device) {
      context.options.userAgent = device.userAgent
      context.options.viewport = device.viewport
      context.options.deviceScaleFactor = device.deviceScaleFactor
      context.options.isMobile = device.isMobile
      context.options.hasTouch = device.hasTouch
    }
    const pages = browser.pages()
    return { browser, context, pages }
  }

  async connect(wsEndpoint: string, options: BrowserOptions = {}): Promise<Browser> {
    this.#assertSupported()
    return Browser.connect(wsEndpoint, options)
  }

  async connectOverCDP(endpointUrl: string, options: BrowserOptions = {}): Promise<Browser> {
    this.#assertSupported()
    return Browser.connectOverCDP(endpointUrl, options)
  }

  /** Convenience: one page, run the callback, always close the browser. */
  async withPage<T>(options: LaunchOptionsWithContext, fn: (page: Page, browser: Browser) => Promise<T>): Promise<T> {
    const browser = await this.launch(options)
    try {
      const page = await browser.newPage()
      return await fn(page, browser)
    } finally {
      await browser.close()
    }
  }
}

export const chromium = new BrowserType("chromium")
export const firefox = new BrowserType("firefox")
export const webkit = new BrowserType("webkit")

export const browsers = { chromium, firefox, webkit }

export interface BrowserStatus {
  engine: EngineName
  executable?: string
  protocol: "cdp" | "bidi"
  installed: InstalledBrowser[]
}

export function browserStatus(options: { env?: Record<string, string | undefined>; browsersDir?: string } = {}): BrowserStatus[] {
  return (Object.keys(ENGINE_LAYOUTS) as EngineName[]).map((engine) => ({
    engine,
    executable: resolveExecutable(engine, { env: options.env, browsersDir: options.browsersDir }),
    protocol: ENGINE_LAYOUTS[engine].protocol,
    installed: installedBrowsers({ path: options.browsersDir, env: options.env }).filter((entry) => entry.engine === engine),
  }))
}

export { DEVICES, device, browsersPath, installedBrowsers, resolveExecutable, requireExecutable, Browser, BrowserError, BrowserSandbox, ArtifactStore }
export type { DeviceDescriptor, BrowserSandboxOptions, BrowserContext, ContextOptions, LaunchOptions, Page }
