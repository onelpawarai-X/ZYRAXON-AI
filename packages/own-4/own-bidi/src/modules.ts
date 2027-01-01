// Copyright (c) 2027 onelpawarai. All rights reserved.

import { BrowserError, poll, sleep } from "@zyraxon-ai/own-browser-core"
import type { BidiConnection } from "./connection"

export type RemoteValueType =
  | "undefined"
  | "null"
  | "string"
  | "number"
  | "boolean"
  | "bigint"
  | "array"
  | "object"
  | "function"
  | "regexp"
  | "date"
  | "map"
  | "set"
  | "node"
  | "window"
  | "symbol"

export interface RemoteValue {
  type: RemoteValueType
  value?: unknown
  handle?: string
  internalId?: string
  sharedId?: string
}

/** Converts a BiDi remote value into a plain JS value. */
export function deserializeRemoteValue(input: RemoteValue | undefined): unknown {
  if (!input) return undefined
  switch (input.type) {
    case "undefined":
      return undefined
    case "null":
      return null
    case "string":
    case "boolean":
      return input.value
    case "number":
      return typeof input.value === "string" ? Number(input.value) : input.value
    case "bigint":
      return BigInt(String(input.value))
    case "array":
      return Array.isArray(input.value) ? input.value.map((entry) => deserializeRemoteValue(entry as RemoteValue)) : []
    case "object": {
      const entries = Array.isArray(input.value) ? (input.value as Array<[string | RemoteValue, RemoteValue]>) : []
      const result: Record<string, unknown> = {}
      for (const [key, value] of entries) {
        const name = typeof key === "string" ? key : String(deserializeRemoteValue(key))
        result[name] = deserializeRemoteValue(value)
      }
      return result
    }
    case "map": {
      const entries = Array.isArray(input.value) ? (input.value as Array<[RemoteValue, RemoteValue]>) : []
      return new Map(entries.map(([key, value]) => [deserializeRemoteValue(key), deserializeRemoteValue(value)]))
    }
    case "set":
      return new Set(Array.isArray(input.value) ? (input.value as RemoteValue[]).map((entry) => deserializeRemoteValue(entry)) : [])
    case "regexp":
      return input.value
    case "date":
      return new Date(String(input.value))
    case "node":
    case "window":
      return { sharedId: input.sharedId, handle: input.handle, type: input.type }
    case "function":
      return { handle: input.handle, type: "function" }
    default:
      return input.value
  }
}

export interface BrowsingContextInfo {
  context: string
  url: string
  children: BrowsingContextInfo[] | null
  parent?: string | null
  userContext?: string
  originalOpener?: string | null
  clientWindow?: string
}

export interface ScreenshotOptions {
  context: string
  origin?: "viewport" | "document"
  format?: { type: "image/png" | "image/jpeg"; quality?: number }
  clip?: { type: "box"; x: number; y: number; width: number; height: number }
}

export class BrowsingContextModule {
  #connection: BidiConnection

  constructor(connection: BidiConnection) {
    this.#connection = connection
  }

  async create(options: { type?: "tab" | "window"; referenceContext?: string; background?: boolean; userContext?: string } = {}): Promise<string> {
    const result = await this.#connection.send<{ context: string }>("browsingContext.create", {
      type: options.type ?? "tab",
      ...(options.referenceContext ? { referenceContext: options.referenceContext } : {}),
      ...(options.background !== undefined ? { background: options.background } : {}),
      ...(options.userContext ? { userContext: options.userContext } : {}),
    })
    return result.context
  }

  async navigate(options: { context: string; url: string; wait?: "none" | "interactive" | "complete"; timeoutMs?: number }): Promise<{ navigation?: string; url: string }> {
    return this.#connection.send("browsingContext.navigate", {
      context: options.context,
      url: options.url,
      wait: options.wait ?? "complete",
    }, { timeoutMs: options.timeoutMs })
  }

  async reload(options: { context: string; wait?: "none" | "interactive" | "complete"; ignoreCache?: boolean }): Promise<void> {
    await this.#connection.send("browsingContext.reload", {
      context: options.context,
      wait: options.wait ?? "complete",
      ignoreCache: options.ignoreCache ?? false,
    })
  }

  async getTree(options: { root?: string; maxDepth?: number } = {}): Promise<BrowsingContextInfo[]> {
    const result = await this.#connection.send<{ contexts: BrowsingContextInfo[] }>("browsingContext.getTree", options)
    return result.contexts
  }

  async close(options: { context: string; promptUnload?: boolean }): Promise<void> {
    await this.#connection.send("browsingContext.close", { context: options.context, promptUnload: options.promptUnload ?? false })
  }

  async activate(context: string): Promise<void> {
    await this.#connection.send("browsingContext.activate", { context })
  }

  async traverseHistory(options: { context: string; delta: number }): Promise<void> {
    await this.#connection.send("browsingContext.traverseHistory", options)
  }

  async setViewport(options: { context: string; viewport: { width: number; height: number } | null; devicePixelRatio?: number; mobile?: boolean }): Promise<void> {
    await this.#connection.send("browsingContext.setViewport", {
      context: options.context,
      viewport: options.viewport,
      ...(options.devicePixelRatio !== undefined ? { devicePixelRatio: options.devicePixelRatio } : {}),
    })
  }

  async handleUserPrompt(options: { context: string; accept?: boolean; userText?: string }): Promise<void> {
    await this.#connection.send("browsingContext.handleUserPrompt", {
      context: options.context,
      accept: options.accept ?? true,
      ...(options.userText !== undefined ? { userText: options.userText } : {}),
    })
  }

  async captureScreenshot(options: ScreenshotOptions): Promise<Uint8Array> {
    const result = await this.#connection.send<{ data: string }>("browsingContext.captureScreenshot", {
      context: options.context,
      origin: options.origin ?? "viewport",
      ...(options.format ? { format: options.format } : {}),
      ...(options.clip ? { clip: options.clip } : {}),
    })
    return new Uint8Array(Buffer.from(result.data, "base64"))
  }

  async print(options: { context: string; background?: boolean; margin?: Record<string, number> }): Promise<Uint8Array> {
    const result = await this.#connection.send<{ data: string }>("browsingContext.print", {
      context: options.context,
      background: options.background ?? true,
      ...(options.margin ? { margin: options.margin } : {}),
    })
    return new Uint8Array(Buffer.from(result.data, "base64"))
  }

  /** BiDi native locator engine (`browsingContext.locateNodes`). */
  async locateNodes(options: {
    context: string
    locator: Record<string, unknown>
    maxNodeCount?: number
    startNodes?: Array<{ sharedId: string }>
    serializationOptions?: { maxDomDepth?: number; includeShadowTree?: "none" | "open" | "all" }
  }): Promise<Array<{ sharedId?: string; handle?: string; value?: unknown }>> {
    const result = await this.#connection.send<{ nodes: Array<{ sharedId?: string; handle?: string; value?: unknown }> }>("browsingContext.locateNodes", {
      context: options.context,
      locator: options.locator,
      ...(options.maxNodeCount !== undefined ? { maxNodeCount: options.maxNodeCount } : {}),
      ...(options.startNodes ? { startNodes: options.startNodes } : {}),
      ...(options.serializationOptions ? { serializationOptions: options.serializationOptions } : {}),
    })
    return result.nodes ?? []
  }

  findByCss(context: string, selector: string): Promise<Array<{ sharedId?: string }>> {
    return this.locateNodes({ context, locator: { type: "css", value: selector } })
  }

  findByXPath(context: string, expression: string): Promise<Array<{ sharedId?: string }>> {
    return this.locateNodes({ context, locator: { type: "xpath", value: expression } })
  }

  findByText(context: string, text: string, options: { maxDepth?: number; ignoreCase?: boolean; matchType?: "full" | "partial" } = {}): Promise<Array<{ sharedId?: string }>> {
    return this.locateNodes({
      context,
      locator: {
        type: "innerText",
        value: text,
        ...(options.maxDepth !== undefined ? { maxDepth: options.maxDepth } : {}),
        ...(options.ignoreCase !== undefined ? { ignoreCase: options.ignoreCase } : {}),
        ...(options.matchType ? { matchType: options.matchType } : {}),
      },
    })
  }

  findByRole(context: string, role: string, name?: string): Promise<Array<{ sharedId?: string }>> {
    return this.locateNodes({
      context,
      locator: { type: "accessibility", value: name === undefined ? { role } : { role, name } },
    })
  }
}

export interface ScriptTarget {
  context?: string
  realm?: string
  sandbox?: string
}

export class ScriptModule {
  #connection: BidiConnection

  constructor(connection: BidiConnection) {
    this.#connection = connection
  }

  async evaluate<T = unknown>(options: { expression: string; target: ScriptTarget; awaitPromise?: boolean; resultOwnership?: "root" | "none"; timeoutMs?: number }): Promise<{ value: T; remote: RemoteValue; realm?: string }> {
    const result = await this.#connection.send<{ result: RemoteValue; realm?: string; type: string }>(
      "script.evaluate",
      {
        expression: options.expression,
        target: options.target,
        awaitPromise: options.awaitPromise ?? true,
        resultOwnership: options.resultOwnership ?? "none",
      },
      { timeoutMs: options.timeoutMs },
    )
    if (result.type === "exception") {
      throw new BrowserError(`script.evaluate threw: ${JSON.stringify(result.result?.value ?? result.result)}`, {
        code: "action",
        retryable: false,
        details: { remote: result.result as unknown as Record<string, unknown> },
      })
    }
    return { value: deserializeRemoteValue(result.result) as T, remote: result.result, realm: result.realm }
  }

  async callFunction<T = unknown>(options: {
    functionDeclaration: string
    target: ScriptTarget
    args?: Array<{ type: string; value?: unknown; handle?: string; sharedId?: string }>
    awaitPromise?: boolean
    resultOwnership?: "root" | "none"
  }): Promise<{ value: T; remote: RemoteValue }> {
    const result = await this.#connection.send<{ result: RemoteValue; type: string }>("script.callFunction", {
      functionDeclaration: options.functionDeclaration,
      target: options.target,
      arguments: options.args ?? [],
      awaitPromise: options.awaitPromise ?? true,
      resultOwnership: options.resultOwnership ?? "none",
    })
    if (result.type === "exception") {
      throw new BrowserError(`script.callFunction threw: ${JSON.stringify(result.result?.value ?? result.result)}`, { code: "action", retryable: false })
    }
    return { value: deserializeRemoteValue(result.result) as T, remote: result.result }
  }

  async addPreloadScript(options: { functionDeclaration: string; contexts?: string[]; sandbox?: string }): Promise<string> {
    const result = await this.#connection.send<{ script: string }>("script.addPreloadScript", {
      functionDeclaration: options.functionDeclaration,
      ...(options.contexts ? { contexts: options.contexts } : {}),
      ...(options.sandbox ? { sandbox: options.sandbox } : {}),
    })
    return result.script
  }

  async removePreloadScript(script: string): Promise<void> {
    await this.#connection.send("script.removePreloadScript", { script })
  }

  async getRealms(context?: string): Promise<Array<{ realm: string; origin: string; type: string }>> {
    const result = await this.#connection.send<{ realms: Array<{ realm: string; origin: string; type: string }> }>("script.getRealms", context ? { context } : {})
    return result.realms ?? []
  }

  async disown(handles: string[]): Promise<void> {
    await this.#connection.send("script.disown", { handles })
  }
}

export interface BidiRequest {
  request: string
  url: string
  method: string
  headers: Array<{ name: string; value: { type: string; value?: string } }>
  headersText?: string
  cookies?: unknown[]
  destination?: string
  initiator?: unknown
  timings?: Record<string, number>
}

export interface BeforeRequestSentEvent {
  context: string | null
  isBlocked: boolean
  navigation: string | null
  redirectCount: number
  request: BidiRequest
  timestamp: number
  intercepts?: string[]
}

export interface BidiRoute {
  request: BidiRequest
  event: BeforeRequestSentEvent
  continue(overrides?: { url?: string; method?: string; headers?: Array<{ name: string; value: string }>; body?: string }): Promise<void>
  fail(reason?: string): Promise<void>
  provideResponse(options: { statusCode: number; headers?: Array<{ name: string; value: string }>; body?: string; reasonPhrase?: string }): Promise<void>
}

export class NetworkModule {
  #connection: BidiConnection
  #handlers: Array<(route: BidiRoute) => Promise<void> | void> = []
  #interceptId?: string

  constructor(connection: BidiConnection) {
    this.#connection = connection
  }

  get interceptId(): string | undefined {
    return this.#interceptId
  }

  async addIntercept(options: { phases?: Array<"beforeRequestSent" | "responseStarted" | "authRequired">; contexts?: string[]; urlPatterns?: Array<Record<string, unknown>> } = {}): Promise<string> {
    const result = await this.#connection.send<{ intercept: string }>("network.addIntercept", {
      phases: options.phases ?? ["beforeRequestSent"],
      ...(options.contexts ? { contexts: options.contexts } : {}),
      ...(options.urlPatterns ? { urlPatterns: options.urlPatterns } : {}),
    })
    this.#interceptId = result.intercept
    return result.intercept
  }

  async removeIntercept(intercept: string): Promise<void> {
    await this.#connection.send("network.removeIntercept", { intercept })
    if (this.#interceptId === intercept) this.#interceptId = undefined
  }

  /**
   * Installs a single intercept plus a request handler. Handlers receive a
   * route with continue/fail/provideResponse and are always settled.
   */
  async intercept(handler: (route: BidiRoute) => Promise<void> | void, options: Parameters<NetworkModule["addIntercept"]>[0] = {}): Promise<() => Promise<void>> {
    this.#handlers.push(handler)
    if (!this.#interceptId) await this.addIntercept(options)
    this.#bind()
    return async () => {
      this.#handlers = this.#handlers.filter((entry) => entry !== handler)
      if (this.#handlers.length === 0 && this.#interceptId) await this.removeIntercept(this.#interceptId)
    }
  }

  async continueRequest(options: { request: string; url?: string; method?: string; headers?: Array<{ name: string; value: string }>; body?: string }): Promise<void> {
    await this.#connection.send("network.continueRequest", {
      request: options.request,
      ...(options.url ? { url: options.url } : {}),
      ...(options.method ? { method: options.method } : {}),
      ...(options.headers ? { headers: options.headers } : {}),
      ...(options.body ? { body: { type: "base64", value: Buffer.from(options.body).toString("base64") } } : {}),
    })
  }

  async failRequest(options: { request: string; reason?: string }): Promise<void> {
    await this.#connection.send("network.failRequest", { request: options.request, ...(options.reason ? { reason: options.reason } : {}) })
  }

  async provideResponse(options: { request: string; statusCode: number; headers?: Array<{ name: string; value: string }>; body?: string; reasonPhrase?: string }): Promise<void> {
    await this.#connection.send("network.provideResponse", {
      request: options.request,
      statusCode: options.statusCode,
      ...(options.headers ? { headers: options.headers } : {}),
      ...(options.body ? { body: { type: "base64", value: Buffer.from(options.body).toString("base64") } } : {}),
      ...(options.reasonPhrase ? { reasonPhrase: options.reasonPhrase } : {}),
    })
  }

  async setExtraHeaders(headers: Array<{ name: string; value: string }>, contexts?: string[]): Promise<void> {
    await this.#connection.send("network.setExtraHeaders", { headers, ...(contexts ? { contexts } : {}) })
  }

  async setCacheBehavior(behavior: "default" | "bypass", contexts?: string[]): Promise<void> {
    await this.#connection.send("network.setCacheBehavior", { cacheBehavior: behavior, ...(contexts ? { contexts } : {}) })
  }

  /** Waits for a completed response whose URL matches. */
  async waitForResponse(
    matcher: string | RegExp | ((url: string) => boolean),
    options: { timeoutMs?: number; context?: string; statusCode?: number } = {},
  ): Promise<{ request: BidiRequest; response: Record<string, unknown> }> {
    const matches = (url: string) => (typeof matcher === "string" ? url.includes(matcher) : matcher instanceof RegExp ? matcher.test(url) : matcher(url))
    let found: { request: BidiRequest; response: Record<string, unknown> } | undefined
    const off = this.#connection.on("network.responseCompleted", (params) => {
      const request = params.request as BidiRequest | undefined
      if (!request || !matches(request.url)) return
      if (options.context && params.context !== options.context) return
      const response = params.response as Record<string, unknown> | undefined
      if (options.statusCode !== undefined && Number(response?.status ?? 0) !== options.statusCode) return
      found = { request, response: response ?? {} }
    })
    try {
      await poll(() => found, { timeoutMs: options.timeoutMs ?? 30_000, intervalMs: 50, message: `no BiDi response for ${String(matcher)}` })
      return found!
    } finally {
      off()
    }
  }

  #bind(): void {
    this.#connection.on("network.beforeRequestSent", (params) => {
      const event = params as unknown as BeforeRequestSentEvent
      if (!event.isBlocked) return
      const route: BidiRoute = {
        request: event.request,
        event,
        continue: (overrides = {}) => this.continueRequest({ request: event.request.request, ...overrides }),
        fail: (reason) => this.failRequest({ request: event.request.request, reason }),
        provideResponse: (options) =>
          this.provideResponse({
            request: event.request.request,
            statusCode: options.statusCode,
            headers: options.headers,
            body: options.body,
            reasonPhrase: options.reasonPhrase,
          }),
      }
      for (const handler of this.#handlers) {
        void Promise.resolve(handler(route)).catch(async () => {
          try {
            await route.fail()
          } catch {
            // request already settled
          }
        })
      }
    })
  }
}

export class InputModule {
  #connection: BidiConnection

  constructor(connection: BidiConnection) {
    this.#connection = connection
  }

  async performActions(context: string, actions: Array<Record<string, unknown>>): Promise<void> {
    await this.#connection.send("input.performActions", { context, actions })
  }

  async releaseActions(context: string): Promise<void> {
    await this.#connection.send("input.releaseActions", { context })
  }

  async click(options: { context: string; x: number; y: number; button?: 0 | 1 | 2; clickCount?: number }): Promise<void> {
    const actions = [
      {
        type: "pointer",
        id: "mouse",
        parameters: { pointerType: "mouse" },
        actions: [
          { type: "pointerMove", x: options.x, y: options.y, origin: "viewport" },
          { type: "pointerDown", button: options.button ?? 0 },
          { type: "pointerUp", button: options.button ?? 0 },
        ],
      },
    ]
    for (let index = 0; index < (options.clickCount ?? 1); index += 1) await this.performActions(options.context, actions)
  }

  async type(context: string, text: string, options: { delayMs?: number } = {}): Promise<void> {
    for (const char of text) {
      await this.performActions(context, [
        {
          type: "key",
          id: "keyboard",
          actions: [
            { type: "keyDown", value: char },
            { type: "keyUp", value: char },
          ],
        },
      ])
      if (options.delayMs) await sleep(options.delayMs)
    }
  }

  async key(context: string, value: string): Promise<void> {
    await this.performActions(context, [
      { type: "key", id: "keyboard", actions: [{ type: "keyDown", value }, { type: "keyUp", value }] },
    ])
  }
}

export class StorageModule {
  #connection: BidiConnection

  constructor(connection: BidiConnection) {
    this.#connection = connection
  }

  async getCookies(options: { filter?: Record<string, unknown>; partition?: Record<string, unknown> } = {}): Promise<Array<Record<string, unknown>>> {
    const result = await this.#connection.send<{ cookies: Array<Record<string, unknown>>; partitionKey: Record<string, unknown> }>("storage.getCookies", options)
    return result.cookies ?? []
  }

  async setCookie(cookie: Record<string, unknown>): Promise<Record<string, unknown>> {
    const result = await this.#connection.send<{ partitionKey: Record<string, unknown> }>("storage.setCookie", { cookie })
    return result.partitionKey ?? {}
  }

  async deleteCookies(options: { filter?: Record<string, unknown> } = {}): Promise<void> {
    await this.#connection.send("storage.deleteCookies", options)
  }
}

export class BrowserModule {
  #connection: BidiConnection

  constructor(connection: BidiConnection) {
    this.#connection = connection
  }

  async close(): Promise<void> {
    await this.#connection.send("browser.close")
  }

  async createUserContext(): Promise<string> {
    const result = await this.#connection.send<{ userContext: string }>("browser.createUserContext", {})
    return result.userContext
  }

  async getUserContexts(): Promise<Array<{ userContext: string }>> {
    const result = await this.#connection.send<{ userContexts: Array<{ userContext: string }> }>("browser.getUserContexts", {})
    return result.userContexts ?? []
  }

  async removeUserContext(userContext: string): Promise<void> {
    await this.#connection.send("browser.removeUserContext", { userContext })
  }

  async setDownloadBehavior(options: { behavior: "allowed" | "denied"; downloadPath?: string; contexts?: string[] }): Promise<void> {
    await this.#connection.send("browser.setDownloadBehavior", {
      behavior: options.behavior,
      ...(options.downloadPath ? { downloadPath: options.downloadPath } : {}),
      ...(options.contexts ? { contexts: options.contexts } : {}),
    })
  }
}

export class EmulationModule {
  #connection: BidiConnection

  constructor(connection: BidiConnection) {
    this.#connection = connection
  }

  async setGeolocationOverride(options: { coordinates?: { latitude: number; longitude: number; accuracy?: number; altitude?: number } | null; contexts?: string[] }): Promise<void> {
    await this.#connection.send("emulation.setGeolocationOverride", {
      ...(options.coordinates ? { coordinates: options.coordinates } : {}),
      ...(options.contexts ? { contexts: options.contexts } : {}),
    })
  }

  async setLocaleOverride(options: { locale?: string | null; contexts?: string[] }): Promise<void> {
    await this.#connection.send("emulation.setLocaleOverride", {
      ...(options.locale ? { locale: options.locale } : {}),
      ...(options.contexts ? { contexts: options.contexts } : {}),
    })
  }

  async setTimezoneOverride(options: { timezone?: string | null; contexts?: string[] }): Promise<void> {
    await this.#connection.send("emulation.setTimezoneOverride", {
      ...(options.timezone ? { timezone: options.timezone } : {}),
      ...(options.contexts ? { contexts: options.contexts } : {}),
    })
  }

  async setScreenOrientationOverride(options: { screenOrientation?: { natural: "portrait" | "landscape"; type: "portrait-primary" | "portrait-secondary" | "landscape-primary" | "landscape-secondary" } | null; contexts?: string[] }): Promise<void> {
    await this.#connection.send("emulation.setScreenOrientationOverride", {
      ...(options.screenOrientation ? { screenOrientation: options.screenOrientation } : {}),
      ...(options.contexts ? { contexts: options.contexts } : {}),
    })
  }
}
