// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * WebDriver BiDi client.
 *
 * Replaces `chromium-bidi` with a typed, transport-agnostic BiDi client: command
 * correlation, per-command timeouts, protocol error mapping, event subscriptions
 * and convenience namespaces (session, browsingContext, script, network,
 * storage, input, log).
 */
import { EventEmitter } from 'node:events'
import { createWebSocket, type WebSocket } from '@zyraxon-ai/own-desktop-ws'

export interface BidiTransport {
  send(data: string): void
  close(): void
  onMessage(handler: (data: string) => void): void
  onClose(handler: (reason?: string) => void): void
}

export class WebSocketTransport implements BidiTransport {
  private readonly socket: WebSocket

  constructor(url: string, options: { headers?: Record<string, string> } = {}) {
    this.socket = createWebSocket(url, { headers: options.headers } as never)
  }

  send(data: string): void {
    this.socket.send(data)
  }

  close(): void {
    this.socket.close()
  }

  onMessage(handler: (data: string) => void): void {
    this.socket.on('message', (data: unknown, isBinary: boolean) => {
      if (typeof data === 'string') handler(data)
      else if (isBinary) handler(new TextDecoder().decode(data as Uint8Array))
      else handler(new TextDecoder().decode(data as Uint8Array))
    })
  }

  onClose(handler: (reason?: string) => void): void {
    this.socket.on('close', (_code: number, reason: string) => handler(reason))
  }
}

export interface BidiErrorPayload {
  error: string
  message: string
  stacktrace?: string
}

export const BIDI_ERRORS: Record<string, string> = {
  'invalid argument': 'InvalidArgument',
  'invalid selector': 'InvalidSelector',
  'invalid session id': 'InvalidSessionId',
  'no such frame': 'NoSuchFrame',
  'no such node': 'NoSuchNode',
  'no such script': 'NoSuchScript',
  'no such handle': 'NoSuchHandle',
  'no such intercept': 'NoSuchIntercept',
  'no such request': 'NoSuchRequest',
  'no such alert': 'NoSuchAlert',
  'no such element': 'NoSuchElement',
  'unknown command': 'UnknownCommand',
  'unknown error': 'UnknownError',
  'unsupported operation': 'UnsupportedOperation',
  'session not created': 'SessionNotCreated',
  'move target out of bounds': 'MoveTargetOutOfBounds',
  'unable to capture screen': 'UnableToCaptureScreen',
  'unable to set cookie': 'UnableToSetCookie',
  'unable to set file input': 'UnableToSetFileInput',
  'no such navigable': 'NoSuchNavigable',
}

export class BidiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly payload?: BidiErrorPayload,
  ) {
    super(message)
    this.name = 'BidiError'
  }
}

export interface BidiEvent {
  method: string
  params: unknown
  sessionId?: string
}

export interface BidiMetrics {
  commands: number
  events: number
  errors: number
  timeouts: number
  bytesSent: number
  bytesReceived: number
}

export interface BidiClientOptions {
  timeoutMs?: number
  transport?: BidiTransport
  url?: string
  headers?: Record<string, string>
}

export class BidiClient extends EventEmitter {
  readonly metrics: BidiMetrics = { commands: 0, events: 0, errors: 0, timeouts: 0, bytesSent: 0, bytesReceived: 0 }
  private nextId = 1
  private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
  private closed = false
  private readonly transport: BidiTransport

  constructor(private readonly options: BidiClientOptions = {}) {
    super()
    if (!options.transport && !options.url) throw new BidiError('UnknownError', 'bidi: transport or url is required')
    this.transport = options.transport ?? new WebSocketTransport(options.url!, { headers: options.headers })
    this.transport.onMessage((data) => this.handleMessage(data))
    this.transport.onClose((reason) => this.handleClose(reason))
  }

  private handleMessage(data: string): void {
    this.metrics.bytesReceived += data.length
    let message: { id?: number; result?: unknown; error?: BidiErrorPayload; method?: string; params?: unknown; sessionId?: string }
    try {
      message = JSON.parse(data)
    } catch {
      this.emit('protocol-error', new BidiError('UnknownError', `invalid JSON from peer: ${data.slice(0, 120)}`))
      return
    }
    if (typeof message.id === 'number') {
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      clearTimeout(entry.timer)
      if (message.error) {
        this.metrics.errors++
        const code = BIDI_ERRORS[message.error.error] ?? 'UnknownError'
        entry.reject(new BidiError(code, message.error.message, message.error))
      } else {
        entry.resolve(message.result)
      }
      return
    }
    if (typeof message.method === 'string') {
      this.metrics.events++
      const event: BidiEvent = { method: message.method, params: message.params, sessionId: message.sessionId }
      this.emit('event', event)
      this.emit(message.method, event.params, message.sessionId)
    }
  }

  private handleClose(reason?: string): void {
    if (this.closed) return
    this.closed = true
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.reject(new BidiError('UnknownError', `connection closed before response (id ${id})${reason ? `: ${reason}` : ''}`))
      this.pending.delete(id)
    }
    this.emit('close', reason)
  }

  send(method: string, params: Record<string, unknown> = {}, options: { timeoutMs?: number; sessionId?: string } = {}): Promise<unknown> {
    if (this.closed) return Promise.reject(new BidiError('UnknownError', 'connection is closed'))
    const id = this.nextId++
    const timeoutMs = options.timeoutMs ?? this.options.timeoutMs ?? 30_000
    const payload: Record<string, unknown> = { id, method, params }
    if (options.sessionId) payload.sessionId = options.sessionId
    const serialized = JSON.stringify(payload)
    this.metrics.commands++
    this.metrics.bytesSent += serialized.length
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.metrics.timeouts++
        reject(new BidiError('Timeout', `command ${method} timed out after ${timeoutMs}ms`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.transport.send(serialized)
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  /** Wait for a single event matching the method (optionally a predicate). */
  waitForEvent(method: string, options: { timeoutMs?: number; predicate?: (params: unknown) => boolean } = {}): Promise<unknown> {
    const timeoutMs = options.timeoutMs ?? this.options.timeoutMs ?? 30_000
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off(method, listener)
        this.metrics.timeouts++
        reject(new BidiError('Timeout', `event ${method} not received within ${timeoutMs}ms`))
      }, timeoutMs)
      const listener = (params: unknown) => {
        if (options.predicate && !options.predicate(params)) return
        clearTimeout(timer)
        this.off(method, listener)
        resolve(params)
      }
      this.on(method, listener)
    })
  }

  async close(): Promise<void> {
    this.transport.close()
    this.handleClose('client closed')
  }

  get session(): SessionCommands {
    return new SessionCommands(this)
  }
  get browsingContext(): BrowsingContextCommands {
    return new BrowsingContextCommands(this)
  }
  get script(): ScriptCommands {
    return new ScriptCommands(this)
  }
  get network(): NetworkCommands {
    return new NetworkCommands(this)
  }
  get storage(): StorageCommands {
    return new StorageCommands(this)
  }
  get input(): InputCommands {
    return new InputCommands(this)
  }
  get log(): LogCommands {
    return new LogCommands(this)
  }
}

export class SessionCommands {
  constructor(private readonly client: BidiClient) {}

  status(): Promise<unknown> {
    return this.client.send('session.status')
  }

  new(params: { capabilities: Record<string, unknown> } = { capabilities: {} }): Promise<{ sessionId: string; capabilities: Record<string, unknown> }> {
    return this.client.send('session.new', params) as Promise<{ sessionId: string; capabilities: Record<string, unknown> }>
  }

  subscribe(events: string[]): Promise<unknown> {
    return this.client.send('session.subscribe', { events })
  }

  unsubscribe(events: string[]): Promise<unknown> {
    return this.client.send('session.unsubscribe', { events })
  }

  end(): Promise<unknown> {
    return this.client.send('session.end')
  }
}

export class BrowsingContextCommands {
  constructor(private readonly client: BidiClient) {}

  create(params: { type: 'tab' | 'window'; referenceContext?: string } = { type: 'tab' }): Promise<{ context: string }> {
    return this.client.send('browsingContext.create', params) as Promise<{ context: string }>
  }

  navigate(context: string, url: string, wait: 'none' | 'complete' = 'complete'): Promise<{ navigation: string; url: string }> {
    return this.client.send('browsingContext.navigate', { context, url, wait }) as Promise<{ navigation: string; url: string }>
  }

  getTree(params: { maxDepth?: number; root?: string } = {}): Promise<unknown> {
    return this.client.send('browsingContext.getTree', params)
  }

  close(context: string, promptUnload = false): Promise<unknown> {
    return this.client.send('browsingContext.close', { context, promptUnload })
  }

  captureScreenshot(context: string, params: { origin?: 'viewport' | 'document'; format?: 'png' | 'jpeg'; quality?: number } = {}): Promise<{ data: string }> {
    return this.client.send('browsingContext.captureScreenshot', { context, ...params }) as Promise<{ data: string }>
  }

  setViewport(context: string, viewport: { width: number; height: number; devicePixelRatio?: number } | null): Promise<unknown> {
    return this.client.send('browsingContext.setViewport', { context, viewport })
  }
}

export class ScriptCommands {
  constructor(private readonly client: BidiClient) {}

  evaluate(
    expression: string,
    options: { target: { context: string }; awaitPromise?: boolean; resultOwnership?: 'root' | 'none' } = {
      target: { context: '' },
    },
  ): Promise<{ result: { type: string; value?: unknown; handle?: string } }> {
    return this.client.send('script.evaluate', {
      expression,
      target: options.target,
      awaitPromise: options.awaitPromise ?? true,
      resultOwnership: options.resultOwnership ?? 'none',
    }) as Promise<{ result: { type: string; value?: unknown; handle?: string } }>
  }

  callFunction(
    functionDeclaration: string,
    options: { target: { context: string }; arguments?: unknown[]; awaitPromise?: boolean } = {
      target: { context: '' },
    },
  ): Promise<{ result: { type: string; value?: unknown } }> {
    return this.client.send('script.callFunction', {
      functionDeclaration,
      target: options.target,
      arguments: options.arguments ?? [],
      awaitPromise: options.awaitPromise ?? true,
    }) as Promise<{ result: { type: string; value?: unknown } }>
  }

  addPreloadScript(functionDeclaration: string): Promise<{ script: string }> {
    return this.client.send('script.addPreloadScript', { functionDeclaration }) as Promise<{ script: string }>
  }
}

export class NetworkCommands {
  constructor(private readonly client: BidiClient) {}

  addIntercept(phases: string[] = ['beforeRequestSent']): Promise<{ intercept: string }> {
    return this.client.send('network.addIntercept', { phases }) as Promise<{ intercept: string }>
  }

  continueRequest(request: string, params: Record<string, unknown> = {}): Promise<unknown> {
    return this.client.send('network.continueRequest', { request, ...params })
  }

  failRequest(request: string): Promise<unknown> {
    return this.client.send('network.failRequest', { request })
  }

  setExtraHeaders(headers: { name: string; value: { type: 'string'; value: string } }[]): Promise<unknown> {
    return this.client.send('network.setExtraHeaders', { headers })
  }
}

export class StorageCommands {
  constructor(private readonly client: BidiClient) {}

  getCookies(partition?: { type: 'context'; context: string }): Promise<{ cookies: unknown[]; partitionKey: unknown }> {
    return this.client.send('storage.getCookies', partition ? { partition } : {}) as Promise<{ cookies: unknown[]; partitionKey: unknown }>
  }

  setCookie(cookie: Record<string, unknown>): Promise<unknown> {
    return this.client.send('storage.setCookie', { cookie })
  }

  deleteCookies(filter: Record<string, unknown> = {}): Promise<unknown> {
    return this.client.send('storage.deleteCookies', { filter })
  }
}

export class InputCommands {
  constructor(private readonly client: BidiClient) {}

  performActions(actions: unknown[]): Promise<unknown> {
    return this.client.send('input.performActions', { actions })
  }

  releaseActions(): Promise<unknown> {
    return this.client.send('input.releaseActions')
  }

  setFiles(context: string, element: { sharedId: string }, files: string[]): Promise<unknown> {
    return this.client.send('input.setFiles', { context, element, files })
  }
}

export class LogCommands {
  constructor(private readonly client: BidiClient) {}

  onConsole(handler: (params: unknown) => void): () => void {
    this.client.on('log.entryAdded', handler)
    return () => this.client.off('log.entryAdded', handler)
  }
}

export async function connect(url: string, options: Omit<BidiClientOptions, 'url' | 'transport'> = {}): Promise<BidiClient> {
  return new BidiClient({ ...options, url })
}
