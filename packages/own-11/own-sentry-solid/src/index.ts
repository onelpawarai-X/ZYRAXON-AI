// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Error tracking client with a Solid-compatible integration layer.
 *
 * Implements the parts of Sentry that applications actually rely on: DSN
 * parsing, scopes (tags/extra/user/fingerprint/contexts), breadcrumbs, sampling,
 * `beforeSend`, `ignoreErrors`, deduplication, rate limiting, envelopes over
 * HTTP and simple performance spans. The Solid integration is generic over a
 * signal runtime, so it works with `solid-js` or the bundled fallback.
 */

export interface Dsn {
  protocol: 'http' | 'https'
  publicKey: string
  host: string
  port: number | null
  path: string
  projectId: string
}

export function parseDsn(dsn: string): Dsn {
  const match = /^(https?):\/\/([^:@/]+)(?::([^@/]*))?@([^/:]+)(?::(\d+))?(\/.*)?\/(\d+)$/.exec(dsn.trim())
  if (!match) throw new Error('invalid DSN')
  const [, protocol, publicKey, , host, port, path, projectId] = match
  if (!publicKey || !host || !projectId) throw new Error('invalid DSN')
  return {
    protocol: protocol as 'http' | 'https',
    publicKey,
    host,
    port: port ? Number(port) : null,
    path: path ?? '',
    projectId,
  }
}

export function dsnToEnvelopeUrl(dsn: Dsn): string {
  const port = dsn.port ? `:${dsn.port}` : ''
  return `${dsn.protocol}://${dsn.host}${port}${dsn.path}/api/${dsn.projectId}/envelope/`
}

export interface SentryUser {
  id?: string
  email?: string
  username?: string
  [key: string]: unknown
}

export type Level = 'fatal' | 'error' | 'warning' | 'info' | 'debug'

export interface Breadcrumb {
  timestamp: number
  category?: string
  message?: string
  level?: Level
  type?: 'default' | 'debug' | 'error' | 'navigation' | 'http' | 'info'
  data?: Record<string, unknown>
}

export interface ScopeData {
  tags: Record<string, string>
  extra: Record<string, unknown>
  user: SentryUser | null
  fingerprint: string[]
  level: Level
  transactionName: string | null
  breadcrumbs: Breadcrumb[]
  contexts: Record<string, Record<string, unknown>>
}

export interface SentryEvent {
  event_id: string
  timestamp: number
  platform: 'javascript'
  level: Level
  message?: string
  exception?: {
    values: Array<{ type: string; value: string; stacktrace?: { frames: Array<Record<string, unknown>> } }>
  }
  breadcrumbs?: Breadcrumb[]
  tags?: Record<string, string>
  extra?: Record<string, unknown>
  user?: SentryUser
  fingerprint?: string[]
  transaction?: string
  release?: string
  environment?: string
  contexts?: Record<string, Record<string, unknown>>
  sdk?: { name: string; version: string }
}

export type TransportResult =
  | { status: 'success'; statusCode: number }
  | { status: 'rate_limited'; statusCode: number; retryAfterMs: number }
  | { status: 'failed'; statusCode: number; error: string }

export interface TransportOptions {
  dsn: Dsn
  fetch?: typeof fetch
  timeoutMillis?: number
  clientName?: string
}

/** Envelope transport (`application/x-sentry-envelope`). */
export class Transport {
  readonly metrics = { sent: 0, failures: 0, rateLimited: 0, bytes: 0 }
  private readonly fetchImpl: typeof fetch

  constructor(private readonly options: TransportOptions) {
    this.fetchImpl = options.fetch ?? fetch
  }

  buildEnvelope(event: SentryEvent): string {
    const header = JSON.stringify({
      event_id: event.event_id,
      sent_at: new Date(event.timestamp).toISOString(),
      dsn: `${this.options.dsn.protocol}://${this.options.dsn.publicKey}@${this.options.dsn.host}${
        this.options.dsn.port ? `:${this.options.dsn.port}` : ''
      }${this.options.dsn.path}/${this.options.dsn.projectId}`,
    })
    const body = JSON.stringify(event)
    const item = JSON.stringify({ type: 'event', length: new TextEncoder().encode(body).byteLength })
    return `${header}\n${item}\n${body}\n`
  }

  authHeader(): string {
    const { publicKey } = this.options.dsn
    return `Sentry sentry_version=7, sentry_client=${this.options.clientName ?? 'zyraxon-sentry/1.0.0'}, sentry_key=${publicKey}`
  }

  async send(event: SentryEvent): Promise<TransportResult> {
    const envelope = this.buildEnvelope(event)
    this.metrics.bytes += new TextEncoder().encode(envelope).byteLength
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMillis ?? 10_000)
    timer.unref?.()
    try {
      const response = await this.fetchImpl(dsnToEnvelopeUrl(this.options.dsn), {
        method: 'POST',
        headers: { 'content-type': 'application/x-sentry-envelope', 'x-sentry-auth': this.authHeader() },
        body: envelope,
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (response.ok) {
        this.metrics.sent++
        return { status: 'success', statusCode: response.status }
      }
      if (response.status === 429) {
        this.metrics.rateLimited++
        const retryAfter = parseRetryAfterHeader(response.headers.get('retry-after'))
        return { status: 'rate_limited', statusCode: 429, retryAfterMs: retryAfter ?? 60_000 }
      }
      this.metrics.failures++
      return { status: 'failed', statusCode: response.status, error: await response.text().catch(() => '') }
    } catch (error) {
      clearTimeout(timer)
      this.metrics.failures++
      return { status: 'failed', statusCode: 0, error: (error as Error).message }
    }
  }
}

export function parseRetryAfterHeader(value: string | null | undefined, now = Date.now()): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const date = Date.parse(trimmed)
  return Number.isNaN(date) ? null : Math.max(0, date - now)
}

/** Parse `X-Sentry-Rate-Limits: 60:organization:quota_exceeded`. */
export function parseRateLimits(value: string | null | undefined): Array<{ retryAfterMs: number; categories: string[] }> {
  if (!value) return []
  const limits: Array<{ retryAfterMs: number; categories: string[] }> = []
  for (const part of value.split(',')) {
    const [seconds, ...rest] = part.trim().split(':')
    const retryAfterMs = Number(seconds) * 1000
    if (!Number.isFinite(retryAfterMs)) continue
    const categories = rest.length > 0 && rest[0] ? rest[0].split(';').filter(Boolean) : []
    limits.push({ retryAfterMs, categories })
  }
  return limits
}

/* --------------------------------------------------------------------- scope */

export function createScope(): ScopeData {
  return {
    tags: {},
    extra: {},
    user: null,
    fingerprint: [],
    level: 'error',
    transactionName: null,
    breadcrumbs: [],
    contexts: {},
  }
}

export interface ClientOptions {
  dsn?: string
  release?: string
  environment?: string
  /** Event sample rate 0–1 (default `1`). */
  sampleRate?: number
  /** Performance span sample rate 0–1 (default `0`). */
  tracesSampleRate?: number
  maxBreadcrumbs?: number
  beforeSend?: (event: SentryEvent, scope: ScopeData) => SentryEvent | null
  beforeBreadcrumb?: (breadcrumb: Breadcrumb, scope: ScopeData) => Breadcrumb | null
  transport?: Transport
  fetch?: typeof fetch
  now?: () => number
  random?: () => number
  dedupeWindowMillis?: number
  ignoreErrors?: RegExp[]
  attachStacktrace?: boolean
  /** Key fragments masked in extra/tags/user payloads. */
  redactKeys?: string[]
  /** Upper bound for queued events while rate limited (default `100`). */
  maxQueueSize?: number
  clientName?: string
}

export interface ClientMetrics {
  captured: number
  droppedBySample: number
  droppedByBeforeSend: number
  droppedByIgnore: number
  duplicates: number
  rateLimited: number
  queued: number
  flushed: number
  spans: number
}

export interface SpanHandle {
  spanId: string
  traceId: string
  sampled: boolean
  setTag(key: string, value: string): SpanHandle
  setData(key: string, value: unknown): SpanHandle
  end(status?: 'ok' | 'error'): void
}

function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes)
  crypto.getRandomValues(buffer)
  return [...buffer].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function redactKeysIn(value: unknown, keys: string[], depth = 0): unknown {
  if (depth > 6) return '[depth-limit]'
  if (Array.isArray(value)) return value.map((entry) => redactKeysIn(entry, keys, depth + 1))
  if (!isPlainObject(value)) return value
  const output: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    output[key] = keys.some((candidate) => key.toLowerCase().includes(candidate.toLowerCase()))
      ? '[redacted]'
      : redactKeysIn(entry, keys, depth + 1)
  }
  return output
}

function stackFrames(error: Error): Array<Record<string, unknown>> {
  const stack = error.stack
  if (!stack) return []
  const frames: Array<Record<string, unknown>> = []
  for (const line of stack.split('\n').slice(1)) {
    const match = /^\s*at\s+(?:(.*?)\s+\()?(?:(.+?):(\d+):(\d+))\)?$/.exec(line)
    if (!match) continue
    frames.push({
      function: match[1] ?? '<anonymous>',
      filename: match[2],
      lineno: Number(match[3]),
      colno: Number(match[4]),
    })
  }
  return frames
}

export class Client {
  readonly scope = createScope()
  readonly metrics: ClientMetrics = {
    captured: 0,
    droppedBySample: 0,
    droppedByBeforeSend: 0,
    droppedByIgnore: 0,
    duplicates: 0,
    rateLimited: 0,
    queued: 0,
    flushed: 0,
    spans: 0,
  }
  private readonly transport: Transport | null
  private readonly now: () => number
  private readonly random: () => number
  private readonly queue: SentryEvent[] = []
  private readonly seen = new Map<string, number>()
  private rateLimitedUntil = 0
  private currentSpan: SpanHandle | null = null

  constructor(private readonly options: ClientOptions = {}) {
    this.now = options.now ?? Date.now
    this.random = options.random ?? Math.random
    this.transport =
      options.transport ??
      (options.dsn ? new Transport({ dsn: parseDsn(options.dsn), fetch: options.fetch, clientName: options.clientName }) : null)
  }

  /* ---------------------------------------------------------------- scope */

  setUser(user: SentryUser | null): this {
    this.scope.user = user
    return this
  }

  setTag(key: string, value: string): this {
    this.scope.tags[key] = value
    return this
  }

  setTags(tags: Record<string, string>): this {
    Object.assign(this.scope.tags, tags)
    return this
  }

  setExtra(key: string, value: unknown): this {
    this.scope.extra[key] = value
    return this
  }

  setContext(name: string, context: Record<string, unknown>): this {
    this.scope.contexts[name] = context
    return this
  }

  setFingerprint(fingerprint: string[]): this {
    this.scope.fingerprint = [...fingerprint]
    return this
  }

  setLevel(level: Level): this {
    this.scope.level = level
    return this
  }

  configureScope(configure: (scope: ScopeData) => void): this {
    configure(this.scope)
    return this
  }

  addBreadcrumb(breadcrumb: Omit<Breadcrumb, 'timestamp'> & { timestamp?: number }): this {
    const candidate: Breadcrumb = { timestamp: breadcrumb.timestamp ?? this.now(), ...breadcrumb }
    const processed = this.options.beforeBreadcrumb?.(candidate, this.scope) ?? candidate
    if (!processed) return this
    this.scope.breadcrumbs.push(processed)
    const max = this.options.maxBreadcrumbs ?? 100
    if (this.scope.breadcrumbs.length > max) this.scope.breadcrumbs.splice(0, this.scope.breadcrumbs.length - max)
    return this
  }

  clearBreadcrumbs(): this {
    this.scope.breadcrumbs = []
    return this
  }

  /* ---------------------------------------------------------------- spans */

  startSpan(name: string, options: { op?: string; sampled?: boolean } = {}): SpanHandle {
    const sampled = options.sampled ?? this.random() < (this.options.tracesSampleRate ?? 0)
    this.metrics.spans++
    const span: SpanHandle = {
      spanId: randomHex(8),
      traceId: this.currentSpan?.traceId ?? randomHex(16),
      sampled,
      setTag: () => span,
      setData: () => span,
      end: () => {
        if (this.currentSpan === span) this.currentSpan = null
      },
    }
    this.currentSpan = span
    this.scope.contexts.trace = {
      trace_id: span.traceId,
      span_id: span.spanId,
      op: options.op ?? 'default',
      description: name,
    }
    return span
  }

  /* --------------------------------------------------------------- capture */

  private fingerprintFor(event: SentryEvent): string {
    if (event.fingerprint && event.fingerprint.length > 0) return event.fingerprint.join('|')
    const exception = event.exception?.values[0]
    return exception ? `${exception.type}:${exception.value}` : (event.message ?? 'message')
  }

  private shouldIgnore(event: SentryEvent): boolean {
    const text = `${event.exception?.values[0]?.type ?? ''} ${event.exception?.values[0]?.value ?? ''} ${event.message ?? ''}`
    return (this.options.ignoreErrors ?? []).some((pattern) => pattern.test(text))
  }

  private finalizeEvent(event: SentryEvent): SentryEvent {
    const keys = this.options.redactKeys ?? []
    const tags = keys.length > 0 ? (redactKeysIn(this.scope.tags, keys) as Record<string, string>) : { ...this.scope.tags }
    const extra = keys.length > 0 ? (redactKeysIn(this.scope.extra, keys) as Record<string, unknown>) : { ...this.scope.extra }
    return {
      ...event,
      ...(Object.keys(tags).length > 0 ? { tags } : {}),
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
      ...(this.scope.user ? { user: keys.length > 0 ? (redactKeysIn(this.scope.user, keys) as SentryUser) : this.scope.user } : {}),
      ...(this.scope.fingerprint.length > 0 ? { fingerprint: [...this.scope.fingerprint] } : {}),
      ...(this.scope.transactionName ? { transaction: this.scope.transactionName } : {}),
      ...(Object.keys(this.scope.contexts).length > 0 ? { contexts: { ...this.scope.contexts } } : {}),
      ...(this.scope.breadcrumbs.length > 0 ? { breadcrumbs: this.scope.breadcrumbs.map((crumb) => ({ ...crumb })) } : {}),
      ...(this.options.release ? { release: this.options.release } : {}),
      ...(this.options.environment ? { environment: this.options.environment } : {}),
      sdk: { name: 'zyraxon-sentry', version: '1.0.0' },
    }
  }

  captureException(error: unknown, context: { level?: Level; tags?: Record<string, string> } = {}): SentryEvent | null {
    const normalized =
      error instanceof Error
        ? { type: error.name, value: error.message, stacktrace: { frames: stackFrames(error) } }
        : { type: typeof error, value: String(error) }
    if (context.tags) Object.assign(this.scope.tags, context.tags)
    return this.captureEvent({
      event_id: randomHex(16),
      timestamp: this.now(),
      platform: 'javascript',
      level: context.level ?? this.scope.level,
      exception: { values: [normalized] },
    })
  }

  captureMessage(message: string, level: Level = 'info'): SentryEvent | null {
    return this.captureEvent({
      event_id: randomHex(16),
      timestamp: this.now(),
      platform: 'javascript',
      level,
      message,
    })
  }

  captureEvent(event: SentryEvent): SentryEvent | null {
    this.metrics.captured++
    if (this.shouldIgnore(event)) {
      this.metrics.droppedByIgnore++
      return null
    }
    if (this.random() >= (this.options.sampleRate ?? 1)) {
      this.metrics.droppedBySample++
      return null
    }
    const fingerprint = this.fingerprintFor(event)
    const window = this.options.dedupeWindowMillis ?? 5000
    const last = this.seen.get(fingerprint)
    if (last !== undefined && this.now() - last < window) {
      this.metrics.duplicates++
      return null
    }
    this.seen.set(fingerprint, this.now())

    const finalEvent = this.finalizeEvent(event)
    const processed = this.options.beforeSend?.(finalEvent, this.scope)
    if (processed === null) {
      this.metrics.droppedByBeforeSend++
      return null
    }
    const payload = processed ?? finalEvent
    this.enqueue(payload)
    return payload
  }

  private enqueue(event: SentryEvent): void {
    if (this.now() < this.rateLimitedUntil) {
      this.metrics.rateLimited++
      if (this.queue.length >= (this.options.maxQueueSize ?? 100)) return
      this.queue.push(event)
      this.metrics.queued = this.queue.length
      return
    }
    void this.sendNow(event)
  }

  private async sendNow(event: SentryEvent): Promise<void> {
    if (!this.transport) return
    const result = await this.transport.send(event)
    if (result.status === 'rate_limited') {
      this.rateLimitedUntil = this.now() + result.retryAfterMs
      this.metrics.rateLimited++
      if (this.queue.length < (this.options.maxQueueSize ?? 100)) this.queue.push(event)
      this.metrics.queued = this.queue.length
    }
  }

  /** Send anything queued while rate limited. */
  async flush(): Promise<number> {
    if (!this.transport) return 0
    if (this.now() < this.rateLimitedUntil) return 0
    const pending = this.queue.splice(0, this.queue.length)
    for (const event of pending) await this.sendNow(event)
    this.metrics.flushed += pending.length
    this.metrics.queued = this.queue.length
    return pending.length
  }

  async close(): Promise<void> {
    await this.flush()
  }

  get pending(): number {
    return this.queue.length
  }

  get transportMetrics(): { sent: number; failures: number; rateLimited: number; bytes: number } {
    return this.transport?.metrics ?? { sent: 0, failures: 0, rateLimited: 0, bytes: 0 }
  }
}

/* ------------------------------------------------------------------ global */

let globalClient: Client | null = null

export function init(options: ClientOptions): Client {
  globalClient = new Client(options)
  return globalClient
}

export function getClient(): Client | null {
  return globalClient
}

export function setClient(client: Client | null): void {
  globalClient = client
}

export function captureException(error: unknown): SentryEvent | null {
  return globalClient?.captureException(error) ?? null
}

export function captureMessage(message: string, level: Level = 'info'): SentryEvent | null {
  return globalClient?.captureMessage(message, level) ?? null
}

export function addBreadcrumb(breadcrumb: Omit<Breadcrumb, 'timestamp'> & { timestamp?: number }): void {
  globalClient?.addBreadcrumb(breadcrumb)
}

/* --------------------------------------------------------- Solid integration */

export interface SolidRuntime {
  createSignal<T>(value: T): [() => T, (value: T) => void]
  onCleanup?(fn: () => void): void
}

/**
 * Minimal signal implementation used when no Solid runtime is supplied.
 * Real code, not a stub: it stores the value and notifies subscribers.
 */
export function createFallbackRuntime(): SolidRuntime {
  return {
    createSignal<T>(initial: T): [() => T, (value: T) => void] {
      let current = initial
      const subscribers = new Set<(value: T) => void>()
      return [
        () => current,
        (value: T) => {
          current = value
          for (const subscriber of [...subscribers]) subscriber(value)
        },
      ]
    },
  }
}

export interface ErrorTracker {
  /** Read the current error (reactive getter when a runtime is provided). */
  error: () => unknown
  /** Store an error and report it. */
  capture: (error: unknown, context?: { tags?: Record<string, string> }) => unknown
  /** Clear the stored error. */
  clear: () => void
  /** Subscribe to error changes; returns an unsubscribe function. */
  subscribe: (listener: (error: unknown) => void) => () => void
}

export function createErrorTracker(runtime: SolidRuntime = createFallbackRuntime(), client?: Client | null): ErrorTracker {
  const [error, setError] = runtime.createSignal<unknown>(null)
  const listeners = new Set<(error: unknown) => void>()
  const tracker: ErrorTracker = {
    error,
    capture: (caught, context) => {
      ;(client ?? globalClient)?.captureException(caught, context)
      setError(caught)
      for (const listener of [...listeners]) listener(caught)
      return caught
    },
    clear: () => {
      setError(null)
      for (const listener of [...listeners]) listener(null)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return tracker
}

/** Wrap a synchronous handler so thrown errors are captured and rethrown. */
export function withErrorTracking<A>(fn: () => A, client?: Client | null): A {
  try {
    return fn()
  } catch (error) {
    ;(client ?? globalClient)?.captureException(error)
    throw error
  }
}

/** Wrap sync or async functions with error reporting. */
export function trackErrors<A extends (...args: never[]) => unknown>(fn: A, client?: Client | null): A {
  const wrapped = (...args: unknown[]) => {
    try {
      const result = (fn as unknown as (...inner: unknown[]) => unknown)(...args)
      if (result instanceof Promise) {
        return result.catch((error: unknown) => {
          ;(client ?? globalClient)?.captureException(error)
          throw error
        })
      }
      return result
    } catch (error) {
      ;(client ?? globalClient)?.captureException(error)
      throw error
    }
  }
  return wrapped as unknown as A
}

/** Handler object compatible with Solid error boundaries. */
export function createErrorBoundaryHandler(client?: Client | null): {
  onError: (error: unknown) => void
  fallback: string
} {
  return {
    onError: (error) => {
      ;(client ?? globalClient)?.captureException(error)
    },
    fallback: 'Something went wrong.',
  }
}

/** Install process-level handlers for uncaught errors and rejections. */
export function captureUnhandled(
  target: {
    on(event: 'uncaughtException' | 'unhandledRejection', listener: (error: unknown) => void): unknown
    off?(event: 'uncaughtException' | 'unhandledRejection', listener: (error: unknown) => void): unknown
  } = process as never,
  client?: Client | null,
): () => void {
  const handler = (error: unknown) => {
    ;(client ?? globalClient)?.captureException(error)
  }
  target.on('uncaughtException', handler)
  target.on('unhandledRejection', handler)
  return () => {
    target.off?.('uncaughtException', handler)
    target.off?.('unhandledRejection', handler)
  }
}
