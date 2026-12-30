// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createComputation, createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'

export type SocketStatus = 'idle' | 'connecting' | 'open' | 'closing' | 'closed' | 'reconnecting'

export interface SocketLike {
  readyState: number
  send: (data: any) => void
  close: (code?: number, reason?: string) => void
  addEventListener: (type: string, listener: (event: any) => void) => void
  removeEventListener: (type: string, listener: (event: any) => void) => void
}

export interface ReconnectOptions {
  /** Maximum attempts before giving up (default 10). */
  attempts?: number
  /** Initial delay in ms (default 250). */
  minDelay?: number
  /** Maximum delay in ms (default 10_000). */
  maxDelay?: number
  /** Exponential factor (default 2). */
  factor?: number
  /** Random jitter as a fraction of the delay (default 0.2). */
  jitter?: number
}

export interface HeartbeatOptions {
  /** Interval between pings. */
  intervalMs: number
  /** Close the socket when no traffic arrives within this window (default intervalMs * 2). */
  timeoutMs?: number
  /** Ping payload (default 'ping'). */
  payload?: string | (() => string)
}

export interface WebSocketOptions {
  protocols?: string[]
  factory?: (url: string, protocols?: string[]) => SocketLike
  reconnect?: boolean | ReconnectOptions
  heartbeat?: HeartbeatOptions
  /** Buffer sends while disconnected (default true). */
  queueWhileClosed?: boolean
  /** Maximum queued messages (default 100). */
  maxQueue?: number
  /** Maximum retained messages in `messages` (default 100). */
  maxMessages?: number
  /** Parse raw payloads (default: JSON when possible, else raw string). */
  parse?: (raw: any) => unknown
  onMessage?: (data: unknown, raw: any) => void
  onOpen?: () => void
  onClose?: (event: any) => void
  onError?: (event: any) => void
  autoConnect?: boolean
}

export interface WebSocketController {
  readonly status: Accessor<SocketStatus>
  readonly connected: Accessor<boolean>
  readonly lastMessage: Accessor<unknown>
  readonly messages: Accessor<unknown[]>
  readonly attempts: Accessor<number>
  readonly sent: Accessor<number>
  readonly received: Accessor<number>
  readonly reconnects: Accessor<number>
  readonly errors: Accessor<number>
  readonly socket: SocketLike | null
  connect: () => void
  disconnect: (code?: number, reason?: string) => void
  reconnect: () => void
  send: (data: any) => boolean
  sendJson: (value: unknown) => boolean
  onMessage: (handler: (data: unknown) => void) => () => void
}

const defaultReconnect: Required<ReconnectOptions> = {
  attempts: 10,
  minDelay: 250,
  maxDelay: 10_000,
  factor: 2,
  jitter: 0.2,
}

function defaultFactory(url: string, protocols?: string[]): SocketLike {
  const Ctor = (globalThis as any).WebSocket
  if (typeof Ctor !== 'function') throw new Error('[own-websocket] no global WebSocket implementation')
  return protocols && protocols.length ? new Ctor(url, protocols) : new Ctor(url)
}

function defaultParse(raw: any): unknown {
  if (typeof raw !== 'string') return raw
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

/**
 * WebSocket client with exponential-backoff reconnect, heartbeat timeouts,
 * offline send queueing and reactive state. Works with any `SocketLike`
 * implementation, so it is testable without a browser.
 */
export function createWebSocket(
  url: string | Accessor<string>,
  options?: WebSocketOptions,
): WebSocketController {
  const reconnectConfig: Required<ReconnectOptions> | null =
    options?.reconnect === false
      ? null
      : { ...defaultReconnect, ...(typeof options?.reconnect === 'object' ? options.reconnect : {}) }
  const parse = options?.parse ?? defaultParse
  const queueEnabled = options?.queueWhileClosed ?? true
  const maxQueue = options?.maxQueue ?? 100
  const maxMessages = options?.maxMessages ?? 100

  const [status, setStatus] = createSignal<SocketStatus>('idle')
  const [lastMessage, setLastMessage] = createSignal<unknown>(undefined)
  const [messages, setMessages] = createSignal<unknown[]>([])
  const [attempts, setAttempts] = createSignal(0)
  const [sent, setSent] = createSignal(0)
  const [received, setReceived] = createSignal(0)
  const [reconnects, setReconnects] = createSignal(0)
  const [errors, setErrors] = createSignal(0)

  let socket: SocketLike | null = null
  let listeners: Array<[string, (event: any) => void]> = []
  let queue: any[] = []
  let manualClose = false
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let lastActivity = 0
  const messageHandlers = new Set<(data: unknown) => void>()

  const currentUrl = () => (typeof url === 'function' ? url() : url)

  const clearHeartbeat = () => {
    if (heartbeatTimer !== null) clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }

  const clearReconnect = () => {
    if (reconnectTimer !== null) clearTimeout(reconnectTimer)
    reconnectTimer = null
  }

  const detach = () => {
    if (!socket) return
    for (const [type, listener] of listeners) socket.removeEventListener(type, listener)
    listeners = []
  }

  const scheduleReconnect = () => {
    if (!reconnectConfig || manualClose) return
    const attempt = untrack(attempts)
    if (attempt >= reconnectConfig.attempts) {
      setStatus('closed')
      return
    }
    const base = Math.min(
      reconnectConfig.maxDelay,
      reconnectConfig.minDelay * Math.pow(reconnectConfig.factor, attempt),
    )
    const jitter = base * reconnectConfig.jitter * Math.random()
    const delay = Math.round(base + jitter)
    setStatus('reconnecting')
    setAttempts(attempt + 1)
    setReconnects((value) => value + 1)
    clearReconnect()
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      open()
    }, delay)
  }

  const flushQueue = () => {
    if (!socket || !queue.length) return
    const pending = queue
    queue = []
    for (const data of pending) {
      try {
        socket.send(data)
        setSent((value) => value + 1)
      } catch {
        queue.push(data)
        setErrors((value) => value + 1)
        break
      }
    }
  }

  const startHeartbeat = () => {
    const heartbeat = options?.heartbeat
    if (!heartbeat) return
    clearHeartbeat()
    lastActivity = Date.now()
    const timeout = heartbeat.timeoutMs ?? heartbeat.intervalMs * 2
    heartbeatTimer = setInterval(() => {
      if (!socket) return
      if (Date.now() - lastActivity > timeout) {
        // Dead connection: force a close so the reconnect logic takes over.
        try {
          socket.close(4000, 'heartbeat timeout')
        } catch {
          // ignore
        }
        return
      }
      const payload = typeof heartbeat.payload === 'function' ? heartbeat.payload() : (heartbeat.payload ?? 'ping')
      try {
        socket.send(payload)
        setSent((value) => value + 1)
      } catch {
        setErrors((value) => value + 1)
      }
    }, heartbeat.intervalMs)
  }

  const open = () => {
    if (socket) return
    manualClose = false
    setStatus('connecting')
    let next: SocketLike
    try {
      next = (options?.factory ?? defaultFactory)(currentUrl(), options?.protocols)
    } catch (error) {
      setErrors((value) => value + 1)
      setStatus('closed')
      options?.onError?.(error)
      scheduleReconnect()
      return
    }
    socket = next

    const handlers: Record<string, (event: any) => void> = {
      open: () => {
        setStatus('open')
        setAttempts(0)
        lastActivity = Date.now()
        flushQueue()
        startHeartbeat()
        options?.onOpen?.()
      },
      message: (event: any) => {
        lastActivity = Date.now()
        const data = parse(event?.data)
        setLastMessage(() => data)
        setReceived((value) => value + 1)
        setMessages((prev) => {
          const nextMessages = [...prev, data]
          return nextMessages.length > maxMessages ? nextMessages.slice(-maxMessages) : nextMessages
        })
        options?.onMessage?.(data, event?.data)
        for (const handler of [...messageHandlers]) handler(data)
      },
      close: (event: any) => {
        detach()
        socket = null
        clearHeartbeat()
        setStatus('closed')
        options?.onClose?.(event)
        scheduleReconnect()
      },
      error: (event: any) => {
        setErrors((value) => value + 1)
        options?.onError?.(event)
      },
    }

    for (const type of ['open', 'message', 'close', 'error'] as const) {
      next.addEventListener(type, handlers[type]!)
      listeners.push([type, handlers[type]!])
    }

    if (next.readyState === 1) handlers.open!({})
  }

  const disconnect = (code?: number, reason?: string) => {
    manualClose = true
    clearReconnect()
    clearHeartbeat()
    setStatus('closing')
    const active = socket
    detach()
    socket = null
    queue = []
    try {
      active?.close(code ?? 1000, reason)
    } catch {
      // ignore
    }
    setStatus('closed')
  }

  const controller: WebSocketController = {
    status,
    connected: () => status() === 'open',
    lastMessage,
    messages,
    attempts,
    sent,
    received,
    reconnects,
    errors,
    get socket() {
      return socket
    },
    connect: () => open(),
    disconnect,
    reconnect: () => {
      disconnect()
      manualClose = false
      setAttempts(0)
      open()
    },
    send: (data) => {
      if (socket && socket.readyState === 1) {
        try {
          socket.send(data)
          setSent((value) => value + 1)
          return true
        } catch {
          setErrors((value) => value + 1)
          return false
        }
      }
      if (!queueEnabled) return false
      if (queue.length >= maxQueue) {
        setErrors((value) => value + 1)
        return false
      }
      queue.push(data)
      return true
    },
    sendJson: (value) => controller.send(JSON.stringify(value)),
    onMessage: (handler) => {
      messageHandlers.add(handler)
      return () => messageHandlers.delete(handler)
    },
  }

  if (typeof url === 'function') {
    createComputation(
      () => {
        url()
        if (socket === null && status() !== 'idle' && status() !== 'connecting') controller.reconnect()
      },
      undefined,
      'computed',
      { name: 'websocket-url' },
    )
  }

  if (options?.autoConnect !== false) open()

  const dispose = () => disconnect()
  if (getOwner()) onCleanup(dispose)
  return controller
}

/** Decode a message payload without throwing on non-JSON text. */
export function safeParse(raw: any): unknown {
  return defaultParse(raw)
}
