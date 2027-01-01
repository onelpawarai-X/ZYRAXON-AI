// Copyright (c) 2027 onelpawarai. All rights reserved.

// Minimal MySQL server used to exercise the client over a real socket:
// handshake, native/caching_sha2 auth, COM_QUERY, COM_STMT_PREPARE/EXECUTE.

import { createServer, type Server, type Socket } from "node:net"
import { cachingSha2Password, nativePassword } from "../src/protocol.ts"

export interface FakeColumn {
  name: string
  type?: number
}

export interface FakeResponse {
  columns?: FakeColumn[]
  rows?: (string | number | null | Date)[][]
  affectedRows?: number
  insertId?: number
  error?: { errno: number; sqlState?: string; message: string }
  moreResults?: boolean
}

export interface FakeServerOptions {
  auth?: "mysql_native_password" | "caching_sha2_password"
  user?: string
  password?: string
  database?: string
  handler?: (sql: string, params: (unknown)[]) => FakeResponse | undefined
}

interface ClientState {
  socket: Socket
  buffer: Buffer
  authenticated: boolean
  scramble: Buffer
  statements: Map<number, { sql: string; columns: FakeColumn[]; paramCount: number }>
  nextStatementId: number
}

const frame = (sequence: number, payload: Buffer): Buffer => {
  const header = Buffer.allocUnsafe(4)
  header.writeUIntLE(payload.length, 0, 3)
  header.writeUInt8(sequence & 0xff, 3)
  return Buffer.concat([header, payload])
}

const lenencInt = (value: number): Buffer => {
  if (value < 251) return Buffer.from([value])
  if (value < 65536) return Buffer.from([0xfc, value & 0xff, value >> 8])
  if (value < 16777216) return Buffer.from([0xfd, value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff])
  const buffer = Buffer.allocUnsafe(9)
  buffer.writeUInt8(0xfe, 0)
  buffer.writeBigUInt64LE(BigInt(value), 1)
  return buffer
}

const lenencString = (value: string): Buffer => {
  const bytes = Buffer.from(value, "utf8")
  return Buffer.concat([lenencInt(bytes.length), bytes])
}

const okPacket = (affectedRows = 0, insertId = 0, statusFlags = 0x0002): Buffer =>
  Buffer.concat([Buffer.from([0x00]), lenencInt(affectedRows), lenencInt(insertId), Buffer.from([statusFlags & 0xff, statusFlags >> 8, 0, 0])])

const eofPacket = (statusFlags = 0x0002): Buffer => Buffer.from([0xfe, 0, 0, statusFlags & 0xff, statusFlags >> 8])

const errPacket = (errno: number, message: string, sqlState = "HY000"): Buffer =>
  Buffer.concat([Buffer.from([0xff]), Buffer.from([errno & 0xff, errno >> 8]), Buffer.from("#"), Buffer.from(sqlState, "utf8"), Buffer.from(message, "utf8")])

const columnDefinition = (column: FakeColumn): Buffer =>
  Buffer.concat([
    lenencString("def"),
    lenencString("app"),
    lenencString("t"),
    lenencString("t"),
    lenencString(column.name),
    lenencString(column.name),
    Buffer.from([0x0c]),
    Buffer.from([45, 0]),
    Buffer.from([255, 0, 0, 0]),
    Buffer.from([(column.type ?? 0xfd) & 0xff]),
    Buffer.from([0, 0]),
    Buffer.from([0]),
    Buffer.from([0, 0]),
  ])

function encodeTextValue(value: string | number | null | Date): Buffer {
  if (value === null) return Buffer.from([0xfb])
  if (value instanceof Date) return lenencString(value.toISOString().slice(0, 19).replace("T", " "))
  return lenencString(String(value))
}

function encodeBinaryValue(value: string | number | null | Date, type: number): Buffer {
  if (value === null) return Buffer.alloc(0)
  switch (type) {
    case 0x01:
      return Buffer.from([Number(value) & 0xff])
    case 0x02:
    case 0x0d: {
      const buffer = Buffer.allocUnsafe(2)
      buffer.writeUInt16LE(Number(value))
      return buffer
    }
    case 0x03:
    case 0x09: {
      const buffer = Buffer.allocUnsafe(4)
      buffer.writeUInt32LE(Number(value))
      return buffer
    }
    case 0x08: {
      const buffer = Buffer.allocUnsafe(8)
      buffer.writeBigInt64LE(BigInt(Number(value)))
      return buffer
    }
    case 0x05: {
      const buffer = Buffer.allocUnsafe(8)
      buffer.writeDoubleLE(Number(value))
      return buffer
    }
    case 0x0c: {
      const date = value instanceof Date ? value : new Date(String(value))
      const buffer = Buffer.allocUnsafe(12)
      buffer.writeUInt8(7, 0)
      buffer.writeUInt16LE(date.getUTCFullYear(), 1)
      buffer.writeUInt8(date.getUTCMonth() + 1, 3)
      buffer.writeUInt8(date.getUTCDate(), 4)
      buffer.writeUInt8(date.getUTCHours(), 5)
      buffer.writeUInt8(date.getUTCMinutes(), 6)
      buffer.writeUInt8(date.getUTCSeconds(), 7)
      return buffer.subarray(0, 8)
    }
    default:
      return lenencString(String(value))
  }
}

function binaryRow(values: (string | number | null | Date)[], columns: FakeColumn[]): Buffer {
  const bitmap = Buffer.alloc(Math.floor((columns.length + 7 + 2) / 8))
  values.forEach((value, index) => {
    if (value === null) bitmap[Math.floor((index + 2) / 8)]! |= 1 << ((index + 2) % 8)
  })
  const chunks: Buffer[] = [Buffer.from([0x00]), bitmap]
  values.forEach((value, index) => {
    if (value !== null) chunks.push(encodeBinaryValue(value, columns[index]?.type ?? 0xfd))
  })
  return Buffer.concat(chunks)
}

export class FakeMysqlServer {
  private server: Server | undefined
  private readonly clients = new Set<ClientState>()
  port = 0
  connections = 0
  queries: { sql: string; params: unknown[] }[] = []
  executed: { sql: string; params: unknown[] }[] = []

  constructor(private readonly options: FakeServerOptions = {}) {}

  async start(): Promise<number> {
    this.server = createServer((socket) => this.handle(socket))
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", () => resolve()))
    this.port = (this.server.address() as { port: number }).port
    return this.port
  }

  async stop(): Promise<void> {
    for (const client of this.clients) client.socket.destroy()
    this.clients.clear()
    if (this.server) await new Promise<void>((resolve) => this.server!.close(() => resolve()))
  }

  private handle(socket: Socket): void {
    this.connections += 1
    const state: ClientState = {
      socket,
      buffer: Buffer.alloc(0),
      authenticated: false,
      scramble: Buffer.from("12345678901234567890", "utf8"),
      statements: new Map(),
      nextStatementId: 1,
    }
    this.clients.add(state)
    socket.on("data", (chunk: Buffer) => {
      state.buffer = Buffer.concat([state.buffer, chunk])
      this.drain(state)
    })
    socket.on("close", () => this.clients.delete(state))
    socket.on("error", () => this.clients.delete(state))
    this.sendHandshake(state)
  }

  private sendHandshake(state: ClientState): void {
    const plugin = this.options.auth ?? "mysql_native_password"
    const capabilities =
      0x00000001 | 0x00000004 | 0x00000008 | 0x00000200 | 0x00002000 | 0x00008000 | 0x00010000 | 0x00020000 | 0x00080000 | 0x00200000 | 0x01000000
    const payload = Buffer.concat([
      Buffer.from([10]),
      Buffer.from("8.0.36-fake\0", "utf8"),
      Buffer.from([1, 0, 0, 0]),
      state.scramble.subarray(0, 8),
      Buffer.from([0]),
      Buffer.from([capabilities & 0xff, (capabilities >> 8) & 0xff]),
      Buffer.from([45]),
      Buffer.from([0x02, 0x00]),
      Buffer.from([(capabilities >> 16) & 0xff, (capabilities >> 24) & 0xff]),
      Buffer.from([21]),
      Buffer.alloc(10),
      Buffer.concat([state.scramble.subarray(8), Buffer.from([0])]),
      Buffer.from(`${plugin}\0`, "utf8"),
    ])
    state.socket.write(frame(0, payload))
  }

  private drain(state: ClientState): void {
    for (;;) {
      if (state.buffer.length < 4) return
      const length = state.buffer.readUIntLE(0, 3)
      if (state.buffer.length < 4 + length) return
      const sequence = state.buffer.readUInt8(3)
      const payload = state.buffer.subarray(4, 4 + length)
      state.buffer = state.buffer.subarray(4 + length)
      if (!state.authenticated) {
        this.authenticate(state, payload, sequence)
        continue
      }
      this.command(state, payload)
    }
  }

  private authenticate(state: ClientState, payload: Buffer, sequence: number): void {
    const capabilities = payload.readUInt32LE(0)
    const reader = { offset: 32 }
    const readCString = () => {
      const end = payload.indexOf(0, reader.offset)
      const value = payload.toString("utf8", reader.offset, end)
      reader.offset = end + 1
      return value
    }
    const user = readCString()
    void capabilities
    const tokenLength = payload[reader.offset]!
    reader.offset += 1
    const token = payload.subarray(reader.offset, reader.offset + tokenLength)
    reader.offset += tokenLength
    const database = readCString()
    const plugin = readCString()

    const expectedUser = this.options.user ?? "ada"
    const password = this.options.password ?? "s3cret"
    const expectedToken = plugin === "caching_sha2_password" ? cachingSha2Password(password, state.scramble) : nativePassword(password, state.scramble)
    if (user !== expectedUser || (password && token.toString("hex") !== expectedToken.toString("hex"))) {
      state.socket.write(frame(sequence + 1, errPacket(1045, `Access denied for user '${user}'`, "28000")))
      state.socket.end()
      return
    }
    void database
    if (plugin === "caching_sha2_password") {
      state.socket.write(frame(sequence + 1, Buffer.from([0x01, 0x03])))
      state.socket.write(frame(sequence + 2, okPacket(0, 0, 0x0002)))
    } else {
      state.socket.write(frame(sequence + 1, okPacket(0, 0, 0x0002)))
    }
    state.authenticated = true
  }

  private command(state: ClientState, payload: Buffer): void {
    const command = payload[0]
    if (command === 0x01) {
      state.socket.end()
      return
    }
    if (command === 0x0e) {
      state.socket.write(frame(1, okPacket()))
      return
    }
    if (command === 0x03) {
      const sql = payload.subarray(1).toString("utf8")
      this.queries.push({ sql, params: [] })
      this.sendTextResult(state, this.resolve(sql, []))
      return
    }
    if (command === 0x16) {
      const sql = payload.subarray(1).toString("utf8")
      const paramCount = (sql.match(/\?/g) ?? []).length
      const response = this.resolve(sql, new Array(paramCount).fill(null))
      const columns = response.error ? [] : (response.columns ?? [])
      const id = state.nextStatementId++
      state.statements.set(id, { sql, columns, paramCount })
      const header = Buffer.concat([
        Buffer.from([0x00]),
        Buffer.from([id & 0xff, (id >> 8) & 0xff, (id >> 16) & 0xff, (id >> 24) & 0xff]),
        Buffer.from([columns.length & 0xff, columns.length >> 8]),
        Buffer.from([paramCount & 0xff, paramCount >> 8]),
        Buffer.from([0]),
        Buffer.from([0, 0]),
      ])
      const packets: Buffer[] = [header]
      for (let index = 0; index < paramCount; index += 1) packets.push(columnDefinition({ name: `param${index + 1}` }))
      if (paramCount > 0) packets.push(eofPacket())
      for (const column of columns) packets.push(columnDefinition(column))
      if (columns.length > 0) packets.push(eofPacket())
      packets.forEach((packet, index) => state.socket.write(frame(index + 1, packet)))
      return
    }
    if (command === 0x17) {
      const id = payload.readUInt32LE(1)
      const statement = state.statements.get(id)
      if (!statement) {
        state.socket.write(frame(1, errPacket(1243, "Unknown prepared statement handler")))
        return
      }
      const reader = { offset: 10 }
      const nullBitmapLength = Math.floor((statement.paramCount + 7) / 8)
      const bitmap = payload.subarray(reader.offset, reader.offset + nullBitmapLength)
      reader.offset += nullBitmapLength
      const bound = payload[reader.offset]!
      reader.offset += 1
      const params: unknown[] = []
      if (bound === 1) {
        const types: number[] = []
        for (let index = 0; index < statement.paramCount; index += 1) {
          types.push(payload.readUInt16LE(reader.offset))
          reader.offset += 2
        }
        for (let index = 0; index < statement.paramCount; index += 1) {
          if ((bitmap[Math.floor(index / 8)]! >> (index % 8)) & 1) {
            params.push(null)
            continue
          }
          params.push(readBinaryParam(payload, reader, types[index]!))
        }
      }
      this.executed.push({ sql: statement.sql, params })
      const response = this.resolve(statement.sql, params)
      if (response.error) {
        state.socket.write(frame(1, errPacket(response.error.errno, response.error.message, response.error.sqlState)))
        return
      }
      if (!response.columns || response.columns.length === 0) {
        state.socket.write(frame(1, okPacket(response.affectedRows ?? 0, response.insertId ?? 0)))
        return
      }
      const packets: Buffer[] = [Buffer.from([response.columns.length])]
      for (const column of response.columns) packets.push(columnDefinition(column))
      packets.push(eofPacket())
      for (const row of response.rows ?? []) packets.push(binaryRow(row, response.columns))
      packets.push(eofPacket())
      packets.forEach((packet, index) => state.socket.write(frame(index + 1, packet)))
      return
    }
    if (command === 0x19) {
      state.statements.delete(payload.readUInt32LE(1))
      return
    }
  }

  private sendTextResult(state: ClientState, response: FakeResponse): void {
    if (response.error) {
      state.socket.write(frame(1, errPacket(response.error.errno, response.error.message, response.error.sqlState)))
      return
    }
    if (!response.columns || response.columns.length === 0) {
      state.socket.write(frame(1, okPacket(response.affectedRows ?? 0, response.insertId ?? 0)))
      return
    }
    const packets: Buffer[] = [lenencInt(response.columns.length)]
    for (const column of response.columns) packets.push(columnDefinition(column))
    packets.push(eofPacket())
    for (const row of response.rows ?? []) packets.push(Buffer.concat(row.map(encodeTextValue)))
    packets.push(eofPacket(response.moreResults ? 0x000a : 0x0002))
    if (response.moreResults) packets.push(lenencInt(1), columnDefinition({ name: "extra" }), eofPacket(), lenencString("more"), eofPacket())
    packets.forEach((packet, index) => state.socket.write(frame(index + 1, packet)))
  }

  private resolve(sql: string, params: unknown[]): FakeResponse {
    const custom = this.options.handler?.(sql, params)
    if (custom) return custom
    const normalized = sql.trim().replace(/;$/, "")
    if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i.test(normalized)) return { affectedRows: 0 }
    if (/^SELECT 1$/i.test(normalized)) return { columns: [{ name: "1", type: 0x03 }], rows: [[1]] }
    return { columns: [{ name: "sql", type: 0xfd }], rows: [[normalized]] }
  }
}

function readBinaryParam(payload: Buffer, reader: { offset: number }, type: number): unknown {
  switch (type) {
    case 0x01: {
      const value = payload.readUInt8(reader.offset)
      reader.offset += 1
      return value
    }
    case 0x02: {
      const value = payload.readUInt16LE(reader.offset)
      reader.offset += 2
      return value
    }
    case 0x03: {
      const value = payload.readInt32LE(reader.offset)
      reader.offset += 4
      return value
    }
    case 0x08: {
      const value = payload.readBigInt64LE(reader.offset)
      reader.offset += 8
      return value
    }
    case 0x05: {
      const value = payload.readDoubleLE(reader.offset)
      reader.offset += 8
      return value
    }
    case 0x0c: {
      const length = payload[reader.offset]!
      reader.offset += 1
      if (length === 0) return null
      const year = payload.readUInt16LE(reader.offset)
      const month = payload[reader.offset + 2]!
      const day = payload[reader.offset + 3]!
      const hour = length >= 7 ? payload[reader.offset + 4]! : 0
      const minute = length >= 7 ? payload[reader.offset + 5]! : 0
      const second = length >= 7 ? payload[reader.offset + 6]! : 0
      reader.offset += length
      return new Date(Date.UTC(year, month - 1, day, hour, minute, second))
    }
    default: {
      const first = payload[reader.offset]!
      let length = first
      let offset = 1
      if (first === 0xfc) {
        length = payload.readUInt16LE(reader.offset + 1)
        offset = 3
      } else if (first === 0xfd) {
        length = payload.readUIntLE(reader.offset + 1, 3)
        offset = 4
      }
      const value = payload.subarray(reader.offset + offset, reader.offset + offset + length).toString("utf8")
      reader.offset += offset + length
      return value
    }
  }
}
