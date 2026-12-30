// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  SpanKind,
  SpanStatusCode,
  TraceFlags,
  type AttributeValue,
  type Attributes,
  type ExceptionInfo,
  type InstrumentationScope,
  type Link,
  type Span as ApiSpan,
  type SpanContext,
  type SpanStatus,
} from '@zyraxon-ai/own-otel-api'
import type { Resource } from '@zyraxon-ai/own-otel-resources'
import type { Clock, ReadableSpan, SpanEvent, SpanLimits, SpanLink, SpanMetrics } from './types.ts'

export interface SpanConfig {
  name: string
  kind: SpanKind
  spanContext: SpanContext
  parentSpanContext?: SpanContext
  attributes?: Attributes
  links?: Link[]
  startTime?: number
  resource: Resource
  instrumentationScope: InstrumentationScope
  spanLimits: SpanLimits
  clock: Clock
  metrics: SpanMetrics
  onEnd: (span: ReadableSpan) => void
}

function sanitizeValue(value: AttributeValue, maxLength: number): AttributeValue {
  if (typeof value === 'string' && maxLength > 0 && value.length > maxLength) return value.slice(0, maxLength)
  if (Array.isArray(value) && maxLength > 0) {
    return value.map((entry) => (typeof entry === 'string' && entry.length > maxLength ? entry.slice(0, maxLength) : entry))
  }
  return value
}

function isPrimitive(value: AttributeValue): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === 'number') return Number.isFinite(value)
  return typeof value === 'string' || typeof value === 'boolean' || Array.isArray(value)
}

/** Recording span. Attribute/event/link limits are enforced on write. */
export class Span implements ApiSpan {
  name: string
  readonly kind: SpanKind
  readonly spanContextValue: SpanContext
  readonly parentSpanContext?: SpanContext
  readonly startTime: number
  readonly resource: Resource
  readonly instrumentationScope: InstrumentationScope
  readonly attributes: Attributes = {}
  readonly events: SpanEvent[] = []
  readonly links: SpanLink[] = []
  status: SpanStatus = { code: SpanStatusCode.UNSET }
  droppedAttributesCount = 0
  droppedEventsCount = 0
  droppedLinksCount = 0
  private endTime = 0
  private recording = true
  private readonly config: SpanConfig

  constructor(config: SpanConfig) {
    this.config = config
    this.name = config.name
    this.kind = config.kind
    this.spanContextValue = config.spanContext
    this.parentSpanContext = config.parentSpanContext
    this.startTime = config.startTime ?? config.clock.now()
    this.resource = config.resource
    this.instrumentationScope = config.instrumentationScope
    for (const [key, value] of Object.entries(config.attributes ?? {})) this.setAttribute(key, value)
    for (const link of config.links ?? []) this.addLink(link)
  }

  spanContext(): SpanContext {
    return this.spanContextValue
  }

  isRecording(): boolean {
    return this.recording
  }

  setAttribute(key: string, value: AttributeValue): this {
    if (!this.recording) return this
    if (!key || !isPrimitive(value)) return this
    const isNew = !(key in this.attributes)
    if (isNew && Object.keys(this.attributes).length >= this.config.spanLimits.attributeCountLimit) {
      this.droppedAttributesCount++
      this.config.metrics.droppedAttributes++
      return this
    }
    this.attributes[key] = sanitizeValue(value, this.config.spanLimits.attributeValueLengthLimit)
    return this
  }

  setAttributes(attributes: Attributes): this {
    for (const [key, value] of Object.entries(attributes)) this.setAttribute(key, value)
    return this
  }

  addEvent(name: string, attributesOrStartTime?: Attributes | number, startTime?: number): this {
    if (!this.recording) return this
    if (this.events.length >= this.config.spanLimits.eventCountLimit) {
      this.droppedEventsCount++
      this.config.metrics.droppedEvents++
      return this
    }
    const attributes = typeof attributesOrStartTime === 'object' ? attributesOrStartTime : undefined
    const time = typeof attributesOrStartTime === 'number' ? attributesOrStartTime : (startTime ?? this.config.clock.now())
    const eventAttributes: Attributes = {}
    let dropped = 0
    for (const [key, value] of Object.entries(attributes ?? {})) {
      if (Object.keys(eventAttributes).length >= this.config.spanLimits.attributePerEventCountLimit) {
        dropped++
        continue
      }
      if (isPrimitive(value)) eventAttributes[key] = sanitizeValue(value, this.config.spanLimits.attributeValueLengthLimit)
    }
    this.events.push({ name, time, attributes: eventAttributes, droppedAttributesCount: dropped })
    return this
  }

  addLink(link: Link): this {
    if (!this.recording) return this
    if (this.links.length >= this.config.spanLimits.linkCountLimit) {
      this.droppedLinksCount++
      this.config.metrics.droppedLinks++
      return this
    }
    const attributes: Attributes = {}
    for (const [key, value] of Object.entries(link.attributes ?? {})) {
      if (isPrimitive(value)) attributes[key] = sanitizeValue(value, this.config.spanLimits.attributeValueLengthLimit)
    }
    this.links.push({ context: link.context, attributes, droppedAttributesCount: 0 })
    return this
  }

  setStatus(status: SpanStatus): this {
    if (!this.recording) return this
    this.status = status.message ? { code: status.code, message: status.message } : { code: status.code }
    return this
  }

  updateName(name: string): this {
    if (this.recording && name) this.name = name
    return this
  }

  recordException(exception: ExceptionInfo | Error, time?: number): this {
    const info: ExceptionInfo =
      exception instanceof Error
        ? { name: exception.name, message: exception.message, stack: exception.stack }
        : exception
    const attributes: Attributes = {}
    if (info.name) attributes['exception.type'] = info.name
    if (info.message) attributes['exception.message'] = info.message
    if (info.stack) attributes['exception.stacktrace'] = info.stack
    if (info.code !== undefined) attributes['exception.code'] = info.code
    this.addEvent('exception', attributes, time)
    return this
  }

  end(endTime?: number): void {
    if (!this.recording) return
    this.recording = false
    this.endTime = endTime ?? this.config.clock.now()
    this.config.metrics.ended++
    this.config.onEnd(this.toReadableSpan())
  }

  /** Snapshot used by processors/exporters. */
  toReadableSpan(): ReadableSpan {
    const endTime = this.endTime || this.config.clock.now()
    return {
      name: this.name,
      kind: this.kind,
      spanContext: this.spanContextValue,
      parentSpanContext: this.parentSpanContext,
      startTime: this.startTime,
      endTime,
      duration: Math.max(0, endTime - this.startTime),
      attributes: { ...this.attributes },
      events: this.events.map((event) => ({ ...event, attributes: { ...event.attributes } })),
      links: this.links.map((link) => ({ ...link, attributes: { ...link.attributes } })),
      status: { ...this.status },
      droppedAttributesCount: this.droppedAttributesCount,
      droppedEventsCount: this.droppedEventsCount,
      droppedLinksCount: this.droppedLinksCount,
      instrumentationScope: this.instrumentationScope,
      resource: this.resource,
    }
  }

  get isSampled(): boolean {
    return (this.spanContextValue.traceFlags & TraceFlags.SAMPLED) === TraceFlags.SAMPLED
  }
}
