// Copyright (c) 2026 onelpawarai. All rights reserved.

import { BrowserError, sleep, type CdpSession } from "@zyraxon-ai/own-browser-core"
import type { ArtifactEntry, ArtifactStore } from "./artifacts"

export interface TracingOptions {
  categories?: string[]
  screenshots?: boolean
  artifacts?: ArtifactStore
  name?: string
}

export interface TraceResult {
  artifact?: ArtifactEntry
  events: number
  path?: string
}

interface ChromeTraceEvent {
  cat?: string
  name?: string
  ph?: string
  ts?: number
  pid?: number
  tid?: number
  args?: Record<string, unknown>
  [key: string]: unknown
}

/**
 * Chrome DevTools tracing plus our own action annotations. Produces a trace
 * file loadable in chrome://tracing / Perfetto, with screenshots inlined as
 * trace events so a CI failure can be replayed visually.
 */
export class Tracer {
  #session: CdpSession
  #options: TracingOptions
  #events: ChromeTraceEvent[] = []
  #started = false
  #startedAt = 0
  #collected: Promise<void> = Promise.resolve()
  #collectResolve: (() => void) | null = null

  constructor(session: CdpSession, options: TracingOptions = {}) {
    this.#session = session
    this.#options = options
  }

  get active(): boolean {
    return this.#started
  }

  async start(): Promise<void> {
    if (this.#started) throw new BrowserError("tracing already started", { code: "action" })
    this.#events = []
    this.#started = true
    this.#startedAt = performance.now()
    this.#collected = new Promise<void>((resolve) => {
      this.#collectResolve = resolve
    })
    this.#session.on("Tracing.dataCollected", (params) => {
      const value = params.value
      if (Array.isArray(value)) this.#events.push(...(value as ChromeTraceEvent[]))
    })
    this.#session.on("Tracing.tracingComplete", () => {
      this.#collectResolve?.()
    })
    await this.#session.send("Tracing.start", {
      categories: (
        this.#options.categories ?? [
          "devtools.timeline",
          "disabled-by-default-devtools.timeline",
          "disabled-by-default-devtools.timeline.frame",
          "blink.user_timing",
          "loading",
          "v8.execute",
        ]
      ).join(","),
      options: "sampling-frequency=10000",
      transferMode: "ReportEvents",
    })
  }

  /** Adds an instantaneous annotation event (actions, waits, assertions). */
  annotate(name: string, args: Record<string, unknown> = {}): void {
    if (!this.#started) return
    this.#events.push({
      name,
      cat: "zyraxon.action",
      ph: "i",
      s: "t",
      ts: Math.round((performance.now() - this.#startedAt) * 1000),
      pid: 1,
      tid: 1,
      args,
    })
  }

  async screenshot(name: string): Promise<ArtifactEntry | undefined> {
    if (!this.#started || !this.#options.screenshots || !this.#options.artifacts) return undefined
    const shot = await this.#session.send<{ data: string }>("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })
    const bytes = Buffer.from(shot.data, "base64")
    const artifact = await this.#options.artifacts.write(`trace-${name}.png`, bytes, "screenshot", { traceEvent: name })
    this.#events.push({
      name: `screenshot:${name}`,
      cat: "zyraxon.screenshot",
      ph: "i",
      s: "t",
      ts: Math.round((performance.now() - this.#startedAt) * 1000),
      pid: 1,
      tid: 1,
      args: { artifact: artifact.name, bytes: artifact.bytes },
    })
    return artifact
  }

  async stop(): Promise<TraceResult> {
    if (!this.#started) throw new BrowserError("tracing not started", { code: "action" })
    this.#started = false
    await this.#session.send("Tracing.end")
    await Promise.race([this.#collected, sleep(15_000)])
    const events = [...this.#events]
    this.#events = []
    const document = {
      traceEvents: events,
      metadata: {
        source: "zyraxon-own-browser",
        startedAt: new Date(Date.now() - (performance.now() - this.#startedAt)).toISOString(),
        eventCount: events.length,
      },
    }
    if (!this.#options.artifacts) return { events: events.length }
    const artifact = await this.#options.artifacts.writeJson(`${this.#options.name ?? "trace"}.json`, document, "trace")
    return { artifact, events: events.length, path: artifact.path }
  }
}
