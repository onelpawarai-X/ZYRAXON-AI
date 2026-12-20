// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createHash } from "node:crypto"
import { EventEmitter } from "node:events"
import { connect as netConnect, type Socket } from "node:net"
import { connect as tlsConnect, type TLSSocket } from "node:tls"
import { DbError, classifySqlState } from "@zyraxon-ai/own-db"
import {
  Reader,
  bindMessage,
  decodeValue,
  describeMessage,
  executeMessage,
  md5Password,
  parseAuthentication,
  parseDataRow,
  parseErrorResponse,
  parseMessage,
  parseNotification,
  parseParameterStatus,
  parseRowDescription,
  passwordMessage,
  queryMessage,
  saslInitialResponse,
  saslResponse,
  scramClientFinal,
  scramClientFirst,
  startupMessage,
  syncMessage,
  terminateMessage,
  verifyScramFinal,
  type Field,
  type Notification,
  type PgErrorFields,
  type ScramClientState,
} from "./protocol.ts"

export interface PostgresConnectionOptions {
  host: string
  port: number
  user: string
  password?: string
  database?: string
  ssl?: boolean | { ca?: string; rejectUnauthorized?: boolean }
  applicationName?: string
  connectTimeoutMs?: number
  statementTimeoutMs?: number
  bigIntAsString?: boolean
  onNotice?: (fields: PgErrorFields) => void
}

export interface PgQueryResult {
  rows: Record<string, unknown>[]
  fields: Field[]
  command: string
  rowCount: number
}

interface BackendMessage {
  type: string
  payload: Buffer
}

/** Collects backend messages and hands them to a single consumer in order. */
class MessageCollector {
  private readonly queue: BackendMessage[] = []
  private waiter: ((message: BackendMessage) => void) | undefined
  private closed = false

  push(message: BackendMessage): void {
    if (this.waiter) {
      const resolve = this.waiter
      this.waiter = undefined
      resolve(message)
      return
    }
    this.queue.push(message)
  }

  next(): Promise<BackendMessage> {
    const queued = this.queue.shift()
    if (queued) return Promise.resolve(queued)
    if (this.closed) return Promise.reject(new DbError({ code: "PG_CLOSED", category: "connection", message: "connection closed" }))
    return new Promise((resolve) => {
      this.waiter = resolve
    })
  }

  close(): void {
    this.closed = true
    if (this.waiter) {
      const resolve = this.waiter
      this.waiter = undefined
      resolve({ type: "!", payload: Buffer.alloc(0) })
    }
  }
}

export interface PgNotification extends Notification {}

/**
 * One PostgreSQL protocol connection. Queries are serialised because the
 * protocol is strictly ordered; use the pool for concurrency.
 */
export class PgConnection extends EventEmitter {
  private buffer: Buffer = Buffer.alloc(0)
  private collector: MessageCollector | undefined
  private chain: Promise<unknown> = Promise.resolve()
  private readonly prepared = new Set<string>()
  private closed = false
  private brokenFlag = false
  private readonly parameters = new Map<string, string>()
  backendProcessId = 0
  backendSecret = 0

  private constructor(
    private readonly socket: Socket | TLSSocket,
    private readonly options: PostgresConnectionOptions,
  ) {
    super()
    socket.on("data", (chunk: Buffer) => this.onData(chunk))
    socket.on("error", (error) => this.fail(error))
    socket.on("close", () => {
      this.brokenFlag = true
      this.collector?.close()
    })
  }

  static async connect(options: PostgresConnectionOptions): Promise<PgConnection> {
    const socket = await openSocket(options)
    const connection = new PgConnection(socket, options)
    try {
      await connection.startup()
      return connection
    } catch (error) {
      socket.destroy()
      throw DbError.from(error, { driver: "postgres" })
    }
  }

  get isBroken(): boolean {
    return this.brokenFlag || this.closed
  }

  get serverParameters(): Record<string, string> {
    return Object.fromEntries(this.parameters)
  }

  async query(text: string, params: readonly unknown[] = []): Promise<PgQueryResult[]> {
    if (this.isBroken) throw new DbError({ code: "PG_CONNECTION_CLOSED", category: "connection", message: "connection is closed" })
    const run = this.chain.then(() => this.execute(text, params))
    this.chain = run.catch(() => undefined)
    return run
  }

  async listen(channel: string, listener: (notification: PgNotification) => void): Promise<() => Promise<void>> {
    await this.query(`LISTEN ${quoteChannel(channel)}`)
    const handler = (notification: PgNotification) => {
      if (notification.channel === channel) listener(notification)
    }
    this.on("notification", handler)
    return async () => {
      this.off("notification", handler)
      await this.query(`UNLISTEN ${quoteChannel(channel)}`)
    }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    try {
      this.socket.write(terminateMessage())
    } catch {
      void 0
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.socket.destroy()
        resolve()
      }, 500)
      timer.unref?.()
      this.socket.once("close", () => {
        clearTimeout(timer)
        resolve()
      })
      this.socket.end()
    })
  }

  private async startup(): Promise<void> {
    const fields: Record<string, string> = {
      user: this.options.user,
      database: this.options.database ?? this.options.user,
      client_encoding: "UTF8",
      application_name: this.options.applicationName ?? "zyraxon-own-postgres",
    }
    if (this.options.statementTimeoutMs) fields.options = `-c statement_timeout=${Math.floor(this.options.statementTimeoutMs)}`
    this.socket.write(startupMessage(fields))

    const collector = this.beginCollector()
    let scram: ScramClientState | undefined
    for (;;) {
      const message = await collector.next()
      if (message.type === "R") {
        const auth = parseAuthentication(message.payload)
        if (auth.code === 0) continue
        if (auth.code === 3) {
          this.requirePassword()
          this.socket.write(passwordMessage(this.options.password!))
          continue
        }
        if (auth.code === 5) {
          this.requirePassword()
          this.socket.write(passwordMessage(md5Password(this.options.user, this.options.password!, auth.salt!)))
          continue
        }
        if (auth.code === 10) {
          if (!auth.mechanisms?.includes("SCRAM-SHA-256")) {
            throw new DbError({ code: "PG_SASL_UNSUPPORTED", category: "auth", message: `unsupported SASL mechanisms: ${auth.mechanisms?.join(", ")}` })
          }
          this.requirePassword()
          const first = scramClientFirst(this.options.user)
          scram = first.state
          this.socket.write(saslInitialResponse("SCRAM-SHA-256", first.message))
          continue
        }
        if (auth.code === 11) {
          if (!scram) throw new DbError({ code: "PG_SASL_STATE", category: "protocol", message: "unexpected SASL continue" })
          const final = scramClientFinal(scram, auth.data!.toString("utf8"), this.options.password ?? "")
          this.socket.write(saslResponse(final.message))
          continue
        }
        if (auth.code === 12) {
          const serverFinal = auth.data!.toString("utf8")
          if (scram && !verifyScramFinal(scram, serverFinal)) {
            throw new DbError({ code: "PG_SASL_VERIFY", category: "auth", message: "SCRAM server signature verification failed" })
          }
          continue
        }
        throw new DbError({ code: "PG_AUTH_UNSUPPORTED", category: "auth", message: `unsupported authentication request ${auth.code}` })
      }
      if (message.type === "S") {
        const [key, value] = parseParameterStatus(message.payload)
        this.parameters.set(key, value)
        continue
      }
      if (message.type === "K") {
        const reader = new Reader(message.payload)
        this.backendProcessId = reader.int32()
        this.backendSecret = reader.int32()
        continue
      }
      if (message.type === "N") {
        this.options.onNotice?.(parseErrorResponse(message.payload))
        continue
      }
      if (message.type === "E") throw this.toError(parseErrorResponse(message.payload))
      if (message.type === "Z") {
        this.collector = undefined
        return
      }
      if (message.type === "!") throw new DbError({ code: "PG_CONNECTION_CLOSED", category: "connection", message: "connection closed during startup" })
    }
  }

  private requirePassword(): void {
    if (!this.options.password) {
      throw new DbError({ code: "PG_PASSWORD_REQUIRED", category: "auth", message: "server requested a password but none was configured" })
    }
  }

  private async execute(text: string, params: readonly unknown[]): Promise<PgQueryResult[]> {
    const collector = this.beginCollector()
    if (params.length === 0) {
      this.socket.write(queryMessage(text))
    } else {
      const name = this.statementName(text)
      const chunks: Buffer[] = []
      if (!this.prepared.has(name)) {
        chunks.push(parseMessage(name, text))
        this.prepared.add(name)
      }
      chunks.push(bindMessage("", name, params), describeMessage("P", ""), executeMessage("", 0), syncMessage())
      this.socket.write(Buffer.concat(chunks))
    }

    const results: PgQueryResult[] = []
    let fields: Field[] | undefined
    let rows: Record<string, unknown>[] = []
    let command = ""
    let rowCount = 0
    let error: DbError | undefined

    for (;;) {
      const message = await collector.next()
      if (message.type === "T") {
        if (fields) results.push({ rows, fields, command, rowCount })
        fields = parseRowDescription(message.payload)
        rows = []
        command = ""
        rowCount = 0
        continue
      }
      if (message.type === "D") {
        const values = parseDataRow(message.payload)
        const row: Record<string, unknown> = {}
        fields?.forEach((field, index) => {
          row[field.name] = decodeValue(values[index] ?? null, field.dataTypeOid, { bigIntAsString: this.options.bigIntAsString })
        })
        rows.push(row)
        continue
      }
      if (message.type === "C") {
        const reader = new Reader(message.payload)
        const tag = reader.cstring()
        command = tag.split(" ")[0] ?? ""
        const parts = tag.split(" ")
        rowCount = Number(parts[parts.length - 1] ?? 0) || rows.length
        if (fields) {
          results.push({ rows, fields, command, rowCount })
          fields = undefined
          rows = []
          rowCount = 0
        }
        continue
      }
      if (message.type === "E") {
        error = this.toError(parseErrorResponse(message.payload))
        continue
      }
      if (message.type === "N") {
        this.options.onNotice?.(parseErrorResponse(message.payload))
        continue
      }
      if (message.type === "G") {
        error = new DbError({ code: "PG_COPY_UNSUPPORTED", category: "unsupported", message: "COPY FROM STDIN is not supported by own-postgres" })
        continue
      }
      if (message.type === "I") {
        command = "EMPTY"
        continue
      }
      if (message.type === "Z") {
        this.collector = undefined
        if (error) throw error
        if (results.length === 0 && command !== "EMPTY") results.push({ rows, fields: [], command, rowCount })
        return results
      }
      if (message.type === "!") {
        this.collector = undefined
        throw new DbError({ code: "PG_CONNECTION_CLOSED", category: "connection", message: "connection closed during query" })
      }
    }
  }

  private statementName(sql: string): string {
    return `zyraxon_${createHash("sha1").update(sql).digest("hex").slice(0, 16)}`
  }

  private beginCollector(): MessageCollector {
    const collector = new MessageCollector()
    this.collector = collector
    return collector
  }

  private onData(chunk: Buffer): void {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk])
    for (;;) {
      if (this.buffer.length < 5) return
      const type = String.fromCharCode(this.buffer[0]!)
      const length = this.buffer.readInt32BE(1)
      if (length < 4) {
        this.fail(new DbError({ code: "PG_PROTOCOL", category: "protocol", message: `invalid message length ${length}` }))
        return
      }
      if (this.buffer.length < 1 + length) return
      const payload = this.buffer.subarray(5, 1 + length)
      this.buffer = this.buffer.subarray(1 + length)
      if (type === "A") {
        this.emit("notification", parseNotification(payload))
        continue
      }
      if (type === "S") {
        const [key, value] = parseParameterStatus(payload)
        this.parameters.set(key, value)
        continue
      }
      if (type === "N") {
        this.options.onNotice?.(parseErrorResponse(payload))
        continue
      }
      if (!this.collector) {
        if (type === "E") this.emit("error", this.toError(parseErrorResponse(payload)))
        continue
      }
      this.collector.push({ type, payload })
    }
  }

  private fail(error: Error): void {
    this.brokenFlag = true
    const dbError = DbError.from(error, { code: "PG_SOCKET", category: "connection", driver: "postgres" })
    this.collector?.close()
    this.emit("connectionError", dbError)
  }

  private toError(fields: PgErrorFields): DbError {
    const classification = fields.code ? classifySqlState(fields.code) : undefined
    return new DbError({
      code: fields.code ?? "PG_ERROR",
      category: classification?.category ?? "internal",
      message: fields.message ?? "unknown PostgreSQL error",
      detail: fields.detail,
      hint: fields.hint,
      driver: "postgres",
      retryable: classification?.retryable,
      details: {
        severity: fields.severity,
        position: fields.position,
        where: fields.where,
        schema: fields.schema,
        table: fields.table,
        column: fields.column,
        constraint: fields.constraint,
        routine: fields.routine,
      },
    })
  }
}

function quoteChannel(channel: string): string {
  return `"${channel.replace(/"/g, '""')}"`
}

async function openSocket(options: PostgresConnectionOptions): Promise<Socket | TLSSocket> {
  const timeout = options.connectTimeoutMs ?? 10_000
  const socket = await new Promise<Socket>((resolve, reject) => {
    const plain = netConnect({ host: options.host, port: options.port })
    const timer = setTimeout(() => {
      plain.destroy()
      reject(new DbError({ code: "PG_CONNECT_TIMEOUT", category: "timeout", message: `connection to ${options.host}:${options.port} timed out after ${timeout}ms` }))
    }, timeout)
    timer.unref?.()
    plain.once("connect", () => {
      clearTimeout(timer)
      plain.setNoDelay(true)
      resolve(plain)
    })
    plain.once("error", (error) => {
      clearTimeout(timer)
      reject(DbError.from(error, { code: "PG_CONNECT", category: "connection", driver: "postgres" }))
    })
  })
  if (!options.ssl) return socket

  return new Promise<TLSSocket>((resolve, reject) => {
    socket.once("data", (data: Buffer) => {
      if (data[0] !== 0x53) {
        socket.destroy()
        reject(new DbError({ code: "PG_SSL_UNSUPPORTED", category: "auth", message: "server does not support SSL" }))
        return
      }
      const tlsOptions = typeof options.ssl === "object" ? { socket, servername: options.host, ...options.ssl } : { socket, servername: options.host }
      const secureSocket = tlsConnect(tlsOptions, () => resolve(secureSocket))
      secureSocket.once("error", (error: Error) => reject(DbError.from(error, { code: "PG_TLS", category: "connection" })))
    })
    const request = Buffer.allocUnsafe(8)
    request.writeInt32BE(8, 0)
    request.writeInt32BE(80877103, 4)
    socket.write(request)
  })
}
