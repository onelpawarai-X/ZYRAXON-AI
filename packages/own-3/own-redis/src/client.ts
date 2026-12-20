// Copyright (c) 2026 onelpawarai. All rights reserved.

import { EventEmitter } from "node:events"
import { connect as netConnect, type Socket } from "node:net"
import { connect as tlsConnect, type TLSSocket } from "node:tls"
import { DbError, Metrics, type MetricsSnapshot } from "@zyraxon-ai/own-db"
import { RespDecoder, encodeCommand, isRespError, toPlain, type RespPush, type RespValue } from "./resp.ts"

export interface RedisClientOptions {
  host?: string
  port?: number
  username?: string
  password?: string
  database?: number
  tls?: boolean | { ca?: string; rejectUnauthorized?: boolean }
  /** RESP protocol version; 3 enables HELLO/maps and push messages. */
  protocol?: 2 | 3
  clientName?: string
  connectTimeoutMs?: number
  commandTimeoutMs?: number
  maxReconnectDelayMs?: number
  metrics?: Metrics
}

interface PendingCommand {
  resolve: (value: unknown) => void
  reject: (error: unknown) => void
  timer?: ReturnType<typeof setTimeout>
  command: string
}

export type RedisSubscriber = (message: { channel: string; payload: string; pattern?: string }) => void

/** RESP2/RESP3 TCP client with pipelining, pub/sub and automatic reconnects. */
export class RedisClient extends EventEmitter {
  private socket: Socket | TLSSocket | undefined
  private decoder = new RespDecoder()
  private readonly pending: PendingCommand[] = []
  private readonly subscribers = new Map<string, Set<RedisSubscriber>>()
  private connecting: Promise<void> | undefined
  private closing = false
  private readyFlag = false
  private reconnectDelay = 100
  private readonly metrics: Metrics
  private lastError: unknown

  constructor(private readonly options: RedisClientOptions = {}) {
    super()
    this.metrics = options.metrics ?? new Metrics()
  }

  static async connect(options: RedisClientOptions = {}): Promise<RedisClient> {
    const client = new RedisClient(options)
    try {
      await client.ensureConnected()
      return client
    } catch (error) {
      client.closing = true
      client.socket?.destroy()
      throw error
    }
  }

  get isReady(): boolean {
    return this.readyFlag
  }

  metricsSnapshot(): MetricsSnapshot {
    return this.metrics.snapshot()
  }

  async ensureConnected(): Promise<void> {
    if (this.readyFlag && this.socket) return
    if (this.connecting) return this.connecting
    this.connecting = this.open().finally(() => {
      this.connecting = undefined
    })
    return this.connecting
  }

  private async open(): Promise<void> {
    const options = this.options
    const socket = await new Promise<Socket>((resolve, reject) => {
      const plain = netConnect({ host: options.host ?? "127.0.0.1", port: options.port ?? 6379 })
      const timer = setTimeout(() => {
        plain.destroy()
        reject(new DbError({ code: "REDIS_CONNECT_TIMEOUT", category: "timeout", message: "redis connection timed out" }))
      }, options.connectTimeoutMs ?? 5_000)
      timer.unref?.()
      plain.once("connect", () => {
        clearTimeout(timer)
        plain.setNoDelay(true)
        resolve(plain)
      })
      plain.once("error", (error: Error) => {
        clearTimeout(timer)
        reject(DbError.from(error, { code: "REDIS_CONNECT", category: "connection", driver: "redis" }))
      })
    })
    let active: Socket | TLSSocket = socket
    if (options.tls) {
      active = await new Promise<TLSSocket>((resolve, reject) => {
        const tlsOptions = typeof options.tls === "object" ? { socket, servername: options.host, ...options.tls } : { socket, servername: options.host }
        const secure = tlsConnect(tlsOptions, () => resolve(secure))
        secure.once("error", (error: Error) => reject(DbError.from(error, { code: "REDIS_TLS", category: "connection" })))
      })
    }
    this.socket = active
    this.decoder = new RespDecoder()
    active.on("data", (chunk: Buffer) => this.onData(chunk))
    active.on("error", (error: Error) => this.onSocketError(error))
    active.on("close", () => this.onSocketClose())
    this.readyFlag = true
    this.reconnectDelay = 100
    await this.authenticate()
    this.emit("ready")
  }

  private async authenticate(): Promise<void> {
    const options = this.options
    if (options.protocol === 3) {
      const hello: unknown[] = ["HELLO", 3]
      if (options.password) hello.push("AUTH", options.username ?? "default", options.password)
      if (options.clientName) hello.push("SETNAME", options.clientName)
      await this.rawCommand(hello)
    } else {
      if (options.password) await this.rawCommand(options.username ? ["AUTH", options.username, options.password] : ["AUTH", options.password])
      if (options.clientName) await this.rawCommand(["CLIENT", "SETNAME", options.clientName])
    }
    if (options.database) await this.rawCommand(["SELECT", options.database])
  }

  /** Sends a command and resolves with the raw RESP value. */
  async rawCommand(args: readonly unknown[]): Promise<RespValue> {
    if (!this.readyFlag || !this.socket) await this.ensureConnected()
    return this.write(args) as Promise<RespValue>
  }

  async command<T = unknown>(args: readonly unknown[]): Promise<T> {
    const value = await this.rawCommand(args)
    return toPlain(value) as T
  }

  /** Sends a command without waiting for the reply (fire and forget). */
  send(args: readonly unknown[]): void {
    this.socket?.write(encodeCommand(args))
  }

  private write(args: readonly unknown[]): Promise<unknown> {
    const socket = this.socket
    if (!socket) return Promise.reject(new DbError({ code: "REDIS_NOT_CONNECTED", category: "connection", message: "not connected" }))
    const name = String(args[0] ?? "?").toUpperCase()
    return new Promise((resolve, reject) => {
      const entry: PendingCommand = { resolve, reject, command: name }
      if (this.options.commandTimeoutMs && this.options.commandTimeoutMs > 0) {
        entry.timer = setTimeout(() => {
          const index = this.pending.indexOf(entry)
          if (index >= 0) this.pending.splice(index, 1)
          this.metrics.increment("redis.timeouts")
          reject(new DbError({ code: "REDIS_TIMEOUT", category: "timeout", message: `command ${name} timed out`, retryable: true }))
        }, this.options.commandTimeoutMs)
        entry.timer.unref?.()
      }
      this.pending.push(entry)
      this.metrics.increment("redis.commands")
      try {
        socket.write(encodeCommand(args))
      } catch (error) {
        const index = this.pending.indexOf(entry)
        if (index >= 0) this.pending.splice(index, 1)
        reject(DbError.from(error, { code: "REDIS_WRITE", category: "connection", driver: "redis" }))
      }
    })
  }

  private onData(chunk: Buffer): void {
    this.decoder.push(chunk)
    for (;;) {
      const value = this.decoder.next()
      if (value === undefined) return
      if (isPush(value)) {
        this.dispatchPush(value.push)
        continue
      }
      if (Array.isArray(value) && typeof value[0] === "string" && ["message", "pmessage"].includes(value[0])) {
        this.dispatchPush(value)
        continue
      }
      if (Array.isArray(value) && typeof value[0] === "string" && ["subscribe", "unsubscribe"].includes(value[0])) {
        this.dispatchPush(value)
      }
      const entry = this.pending.shift()
      if (!entry) {
        this.emit("unexpected", value)
        continue
      }
      if (entry.timer) clearTimeout(entry.timer)
      if (isRespError(value)) {
        this.metrics.increment("redis.errors")
        entry.reject(new DbError({ code: value.code, category: classifyRedisCode(value.code), message: value.message, driver: "redis" }))
        continue
      }
      entry.resolve(value)
    }
  }

  private dispatchPush(values: RespValue[]): void {
    const kind = String(values[0])
    if (kind === "message") {
      const channel = String(values[1])
      const payload = String(values[2] ?? "")
      for (const subscriber of this.subscribers.get(channel) ?? []) subscriber({ channel, payload })
      this.emit("message", { channel, payload })
      return
    }
    if (kind === "pmessage") {
      const pattern = String(values[1])
      const channel = String(values[2])
      const payload = String(values[3] ?? "")
      for (const subscriber of this.subscribers.get(pattern) ?? []) subscriber({ channel, payload, pattern })
      return
    }
    if (kind === "subscribe" || kind === "unsubscribe") {
      this.emit(kind, String(values[1]))
    }
  }

  private onSocketError(error: Error): void {
    this.lastError = error
    this.metrics.increment("redis.socketErrors")
    this.emit("connectionError", DbError.from(error, { code: "REDIS_SOCKET", category: "connection", driver: "redis" }))
  }

  private onSocketClose(): void {
    const wasReady = this.readyFlag
    this.readyFlag = false
    this.socket = undefined
    const error = new DbError({ code: "REDIS_CONNECTION_CLOSED", category: "connection", message: "connection closed", retryable: true, cause: this.lastError })
    for (const entry of this.pending.splice(0)) {
      if (entry.timer) clearTimeout(entry.timer)
      entry.reject(error)
    }
    if (this.closing || !wasReady) return
    this.emit("close")
    const delay = this.reconnectDelay
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.options.maxReconnectDelayMs ?? 5_000)
    setTimeout(() => {
      if (this.closing) return
      void this.ensureConnected().catch((caught: unknown) => this.emit("reconnectError", caught))
    }, delay).unref?.()
  }

  async ping(): Promise<string> {
    return this.command<string>(["PING"])
  }

  async get(key: string): Promise<string | null> {
    return this.command<string | null>(["GET", key])
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.get(key)
    if (raw === null) return null
    try {
      return JSON.parse(raw) as T
    } catch {
      return null
    }
  }

  async set(key: string, value: unknown, options: { ex?: number; px?: number; nx?: boolean; xx?: boolean; keepttl?: boolean } = {}): Promise<"OK" | null> {
    const args: unknown[] = ["SET", key, value]
    if (options.ex !== undefined) args.push("EX", options.ex)
    if (options.px !== undefined) args.push("PX", options.px)
    if (options.nx) args.push("NX")
    if (options.xx) args.push("XX")
    if (options.keepttl) args.push("KEEPTTL")
    return this.command<"OK" | null>(args)
  }

  async setex(key: string, seconds: number, value: unknown): Promise<"OK"> {
    return this.command<"OK">(["SETEX", key, seconds, value])
  }

  async del(...keys: string[]): Promise<number> {
    return this.command<number>(["DEL", ...keys])
  }

  async exists(...keys: string[]): Promise<number> {
    return this.command<number>(["EXISTS", ...keys])
  }

  async expire(key: string, seconds: number): Promise<number> {
    return this.command<number>(["EXPIRE", key, seconds])
  }

  async ttl(key: string): Promise<number> {
    return this.command<number>(["TTL", key])
  }

  async incr(key: string, by = 1): Promise<number> {
    return this.command<number>(by === 1 ? ["INCR", key] : ["INCRBY", key, by])
  }

  async mget(...keys: string[]): Promise<(string | null)[]> {
    return this.command<(string | null)[]>(["MGET", ...keys])
  }

  async hget(key: string, field: string): Promise<string | null> {
    return this.command<string | null>(["HGET", key, field])
  }

  async hset(key: string, values: Record<string, unknown>): Promise<number> {
    const args: unknown[] = ["HSET", key]
    for (const [field, value] of Object.entries(values)) args.push(field, value)
    return this.command<number>(args)
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    const value = await this.rawCommand(["HGETALL", key])
    if (Array.isArray(value)) {
      const object: Record<string, string> = {}
      for (let index = 0; index + 1 < value.length; index += 2) object[String(value[index])] = String(value[index + 1] ?? "")
      return object
    }
    return toPlain(value) as Record<string, string>
  }

  async lpush(key: string, ...values: unknown[]): Promise<number> {
    return this.command<number>(["LPUSH", key, ...values])
  }

  async rpush(key: string, ...values: unknown[]): Promise<number> {
    return this.command<number>(["RPUSH", key, ...values])
  }

  async lrange(key: string, start = 0, stop = -1): Promise<string[]> {
    return this.command<string[]>(["LRANGE", key, start, stop])
  }

  async sadd(key: string, ...members: unknown[]): Promise<number> {
    return this.command<number>(["SADD", key, ...members])
  }

  async smembers(key: string): Promise<string[]> {
    return this.command<string[]>(["SMEMBERS", key])
  }

  async zadd(key: string, entries: { score: number; member: unknown }[]): Promise<number> {
    const args: unknown[] = ["ZADD", key]
    for (const entry of entries) args.push(entry.score, entry.member)
    return this.command<number>(args)
  }

  async zrange(key: string, start: number, stop: number): Promise<string[]> {
    return this.command<string[]>(["ZRANGE", key, start, stop])
  }

  async keys(pattern = "*"): Promise<string[]> {
    return this.command<string[]>(["KEYS", pattern])
  }

  async scan(cursor = "0", options: { match?: string; count?: number } = {}): Promise<[string, string[]]> {
    const args: unknown[] = ["SCAN", cursor]
    if (options.match) args.push("MATCH", options.match)
    if (options.count) args.push("COUNT", options.count)
    return this.command<[string, string[]]>(args)
  }

  /** Batches commands into one round trip. */
  pipeline(): RedisPipeline {
    return new RedisPipeline(this, false)
  }

  /** Wraps commands in MULTI/EXEC. */
  multi(): RedisPipeline {
    return new RedisPipeline(this, true)
  }

  async subscribe(channels: string | string[], handler: RedisSubscriber): Promise<() => Promise<void>> {
    const list = Array.isArray(channels) ? channels : [channels]
    for (const channel of list) {
      let set = this.subscribers.get(channel)
      if (!set) {
        set = new Set()
        this.subscribers.set(channel, set)
      }
      set.add(handler)
    }
    await this.rawCommand(["SUBSCRIBE", ...list])
    return async () => {
      for (const channel of list) {
        const set = this.subscribers.get(channel)
        set?.delete(handler)
        if (set && set.size === 0) this.subscribers.delete(channel)
      }
      await this.rawCommand(["UNSUBSCRIBE", ...list])
    }
  }

  async psubscribe(patterns: string | string[], handler: RedisSubscriber): Promise<() => Promise<void>> {
    const list = Array.isArray(patterns) ? patterns : [patterns]
    for (const pattern of list) {
      let set = this.subscribers.get(pattern)
      if (!set) {
        set = new Set()
        this.subscribers.set(pattern, set)
      }
      set.add(handler)
    }
    await this.rawCommand(["PSUBSCRIBE", ...list])
    return async () => {
      for (const pattern of list) this.subscribers.get(pattern)?.delete(handler)
      await this.rawCommand(["PUNSUBSCRIBE", ...list])
    }
  }

  async publish(channel: string, payload: unknown): Promise<number> {
    return this.command<number>(["PUBLISH", channel, payload])
  }

  async close(): Promise<void> {
    this.closing = true
    const socket = this.socket
    if (!socket) return
    try {
      socket.write(encodeCommand(["QUIT"]))
    } catch {
      void 0
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        socket.destroy()
        resolve()
      }, 300)
      timer.unref?.()
      socket.once("close", () => {
        clearTimeout(timer)
        resolve()
      })
      socket.end()
    })
  }
}

function isPush(value: RespValue): value is RespPush {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Array.isArray((value as RespPush).push)
}

function classifyRedisCode(code: string): "internal" | "conflict" | "auth" | "unsupported" | "connection" {
  if (code === "NOAUTH" || code === "WRONGPASS" || code === "NOPERM") return "auth"
  if (code === "BUSY" || code === "TRYAGAIN" || code === "LOADING") return "conflict"
  if (code === "MASTERDOWN" || code === "CLUSTERDOWN") return "connection"
  if (code === "ERR" && /unknown command/i.test(code)) return "unsupported"
  return "internal"
}

export class RedisPipeline {
  private readonly commands: unknown[][] = []

  constructor(
    private readonly client: RedisClient,
    private readonly transactional: boolean,
  ) {}

  add(args: readonly unknown[]): this {
    this.commands.push([...args])
    return this
  }

  get(key: string): this {
    return this.add(["GET", key])
  }

  set(key: string, value: unknown): this {
    return this.add(["SET", key, value])
  }

  del(...keys: string[]): this {
    return this.add(["DEL", ...keys])
  }

  incr(key: string): this {
    return this.add(["INCR", key])
  }

  get length(): number {
    return this.commands.length
  }

  async exec(): Promise<unknown[]> {
    const commands = this.commands.splice(0)
    if (!this.transactional) {
      const results = await Promise.all(commands.map((args) => this.client.rawCommand(args)))
      return results.map(toPlain)
    }
    await this.client.rawCommand(["MULTI"])
    for (const args of commands) await this.client.rawCommand(args)
    const exec = await this.client.rawCommand(["EXEC"])
    return Array.isArray(exec) ? exec.map(toPlain) : []
  }
}
