// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  BrowserError,
  Metrics,
  poll,
  retry,
  sleep,
  type BrowserSandbox,
  type CdpSession,
} from "@zyraxon-ai/own-browser-core"
import { Timeline, type ArtifactEntry, type ArtifactStore } from "./artifacts"
import { ENGINE_GLOBAL, ENGINE_SOURCE } from "./injected"
import { NetworkManager, type NetworkRequestRecord, type RouteHandler } from "./network"
import { parseSelector, roleSelector, type ParsedSelector } from "./selectors"
import { Tracer, type TracingOptions, type TraceResult } from "./tracing"

export interface ElementDescriptor {
  id: number
  tag: string
  role: string | null
  name: string
  text: string
  id_attr: string | null
  testid: string | null
  visible: boolean
  disabled: boolean
  rect: { x: number; y: number; width: number; height: number }
}

export interface ResolveResult {
  total: number
  strategy: string | null
  healed: boolean
  matches: ElementDescriptor[]
}

export interface ConsoleMessage {
  type: string
  text: string
  timestamp: number
  location?: { url?: string; lineNumber?: number; columnNumber?: number }
}

export interface DialogInfo {
  type: string
  message: string
  defaultValue?: string
  timestamp: number
}

export type WaitUntil = "commit" | "domcontentloaded" | "load" | "networkidle"
export type LoadState = "domcontentloaded" | "load" | "networkidle"
export type MouseButton = "left" | "right" | "middle"
export type Modifier = "Alt" | "Control" | "ControlOrMeta" | "Meta" | "Shift"

export interface ActionOptions {
  timeoutMs?: number
  force?: boolean
  trial?: boolean
  signal?: AbortSignal
}

export interface ClickOptions extends ActionOptions {
  button?: MouseButton
  clickCount?: number
  modifiers?: Modifier[]
  position?: { x: number; y: number }
}

export interface TypeOptions extends ActionOptions {
  delayMs?: number
}

export interface ScreenshotOptions {
  path?: string
  type?: "png" | "jpeg" | "webp"
  quality?: number
  fullPage?: boolean
  clip?: { x: number; y: number; width: number; height: number }
  omitBackground?: boolean
  timeoutMs?: number
}

export interface GotoOptions {
  waitUntil?: WaitUntil
  timeoutMs?: number
  referer?: string
  signal?: AbortSignal
}

export interface ApiResponse {
  url: string
  status: number
  statusText: string
  headers: Record<string, string>
  ok: boolean
  request: NetworkRequestRecord
  body(): Promise<Uint8Array>
}

export interface PageHost {
  readonly metrics: Metrics
  readonly artifacts?: ArtifactStore
  readonly sandbox: BrowserSandbox
  readonly defaultTimeoutMs: number
  onPageClosed?(page: Page): void
  adoptPage?(page: Page): void
}

const MODIFIER_BITS: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }

const KEY_DEFINITIONS: Record<string, { key: string; code: string; keyCode: number; text?: string }> = {
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
  Delete: { key: "Delete", code: "Delete", keyCode: 46 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
  Home: { key: "Home", code: "Home", keyCode: 36 },
  End: { key: "End", code: "End", keyCode: 35 },
  PageUp: { key: "PageUp", code: "PageUp", keyCode: 33 },
  PageDown: { key: "PageDown", code: "PageDown", keyCode: 34 },
  Space: { key: " ", code: "Space", keyCode: 32, text: " " },
  " ": { key: " ", code: "Space", keyCode: 32, text: " " },
}

export function modifiersToBits(modifiers: Modifier[] = []): number {
  let bits = 0
  for (const modifier of modifiers) {
    const normalized = modifier === "ControlOrMeta" ? (process.platform === "darwin" ? "Meta" : "Control") : modifier
    bits |= MODIFIER_BITS[normalized] ?? 0
  }
  return bits
}

export function parseKey(input: string): { key: string; code: string; keyCode: number; text?: string; modifiers: Modifier[] } {
  const parts = input.split("+")
  const modifiers: Modifier[] = []
  let keyName = parts.pop() ?? ""
  for (const part of parts) {
    if (part === "Control" || part === "Ctrl") modifiers.push("Control")
    else if (part === "Shift") modifiers.push("Shift")
    else if (part === "Alt") modifiers.push("Alt")
    else if (part === "Meta" || part === "Cmd" || part === "Command") modifiers.push("Meta")
  }
  if (keyName.length === 1) {
    const upper = keyName.toUpperCase()
    const isLetter = /[a-z]/i.test(keyName)
    return {
      key: modifiers.includes("Shift") ? upper : keyName,
      code: isLetter ? `Key${upper}` : keyName === " " ? "Space" : `Digit${keyName}`,
      keyCode: upper.charCodeAt(0),
      text: modifiers.includes("Control") || modifiers.includes("Meta") ? undefined : keyName,
      modifiers,
    }
  }
  const definition = KEY_DEFINITIONS[keyName] ?? { key: keyName, code: keyName, keyCode: 0 }
  return { ...definition, modifiers }
}

/**
 * A CDP-backed page with actionability waits, selector self-healing, network
 * capture, tracing and artifact collection.
 */
export class Page {
  readonly session: CdpSession
  readonly targetId: string
  readonly network: NetworkManager
  readonly metrics: Metrics
  readonly artifacts?: ArtifactStore
  readonly timeline: Timeline
  readonly context: PageHost
  readonly #host: PageHost
  #console: ConsoleMessage[] = []
  #dialogs: DialogInfo[] = []
  #closed = false
  #defaultTimeoutMs: number
  #viewport?: { width: number; height: number; deviceScaleFactor?: number }
  #initScripts: string[] = []
  #tracer?: Tracer
  #dialogHandler?: (dialog: DialogInfo) => void | Promise<void>
  #url = "about:blank"

  constructor(session: CdpSession, host: PageHost, options: { defaultTimeoutMs?: number } = {}) {
    this.session = session
    this.targetId = session.targetId
    this.context = host
    this.#host = host
    this.metrics = host.metrics
    this.artifacts = host.artifacts
    this.timeline = new Timeline(host.artifacts)
    this.#defaultTimeoutMs = options.defaultTimeoutMs ?? host.defaultTimeoutMs
    this.network = new NetworkManager(session, { metrics: host.metrics })
  }

  get closed(): boolean {
    return this.#closed
  }

  get defaultTimeoutMs(): number {
    return this.#defaultTimeoutMs
  }

  set defaultTimeoutMs(value: number) {
    this.#defaultTimeoutMs = value
  }

  get viewportSize(): { width: number; height: number } | undefined {
    return this.#viewport ? { width: this.#viewport.width, height: this.#viewport.height } : undefined
  }

  /** Enables the domains this page needs and installs the in-page engine. */
  async init(options: { viewport?: { width: number; height: number; deviceScaleFactor?: number } } = {}): Promise<this> {
    await this.session.send("Page.enable")
    await this.session.send("Runtime.enable")
    try {
      await this.session.send("Page.setLifecycleEventsEnabled", { enabled: true })
    } catch {
      // lifecycle events are optional
    }
    await this.network.enable()
    try {
      await this.session.send("Log.enable")
    } catch {
      // Log domain unavailable on some targets
    }
    await this.session.send("Page.addScriptToEvaluateOnNewDocument", { source: ENGINE_SOURCE })
    this.#bindEvents()
    if (options.viewport) await this.setViewportSize(options.viewport)
    await this.#installEngine()
    return this
  }

  async #installEngine(): Promise<void> {
    try {
      const installed = await this.evaluate<boolean>(`Boolean(window.${ENGINE_GLOBAL})`)
      if (!installed) await this.evaluate(`${ENGINE_SOURCE}`)
    } catch {
      // about:blank before first navigation can reject; engine installs on next document
    }
  }

  #bindEvents(): void {
    const session = this.session
    session.on("Runtime.consoleAPICalled", (params) => {
      const args = Array.isArray(params.args) ? (params.args as Array<Record<string, unknown>>) : []
      const text = args
        .map((arg) => (typeof arg.value === "string" ? arg.value : typeof arg.value !== "undefined" ? JSON.stringify(arg.value) : String(arg.description ?? arg.type ?? "")))
        .join(" ")
      const stack = params.stackTrace as { callFrames?: Array<{ url: string; lineNumber: number; columnNumber: number }> } | undefined
      const frame = stack?.callFrames?.[0]
      this.#console.push({
        type: String(params.type ?? "log"),
        text,
        timestamp: typeof params.timestamp === "number" ? params.timestamp : Date.now(),
        location: frame ? { url: frame.url, lineNumber: frame.lineNumber, columnNumber: frame.columnNumber } : undefined,
      })
      if (this.#console.length > 2_000) this.#console.shift()
      this.metrics.increment("page.console", 1, { type: String(params.type ?? "log") })
    })

    session.on("Runtime.exceptionThrown", (params) => {
      const details = (params.exceptionDetails ?? {}) as Record<string, unknown>
      const exception = (details.exception ?? {}) as Record<string, unknown>
      const text = String(exception.description ?? details.text ?? "uncaught exception")
      this.#console.push({
        type: "error",
        text,
        timestamp: Date.now(),
        location: details.url ? { url: String(details.url), lineNumber: Number(details.lineNumber ?? 0) } : undefined,
      })
      this.metrics.increment("page.exception", 1)
    })

    session.on("Log.entryAdded", (params) => {
      const entry = (params.entry ?? {}) as Record<string, unknown>
      this.#console.push({
        type: String(entry.level ?? "info"),
        text: String(entry.text ?? ""),
        timestamp: typeof entry.timestamp === "number" ? entry.timestamp : Date.now(),
        location: entry.url ? { url: String(entry.url), lineNumber: Number(entry.lineNumber ?? 0) } : undefined,
      })
    })

    session.on("Page.javascriptDialogOpening", (params) => {
      const dialog: DialogInfo = {
        type: String(params.type ?? "alert"),
        message: String(params.message ?? ""),
        defaultValue: typeof params.defaultPrompt === "string" ? params.defaultPrompt : undefined,
        timestamp: Date.now(),
      }
      this.#dialogs.push(dialog)
      const handler = this.#dialogHandler
      void (async () => {
        try {
          if (handler) await handler(dialog)
          else await session.send("Page.handleJavaScriptDialog", { accept: true })
        } catch {
          // the dialog may already be closed by the page
        }
      })()
    })

    session.on("Page.frameNavigated", (params) => {
      const frame = (params.frame ?? {}) as Record<string, unknown>
      if (typeof frame.url === "string") this.#url = frame.url
    })

    session.on("Target.targetCrashed", () => {
      this.metrics.increment("page.crashed", 1)
    })
  }

  onDialog(handler: (dialog: DialogInfo) => void | Promise<void>): void {
    this.#dialogHandler = handler
  }

  async url(): Promise<string> {
    const result = await this.evaluate<string>("location.href")
    this.#url = result
    return result
  }

  currentUrl(): string {
    return this.#url
  }

  async title(): Promise<string> {
    return this.evaluate<string>("document.title")
  }

  async content(): Promise<string> {
    return this.evaluate<string>("document.documentElement.outerHTML")
  }

  /** Replaces the document body with the given HTML, like Playwright's setContent. */
  async setContent(html: string, options: { timeoutMs?: number } = {}): Promise<void> {
    if (this.#url !== "about:blank") await this.goto("about:blank", { waitUntil: "domcontentloaded" })
    await this.evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close();`)
    await this.waitForFunction("document.readyState === 'complete'", undefined, { timeoutMs: options.timeoutMs ?? 15_000 })
    this.#url = await this.evaluate<string>("location.href")
  }

  async evaluate<T = unknown>(fn: string | ((...args: never[]) => unknown), arg?: unknown): Promise<T> {
    this.#host.sandbox.checkEvaluate()
    const expression =
      typeof fn === "string"
        ? fn
        : `(${fn.toString()})(${arg === undefined ? "" : JSON.stringify(arg)})`
    const result = await this.session.send<{ result: { value?: unknown; description?: string }; exceptionDetails?: Record<string, unknown> }>("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    })
    if (result.exceptionDetails) {
      const exception = (result.exceptionDetails.exception ?? {}) as Record<string, unknown>
      throw new BrowserError(`page.evaluate failed: ${String(exception.description ?? result.exceptionDetails.text ?? "unknown")}`, {
        code: "action",
        retryable: false,
        details: { expression: expression.slice(0, 400) },
      })
    }
    return result.result.value as T
  }

  async #engine<T>(method: string, ...args: unknown[]): Promise<T> {
    const payload = JSON.stringify(args)
    return this.evaluate<T>(
      `(() => { const engine = window.${ENGINE_GLOBAL}; if (!engine) throw new Error("engine-not-installed"); return engine.${method}(...${payload}); })()`,
    )
  }

  async resolve(selector: string, options: { timeoutMs?: number; requireVisible?: boolean } = {}): Promise<ResolveResult> {
    const parsed = parseSelector(selector)
    const timeoutMs = options.timeoutMs ?? this.#defaultTimeoutMs
    const result = await poll(
      async () => {
        const resolved = await this.#engine<ResolveResult>("resolve", parsed)
        const matches = options.requireVisible ? resolved.matches.filter((match) => match.visible) : resolved.matches
        if (matches.length === 0) return false
        return { ...resolved, matches }
      },
      { timeoutMs, intervalMs: 60, message: `selector not found: ${selector}` },
    )
    if (result.healed) this.metrics.increment("selector.healed", 1, { strategy: result.strategy ?? "unknown" })
    return result
  }

  /** Strict resolution: throws with candidate details when more than one node matches. */
  async resolveOne(selector: string, options: { timeoutMs?: number; strict?: boolean; requireVisible?: boolean } = {}): Promise<ElementDescriptor> {
    const result = await this.resolve(selector, options)
    if (result.total > 1 && (options.strict ?? true)) {
      throw new BrowserError(`strict mode violation: ${selector} resolved to ${result.total} elements`, {
        code: "strictness",
        retryable: false,
        details: { selector, candidates: result.matches.slice(0, 8) },
      })
    }
    const element = result.matches[0]
    if (!element) throw new BrowserError(`selector not found: ${selector}`, { code: "selector", retryable: false, details: { selector } })
    return element
  }

  async waitForSelector(selector: string, options: { state?: "attached" | "visible" | "detached"; timeoutMs?: number } = {}): Promise<ElementHandle> {
    const { state = "visible", timeoutMs = this.#defaultTimeoutMs } = options
    if (state === "detached") {
      await poll(async () => (await this.#engine<ResolveResult>("resolve", parseSelector(selector))).total === 0, {
        timeoutMs,
        intervalMs: 80,
        message: `selector still attached: ${selector}`,
      })
      throw new BrowserError(`selector detached: ${selector}`, { code: "selector", retryable: false })
    }
    const descriptor = await this.resolveOne(selector, { timeoutMs, strict: false, requireVisible: state === "visible" })
    return new ElementHandle(this, descriptor)
  }

  async $(selector: string): Promise<ElementHandle | null> {
    const result = await this.#engine<ResolveResult>("resolve", parseSelector(selector))
    const descriptor = result.matches[0]
    return descriptor ? new ElementHandle(this, descriptor) : null
  }

  async $$(selector: string): Promise<ElementHandle[]> {
    const result = await this.#engine<ResolveResult>("resolve", parseSelector(selector))
    return result.matches.map((descriptor) => new ElementHandle(this, descriptor))
  }

  async count(selector: string): Promise<number> {
    return (await this.#engine<ResolveResult>("resolve", parseSelector(selector))).total
  }

  locator(selector: string): Locator {
    return new Locator(this, [{ selector }])
  }

  getByRole(role: string, options: { name?: string; exact?: boolean } = {}): Locator {
    return this.locator(roleSelector(role, options.name))
  }

  getByText(text: string, options: { exact?: boolean } = {}): Locator {
    return this.locator(options.exact ? `text=${JSON.stringify(text)}` : `text=${text}`)
  }

  getByTestId(id: string): Locator {
    return this.locator(`testid=${id}`)
  }

  getByLabel(text: string, options: { exact?: boolean } = {}): Locator {
    return this.locator(options.exact ? `label=${JSON.stringify(text)}` : `label=${text}`)
  }

  getByPlaceholder(text: string, options: { exact?: boolean } = {}): Locator {
    return this.locator(options.exact ? `placeholder=${JSON.stringify(text)}` : `placeholder=${text}`)
  }

  /** Waits until the element is actionable, then returns its click point. */
  async #actionPoint(descriptor: ElementDescriptor, options: ActionOptions & { editable?: boolean }): Promise<{ x: number; y: number }> {
    const checks = {
      visible: true,
      enabled: true,
      editable: options.editable ?? false,
      receivesEvents: !options.force,
    }
    await this.#engine("scrollIntoView", descriptor.id)
    const state = await this.#engine<{ ok: boolean; reasons: string[]; box: { x: number; y: number; width: number; height: number } | null }>(
      "actionability",
      descriptor.id,
      checks,
    )
    if (!state.ok) {
      throw new BrowserError(`element not actionable (${state.reasons.join(", ")}): ${descriptor.tag}${descriptor.testid ? `[data-testid=${descriptor.testid}]` : ""}`, {
        code: "action",
        retryable: true,
        details: { reasons: state.reasons, descriptor },
      })
    }
    const point = await this.#engine<{ x: number; y: number } | null>("point", descriptor.id)
    if (!point) throw new BrowserError("element has no clickable point", { code: "action", retryable: true, details: { descriptor } })
    return point
  }

  async #withAction<T>(name: string, selector: string, options: ActionOptions, action: () => Promise<T>): Promise<T> {
    const timeoutMs = options.timeoutMs ?? this.#defaultTimeoutMs
    const startedAt = new Date().toISOString()
    let attempts = 0
    try {
      const value = await retry(
        async () => {
          attempts += 1
          if (attempts > 1) this.timeline.record({ name, status: "retry", durationMs: 0, selector, attempts, startedAt })
          return action()
        },
        {
          attempts: 3,
          baseDelayMs: 60,
          maxDelayMs: 400,
          signal: options.signal,
          isRetryable: (error) => error instanceof BrowserError && error.retryable,
        },
      )
      this.timeline.record({ name, status: "ok", durationMs: Date.now() - new Date(startedAt).getTime(), selector, attempts, startedAt })
      this.metrics.increment("page.action.ok", 1, { name })
      return value
    } catch (error) {
      const durationMs = Date.now() - new Date(startedAt).getTime()
      this.timeline.record({
        name,
        status: "error",
        durationMs,
        selector,
        attempts,
        startedAt,
        error: error instanceof Error ? error.message : String(error),
      })
      this.metrics.increment("page.action.error", 1, { name })
      if (this.artifacts) {
        try {
          await this.screenshot({ path: `failure-${name}.png`, timeoutMs: Math.min(timeoutMs, 10_000) })
        } catch {
          // failure screenshots are best effort
        }
      }
      throw error
    }
  }

  async click(selector: string, options: ClickOptions = {}): Promise<void> {
    const { button = "left", clickCount = 1, modifiers = [], position, force } = options
    await this.#withAction("click", selector, options, async () => {
      const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs, strict: true })
      const point = await this.#actionPoint(descriptor, { ...options, force })
      const x = position ? point.x + position.x : point.x
      const y = position ? point.y + position.y : point.y
      if (options.trial) return
      const bits = modifiersToBits(modifiers)
      await this.session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", modifiers: bits })
      for (let index = 1; index <= clickCount; index += 1) {
        await this.session.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount: index, modifiers: bits })
        await this.session.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount: index, modifiers: bits })
      }
      this.#tracer?.annotate("click", { selector, x, y, strategy: descriptor.testid ? "testid" : "resolved" })
    })
  }

  async dblclick(selector: string, options: ClickOptions = {}): Promise<void> {
    await this.click(selector, { ...options, clickCount: 2 })
  }

  async hover(selector: string, options: ActionOptions = {}): Promise<void> {
    await this.#withAction("hover", selector, options, async () => {
      const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs })
      const point = await this.#actionPoint(descriptor, options)
      await this.session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none" })
    })
  }

  async focus(selector: string, options: ActionOptions = {}): Promise<void> {
    const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs })
    const focused = await this.#engine<boolean>("focus", descriptor.id)
    if (!focused) throw new BrowserError(`could not focus ${selector}`, { code: "action", retryable: true })
  }

  async fill(selector: string, value: string, options: ActionOptions = {}): Promise<void> {
    await this.#withAction("fill", selector, options, async () => {
      const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs })
      await this.#actionPoint(descriptor, { ...options, editable: true })
      const filled = await this.#engine<boolean>("fill", descriptor.id, value)
      if (!filled) throw new BrowserError(`could not fill ${selector}`, { code: "action", retryable: true })
    })
  }

  async type(selector: string, text: string, options: TypeOptions = {}): Promise<void> {
    await this.#withAction("type", selector, options, async () => {
      const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs })
      await this.#actionPoint(descriptor, { ...options, editable: true })
      await this.#engine("focus", descriptor.id)
      if (!options.delayMs) {
        await this.session.send("Input.insertText", { text })
        return
      }
      for (const char of text) {
        await this.session.send("Input.insertText", { text: char })
        await sleep(options.delayMs)
      }
    })
  }

  async press(key: string, options: { timeoutMs?: number } = {}): Promise<void> {
    const parsed = parseKey(key)
    const bits = modifiersToBits(parsed.modifiers)
    const base = { key: parsed.key, code: parsed.code, windowsVirtualKeyCode: parsed.keyCode, nativeVirtualKeyCode: parsed.keyCode, modifiers: bits }
    await this.session.send("Input.dispatchKeyEvent", { type: parsed.text ? "keyDown" : "rawKeyDown", ...base, text: parsed.text })
    if (parsed.text) await this.session.send("Input.dispatchKeyEvent", { type: "char", ...base, text: parsed.text })
    await this.session.send("Input.dispatchKeyEvent", { type: "keyUp", ...base })
    await sleep(0)
  }

  async pressOn(selector: string, key: string, options: ActionOptions = {}): Promise<void> {
    await this.focus(selector, options)
    await this.press(key)
  }

  async selectOption(selector: string, values: string[], options: ActionOptions = {}): Promise<string[]> {
    return this.#withAction("selectOption", selector, options, async () => {
      const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs })
      await this.#actionPoint(descriptor, { ...options, editable: true })
      const multiple = Boolean(await this.#engine<boolean>("property", descriptor.id, "multiple"))
      const result = await this.#engine<{ ok: boolean; selected: string[] }>("selectOptions", descriptor.id, values, multiple)
      if (!result.ok) {
        throw new BrowserError(`could not select ${values.join(", ")} on ${selector}`, { code: "action", retryable: false, details: { selected: result.selected } })
      }
      return result.selected
    })
  }

  async check(selector: string, options: ActionOptions = {}): Promise<void> {
    await this.#setChecked(selector, true, options)
  }

  async uncheck(selector: string, options: ActionOptions = {}): Promise<void> {
    await this.#setChecked(selector, false, options)
  }

  async #setChecked(selector: string, checked: boolean, options: ActionOptions): Promise<void> {
    await this.#withAction(checked ? "check" : "uncheck", selector, options, async () => {
      const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs })
      await this.#actionPoint(descriptor, options)
      const ok = await this.#engine<boolean>("setChecked", descriptor.id, checked)
      if (!ok) throw new BrowserError(`could not ${checked ? "check" : "uncheck"} ${selector}`, { code: "action", retryable: false })
    })
  }

  async setInputFiles(selector: string, files: string | string[], options: ActionOptions = {}): Promise<void> {
    const list = Array.isArray(files) ? files : [files]
    for (const file of list) this.#host.sandbox.checkUpload(file)
    const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs })
    const objectId = await this.objectIdFor(descriptor)
    const { node } = await this.session.send<{ node: { backendNodeId: number } }>("DOM.describeNode", { objectId })
    await this.session.send("DOM.setFileInputFiles", { files: list, backendNodeId: node.backendNodeId })
  }

  async dragAndDrop(sourceSelector: string, targetSelector: string, options: ActionOptions = {}): Promise<void> {
    await this.#withAction("dragAndDrop", sourceSelector, options, async () => {
      const source = await this.resolveOne(sourceSelector, { timeoutMs: options.timeoutMs })
      const target = await this.resolveOne(targetSelector, { timeoutMs: options.timeoutMs })
      const from = await this.#actionPoint(source, options)
      const to = await this.#actionPoint(target, options)
      await this.session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x, y: from.y, button: "none" })
      await this.session.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", clickCount: 1 })
      const steps = 8
      for (let step = 1; step <= steps; step += 1) {
        const x = from.x + ((to.x - from.x) * step) / steps
        const y = from.y + ((to.y - from.y) * step) / steps
        await this.session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left" })
      }
      await this.session.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to.x, y: to.y, button: "left", clickCount: 1 })
    })
  }

  async scroll(options: { x?: number; y?: number; deltaX?: number; deltaY?: number } = {}): Promise<void> {
    await this.session.send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: options.x ?? 0,
      y: options.y ?? 0,
      deltaX: options.deltaX ?? 0,
      deltaY: options.deltaY ?? 0,
    })
  }

  async textContent(selector: string, options: ActionOptions = {}): Promise<string | null> {
    const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs, requireVisible: false })
    return this.#engine<string | null>("textContent", descriptor.id)
  }

  async innerText(selector: string, options: ActionOptions = {}): Promise<string> {
    return (await this.textContent(selector, options)) ?? ""
  }

  async getAttribute(selector: string, name: string, options: ActionOptions = {}): Promise<string | null> {
    const descriptor = await this.resolveOne(selector, { timeoutMs: options.timeoutMs, requireVisible: false })
    return this.#engine<string | null>("attribute", descriptor.id, name)
  }

  async isVisible(selector: string): Promise<boolean> {
    const result = await this.#engine<ResolveResult>("resolve", parseSelector(selector))
    return result.matches.some((match) => match.visible)
  }

  async isEnabled(selector: string): Promise<boolean> {
    const result = await this.#engine<ResolveResult>("resolve", parseSelector(selector))
    return result.matches.length > 0 && result.matches.every((match) => !match.disabled)
  }

  async boundingBox(selector: string): Promise<{ x: number; y: number; width: number; height: number } | null> {
    const descriptor = await this.resolveOne(selector, { requireVisible: false })
    return this.#engine("box", descriptor.id)
  }

  async goto(url: string, options: GotoOptions = {}): Promise<ApiResponse | null> {
    const target = this.#host.sandbox.checkNavigation(url)
    const { waitUntil = "load", timeoutMs = this.#defaultTimeoutMs } = options
    const before = Date.now()
    const navigation = this.session.send<{ frameId: string; errorText?: string; loaderId?: string }>("Page.navigate", {
      url: target,
      referer: options.referer,
      transitionType: "typed",
    })
    const load = this.#waitForLoadState(waitUntil, timeoutMs, options.signal)
    const result = await navigation
    if (result.errorText) {
      throw new BrowserError(`navigation failed: ${result.errorText}`, {
        code: "navigation",
        retryable: true,
        details: { url: target, errorText: result.errorText },
      })
    }
    await load
    this.#url = target
    this.metrics.observe("page.goto.ms", Date.now() - before, { waitUntil })
    const record = this.network
      .records()
      .filter((entry) => entry.resourceType === "Document" && entry.response && entry.startedAt >= before - 1_000)
      .at(-1)
    if (!record) return null
    return this.#toApiResponse(record)
  }

  #toApiResponse(record: NetworkRequestRecord): ApiResponse {
    return {
      url: record.url,
      status: record.response?.status ?? 0,
      statusText: record.response?.statusText ?? "",
      headers: record.response?.headers ?? {},
      ok: (record.response?.status ?? 0) >= 200 && (record.response?.status ?? 0) < 400,
      request: record,
      body: () => this.network.body(record),
    }
  }

  async #waitForLoadState(state: WaitUntil, timeoutMs: number, signal?: AbortSignal): Promise<void> {
    if (state === "commit") return
    if (state === "networkidle") {
      await poll(
        () => {
          const inFlight = this.network.records().filter((record) => !record.finished && record.response !== undefined)
          return inFlight.length === 0
        },
        { timeoutMs, intervalMs: 100, signal, message: "network did not become idle" },
      )
      await sleep(500, signal)
      return
    }
    const eventName = state === "load" ? "load" : "DOMContentLoaded"
    const ready = async (): Promise<boolean> => {
      const value = await this.evaluate<string>("document.readyState").catch(() => "loading")
      return state === "load" ? value === "complete" : value !== "loading"
    }
    if (await ready()) return
    // Race the lifecycle event against readyState polling: popups attached after
    // load already fired would otherwise wait out the full timeout.
    const eventPromise = this.session.waitForEvent("Page.lifecycleEvent", {
      timeoutMs,
      predicate: (params) => String(params.name) === eventName,
    })
    eventPromise.catch(() => {})
    const pollPromise = poll(ready, { timeoutMs, intervalMs: 100, signal, message: `page did not reach ${state}` })
    pollPromise.catch(() => {})
    await Promise.race([eventPromise, pollPromise])
  }

  async waitForLoadState(state: LoadState = "load", options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<void> {
    await this.#waitForLoadState(state, options.timeoutMs ?? this.#defaultTimeoutMs, options.signal)
  }

  async waitForURL(matcher: string | RegExp, options: { timeoutMs?: number; waitUntil?: LoadState } = {}): Promise<void> {
    await poll(
      async () => {
        const current = await this.url().catch(() => "")
        return typeof matcher === "string" ? current.includes(matcher) : matcher.test(current)
      },
      { timeoutMs: options.timeoutMs ?? this.#defaultTimeoutMs, intervalMs: 100, message: `url never matched ${String(matcher)}` },
    )
    if (options.waitUntil) await this.waitForLoadState(options.waitUntil, { timeoutMs: options.timeoutMs })
  }

  async waitForFunction(fn: string | ((...args: never[]) => unknown), arg?: unknown, options: { timeoutMs?: number; pollingMs?: number } = {}): Promise<void> {
    await poll(() => this.evaluate<boolean>(fn, arg), {
      timeoutMs: options.timeoutMs ?? this.#defaultTimeoutMs,
      intervalMs: options.pollingMs ?? 100,
      message: "waitForFunction timed out",
    })
  }

  async waitForTimeout(ms: number): Promise<void> {
    await sleep(ms)
  }

  async waitForResponse(
    matcher: string | RegExp | ((record: NetworkRequestRecord) => boolean),
    options: { timeoutMs?: number; status?: number } = {},
  ): Promise<ApiResponse> {
    const record = await this.network.waitForResponse(matcher, options)
    return this.#toApiResponse(record)
  }

  requests(): NetworkRequestRecord[] {
    return this.network.records()
  }

  consoleMessages(): ConsoleMessage[] {
    return [...this.#console]
  }

  errors(): ConsoleMessage[] {
    return this.#console.filter((message) => message.type === "error")
  }

  clearConsoleMessages(): void {
    this.#console = []
  }

  dialogs(): DialogInfo[] {
    return [...this.#dialogs]
  }

  async reload(options: { waitUntil?: WaitUntil; timeoutMs?: number } = {}): Promise<ApiResponse | null> {
    const waitUntil = options.waitUntil ?? "load"
    const timeoutMs = options.timeoutMs ?? this.#defaultTimeoutMs
    const load = this.#waitForLoadState(waitUntil, timeoutMs)
    await this.session.send("Page.reload", { ignoreCache: false })
    await load
    const record = this.network.records().filter((entry) => entry.resourceType === "Document").at(-1)
    return record ? this.#toApiResponse(record) : null
  }

  async goBack(options: { waitUntil?: WaitUntil; timeoutMs?: number } = {}): Promise<ApiResponse | null> {
    const history = await this.session.send<{ currentIndex: number; entries: Array<{ id: number }> }>("Page.getNavigationHistory")
    if (history.currentIndex <= 0) return null
    const load = this.#waitForLoadState(options.waitUntil ?? "load", options.timeoutMs ?? this.#defaultTimeoutMs)
    await this.session.send("Page.navigateToHistoryEntry", { entryId: history.entries[history.currentIndex - 1]!.id })
    await load
    return null
  }

  async goForward(options: { waitUntil?: WaitUntil; timeoutMs?: number } = {}): Promise<ApiResponse | null> {
    const history = await this.session.send<{ currentIndex: number; entries: Array<{ id: number }> }>("Page.getNavigationHistory")
    if (history.currentIndex >= history.entries.length - 1) return null
    const load = this.#waitForLoadState(options.waitUntil ?? "load", options.timeoutMs ?? this.#defaultTimeoutMs)
    await this.session.send("Page.navigateToHistoryEntry", { entryId: history.entries[history.currentIndex + 1]!.id })
    await load
    return null
  }

  async screenshot(options: ScreenshotOptions = {}): Promise<Buffer> {
    const { type = "png", quality, fullPage = false, clip, omitBackground = false, path, timeoutMs = this.#defaultTimeoutMs } = options
    const params: Record<string, unknown> = { format: type, captureBeyondViewport: fullPage, fromSurface: true, optimizeForSpeed: false }
    if (type !== "png" && quality !== undefined) params.quality = quality
    if (omitBackground) params.captureBeyondViewport = true
    if (clip) params.clip = { ...clip, scale: 1 }
    if (fullPage && !clip) {
      const metrics = await this.session.send<{ cssContentSize: { width: number; height: number } }>("Page.getLayoutMetrics", {}, { timeoutMs })
      params.clip = { x: 0, y: 0, width: Math.ceil(metrics.cssContentSize.width), height: Math.ceil(metrics.cssContentSize.height), scale: 1 }
    }
    const started = Date.now()
    const shot = await this.session.send<{ data: string }>("Page.captureScreenshot", params, { timeoutMs })
    const bytes = Buffer.from(shot.data, "base64")
    this.#host.sandbox.checkArtifactSize(bytes.byteLength, "screenshot")
    this.metrics.observe("page.screenshot.ms", Date.now() - started)
    this.metrics.increment("page.screenshot", 1, { fullPage, type })
    if (path && this.artifacts) {
      const entry = await this.artifacts.write(path, bytes, "screenshot", { url: this.#url, fullPage, type })
      this.timeline.record({ name: "screenshot", status: "ok", durationMs: Date.now() - started, artifacts: [entry.name] })
    } else if (path) {
      await Bun.write(path, bytes)
    }
    return bytes
  }

  async screenshotArtifact(name: string, options: ScreenshotOptions = {}): Promise<ArtifactEntry> {
    if (!this.artifacts) throw new BrowserError("no artifact store configured", { code: "action" })
    const bytes = await this.screenshot(options)
    return this.artifacts.write(name, bytes, "screenshot", { url: this.#url })
  }

  async pdf(options: { path?: string; printBackground?: boolean; landscape?: boolean; format?: string } = {}): Promise<Buffer> {
    const result = await this.session.send<{ data: string }>("Page.printToPDF", {
      printBackground: options.printBackground ?? true,
      landscape: options.landscape ?? false,
      preferCSSPageSize: true,
    })
    const bytes = Buffer.from(result.data, "base64")
    if (options.path) {
      if (this.artifacts) await this.artifacts.write(options.path, bytes, "download")
      else await Bun.write(options.path, bytes)
    }
    return bytes
  }

  async setViewportSize(viewport: { width: number; height: number; deviceScaleFactor?: number; mobile?: boolean }): Promise<void> {
    this.#viewport = viewport
    await this.session.send("Emulation.setDeviceMetricsOverride", {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
      mobile: viewport.mobile ?? false,
    })
  }

  async emulateMedia(options: { colorScheme?: "light" | "dark" | "no-preference"; media?: "screen" | "print"; reducedMotion?: "reduce" | "no-preference" }): Promise<void> {
    await this.session.send("Emulation.setEmulatedMedia", {
      media: options.media ?? "",
      features: [
        ...(options.colorScheme ? [{ name: "prefers-color-scheme", value: options.colorScheme }] : []),
        ...(options.reducedMotion ? [{ name: "prefers-reduced-motion", value: options.reducedMotion }] : []),
      ],
    })
  }

  async addInitScript(source: string): Promise<void> {
    this.#initScripts.push(source)
    await this.session.send("Page.addScriptToEvaluateOnNewDocument", { source })
  }

  async bringToFront(): Promise<void> {
    await this.session.send("Page.bringToFront")
  }

  async setExtraHTTPHeaders(headers: Record<string, string>): Promise<void> {
    await this.session.send("Network.setExtraHTTPHeaders", { headers })
  }

  async cookies(urls?: string[]): Promise<Array<Record<string, unknown>>> {
    const result = await this.session.send<{ cookies: Array<Record<string, unknown>> }>("Storage.getCookies", urls ? { urls } : {})
    return result.cookies
  }

  async setCookie(cookie: { name: string; value: string; url?: string; domain?: string; path?: string; expires?: number; httpOnly?: boolean; secure?: boolean; sameSite?: string }): Promise<void> {
    await this.session.send("Network.setCookie", cookie as Record<string, unknown>)
  }

  async clearCookies(): Promise<void> {
    await this.session.send("Network.clearBrowserCookies")
  }

  async route(pattern: string | RegExp | ((url: string) => boolean), handler: RouteHandler): Promise<void> {
    await this.network.route(pattern, handler)
  }

  async unrouteAll(): Promise<void> {
    await this.network.unrouteAll()
  }

  async accessibilitySnapshot(options: { maxNodes?: number } = {}): Promise<{
    tree: unknown
    refs: Record<string, { id: number; role: string | null; name: string }>
    count: number
  }> {
    return this.#engine("snapshot", options)
  }

  async startTracing(options: TracingOptions = {}): Promise<void> {
    this.#tracer = new Tracer(this.session, { artifacts: this.artifacts, ...options })
    await this.#tracer.start()
  }

  async stopTracing(): Promise<TraceResult> {
    if (!this.#tracer) throw new BrowserError("tracing was not started", { code: "action" })
    const result = await this.#tracer.stop()
    this.#tracer = undefined
    return result
  }

  annotateTrace(name: string, args: Record<string, unknown> = {}): void {
    this.#tracer?.annotate(name, args)
  }

  async traceScreenshot(name: string): Promise<ArtifactEntry | undefined> {
    return this.#tracer?.screenshot(name)
  }

  async storageState(): Promise<{ cookies: Array<Record<string, unknown>>; origins: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }> }> {
    const cookies = await this.cookies()
    const origin = await this.evaluate<string>("location.origin").catch(() => "null")
    const localStorage = await this.evaluate<Array<{ name: string; value: string }>>(
      "Object.entries(localStorage).map(([name, value]) => ({ name, value }))",
    ).catch(() => [])
    return { cookies, origins: origin && origin !== "null" ? [{ origin, localStorage }] : [] }
  }


  /** Resolves a selector inside previously resolved parents (used by chained locators). */
  async resolveWithin(parents: ElementDescriptor[], parsed: ParsedSelector, options: { timeoutMs?: number } = {}): Promise<ResolveResult> {
    const timeoutMs = options.timeoutMs ?? this.#defaultTimeoutMs
    return poll(
      async () => {
        const merged: ResolveResult = { total: 0, strategy: null, healed: false, matches: [] }
        const seen = new Set<number>()
        for (const parent of parents) {
          const result = await this.#engine<ResolveResult>("resolveWithin", parent.id, parsed)
          merged.healed = merged.healed || result.healed
          merged.strategy = merged.strategy ?? result.strategy
          for (const match of result.matches) {
            if (seen.has(match.id)) continue
            seen.add(match.id)
            merged.matches.push(match)
          }
        }
        merged.total = merged.matches.length
        return merged.total > 0 ? merged : false
      },
      { timeoutMs, intervalMs: 60, message: `nested selector not found: ${parsed.raw}` },
    )
  }

  async #actOnDescriptor<T>(name: string, descriptor: ElementDescriptor, options: ActionOptions, action: (descriptor: ElementDescriptor) => Promise<T>): Promise<T> {
    return this.#withAction(name, `#${descriptor.id}`, options, async () => {
      const alive = await this.#engine<boolean>("element", descriptor.id)
      if (!alive) throw new BrowserError(`element detached during ${name}`, { code: "selector", retryable: true })
      return action(descriptor)
    })
  }

  async clickById(descriptor: ElementDescriptor, options: ClickOptions = {}): Promise<void> {
    const { button = "left", clickCount = 1, modifiers = [], position, force } = options
    await this.#actOnDescriptor("click", descriptor, options, async (element) => {
      const point = await this.#actionPoint(element, { ...options, force })
      if (options.trial) return
      const x = position ? point.x + position.x : point.x
      const y = position ? point.y + position.y : point.y
      const bits = modifiersToBits(modifiers)
      await this.session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", modifiers: bits })
      for (let index = 1; index <= clickCount; index += 1) {
        await this.session.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount: index, modifiers: bits })
        await this.session.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount: index, modifiers: bits })
      }
    })
  }

  async fillById(descriptor: ElementDescriptor, value: string, options: ActionOptions = {}): Promise<void> {
    await this.#actOnDescriptor("fill", descriptor, options, async (element) => {
      await this.#actionPoint(element, { ...options, editable: true })
      const filled = await this.#engine<boolean>("fill", element.id, value)
      if (!filled) throw new BrowserError("could not fill element", { code: "action", retryable: true })
    })
  }

  async pressById(descriptor: ElementDescriptor, key: string, options: ActionOptions = {}): Promise<void> {
    await this.#actOnDescriptor("press", descriptor, options, async (element) => {
      await this.#engine("focus", element.id)
      await this.press(key)
    })
  }

  async hoverById(descriptor: ElementDescriptor, options: ActionOptions = {}): Promise<void> {
    await this.#actOnDescriptor("hover", descriptor, options, async (element) => {
      const point = await this.#actionPoint(element, options)
      await this.session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none" })
    })
  }

  async descriptorById(id: number): Promise<ElementDescriptor | null> {
    return this.#engine<ElementDescriptor | null>("describe", id)
  }

  async boundingBoxById(descriptor: ElementDescriptor): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await this.#engine<{ x: number; y: number; width: number; height: number } | null>("box", descriptor.id)
    return box ?? descriptor.rect
  }

  async textContentById(descriptor: ElementDescriptor): Promise<string | null> {
    return this.#engine<string | null>("textContent", descriptor.id)
  }

  async getAttributeById(descriptor: ElementDescriptor, name: string): Promise<string | null> {
    return this.#engine<string | null>("attribute", descriptor.id, name)
  }

  async visibleById(descriptor: ElementDescriptor): Promise<boolean> {
    return this.#engine<boolean>("visible", descriptor.id)
  }

  async selectOptionById(descriptor: ElementDescriptor, values: string[], options: ActionOptions = {}): Promise<string[]> {
    return this.#actOnDescriptor("selectOption", descriptor, options, async (element) => {
      const multiple = Boolean(await this.#engine<boolean>("property", element.id, "multiple"))
      const result = await this.#engine<{ ok: boolean; selected: string[] }>("selectOptions", element.id, values, multiple)
      if (!result.ok) throw new BrowserError(`could not select ${values.join(", ")}`, { code: "action", retryable: false, details: { selected: result.selected } })
      return result.selected
    })
  }

  async setCheckedById(descriptor: ElementDescriptor, checked: boolean, options: ActionOptions = {}): Promise<void> {
    await this.#actOnDescriptor(checked ? "check" : "uncheck", descriptor, options, async (element) => {
      await this.#actionPoint(element, options)
      const ok = await this.#engine<boolean>("setChecked", element.id, checked)
      if (!ok) throw new BrowserError(`could not set checked=${checked}`, { code: "action", retryable: false })
    })
  }

  async releaseElement(descriptor: ElementDescriptor): Promise<void> {
    await this.#engine("release", descriptor.id)
  }

  /** Returns a CDP objectId for the element, used by DOM.setFileInputFiles and friends. */
  async objectIdFor(descriptor: ElementDescriptor): Promise<string> {
    const result = await this.session.send<{ result: { objectId?: string } }>("Runtime.evaluate", {
      expression: `window.${ENGINE_GLOBAL} && window.${ENGINE_GLOBAL}.handle(${descriptor.id})`,
      returnByValue: false,
    })
    const objectId = result.result.objectId
    if (!objectId) throw new BrowserError("could not obtain element handle", { code: "selector", retryable: true })
    return objectId
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    await this.network.unrouteAll().catch(() => {})
    try {
      await this.session.send("Page.close", { runBeforeUnload: false }, { timeoutMs: 5_000 })
    } catch {
      // page may already be gone
    }
    await this.session.detach().catch(() => {})
    this.#host.onPageClosed?.(this)
    this.metrics.increment("page.closed")
  }
}

export interface LocatorFilter {
  hasText?: string | RegExp
  hasNotText?: string | RegExp
  visible?: boolean
}

/** Chainable, retrying locator. Every action re-resolves so stale nodes self-heal. */
export class Locator {
  readonly page: Page
  readonly #chain: Array<{ selector: string; nth?: number }>
  readonly #filter: LocatorFilter
  readonly #strict: boolean

  constructor(page: Page, chain: Array<{ selector: string; nth?: number }>, options: { filter?: LocatorFilter; strict?: boolean } = {}) {
    this.page = page
    this.#chain = chain
    this.#filter = options.filter ?? {}
    this.#strict = options.strict ?? true
  }

  toString(): string {
    return this.#chain.map((entry) => entry.selector).join(" >> ")
  }

  locator(selector: string): Locator {
    return new Locator(this.page, [...this.#chain, { selector }], { filter: this.#filter, strict: this.#strict })
  }

  first(): Locator {
    return this.nth(0)
  }

  last(): Locator {
    return this.nth(-1)
  }

  nth(index: number): Locator {
    const chain = [...this.#chain]
    const lastEntry = chain.at(-1)
    if (!lastEntry) throw new BrowserError("empty locator chain", { code: "selector" })
    chain[chain.length - 1] = { ...lastEntry, nth: index }
    return new Locator(this.page, chain, { filter: this.#filter, strict: false })
  }

  filter(options: LocatorFilter): Locator {
    return new Locator(this.page, this.#chain, { filter: { ...this.#filter, ...options }, strict: this.#strict })
  }

  async #descriptors(timeoutMs?: number): Promise<ElementDescriptor[]> {
    let matches: ElementDescriptor[] = []
    for (let index = 0; index < this.#chain.length; index += 1) {
      const entry = this.#chain[index]!
      const parsed: ParsedSelector = parseSelector(entry.selector)
      const result =
        index === 0
          ? await this.page.resolve(entry.selector, { timeoutMs, requireVisible: this.#filter.visible })
          : await this.page.resolveWithin(matches, parsed, { timeoutMs })
      matches = result.matches
      if (matches.length === 0) return []
      if (entry.nth !== undefined) {
        const index2 = entry.nth < 0 ? matches.length + entry.nth : entry.nth
        matches = matches[index2] ? [matches[index2]!] : []
      }
    }
    if (this.#filter.hasText) {
      const matcher = this.#filter.hasText
      matches = matches.filter((match) => (matcher instanceof RegExp ? matcher.test(match.text) : match.text.includes(matcher)))
    }
    if (this.#filter.hasNotText) {
      const matcher = this.#filter.hasNotText
      matches = matches.filter((match) => !(matcher instanceof RegExp ? matcher.test(match.text) : match.text.includes(matcher)))
    }
    return matches
  }

  async count(): Promise<number> {
    return (await this.#descriptors(2_000)).length
  }

  async #one(options: { timeoutMs?: number } = {}): Promise<ElementDescriptor> {
    const matches = await this.#descriptors(options.timeoutMs)
    if (matches.length === 0) throw new BrowserError(`locator not found: ${this.toString()}`, { code: "selector", retryable: false })
    if (matches.length > 1 && this.#strict) {
      throw new BrowserError(`strict mode violation: ${this.toString()} matched ${matches.length} elements`, {
        code: "strictness",
        retryable: false,
        details: { candidates: matches.slice(0, 8) },
      })
    }
    return matches[0]!
  }

  async click(options: ClickOptions = {}): Promise<void> {
    const descriptor = await this.#one(options)
    await this.page.clickById(descriptor, options)
  }

  async fill(value: string, options: ActionOptions = {}): Promise<void> {
    const descriptor = await this.#one(options)
    await this.page.fillById(descriptor, value, options)
  }

  async press(key: string, options: ActionOptions = {}): Promise<void> {
    const descriptor = await this.#one(options)
    await this.page.pressById(descriptor, key, options)
  }

  async hover(options: ActionOptions = {}): Promise<void> {
    const descriptor = await this.#one(options)
    await this.page.hoverById(descriptor, options)
  }

  async textContent(options: ActionOptions = {}): Promise<string | null> {
    const descriptor = await this.#one(options)
    return this.page.textContentById(descriptor)
  }

  async innerText(options: ActionOptions = {}): Promise<string> {
    return (await this.textContent(options)) ?? ""
  }

  async getAttribute(name: string, options: ActionOptions = {}): Promise<string | null> {
    const descriptor = await this.#one(options)
    return this.page.getAttributeById(descriptor, name)
  }

  async isVisible(): Promise<boolean> {
    const matches = await this.#descriptors(2_000)
    return matches.some((match) => match.visible)
  }

  async isEnabled(): Promise<boolean> {
    const matches = await this.#descriptors(2_000)
    return matches.length > 0 && matches.every((match) => !match.disabled)
  }

  async boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> {
    const descriptor = await this.#one({ timeoutMs: 2_000 })
    return descriptor.rect
  }

  async waitFor(options: { state?: "attached" | "visible" | "hidden" | "detached"; timeoutMs?: number } = {}): Promise<void> {
    const state = options.state ?? "visible"
    const timeoutMs = options.timeoutMs ?? this.page.defaultTimeoutMs
    await poll(
      async () => {
        const matches = await this.#descriptors(2_000)
        if (state === "attached") return matches.length > 0
        if (state === "detached") return matches.length === 0
        if (state === "hidden") return matches.length === 0 || matches.every((match) => !match.visible)
        return matches.some((match) => match.visible)
      },
      { timeoutMs, intervalMs: 80, message: `locator ${this.toString()} never became ${state}` },
    )
  }

  async allTextContents(): Promise<string[]> {
    const matches = await this.#descriptors(2_000)
    return Promise.all(matches.map((match) => this.page.textContentById(match).then((value) => value ?? "")))
  }

  async selectOption(values: string[], options: ActionOptions = {}): Promise<string[]> {
    const descriptor = await this.#one(options)
    return this.page.selectOptionById(descriptor, values, options)
  }

  async check(options: ActionOptions = {}): Promise<void> {
    const descriptor = await this.#one(options)
    await this.page.setCheckedById(descriptor, true, options)
  }

  async uncheck(options: ActionOptions = {}): Promise<void> {
    const descriptor = await this.#one(options)
    await this.page.setCheckedById(descriptor, false, options)
  }

  async screenshot(options: ScreenshotOptions = {}): Promise<Buffer> {
    const descriptor = await this.#one({ timeoutMs: options.timeoutMs })
    return this.page.screenshot({ ...options, clip: { x: descriptor.rect.x, y: descriptor.rect.y, width: descriptor.rect.width, height: descriptor.rect.height } })
  }

  async elementHandle(options: ActionOptions = {}): Promise<ElementHandle> {
    return new ElementHandle(this.page, await this.#one(options))
  }
}

export class ElementHandle {
  readonly page: Page
  readonly descriptor: ElementDescriptor

  constructor(page: Page, descriptor: ElementDescriptor) {
    this.page = page
    this.descriptor = descriptor
  }

  async click(options: ClickOptions = {}): Promise<void> {
    await this.page.clickById(this.descriptor, options)
  }

  async fill(value: string, options: ActionOptions = {}): Promise<void> {
    await this.page.fillById(this.descriptor, value, options)
  }

  async press(key: string, options: ActionOptions = {}): Promise<void> {
    await this.page.pressById(this.descriptor, key, options)
  }

  async textContent(): Promise<string | null> {
    return this.page.textContentById(this.descriptor)
  }

  async getAttribute(name: string): Promise<string | null> {
    return this.page.getAttributeById(this.descriptor, name)
  }

  async boundingBox(): Promise<{ x: number; y: number; width: number; height: number }> {
    return this.descriptor.rect
  }

  async isVisible(): Promise<boolean> {
    return this.page.visibleById(this.descriptor)
  }

  async screenshot(options: ScreenshotOptions = {}): Promise<Buffer> {
    return this.page.screenshot({
      ...options,
      clip: { x: this.descriptor.rect.x, y: this.descriptor.rect.y, width: this.descriptor.rect.width, height: this.descriptor.rect.height },
    })
  }

  async dispose(): Promise<void> {
    await this.page.releaseElement(this.descriptor)
  }
}
