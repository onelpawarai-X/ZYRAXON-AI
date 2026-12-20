// Copyright (c) 2026 onelpawarai. All rights reserved.

import { EventEmitter } from "node:events"
import { connect as netConnect, type Socket } from "node:net"
import { connect as tlsConnect, type TLSSocket } from "node:tls"
import { publicEncrypt, constants as cryptoConstants } from "node:crypto"
import { DbError, classifyMysqlError } from "@zyraxon-ai/own-db"
import {
  CLIENT,
  COMMAND,
  PacketReader,
  PacketWriter,
  authResponse,
  defaultCapabilities,
  encodeExecuteParams,
  handshakeResponse,
  isEofPacket,
  isErrPacket,
  isLocalInfilePacket,
  isOkPacket,
  parseBinaryRow,
  parseColumnDefinition,
  parseErr,
  parseHandshake,
  parseOk,
  parseTextRow,
  writePacket,
  type ColumnDefinition,
  type Handshake,
  type OkPacket,
} from "./protocol.ts"

export interface MysqlConnectionOptions {
  host: string
  port: number
  user: string
  password?: string
  database?: string
  ssl?: boolean | { ca?: string; rejectUnauthorized?: boolean }
  connectTimeoutMs?: number
  characterSet?: number
  maxPacketSize?: number
  rowsAsArray?: boolean
  bigIntAsString?: boolean
}

export interface MysqlResultSet {
  rows: Record<string, unknown>[]
  fields: ColumnDefinition[]
  affectedRows: number
  insertId: number | bigint
  warnings: number
  info?: string
  command: string
}

interface PreparedStatement {
  id: number
  paramCount: number
  columns: ColumnDefinition[]
}

/**
 * One MySQL protocol connection. Commands are serialised because MySQL
 * responses are strictly ordered; use the pool for concurrency.
 */
export class MysqlConnection extends EventEmitter {
  private buffer: Buffer = Buffer.alloc(0)
  private packets: Buffer[] = []
  private packetWaiter: { resolve: (packet: Buffer) => void; reject: (error: unknown) => void } | undefined
  private chain: Promise<unknown> = Promise.resolve()
  private readonly prepared = new Map<string, PreparedStatement>()
  private sequence = 0
  private closed = false
  private brokenFlag = false
  handshake!: Handshake

  private constructor(
    private socket: Socket | TLSSocket,
    private readonly options: MysqlConnectionOptions,
  ) {
    super()
    this.attach(socket)
  }

  static async connect(options: MysqlConnectionOptions): Promise<MysqlConnection> {
    const socket = await openSocket(options)
    const connection = new MysqlConnection(socket, options)
    try {
      await connection.handshakeAndAuthenticate()
      return connection
    } catch (error) {
      socket.destroy()
      throw DbError.from(error, { driver: "mysql" })
    }
  }

  get isBroken(): boolean {
    return this.brokenFlag || this.closed
  }

  async query(sql: string): Promise<MysqlResultSet[]> {
    return this.enqueue(async () => {
      this.sequence = 0
      this.socket.write(writePacket(this.sequence++, new PacketWriter().int1(COMMAND.query).bytes(Buffer.from(sql, "utf8")).build()))
      return this.readResultSets(false)
    })
  }

  async execute(sql: string, params: readonly unknown[] = []): Promise<MysqlResultSet[]> {
    if (params.length === 0) return this.query(sql)
    return this.enqueue(async () => {
      const statement = await this.prepare(sql)
      return this.runPrepared(statement, params)
    })
  }

  async ping(): Promise<void> {
    await this.enqueue(async () => {
      this.sequence = 0
      this.socket.write(writePacket(this.sequence++, Buffer.from([COMMAND.ping])))
      const packet = await this.nextPacket()
      if (isErrPacket(packet)) throw this.toError(packet)
      if (!isOkPacket(packet)) throw new DbError({ code: "MYSQL_PROTOCOL", category: "protocol", message: "unexpected PING response" })
    })
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    try {
      this.sequence = 0
      this.socket.write(writePacket(this.sequence++, Buffer.from([COMMAND.quit])))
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

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    if (this.isBroken) return Promise.reject(new DbError({ code: "MYSQL_CONNECTION_CLOSED", category: "connection", message: "connection is closed" }))
    const run = this.chain.then(fn)
    this.chain = run.catch(() => undefined)
    return run
  }

  private async handshakeAndAuthenticate(): Promise<void> {
    const first = await this.nextPacket()
    if (isErrPacket(first)) throw this.toError(first)
    this.handshake = parseHandshake(first)
    if (this.handshake.protocolVersion !== 10) {
      throw new DbError({ code: "MYSQL_PROTOCOL_VERSION", category: "protocol", message: `unsupported protocol version ${this.handshake.protocolVersion}` })
    }

    let secure = false
    if (this.options.ssl) {
      const request = new PacketWriter().int4(defaultCapabilities() | CLIENT.ssl).int4(this.options.maxPacketSize ?? 16 * 1024 * 1024).int1(this.options.characterSet ?? 45)
      request.bytes(Buffer.alloc(23))
      this.sequence = 1
      this.socket.write(writePacket(this.sequence++, request.build()))
      this.socket = await upgradeToTls(this.socket, this.options)
      this.attach(this.socket)
      secure = true
    }

    const response = handshakeResponse({
      user: this.options.user,
      password: this.options.password,
      database: this.options.database,
      authPluginName: this.handshake.authPluginName,
      authPluginData: this.handshake.authPluginData,
      capabilities: defaultCapabilities() | (this.options.ssl ? CLIENT.ssl : 0),
      characterSet: this.options.characterSet,
      maxPacketSize: this.options.maxPacketSize,
    })
    if (!secure) this.sequence = 1
    this.socket.write(writePacket(this.sequence++, response.payload))

    for (;;) {
      const packet = await this.nextPacket()
      if (isOkPacket(packet)) return
      if (isErrPacket(packet)) throw this.toError(packet)
      if (packet[0] === 0xfe) {
        const reader = new PacketReader(packet)
        reader.int1()
        const plugin = reader.nullTerminated()
        const data = reader.rest()
        const token = authResponse(plugin, this.options.password ?? "", data)
        this.socket.write(writePacket(this.sequence++, token))
        continue
      }
      if (packet[0] === 0x01) {
        const status = packet[1]
        if (status === 0x03) continue
        if (status === 0x04) {
          if (secure) {
            this.socket.write(writePacket(this.sequence++, Buffer.concat([Buffer.from(this.options.password ?? "", "utf8"), Buffer.from([0])])))
            continue
          }
          this.socket.write(writePacket(this.sequence++, Buffer.from([0x02])))
          const keyPacket = await this.nextPacket()
          const pem = keyPacket.subarray(1).toString("utf8")
          this.socket.write(writePacket(this.sequence++, encryptPassword(this.options.password ?? "", this.handshake.authPluginData, pem)))
          continue
        }
      }
      throw new DbError({ code: "MYSQL_AUTH_UNEXPECTED", category: "auth", message: `unexpected auth packet 0x${packet[0]!.toString(16)}` })
    }
  }

  private async prepare(sql: string): Promise<PreparedStatement> {
    const cached = this.prepared.get(sql)
    if (cached) return cached
    this.sequence = 0
    this.socket.write(writePacket(this.sequence++, new PacketWriter().int1(COMMAND.stmtPrepare).bytes(Buffer.from(sql, "utf8")).build()))
    const header = await this.nextPacket()
    if (isErrPacket(header)) throw this.toError(header)
    const reader = new PacketReader(header)
    const status = reader.int1()
    if (status !== 0x00) throw new DbError({ code: "MYSQL_PREPARE", category: "protocol", message: `unexpected prepare response 0x${status.toString(16)}` })
    const id = reader.int4()
    const columnCount = reader.int2()
    const paramCount = reader.int2()
    for (let index = 0; index < paramCount; index += 1) await this.nextPacket()
    if (paramCount > 0) await this.nextPacket() // EOF
    const columns: ColumnDefinition[] = []
    for (let index = 0; index < columnCount; index += 1) columns.push(parseColumnDefinition(await this.nextPacket()))
    if (columnCount > 0) await this.nextPacket() // EOF
    const statement: PreparedStatement = { id, paramCount, columns }
    this.prepared.set(sql, statement)
    return statement
  }

  private async runPrepared(statement: PreparedStatement, params: readonly unknown[]): Promise<MysqlResultSet[]> {
    if (params.length !== statement.paramCount) {
      throw new DbError({
        code: "MYSQL_PARAM_COUNT",
        category: "internal",
        message: `statement expects ${statement.paramCount} parameters but received ${params.length}`,
      })
    }
    const encoded = encodeExecuteParams(params)
    const writer = new PacketWriter().int1(COMMAND.stmtExecute).int4(statement.id).int1(0).int4(1)
    const nullBitmap = Buffer.alloc(Math.floor((params.length + 7) / 8))
    params.forEach((param, index) => {
      if (param === null || param === undefined) nullBitmap[index >> 3]! |= 1 << (index & 7)
    })
    writer.bytes(nullBitmap)
    writer.int1(1)
    writer.bytes(encoded.types)
    writer.bytes(encoded.values)
    this.sequence = 0
    this.socket.write(writePacket(this.sequence++, writer.build()))
    return this.readResultSets(true, statement.columns)
  }

  private async readResultSets(binary: boolean, preparedColumns?: ColumnDefinition[]): Promise<MysqlResultSet[]> {
    const results: MysqlResultSet[] = []
    for (;;) {
      const packet = await this.nextPacket()
      if (isOkPacket(packet)) {
        const ok = parseOk(packet)
        results.push(this.toResult([], [], ok, "OK"))
        if ((ok.statusFlags & 0x0008) === 0) return results
        continue
      }
      if (isErrPacket(packet)) throw this.toError(packet)
      if (isLocalInfilePacket(packet)) {
        this.socket.write(writePacket(this.sequence++, Buffer.alloc(0)))
        throw new DbError({ code: "MYSQL_LOCAL_INFILE", category: "unsupported", message: "LOCAL INFILE is not supported by own-mysql" })
      }
      const reader = new PacketReader(packet)
      const columnCount = Number(reader.lenencInt() ?? 0)
      const fields: ColumnDefinition[] = []
      for (let index = 0; index < columnCount; index += 1) fields.push(parseColumnDefinition(await this.nextPacket()))
      if (columnCount > 0) {
        const terminator = await this.nextPacket()
        if (isErrPacket(terminator)) throw this.toError(terminator)
      }
      const rows: Record<string, unknown>[] = []
      let ok: OkPacket | undefined
      let statusFlags = 0x0002
      for (;;) {
        const rowPacket = await this.nextPacket()
        if (isErrPacket(rowPacket)) throw this.toError(rowPacket)
        if (isEofPacket(rowPacket) || (rowPacket[0] === 0xfe && rowPacket.length >= 7)) {
          if (rowPacket[0] === 0xfe && rowPacket.length >= 7) {
            ok = parseOk(rowPacket)
            statusFlags = ok.statusFlags
          } else if (rowPacket.length >= 5) {
            statusFlags = rowPacket.readUInt16LE(3)
          }
          break
        }
        if (binary) {
          const values = parseBinaryRow(rowPacket, fields)
          rows.push(this.toObject(fields, values))
        } else {
          const values = parseTextRow(rowPacket, columnCount)
          rows.push(this.toObject(fields, values.map((value, index) => castTextValue(value, fields[index]!))))
        }
      }
      const result: MysqlResultSet = {
        rows,
        fields: preparedColumns && preparedColumns.length > 0 && fields.length === 0 ? preparedColumns : fields,
        affectedRows: ok ? Number(ok.affectedRows) : rows.length,
        insertId: ok ? Number(ok.lastInsertId) : 0,
        warnings: ok?.warnings ?? 0,
        info: ok?.info,
        command: "SELECT",
      }
      results.push(result)
      if ((statusFlags & 0x0008) === 0) return results
    }
  }

  private toObject(fields: ColumnDefinition[], values: unknown[]): Record<string, unknown> {
    if (this.options.rowsAsArray) return values as unknown as Record<string, unknown>
    const row: Record<string, unknown> = {}
    fields.forEach((field, index) => {
      row[field.name] = values[index] ?? null
    })
    return row
  }

  private toResult(rows: Record<string, unknown>[], fields: ColumnDefinition[], ok: OkPacket, command: string): MysqlResultSet {
    return {
      rows,
      fields,
      affectedRows: Number(ok.affectedRows),
      insertId: Number(ok.lastInsertId),
      warnings: ok.warnings,
      info: ok.info,
      command,
    }
  }

  private toError(packet: Buffer): DbError {
    const parsed = parseErr(packet)
    const classification = classifyMysqlError(parsed.errno, parsed.sqlState)
    return new DbError({
      code: parsed.sqlState ?? `ER_${parsed.errno}`,
      category: classification.category,
      message: parsed.message,
      driver: "mysql",
      retryable: classification.retryable,
      details: { errno: parsed.errno, sqlState: parsed.sqlState },
    })
  }

  private attach(socket: Socket | TLSSocket): void {
    socket.on("data", (chunk: Buffer) => this.onData(chunk))
    socket.on("error", (error: Error) => {
      this.brokenFlag = true
      const dbError = DbError.from(error, { code: "MYSQL_SOCKET", category: "connection", driver: "mysql" })
      const waiter = this.packetWaiter
      this.packetWaiter = undefined
      waiter?.reject(dbError)
      this.emit("connectionError", dbError)
    })
    socket.on("close", () => {
      this.brokenFlag = true
      const waiter = this.packetWaiter
      this.packetWaiter = undefined
      waiter?.reject(new DbError({ code: "MYSQL_CONNECTION_CLOSED", category: "connection", message: "connection closed" }))
    })
  }

  private onData(chunk: Buffer): void {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk])
    for (;;) {
      if (this.buffer.length < 4) return
      const length = this.buffer.readUIntLE(0, 3)
      if (this.buffer.length < 4 + length) return
      const payload = this.buffer.subarray(4, 4 + length)
      this.buffer = this.buffer.subarray(4 + length)
      if (this.packetWaiter) {
        const waiter = this.packetWaiter
        this.packetWaiter = undefined
        waiter.resolve(payload)
      } else {
        this.packets.push(payload)
      }
    }
  }

  private nextPacket(): Promise<Buffer> {
    const queued = this.packets.shift()
    if (queued) return Promise.resolve(queued)
    if (this.isBroken) return Promise.reject(new DbError({ code: "MYSQL_CONNECTION_CLOSED", category: "connection", message: "connection is closed" }))
    return new Promise((resolve, reject) => {
      this.packetWaiter = { resolve, reject }
    })
  }
}

function castTextValue(value: string | null, field: ColumnDefinition): unknown {
  if (value === null) return null
  switch (field.type) {
    case 0x01:
    case 0x02:
    case 0x03:
    case 0x09:
    case 0x0d:
      return Number(value)
    case 0x08:
      return Number(value)
    case 0x04:
    case 0x05:
      return Number(value)
    case 0x10:
      return value
    case 0xf5:
      try {
        return JSON.parse(value)
      } catch {
        return value
      }
    default:
      return value
  }
}

function encryptPassword(password: string, scramble: Buffer, pem: string): Buffer {
  const plain = Buffer.concat([Buffer.from(password, "utf8"), Buffer.from([0])])
  const masked = Buffer.alloc(plain.length)
  for (let index = 0; index < plain.length; index += 1) masked[index] = plain[index]! ^ scramble[index % scramble.length]!
  return publicEncrypt({ key: pem, padding: cryptoConstants.RSA_PKCS1_OAEP_PADDING }, masked)
}

async function openSocket(options: MysqlConnectionOptions): Promise<Socket> {
  const timeout = options.connectTimeoutMs ?? 10_000
  return new Promise<Socket>((resolve, reject) => {
    const socket = netConnect({ host: options.host, port: options.port })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new DbError({ code: "MYSQL_CONNECT_TIMEOUT", category: "timeout", message: `connection to ${options.host}:${options.port} timed out` }))
    }, timeout)
    timer.unref?.()
    socket.once("connect", () => {
      clearTimeout(timer)
      socket.setNoDelay(true)
      resolve(socket)
    })
    socket.once("error", (error: Error) => {
      clearTimeout(timer)
      reject(DbError.from(error, { code: "MYSQL_CONNECT", category: "connection", driver: "mysql" }))
    })
  })
}

function upgradeToTls(socket: Socket, options: MysqlConnectionOptions): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const tlsOptions = typeof options.ssl === "object" ? { socket, servername: options.host, ...options.ssl } : { socket, servername: options.host }
    const secure = tlsConnect(tlsOptions, () => resolve(secure))
    secure.once("error", (error: Error) => reject(DbError.from(error, { code: "MYSQL_TLS", category: "connection" })))
  })
}
