// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * OpenTelemetry-compatible API surface.
 *
 * Spans, tracers, meters, loggers, context, W3C propagation and baggage — all
 * dependency free. Implementations register themselves through
 * `setGlobalTracerProvider` / `setGlobalMeterProvider` / `setContextManager`;
 * until then the no-op implementations keep call sites branch-free.
 */

export type AttributeValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | AttributeValue[]
  | { [key: string]: AttributeValue }

export interface Attributes {
  [key: string]: AttributeValue
}

/* --------------------------------------------------------------- trace model */

export const TraceFlags = { NONE: 0, SAMPLED: 1 } as const
export type TraceFlags = number

export const INVALID_TRACE_ID = '0'.repeat(32)
export const INVALID_SPAN_ID = '0'.repeat(16)

export const SpanKind = { INTERNAL: 0, SERVER: 1, CLIENT: 2, PRODUCER: 3, CONSUMER: 4 } as const
export type SpanKind = (typeof SpanKind)[keyof typeof SpanKind]

export const SpanStatusCode = { UNSET: 0, OK: 1, ERROR: 2 } as const
export type SpanStatusCode = (typeof SpanStatusCode)[keyof typeof SpanStatusCode]

export interface SpanStatus {
  code: SpanStatusCode
  message?: string
}

export interface SpanContext {
  traceId: string
  spanId: string
  traceFlags: TraceFlags
  traceState?: TraceState
  isRemote?: boolean
}

const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/
const SPAN_ID_PATTERN = /^[0-9a-f]{16}$/

export function isValidTraceId(traceId: string): boolean {
  return TRACE_ID_PATTERN.test(traceId) && traceId !== INVALID_TRACE_ID
}

export function isValidSpanId(spanId: string): boolean {
  return SPAN_ID_PATTERN.test(spanId) && spanId !== INVALID_SPAN_ID
}

export function isSpanContextValid(spanContext: SpanContext): boolean {
  return isValidTraceId(spanContext.traceId) && isValidSpanId(spanContext.spanId)
}

function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes)
  crypto.getRandomValues(buffer)
  let out = ''
  for (const byte of buffer) out += byte.toString(16).padStart(2, '0')
  return out
}

export function randomTraceId(): string {
  return randomHex(16)
}

export function randomSpanId(): string {
  return randomHex(8)
}

const HEX = '0123456789abcdef'

/** Encode a hex id (trace/span) as base64, the encoding OTLP JSON expects. */
export function hexToBase64(hex: string): string {
  if (hex.length % 2 !== 0) throw new Error('hex string must have an even length')
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let output = ''
  for (let i = 0; i < hex.length; i += 6) {
    const chunk = hex.slice(i, i + 6)
    const bytes: number[] = []
    for (let j = 0; j < chunk.length; j += 2) bytes.push(Number.parseInt(chunk.slice(j, j + 2), 16))
    if (bytes.length === 3) {
      output += alphabet[bytes[0]! >> 2]
      output += alphabet[((bytes[0]! & 3) << 4) | (bytes[1]! >> 4)]
      output += alphabet[((bytes[1]! & 15) << 2) | (bytes[2]! >> 6)]
      output += alphabet[bytes[2]! & 63]
    } else if (bytes.length === 2) {
      output += alphabet[bytes[0]! >> 2]
      output += alphabet[((bytes[0]! & 3) << 4) | (bytes[1]! >> 4)]
      output += alphabet[(bytes[1]! & 15) << 2]
      output += '='
    } else {
      output += alphabet[bytes[0]! >> 2]
      output += alphabet[(bytes[0]! & 3) << 4]
      output += '=='
    }
  }
  return output
}

/** Normalise a hex id: lowercase, left-padded with zeroes, invalid → ''. */
export function normalizeId(value: string, length: 32 | 16): string {
  const lowered = value.trim().toLowerCase()
  if (!new RegExp(`^[0-9a-f]{1,${length}}$`).test(lowered)) return ''
  return lowered.padStart(length, '0')
}

export function isHex(value: string): boolean {
  for (const char of value.toLowerCase()) if (!HEX.includes(char)) return false
  return value.length > 0
}

/* ----------------------------------------------------------------- trace state */

export interface TraceStateEntry {
  key: string
  value: string
}

const TRACE_STATE_KEY = /^[a-z][_0-9a-z-*/]{0,255}$/
const TRACE_STATE_VALUE = /^[\x20-\x2b\x2d-\x3c\x3e-\x7e]{0,255}$/
const MAX_TRACE_STATE_ENTRIES = 32

export class TraceState {
  private readonly entries: TraceStateEntry[]

  private constructor(entries: TraceStateEntry[]) {
    this.entries = entries
  }

  static empty(): TraceState {
    return new TraceState([])
  }

  static fromString(value: string | undefined | null): TraceState {
    if (!value) return TraceState.empty()
    const entries: TraceStateEntry[] = []
    for (const part of value.split(',')) {
      const trimmed = part.trim()
      if (!trimmed) continue
      const separator = trimmed.indexOf('=')
      if (separator <= 0) continue
      const key = trimmed.slice(0, separator).trim()
      const entryValue = trimmed.slice(separator + 1).trim()
      if (!TRACE_STATE_KEY.test(key) || !TRACE_STATE_VALUE.test(entryValue)) continue
      if (entries.some((entry) => entry.key === key)) continue
      entries.push({ key, value: entryValue })
      if (entries.length >= MAX_TRACE_STATE_ENTRIES) break
    }
    return new TraceState(entries)
  }

  static fromEntries(entries: TraceStateEntry[]): TraceState {
    return TraceState.fromString(entries.map((entry) => `${entry.key}=${entry.value}`).join(','))
  }

  get(key: string): string | undefined {
    return this.entries.find((entry) => entry.key === key)?.value
  }

  set(key: string, value: string): TraceState {
    if (!TRACE_STATE_KEY.test(key) || !TRACE_STATE_VALUE.test(value)) return this
    const filtered = this.entries.filter((entry) => entry.key !== key)
    if (filtered.length >= MAX_TRACE_STATE_ENTRIES) filtered.pop()
    return new TraceState([{ key, value }, ...filtered])
  }

  unset(key: string): TraceState {
    return new TraceState(this.entries.filter((entry) => entry.key !== key))
  }

  serialize(): string {
    return this.entries.map((entry) => `${entry.key}=${entry.value}`).join(',')
  }

  toJSON(): TraceStateEntry[] {
    return this.entries.map((entry) => ({ ...entry }))
  }

  get size(): number {
    return this.entries.length
  }
}

/* --------------------------------------------------------------- span / tracer */

export interface SpanAttributes {
  [key: string]: AttributeValue
}

export interface ExceptionInfo {
  name?: string
  message?: string
  stack?: string
  code?: string | number
}

export interface Span {
  spanContext(): SpanContext
  setAttribute(key: string, value: AttributeValue): this
  setAttributes(attributes: SpanAttributes): this
  addEvent(name: string, attributesOrStartTime?: SpanAttributes | number, startTime?: number): this
  addLink(link: Link): this
  setStatus(status: SpanStatus): this
  updateName(name: string): this
  end(endTime?: number): void
  isRecording(): boolean
  recordException(exception: ExceptionInfo | Error, time?: number): void
}

export interface Link {
  context: SpanContext
  attributes?: SpanAttributes
}

export interface SpanOptions {
  kind?: SpanKind
  attributes?: SpanAttributes
  links?: Link[]
  startTime?: number
  root?: boolean
  context?: Context
}

export interface Tracer {
  startSpan(name: string, options?: SpanOptions, context?: Context): Span
  startActiveSpan<A>(
    name: string,
    options: SpanOptions,
    context: Context | undefined,
    fn: (span: Span) => A,
  ): A
  startActiveSpan<A>(name: string, options: SpanOptions, fn: (span: Span) => A): A
  startActiveSpan<A>(name: string, fn: (span: Span) => A): A
}

export interface InstrumentationScope {
  name: string
  version?: string
  schemaUrl?: string
  attributes?: Attributes
}

export interface TracerProvider {
  getTracer(name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Tracer
}

/* ------------------------------------------------------------------- context */

export interface ContextKey<T> {
  readonly name: string
  readonly _type?: T
}

export function createContextKey<T>(name: string): ContextKey<T> {
  return { name }
}

export interface Context {
  getValue<T>(key: ContextKey<T>): T | undefined
  setValue<T>(key: ContextKey<T>, value: T): Context
  deleteValue<T>(key: ContextKey<T>): Context
}

class BaseContext implements Context {
  private readonly values: Map<ContextKey<unknown>, unknown>

  constructor(values?: Map<ContextKey<unknown>, unknown>) {
    this.values = values ?? new Map()
  }

  getValue<T>(key: ContextKey<T>): T | undefined {
    return this.values.get(key as ContextKey<unknown>) as T | undefined
  }

  setValue<T>(key: ContextKey<T>, value: T): Context {
    const next = new Map(this.values)
    next.set(key as ContextKey<unknown>, value)
    return new BaseContext(next)
  }

  deleteValue<T>(key: ContextKey<T>): Context {
    const next = new Map(this.values)
    next.delete(key as ContextKey<unknown>)
    return new BaseContext(next)
  }

  entries(): Array<[ContextKey<unknown>, unknown]> {
    return [...this.values.entries()]
  }
}

export const ROOT_CONTEXT: Context = new BaseContext()

export function createContext(entries?: Array<[ContextKey<unknown>, unknown]>): Context {
  let context: Context = ROOT_CONTEXT
  for (const [key, value] of entries ?? []) context = context.setValue(key, value)
  return context
}

export interface ContextManager {
  active(): Context
  with<A>(context: Context, fn: (this: unknown, ...args: unknown[]) => A, thisArg?: unknown, ...args: unknown[]): A
  bind<T>(context: Context, target: T): T
  enable(): void
  disable(): void
}

const NOOP_CONTEXT_MANAGER: ContextManager = {
  active: () => ROOT_CONTEXT,
  with: (context, fn, thisArg, ...args) => fn.apply(thisArg, args),
  bind: (_context, target) => target,
  enable: () => {},
  disable: () => {},
}

let contextManager: ContextManager = NOOP_CONTEXT_MANAGER

export function setContextManager(manager: ContextManager): void {
  contextManager = manager
}

export function getContextManager(): ContextManager {
  return contextManager
}

export const context = {
  active: (): Context => contextManager.active(),
  with: <A>(ctx: Context, fn: (this: unknown, ...args: unknown[]) => A, thisArg?: unknown, ...args: unknown[]): A =>
    contextManager.with(ctx, fn, thisArg, ...args),
  bind: <T>(ctx: Context, target: T): T => contextManager.bind(ctx, target),
  enable: (): void => contextManager.enable(),
  disable: (): void => contextManager.disable(),
}

export const SPAN_KEY = createContextKey<Span>('current-span')

export function getSpan(ctx: Context = context.active()): Span | undefined {
  return ctx.getValue(SPAN_KEY)
}

export function setSpan(ctx: Context, span: Span): Context {
  return ctx.setValue(SPAN_KEY, span)
}

export function deleteSpan(ctx: Context): Context {
  return ctx.deleteValue(SPAN_KEY)
}

/* ------------------------------------------------------------------- noop span */

export class NonRecordingSpan implements Span {
  private readonly spanContextValue: SpanContext

  constructor(spanContext: SpanContext) {
    this.spanContextValue = spanContext
  }

  spanContext(): SpanContext {
    return this.spanContextValue
  }

  setAttribute(): this {
    return this
  }

  setAttributes(): this {
    return this
  }

  addEvent(): this {
    return this
  }

  addLink(): this {
    return this
  }

  setStatus(): this {
    return this
  }

  updateName(): this {
    return this
  }

  end(): void {}

  isRecording(): boolean {
    return false
  }

  recordException(): void {}
}

export const INVALID_SPAN_CONTEXT: SpanContext = {
  traceId: INVALID_TRACE_ID,
  spanId: INVALID_SPAN_ID,
  traceFlags: TraceFlags.NONE,
}

export const INVALID_SPAN = new NonRecordingSpan(INVALID_SPAN_CONTEXT)

/* ---------------------------------------------------------------- noop tracer */

export class NoopTracer implements Tracer {
  startSpan(): Span {
    return INVALID_SPAN
  }

  startActiveSpan<A>(
    _name: string,
    optionsOrFn: SpanOptions | ((span: Span) => A),
    contextOrFn?: Context | ((span: Span) => A),
    fn?: (span: Span) => A,
  ): A {
    const callback =
      (typeof optionsOrFn === 'function' ? optionsOrFn : undefined) ??
      (typeof contextOrFn === 'function' ? contextOrFn : undefined) ??
      fn!
    return callback(INVALID_SPAN)
  }
}

export const NOOP_TRACER = new NoopTracer()

/* --------------------------------------------------------- proxy tracer plumbing */

let globalTracerProvider: TracerProvider | undefined
let globalMeterProvider: MeterProvider | undefined

class ProxyTracer implements Tracer {
  private delegate: Tracer | undefined

  constructor(
    private readonly provider: ProxyTracerProvider,
    private readonly name: string,
    private readonly version?: string,
    private readonly options?: { schemaUrl?: string; attributes?: Attributes },
  ) {}

  private get tracer(): Tracer {
    if (!this.delegate) this.delegate = this.provider.delegate?.getTracer(this.name, this.version, this.options)
    return this.delegate ?? NOOP_TRACER
  }

  startSpan(name: string, options?: SpanOptions, ctx?: Context): Span {
    return this.tracer.startSpan(name, options, ctx)
  }

  startActiveSpan<A>(
    name: string,
    optionsOrFn: SpanOptions | ((span: Span) => A),
    contextOrFn?: Context | ((span: Span) => A),
    fn?: (span: Span) => A,
  ): A {
    const tracer = this.tracer as Tracer & {
      startActiveSpan<B>(...args: unknown[]): B
    }
    return tracer.startActiveSpan(name, optionsOrFn as SpanOptions, contextOrFn as Context, fn as (span: Span) => A)
  }
}

export class ProxyTracerProvider implements TracerProvider {
  delegate: TracerProvider | undefined

  constructor(delegate?: TracerProvider) {
    this.delegate = delegate
  }

  getTracer(name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Tracer {
    if (this.delegate) return this.delegate.getTracer(name, version, options)
    return new ProxyTracer(this, name, version, options)
  }

  setDelegate(delegate: TracerProvider): void {
    this.delegate = delegate
  }
}

export const proxyTracerProvider = new ProxyTracerProvider()

export function getTracerProvider(): TracerProvider {
  return globalTracerProvider ?? proxyTracerProvider
}

export function setGlobalTracerProvider(provider: TracerProvider | null): boolean {
  const next = provider ?? proxyTracerProvider
  globalTracerProvider = provider ?? undefined
  proxyTracerProvider.setDelegate(next)
  return true
}

export function disableTrace(): void {
  globalTracerProvider = undefined
  proxyTracerProvider.setDelegate(new ProxyTracerProvider())
}

export const trace = {
  getTracer: (name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Tracer =>
    getTracerProvider().getTracer(name, version, options),
  getTracerProvider,
  setGlobalTracerProvider,
  disable: disableTrace,
}

/* ---------------------------------------------------------------------- metrics */

export interface MetricAttributes {
  [key: string]: AttributeValue
}

export interface Counter {
  add(value: number, attributes?: MetricAttributes): void
}

export interface UpDownCounter {
  add(value: number, attributes?: MetricAttributes): void
}

export interface Histogram {
  record(value: number, attributes?: MetricAttributes): void
}

export interface ObservableResult {
  observe(value: number, attributes?: MetricAttributes): void
}

export type ObservableCallback = (result: ObservableResult) => void | Promise<void>

export interface Observable {
  addCallback(callback: ObservableCallback): void
  removeCallback(callback: ObservableCallback): void
}

export interface ObservableGauge extends Observable {}
export interface ObservableCounter extends Observable {}

export interface Meter {
  createCounter(name: string, options?: { description?: string; unit?: string }): Counter
  createUpDownCounter(name: string, options?: { description?: string; unit?: string }): UpDownCounter
  createHistogram(
    name: string,
    options?: { description?: string; unit?: string; advice?: { explicitBucketBoundaries?: number[] } },
  ): Histogram
  createObservableGauge(name: string, options?: { description?: string; unit?: string }): ObservableGauge
  createObservableCounter(name: string, options?: { description?: string; unit?: string }): ObservableCounter
}

export interface MeterProvider {
  getMeter(name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Meter
}

class NoopInstrument implements Counter, UpDownCounter, Histogram, ObservableGauge, ObservableCounter {
  add(): void {}
  record(): void {}
  addCallback(): void {}
  removeCallback(): void {}
}

const NOOP_INSTRUMENT = new NoopInstrument()

export class NoopMeter implements Meter {
  createCounter(): Counter {
    return NOOP_INSTRUMENT
  }
  createUpDownCounter(): UpDownCounter {
    return NOOP_INSTRUMENT
  }
  createHistogram(): Histogram {
    return NOOP_INSTRUMENT
  }
  createObservableGauge(): ObservableGauge {
    return NOOP_INSTRUMENT
  }
  createObservableCounter(): ObservableCounter {
    return NOOP_INSTRUMENT
  }
}

export const NOOP_METER = new NoopMeter()

class ProxyMeter implements Meter {
  private delegate: Meter | undefined

  constructor(
    private readonly provider: ProxyMeterProvider,
    private readonly name: string,
    private readonly version?: string,
    private readonly options?: { schemaUrl?: string; attributes?: Attributes },
  ) {}

  private get meter(): Meter {
    if (!this.delegate) this.delegate = this.provider.delegate?.getMeter(this.name, this.version, this.options)
    return this.delegate ?? NOOP_METER
  }

  createCounter(name: string, options?: { description?: string; unit?: string }): Counter {
    return this.meter.createCounter(name, options)
  }
  createUpDownCounter(name: string, options?: { description?: string; unit?: string }): UpDownCounter {
    return this.meter.createUpDownCounter(name, options)
  }
  createHistogram(
    name: string,
    options?: { description?: string; unit?: string; advice?: { explicitBucketBoundaries?: number[] } },
  ): Histogram {
    return this.meter.createHistogram(name, options)
  }
  createObservableGauge(name: string, options?: { description?: string; unit?: string }): ObservableGauge {
    return this.meter.createObservableGauge(name, options)
  }
  createObservableCounter(name: string, options?: { description?: string; unit?: string }): ObservableCounter {
    return this.meter.createObservableCounter(name, options)
  }
}

export class ProxyMeterProvider implements MeterProvider {
  delegate: MeterProvider | undefined

  constructor(delegate?: MeterProvider) {
    this.delegate = delegate
  }

  getMeter(name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Meter {
    if (this.delegate) return this.delegate.getMeter(name, version, options)
    return new ProxyMeter(this, name, version, options)
  }

  setDelegate(delegate: MeterProvider): void {
    this.delegate = delegate
  }
}

export const proxyMeterProvider = new ProxyMeterProvider()

export function getMeterProvider(): MeterProvider {
  return globalMeterProvider ?? proxyMeterProvider
}

export function setGlobalMeterProvider(provider: MeterProvider | null): boolean {
  const next = provider ?? proxyMeterProvider
  globalMeterProvider = provider ?? undefined
  proxyMeterProvider.setDelegate(next)
  return true
}

export const metrics = {
  getMeter: (name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Meter =>
    getMeterProvider().getMeter(name, version, options),
  getMeterProvider,
  setGlobalMeterProvider,
  disable: (): void => {
    globalMeterProvider = undefined
    proxyMeterProvider.setDelegate(new ProxyMeterProvider())
  },
}

/* -------------------------------------------------------------- attributes */

export interface SanitizeOptions {
  maxAttributes?: number
  maxValueLength?: number
  maxArrayLength?: number
}

export interface SanitizeResult {
  attributes: Attributes
  dropped: number
  truncated: number
}

function sanitizeScalar(value: string | number | boolean, maxValueLength: number): { value: AttributeValue; truncated: boolean } {
  if (typeof value === 'string' && maxValueLength > 0 && value.length > maxValueLength) {
    return { value: value.slice(0, maxValueLength), truncated: true }
  }
  return { value, truncated: false }
}

/** Drop invalid keys, truncate long strings and cap attribute/array counts. */
export function sanitizeAttributes(input: Attributes | undefined, options: SanitizeOptions = {}): SanitizeResult {
  const maxAttributes = options.maxAttributes ?? 128
  const maxValueLength = options.maxValueLength ?? 1024
  const maxArrayLength = options.maxArrayLength ?? 64
  const attributes: Attributes = {}
  let dropped = 0
  let truncated = 0
  let count = 0

  for (const [key, value] of Object.entries(input ?? {})) {
    if (count >= maxAttributes) {
      dropped++
      continue
    }
    if (value === null || value === undefined) continue
    if (Array.isArray(value)) {
      if (value.length === 0) continue
      const items = value.slice(0, maxArrayLength).map((item) => {
        if (item === null || item === undefined) return null
        if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
          const result = sanitizeScalar(item, maxValueLength)
          if (result.truncated) truncated++
          return result.value as string | number | boolean
        }
        return item
      })
      if (value.length > maxArrayLength) truncated++
      attributes[key] = items
      count++
      continue
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue
    if (typeof value === 'number' && !Number.isFinite(value)) continue
    const result = sanitizeScalar(value, maxValueLength)
    if (result.truncated) truncated++
    attributes[key] = result.value
    count++
  }
  return { attributes, dropped, truncated }
}

/* --------------------------------------------------------------- propagation */

export interface TextMapGetter<Carrier = unknown> {
  get(carrier: Carrier, key: string): string | string[] | undefined
  keys(carrier: Carrier): string[]
}

export interface TextMapSetter<Carrier = unknown> {
  set(carrier: Carrier, key: string, value: string): void
}

export const defaultGetter: TextMapGetter<Record<string, string | string[] | undefined>> = {
  get: (carrier, key) => carrier[key] ?? carrier[key.toLowerCase()] ?? carrier[key.toUpperCase()],
  keys: (carrier) => Object.keys(carrier),
}

export const defaultSetter: TextMapSetter<Record<string, string>> = {
  set: (carrier, key, value) => {
    carrier[key] = value
  },
}

export interface TextMapPropagator {
  inject(context: Context, carrier: unknown, setter?: TextMapSetter): void
  extract(context: Context, carrier: unknown, getter?: TextMapGetter): Context
  fields(): string[]
}

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})(-.*)?$/

export interface ParsedTraceParent {
  traceId: string
  spanId: string
  traceFlags: TraceFlags
  traceState?: string
}

/** Parse a W3C `traceparent` header. Returns `null` when invalid. */
export function parseTraceParent(value: string | undefined | null): ParsedTraceParent | null {
  if (!value) return null
  const match = TRACEPARENT.exec(value.trim())
  if (!match) return null
  const traceId = match[1]!
  const spanId = match[2]!
  if (!isValidTraceId(traceId) || !isValidSpanId(spanId)) return null
  return { traceId, spanId, traceFlags: Number.parseInt(match[3]!, 16) & TraceFlags.SAMPLED }
}

export function formatTraceParent(spanContext: SpanContext): string {
  const flags = (spanContext.traceFlags & TraceFlags.SAMPLED).toString(16).padStart(2, '0')
  return `00-${spanContext.traceId}-${spanContext.spanId}-${flags}`
}

export class W3CTraceContextPropagator implements TextMapPropagator {
  inject(ctx: Context, carrier: unknown, setter: TextMapSetter = defaultSetter as TextMapSetter): void {
    const spanContext = getSpan(ctx)?.spanContext()
    if (!spanContext || !isSpanContextValid(spanContext)) return
    setter.set(carrier, 'traceparent', formatTraceParent(spanContext))
    const traceState = spanContext.traceState?.serialize()
    if (traceState) setter.set(carrier, 'tracestate', traceState)
  }

  extract(ctx: Context, carrier: unknown, getter: TextMapGetter = defaultGetter as TextMapGetter): Context {
    const raw = getter.get(carrier, 'traceparent')
    const value = Array.isArray(raw) ? raw[0] : raw
    const parsed = parseTraceParent(value)
    if (!parsed) return ctx
    const rawState = getter.get(carrier, 'tracestate')
    const stateValue = Array.isArray(rawState) ? rawState[0] : rawState
    const spanContext: SpanContext = {
      traceId: parsed.traceId,
      spanId: parsed.spanId,
      traceFlags: parsed.traceFlags,
      traceState: TraceState.fromString(stateValue),
      isRemote: true,
    }
    return setSpan(ctx, new NonRecordingSpan(spanContext))
  }

  fields(): string[] {
    return ['traceparent', 'tracestate']
  }
}

export interface BaggageEntry {
  value: string
  metadata?: Record<string, string>
}

export class Baggage {
  private readonly entries: Map<string, BaggageEntry>

  private constructor(entries: Map<string, BaggageEntry>) {
    this.entries = entries
  }

  static create(): Baggage {
    return new Baggage(new Map())
  }

  static fromEntries(entries: Record<string, string | BaggageEntry> | Array<[string, string | BaggageEntry]>): Baggage {
    const map = new Map<string, BaggageEntry>()
    const pairs = Array.isArray(entries) ? entries : Object.entries(entries)
    for (const [key, entry] of pairs) {
      if (!key) continue
      map.set(key, typeof entry === 'string' ? { value: entry } : entry)
    }
    return new Baggage(map)
  }

  getEntry(key: string): BaggageEntry | undefined {
    return this.entries.get(key)
  }

  getAllEntries(): Array<[string, BaggageEntry]> {
    return [...this.entries.entries()]
  }

  setEntry(key: string, entry: BaggageEntry | string): Baggage {
    const next = new Map(this.entries)
    next.set(key, typeof entry === 'string' ? { value: entry } : entry)
    return new Baggage(next)
  }

  removeEntry(key: string): Baggage {
    const next = new Map(this.entries)
    next.delete(key)
    return new Baggage(next)
  }

  removeEntries(...keys: string[]): Baggage {
    const next = new Map(this.entries)
    for (const key of keys) next.delete(key)
    return new Baggage(next)
  }

  serialize(): string {
    return this.getAllEntries()
      .map(([key, entry]) => {
        const metadata = entry.metadata
          ? Object.entries(entry.metadata)
              .map(([metaKey, metaValue]) => `;${metaKey}=${encodeURIComponent(metaValue)}`)
              .join('')
          : ''
        return `${encodeURIComponent(key)}=${encodeURIComponent(entry.value)}${metadata}`
      })
      .join(',')
  }

  get size(): number {
    return this.entries.size
  }
}

export const BAGGAGE_KEY = createContextKey<Baggage>('baggage')

export const baggage = {
  getBaggage: (ctx: Context): Baggage | undefined => ctx.getValue(BAGGAGE_KEY),
  setBaggage: (ctx: Context, value: Baggage): Context => ctx.setValue(BAGGAGE_KEY, value),
  removeBaggage: (ctx: Context): Context => ctx.deleteValue(BAGGAGE_KEY),
  createBaggage: (entries: Record<string, string | BaggageEntry> = {}): Baggage => Baggage.fromEntries(entries),
  getActiveBaggage: (): Baggage | undefined => context.active().getValue(BAGGAGE_KEY),
  /** Run `fn` with `value` as the active baggage. */
  runWithBaggage: <A>(value: Baggage, fn: () => A): A => context.with(context.active().setValue(BAGGAGE_KEY, value), fn),
}

export class W3CBaggagePropagator implements TextMapPropagator {
  inject(ctx: Context, carrier: unknown, setter: TextMapSetter = defaultSetter as TextMapSetter): void {
    const value = ctx.getValue(BAGGAGE_KEY)
    if (!value || value.size === 0) return
    setter.set(carrier, 'baggage', value.serialize())
  }

  extract(ctx: Context, carrier: unknown, getter: TextMapGetter = defaultGetter as TextMapGetter): Context {
    const raw = getter.get(carrier, 'baggage')
    const header = Array.isArray(raw) ? raw[0] : raw
    if (!header) return ctx
    const entries: Array<[string, BaggageEntry]> = []
    for (const part of header.split(',')) {
      const [keyValue, ...metadataParts] = part.trim().split(';')
      if (!keyValue) continue
      const separator = keyValue.indexOf('=')
      if (separator <= 0) continue
      const key = decodeURIComponent(keyValue.slice(0, separator).trim())
      const value = decodeURIComponent(keyValue.slice(separator + 1).trim())
      const metadata: Record<string, string> = {}
      for (const meta of metadataParts) {
        const metaSeparator = meta.indexOf('=')
        if (metaSeparator <= 0) continue
        metadata[meta.slice(0, metaSeparator).trim()] = decodeURIComponent(meta.slice(metaSeparator + 1).trim())
      }
      entries.push([key, { value, ...(Object.keys(metadata).length > 0 ? { metadata } : {}) }])
    }
    if (entries.length === 0) return ctx
    return ctx.setValue(BAGGAGE_KEY, Baggage.fromEntries(entries))
  }

  fields(): string[] {
    return ['baggage']
  }
}

export class CompositePropagator implements TextMapPropagator {
  private readonly propagators: TextMapPropagator[]

  constructor(propagators: TextMapPropagator[]) {
    this.propagators = propagators
  }

  inject(ctx: Context, carrier: unknown, setter?: TextMapSetter): void {
    for (const propagator of this.propagators) propagator.inject(ctx, carrier, setter)
  }

  extract(ctx: Context, carrier: unknown, getter?: TextMapGetter): Context {
    let current = ctx
    for (const propagator of this.propagators) current = propagator.extract(current, carrier, getter)
    return current
  }

  fields(): string[] {
    return this.propagators.flatMap((propagator) => propagator.fields())
  }
}

let globalPropagator: TextMapPropagator = new CompositePropagator([
  new W3CTraceContextPropagator(),
  new W3CBaggagePropagator(),
])

export const propagation = {
  inject: (ctx: Context, carrier: unknown, setter?: TextMapSetter): void => globalPropagator.inject(ctx, carrier, setter),
  extract: (ctx: Context, carrier: unknown, getter?: TextMapGetter): Context =>
    globalPropagator.extract(ctx, carrier, getter),
  fields: (): string[] => globalPropagator.fields(),
  setGlobalPropagator: (propagator: TextMapPropagator): boolean => {
    globalPropagator = propagator
    return true
  },
  getGlobalPropagator: (): TextMapPropagator => globalPropagator,
}

/* ----------------------------------------------------------------------- diag */

export type DiagLogLevel = 'none' | 'error' | 'warn' | 'info' | 'debug' | 'verbose'

const DIAG_LEVELS: Record<DiagLogLevel, number> = { none: 0, error: 1, warn: 2, info: 3, debug: 4, verbose: 5 }

export interface DiagLogger {
  error(message: string, ...args: unknown[]): void
  warn(message: string, ...args: unknown[]): void
  info(message: string, ...args: unknown[]): void
  debug(message: string, ...args: unknown[]): void
  verbose(message: string, ...args: unknown[]): void
}

const consoleLogger: DiagLogger = {
  error: (message, ...args) => console.error(`[otel:error] ${message}`, ...args),
  warn: (message, ...args) => console.warn(`[otel:warn] ${message}`, ...args),
  info: (message, ...args) => console.info(`[otel:info] ${message}`, ...args),
  debug: (message, ...args) => console.debug(`[otel:debug] ${message}`, ...args),
  verbose: (message, ...args) => console.debug(`[otel:verbose] ${message}`, ...args),
}

let diagLevel: DiagLogLevel = 'info'
let diagLogger: DiagLogger = consoleLogger

export const diag = {
  setLogger: (logger: DiagLogger, level: DiagLogLevel = 'info'): void => {
    diagLogger = logger
    diagLevel = level
  },
  setLogLevel: (level: DiagLogLevel): void => {
    diagLevel = level
  },
  getLogLevel: (): DiagLogLevel => diagLevel,
  debug: (message: string, ...args: unknown[]): void => {
    if (DIAG_LEVELS[diagLevel] >= DIAG_LEVELS.debug) diagLogger.debug(message, ...args)
  },
  info: (message: string, ...args: unknown[]): void => {
    if (DIAG_LEVELS[diagLevel] >= DIAG_LEVELS.info) diagLogger.info(message, ...args)
  },
  warn: (message: string, ...args: unknown[]): void => {
    if (DIAG_LEVELS[diagLevel] >= DIAG_LEVELS.warn) diagLogger.warn(message, ...args)
  },
  error: (message: string, ...args: unknown[]): void => {
    if (DIAG_LEVELS[diagLevel] >= DIAG_LEVELS.error) diagLogger.error(message, ...args)
  },
}
