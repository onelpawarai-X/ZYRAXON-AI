// Copyright (c) 2027 onelpawarai. All rights reserved.

import { spawn, type ChildProcess } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BrowserError, sleep } from "@zyraxon-ai/own-browser-core"
import { BidiConnection, type BidiConnectionOptions } from "./connection"
import {
  BrowserModule,
  BrowsingContextModule,
  EmulationModule,
  InputModule,
  NetworkModule,
  ScriptModule,
  StorageModule,
  type BrowsingContextInfo,
} from "./modules"

export interface BidiSessionOptions extends BidiConnectionOptions {
  capabilities?: Record<string, unknown>
  /** Events subscribed immediately after session.new. */
  subscribe?: string[]
}

export interface LogEntry {
  level: string
  text: string
  timestamp: number
  source?: { realm?: string; context?: string }
  type?: string
}

export interface UserPrompt {
  context: string
  type: string
  message: string
  defaultValue?: string
  timestamp: number
  handled: boolean
}

/**
 * A WebDriver BiDi session with typed modules. Works against Firefox, WebKit
 * and Chromium's BiDi endpoint; nothing here depends on CDP.
 */
export class BidiSession {
  readonly connection: BidiConnection
  readonly sessionId: string
  readonly capabilities: Record<string, unknown>
  readonly browsingContext: BrowsingContextModule
  readonly script: ScriptModule
  readonly network: NetworkModule
  readonly input: InputModule
  readonly storage: StorageModule
  readonly browser: BrowserModule
  readonly emulation: EmulationModule
  #logs: LogEntry[] = []
  #prompts: UserPrompt[] = []
  #autoAcceptPrompts = true

  private constructor(connection: BidiConnection, sessionId: string, capabilities: Record<string, unknown>) {
    this.connection = connection
    this.sessionId = sessionId
    this.capabilities = capabilities
    this.browsingContext = new BrowsingContextModule(connection)
    this.script = new ScriptModule(connection)
    this.network = new NetworkModule(connection)
    this.input = new InputModule(connection)
    this.storage = new StorageModule(connection)
    this.browser = new BrowserModule(connection)
    this.emulation = new EmulationModule(connection)
    this.#bindEvents()
  }

  static async start(url: string, options: BidiSessionOptions = {}): Promise<BidiSession> {
    const connection = await BidiConnection.connect(url, options)
    try {
      const result = await connection.send<{ sessionId?: string; capabilities?: Record<string, unknown> }>("session.new", {
        capabilities: options.capabilities ?? { alwaysMatch: {} },
      })
      const session = new BidiSession(connection, result.sessionId ?? "default", result.capabilities ?? {})
      if (options.subscribe?.length) await session.subscribe(options.subscribe)
      return session
    } catch (error) {
      await connection.close()
      throw BrowserError.from(error, "protocol", "session.new failed")
    }
  }

  static async status(url: string, options: BidiConnectionOptions = {}): Promise<{ ready: boolean; message: string }> {
    const connection = await BidiConnection.connect(url, options)
    try {
      return await connection.send("session.status")
    } finally {
      await connection.close()
    }
  }

  async subscribe(events: string[], contexts?: string[]): Promise<void> {
    await this.connection.send("session.subscribe", { events, ...(contexts ? { contexts } : {}) })
  }

  async unsubscribe(events: string[], contexts?: string[]): Promise<void> {
    await this.connection.send("session.unsubscribe", { events, ...(contexts ? { contexts } : {}) })
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): () => void {
    return this.connection.on(method, handler)
  }

  waitForEvent(method: string, options: { predicate?: (params: Record<string, unknown>) => boolean; timeoutMs?: number } = {}): Promise<Record<string, unknown>> {
    return this.connection.waitForEvent(method, options)
  }

  logs(): LogEntry[] {
    return [...this.#logs]
  }

  clearLogs(): void {
    this.#logs = []
  }

  prompts(): UserPrompt[] {
    return [...this.#prompts]
  }

  setAutoAcceptPrompts(accept: boolean): void {
    this.#autoAcceptPrompts = accept
  }

  /** Opens a tab, navigates it and returns the context id. */
  async open(url: string, options: { type?: "tab" | "window"; wait?: "none" | "interactive" | "complete"; viewport?: { width: number; height: number } } = {}): Promise<{ context: string; info: BrowsingContextInfo | undefined }> {
    const context = await this.browsingContext.create({ type: options.type ?? "tab" })
    if (options.viewport) await this.browsingContext.setViewport({ context, viewport: options.viewport })
    await this.browsingContext.navigate({ context, url, wait: options.wait ?? "complete" })
    const tree = await this.browsingContext.getTree({ root: context })
    return { context, info: tree[0] }
  }

  async title(context: string): Promise<string> {
    return (await this.script.evaluate<string>({ expression: "document.title", target: { context } })).value
  }

  async url(context: string): Promise<string> {
    return (await this.script.evaluate<string>({ expression: "location.href", target: { context } })).value
  }

  async screenshot(context: string, options: { origin?: "viewport" | "document"; type?: "image/png" | "image/jpeg"; quality?: number } = {}): Promise<Uint8Array> {
    return this.browsingContext.captureScreenshot({
      context,
      origin: options.origin ?? "viewport",
      format: options.type ? { type: options.type, quality: options.quality } : undefined,
    })
  }

  async close(options: { endSession?: boolean } = {}): Promise<void> {
    if (options.endSession) {
      try {
        await this.connection.send("session.end", {}, { timeoutMs: 5_000 })
      } catch {
        // driver may not support session.end
      }
    }
    await this.connection.close()
  }

  #bindEvents(): void {
    this.connection.on("log.entryAdded", (params) => {
      const entry = (params.entry ?? params) as Record<string, unknown>
      this.#logs.push({
        level: String(entry.level ?? "info"),
        text: String(entry.text ?? ""),
        timestamp: typeof entry.timestamp === "number" ? entry.timestamp : Date.now(),
        source: entry.source as LogEntry["source"],
        type: typeof entry.type === "string" ? entry.type : undefined,
      })
      if (this.#logs.length > 2_000) this.#logs.shift()
    })
    this.connection.on("browsingContext.userPromptOpened", (params) => {
      const prompt: UserPrompt = {
        context: String(params.context ?? ""),
        type: String(params.type ?? "alert"),
        message: String(params.message ?? ""),
        defaultValue: typeof params.defaultValue === "string" ? params.defaultValue : undefined,
        timestamp: Date.now(),
        handled: false,
      }
      this.#prompts.push(prompt)
      if (!this.#autoAcceptPrompts) return
      void this.browsingContext.handleUserPrompt({ context: prompt.context, accept: true }).then(
        () => {
          prompt.handled = true
        },
        () => {},
      )
    })
  }
}

export interface LaunchFirefoxOptions {
  executablePath: string
  headless?: boolean
  port?: number
  profileDir?: string
  args?: string[]
  timeoutMs?: number
  capabilities?: Record<string, unknown>
}

export interface BidiBrowserHandle {
  session: BidiSession
  process: ChildProcess
  endpoint: string
  profileDir: string
  close(): Promise<void>
}

/** Extracts the BiDi websocket URL from a Firefox remote-agent `/json/version` payload. */
export function extractBidiUrl(payload: Record<string, unknown>): string | undefined {
  for (const key of ["webSocketBiDiUrl", "webSocketDebuggerUrl"]) {
    const value = payload[key]
    if (typeof value === "string" && value.startsWith("ws")) return value
  }
  return undefined
}

/**
 * Launches Firefox's remote agent and starts a BiDi session. Firefox exposes
 * BiDi at `/session`; the URL is discovered from `/json/version`.
 */
export async function launchFirefox(options: LaunchFirefoxOptions): Promise<BidiBrowserHandle> {
  const port = options.port ?? 0
  const profileDir = options.profileDir ?? mkdtempSync(join(tmpdir(), "zyraxon-firefox-"))
  const temporaryProfile = options.profileDir === undefined
  const args = [
    "--remote-debugging-port",
    String(port),
    ...(options.headless ?? true ? ["--headless"] : []),
    "--no-remote",
    "--profile",
    profileDir,
    ...(options.args ?? []),
  ]
  const child = spawn(options.executablePath, args, { stdio: ["ignore", "pipe", "pipe"] })
  let spawnError: Error | undefined
  child.on("error", (error) => {
    spawnError = error
  })
  const timeoutMs = options.timeoutMs ?? 30_000
  const deadline = Date.now() + timeoutMs
  let endpoint: string | undefined
  let lastError: unknown
  while (Date.now() < deadline && !endpoint) {
    if (spawnError) throw new BrowserError(`could not start firefox: ${spawnError.message}`, { code: "launch", cause: spawnError })
    if (child.exitCode !== null) throw new BrowserError(`firefox exited with code ${child.exitCode}`, { code: "launch" })
    const portFile = join(profileDir, "WebDriverBiDiServer.json")
    try {
      const contents = await Bun.file(portFile).json() as { webSocketUrl?: string }
      if (contents.webSocketUrl) endpoint = contents.webSocketUrl
    } catch (error) {
      lastError = error
    }
    if (!endpoint) await sleep(100)
  }
  if (!endpoint) {
    child.kill("SIGKILL")
    if (temporaryProfile) rmSync(profileDir, { recursive: true, force: true })
    throw new BrowserError(`firefox did not expose a BiDi endpoint within ${timeoutMs}ms`, { code: "timeout", cause: lastError })
  }
  const session = await BidiSession.start(endpoint, { capabilities: options.capabilities, subscribe: ["log.entryAdded"] })
  return {
    session,
    process: child,
    endpoint,
    profileDir,
    close: async () => {
      await session.close({ endSession: true }).catch(() => {})
      child.kill("SIGKILL")
      if (temporaryProfile) rmSync(profileDir, { recursive: true, force: true })
    },
  }
}
