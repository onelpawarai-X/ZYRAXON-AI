// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Span model, tracer with async context, and OTLP-ready serialisation. */

import { AsyncLocalStorage } from "node:async_hooks"
import { generateSpanId, generateTraceId, type Sampler, type TraceContext, alwaysOnSampler } from "./context.ts"

export type AttributeValue = string | number | boolean | null | undefined | Array<string | number | boolean>

export type SpanKind = "internal" | "server" | "client" | "producer" | "consumer"

export interface SpanEvent {
  name: string
  timeMs: number
  attributes: Record<string, AttributeValue>
}

export interface SpanData {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  kind: SpanKind
  startTimeMs: number
  endTimeMs?: number
  attributes: Record<string, AttributeValue>
  events: SpanEvent[]
  status: { code: "unset" | "ok" | "error"; message?: string }
  resource: Record<string, AttributeValue>
  instrumentationScope: { name: string; version?: string }
}

export class Span {
  private readonly data: SpanData
  private ended = false

  constructor(data: SpanData, private readonly onEnd?: (span: SpanData) => void) {
    this.data = data
  }

  get traceId(): string {
    return this.data.traceId
  }

  get spanId(): string {
    return this.data.spanId
  }

  get name(): string {
    return this.data.name
  }

  get isRecording(): boolean {
    return !this.ended
  }

  setAttribute(key: string, value: AttributeValue): this {
    if (!this.ended) this.data.attributes[key] = value
    return this
  }

  setAttributes(attributes: Record<string, AttributeValue>): this {
    for (const [key, value] of Object.entries(attributes)) this.setAttribute(key, value)
    return this
  }

  addEvent(name: string, attributes: Record<string, AttributeValue> = {}, timeMs = Date.now()): this {
    if (!this.ended) this.data.events.push({ name, timeMs, attributes })
    return this
  }

  recordException(error: unknown): this {
    const err = error instanceof Error ? error : new Error(String(error))
    return this.addEvent("exception", {
      "exception.type": err.name,
      "exception.message": err.message,
      "exception.stacktrace": err.stack,
    })
  }

  setStatus(code: "ok" | "error", message?: string): this {
    if (!this.ended) this.data.status = message ? { code, message } : { code }
    return this
  }

  end(endTimeMs = Date.now()): void {
    if (this.ended) return
    this.ended = true
    this.data.endTimeMs = Math.max(endTimeMs, this.data.startTimeMs)
    this.onEnd?.(this.data)
  }

  toJSON(): SpanData {
    return { ...this.data, attributes: { ...this.data.attributes }, events: [...this.data.events] }
  }

  context(): TraceContext {
    return { traceId: this.data.traceId, spanId: this.data.spanId, traceFlags: 1 }
  }
}

export interface SpanProcessor {
  onStart(span: SpanData): void
  onEnd(span: SpanData): void
  shutdown(): Promise<void>
  forceFlush(): Promise<void>
}

export interface TracerOptions {
  serviceName: string
  sampler?: Sampler
  processor?: SpanProcessor
  scope?: { name: string; version?: string }
  resource?: Record<string, AttributeValue>
}

export interface StartSpanOptions {
  kind?: SpanKind
  attributes?: Record<string, AttributeValue>
  parent?: TraceContext | Span | null
  startTimeMs?: number
}

const activeSpanStorage = new AsyncLocalStorage<Span>()

export class Tracer {
  readonly serviceName: string
  readonly sampler: Sampler
  private readonly processor?: SpanProcessor
  private readonly scope: { name: string; version?: string }
  private readonly resource: Record<string, AttributeValue>
  private readonly finished: SpanData[] = []

  constructor(options: TracerOptions) {
    this.serviceName = options.serviceName
    this.sampler = options.sampler ?? alwaysOnSampler
    this.processor = options.processor
    this.scope = options.scope ?? { name: "@zyraxon-ai/own-otel" }
    this.resource = { "service.name": options.serviceName, ...options.resource }
  }

  activeSpan(): Span | undefined {
    return activeSpanStorage.getStore()
  }

  startSpan(name: string, options: StartSpanOptions = {}): Span {
    const parent =
      options.parent === null
        ? undefined
        : options.parent instanceof Span
          ? options.parent.context()
          : (options.parent ?? this.activeSpan()?.context())

    const decision = this.sampler.shouldSample({ name, parent, attributes: options.attributes })
    const traceId = parent?.traceId ?? generateTraceId()
    const spanId = generateSpanId()
    const data: SpanData = {
      traceId,
      spanId,
      parentSpanId: parent?.spanId,
      name,
      kind: options.kind ?? "internal",
      startTimeMs: options.startTimeMs ?? Date.now(),
      attributes: { ...options.attributes },
      events: [],
      status: { code: "unset" },
      resource: this.resource,
      instrumentationScope: this.scope,
    }
    const span = new Span(data, (finished) => {
      if (decision === "drop") return
      this.finished.push(finished)
      this.processor?.onEnd(finished)
    })
    if (decision !== "drop") this.processor?.onStart(data)
    return span
  }

  /** Runs `fn` with the span as the active span for nested spans. */
  async withSpan<A>(name: string, fn: (span: Span) => Promise<A> | A, options: StartSpanOptions = {}): Promise<A> {
    const span = this.startSpan(name, options)
    try {
      const result = await activeSpanStorage.run(span, () => fn(span))
      span.setStatus("ok")
      return result
    } catch (error) {
      span.recordException(error)
      span.setStatus("error", error instanceof Error ? error.message : String(error))
      throw error
    } finally {
      span.end()
    }
  }

  get finishedSpans(): readonly SpanData[] {
    return this.finished
  }

  async forceFlush(): Promise<void> {
    await this.processor?.forceFlush()
  }

  async shutdown(): Promise<void> {
    await this.processor?.shutdown()
  }
}
