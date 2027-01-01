// Copyright (c) 2027 onelpawarai. All rights reserved.

// A minimal PostgreSQL v3 server used to exercise the client against a real
// socket: startup, trust/cleartext/MD5/SCRAM auth, simple and extended query,
// notifications and error responses.

import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto"
import { createServer, type Server, type Socket } from "node:net"

export type FakeAuth = "trust" | "cleartext" | "md5" | "scram"

export interface FakeColumn {
  name: string
  oid?: number
}

export interface FakeResponse {
  columns?: FakeColumn[]
  rows?: (string | null)[][]
  command?: string
  error?: { code: string; message: string; detail?: string }
  notice?: string
  notify?: { channel: string; payload: string }
}

export interface FakeServerOptions {
  auth?: FakeAuth
  user?: string
  password?: string
  database?: string
  handler?: (sql: string, params: (string | null)[]) => FakeResponse | undefined
}

interface ClientState {
  socket: Socket
  buffer: Buffer
  startupDone: boolean
  authenticated: boolean
  scram?: { clientFirstBare: string; serverFirst: string; nonce: string }
  statements: Map<string, { sql: string }>
  portals: Map<string, { sql: string; params: (string | null)[] }>
}

const frame = (type: string, payload: Buffer): Buffer => {
  const header = Buffer.allocUnsafe(5)
  header.write(type, 0, "latin1")
  header.writeInt32BE(payload.length + 4, 1)
  return Buffer.concat([header, payload])
}

const cstring = (value: string): Buffer => Buffer.concat([Buffer.from(value, "utf8"), Buffer.from([0])])
const int32 = (value: number): Buffer => {
  const buffer = Buffer.allocUnsafe(4)
  buffer.writeInt32BE(value)
  return buffer
}
const int16 = (value: number): Buffer => {
  const buffer = Buffer.allocUnsafe(2)
  buffer.writeInt16BE(value)
  return buffer
}

const authOk = () => frame("R", int32(0))
const authCleartext = () => frame("R", int32(3))
const authMd5 = (salt: Buffer) => frame("R", Buffer.concat([int32(5), salt]))
const authSasl = () => frame("R", Buffer.concat([int32(10), cstring("SCRAM-SHA-256"), Buffer.from([0])]))
const authSaslContinue = (data: string) => frame("R", Buffer.concat([int32(11), Buffer.from(data, "utf8")]))
const authSaslFinal = (data: string) => frame("R", Buffer.concat([int32(12), Buffer.from(data, "utf8")]))

const parameterStatus = (key: string, value: string) => frame("S", Buffer.concat([cstring(key), cstring(value)]))
const backendKeyData = () => frame("K", Buffer.concat([int32(4242), int32(99)]))
const readyForQuery = () => frame("Z", Buffer.from("I"))
const commandComplete = (tag: string) => frame("C", cstring(tag))
const rowDescription = (columns: FakeColumn[]) =>
  frame("T", Buffer.concat([int16(columns.length), ...columns.map((column) => Buffer.concat([cstring(column.name), int32(0), int16(0), int32(column.oid ?? 25), int16(-1), int32(-1), int16(0)]))]))
const dataRow = (values: (string | null)[]) =>
  frame(
    "D",
    Buffer.concat([
      int16(values.length),
      ...values.map((value) => (value === null ? int32(-1) : Buffer.concat([int32(Buffer.byteLength(value)), Buffer.from(value, "utf8")]))),
    ]),
  )
const errorResponse = (code: string, message: string, detail?: string) =>
  frame(
    "E",
    Buffer.concat([Buffer.from("S"), cstring("ERROR"), Buffer.from("C"), cstring(code), Buffer.from("M"), cstring(message), ...(detail ? [Buffer.from("D"), cstring(detail)] : []), Buffer.from([0])]),
  )
const noticeResponse = (message: string) => frame("N", Buffer.concat([Buffer.from("S"), cstring("NOTICE"), Buffer.from("M"), cstring(message), Buffer.from([0])]))
const notification = (channel: string, payload: string) => frame("A", Buffer.concat([int32(4242), cstring(channel), cstring(payload)]))

export class FakePostgresServer {
  private server: Server | undefined
  private readonly clients = new Set<ClientState>()
  port = 0
  connections = 0
  queries: { sql: string; params: (string | null)[] }[] = []
  parses: string[] = []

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

  notify(channel: string, payload: string): void {
    for (const client of this.clients) client.socket.write(notification(channel, payload))
  }

  private handle(socket: Socket): void {
    this.connections += 1
    const state: ClientState = {
      socket,
      buffer: Buffer.alloc(0),
      startupDone: false,
      authenticated: false,
      statements: new Map(),
      portals: new Map(),
    }
    this.clients.add(state)
    socket.on("data", (chunk: Buffer) => {
      state.buffer = Buffer.concat([state.buffer, chunk])
      this.drain(state)
    })
    socket.on("close", () => this.clients.delete(state))
    socket.on("error", () => this.clients.delete(state))
  }

  private drain(state: ClientState): void {
    for (;;) {
      if (!state.startupDone) {
        if (state.buffer.length < 4) return
        const length = state.buffer.readInt32BE(0)
        if (state.buffer.length < length) return
        const payload = state.buffer.subarray(4, length)
        state.buffer = state.buffer.subarray(length)
        const code = payload.readInt32BE(0)
        if (length === 8 && code === 80877103) {
          state.socket.write(Buffer.from("N"))
          continue
        }
        state.startupDone = true
        this.startAuth(state)
        continue
      }
      if (state.buffer.length < 5) return
      const type = String.fromCharCode(state.buffer[0]!)
      const length = state.buffer.readInt32BE(1)
      if (state.buffer.length < 1 + length) return
      const payload = state.buffer.subarray(5, 1 + length)
      state.buffer = state.buffer.subarray(1 + length)
      this.onMessage(state, type, payload)
    }
  }

  private startAuth(state: ClientState): void {
    const auth = this.options.auth ?? "trust"
    if (auth === "trust") {
      state.socket.write(Buffer.concat([authOk(), parameterStatus("server_version", "16.3"), parameterStatus("client_encoding", "UTF8"), backendKeyData(), readyForQuery()]))
      state.authenticated = true
      return
    }
    if (auth === "cleartext") {
      state.socket.write(authCleartext())
      return
    }
    if (auth === "md5") {
      const salt = randomBytes(4)
      this.md5Salt = salt
      state.socket.write(authMd5(salt))
      return
    }
    state.socket.write(authSasl())
  }

  private onMessage(state: ClientState, type: string, payload: Buffer): void {
    if (type === "X") {
      state.socket.end()
      return
    }
    if (type === "p") {
      this.onPassword(state, payload)
      return
    }
    if (!state.authenticated) {
      state.socket.write(errorResponse("28P01", "authentication failed"))
      state.socket.end()
      return
    }
    if (type === "Q") {
      const sql = payload.subarray(0, payload.length - 1).toString("utf8")
      this.respond(state, sql, [])
      return
    }
    if (type === "P") {
      const reader = new BufferReader(payload)
      const name = reader.cstring()
      const sql = reader.cstring()
      this.parses.push(sql)
      state.statements.set(name, { sql })
      state.socket.write(frame("1", Buffer.alloc(0)))
      return
    }
    if (type === "B") {
      const reader = new BufferReader(payload)
      const portal = reader.cstring()
      const statement = reader.cstring()
      const formats = reader.int16()
      for (let index = 0; index < formats; index += 1) reader.int16()
      const count = reader.int16()
      const params: (string | null)[] = []
      for (let index = 0; index < count; index += 1) {
        const length = reader.int32()
        params.push(length === -1 ? null : reader.bytes(length).toString("utf8"))
      }
      const sql = state.statements.get(statement)?.sql ?? ""
      state.portals.set(portal, { sql, params })
      state.socket.write(frame("2", Buffer.alloc(0)))
      return
    }
    if (type === "D") {
      const reader = new BufferReader(payload)
      const kind = String.fromCharCode(reader.int8())
      const name = reader.cstring()
      const target = kind === "S" ? state.statements.get(name) : state.portals.get(name)
      const sql = target?.sql ?? ""
      const response = this.resolve(sql, kind === "P" ? state.portals.get(name)?.params ?? [] : [], false)
      if (response.error) {
        state.socket.write(errorResponse(response.error.code, response.error.message, response.error.detail))
        return
      }
      if (response.columns && response.columns.length > 0) state.socket.write(rowDescription(response.columns))
      else state.socket.write(frame("n", Buffer.alloc(0)))
      return
    }
    if (type === "E") {
      const reader = new BufferReader(payload)
      const portal = reader.cstring()
      const entry = state.portals.get(portal)
      const response = this.resolve(entry?.sql ?? "", entry?.params ?? [])
      if (response.error) {
        state.socket.write(errorResponse(response.error.code, response.error.message, response.error.detail))
        return
      }
      if (response.notice) state.socket.write(noticeResponse(response.notice))
      if (response.notify) state.socket.write(notification(response.notify.channel, response.notify.payload))
      for (const row of response.rows ?? []) state.socket.write(dataRow(row))
      state.socket.write(commandComplete(response.command ?? "SELECT 0"))
      return
    }
    if (type === "S") {
      state.socket.write(readyForQuery())
      return
    }
    if (type === "H" || type === "C") return
  }

  private onPassword(state: ClientState, payload: Buffer): void {
    const auth = this.options.auth ?? "trust"
    if (auth === "cleartext") {
      const password = payload.subarray(0, payload.length - 1).toString("utf8")
      if (password !== (this.options.password ?? "")) {
        state.socket.write(errorResponse("28P01", "password authentication failed"))
        state.socket.end()
        return
      }
      state.authenticated = true
      state.socket.write(Buffer.concat([authOk(), parameterStatus("server_version", "16.3"), backendKeyData(), readyForQuery()]))
      return
    }
    if (auth === "md5") {
      const user = this.options.user ?? "postgres"
      const inner = createHash("md5").update(`${this.options.password ?? ""}${user}`).digest("hex")
      const expected = `md5${createHash("md5").update(Buffer.concat([Buffer.from(inner, "utf8"), this.md5Salt ?? Buffer.alloc(4)])).digest("hex")}`
      const received = payload.subarray(0, payload.length - 1).toString("utf8")
      if (received !== expected) {
        state.socket.write(errorResponse("28P01", "password authentication failed"))
        state.socket.end()
        return
      }
      state.authenticated = true
      state.socket.write(Buffer.concat([authOk(), parameterStatus("server_version", "16.3"), backendKeyData(), readyForQuery()]))
      return
    }
    if (auth === "scram") {
      if (!state.scram) {
        const reader = new BufferReader(payload)
        const mechanism = reader.cstring()
        const length = reader.int32()
        const clientFirst = reader.bytes(length).toString("utf8")
        if (mechanism !== "SCRAM-SHA-256") {
          state.socket.write(errorResponse("28000", "unsupported mechanism"))
          state.socket.end()
          return
        }
        const bare = clientFirst.startsWith("n,,") ? clientFirst.slice(3) : clientFirst
        const nonce = /(?:^|,)r=([^,]+)/.exec(bare)?.[1] ?? ""
        const serverNonce = `${nonce}${randomBytes(9).toString("base64")}`
        const salt = randomBytes(16)
        this.scramSalt = salt
        this.scramIterations = 4096
        const serverFirst = `r=${serverNonce},s=${salt.toString("base64")},i=${this.scramIterations}`
        state.scram = { clientFirstBare: bare, serverFirst, nonce: serverNonce }
        state.socket.write(authSaslContinue(serverFirst))
        return
      }
      const clientFinal = payload.toString("utf8")
      const withoutProof = clientFinal.replace(/,p=[^,]*$/, "")
      const proof = Buffer.from(/p=([^,]+)$/.exec(clientFinal)?.[1] ?? "", "base64")
      const salted = pbkdf2Sync(this.options.password ?? "", this.scramSalt!, this.scramIterations!, 32, "sha256")
      const clientKey = createHmac("sha256", salted).update("Client Key").digest()
      const storedKey = createHash("sha256").update(clientKey).digest()
      const authMessage = `${state.scram.clientFirstBare},${state.scram.serverFirst},${withoutProof}`
      const signature = createHmac("sha256", storedKey).update(authMessage).digest()
      const expectedProof = Buffer.alloc(clientKey.length)
      for (let index = 0; index < clientKey.length; index += 1) expectedProof[index] = clientKey[index]! ^ signature[index]!
      if (proof.length !== expectedProof.length || !timingSafeEqual(proof, expectedProof)) {
        state.socket.write(errorResponse("28P01", "SCRAM proof mismatch"))
        state.socket.end()
        return
      }
      const serverSignature = createHmac("sha256", createHmac("sha256", salted).update("Server Key").digest()).update(authMessage).digest("base64")
      state.authenticated = true
      state.socket.write(Buffer.concat([authSaslFinal(`v=${serverSignature}`), authOk(), parameterStatus("server_version", "16.3"), backendKeyData(), readyForQuery()]))
      return
    }
  }

  private md5Salt: Buffer | undefined
  private scramSalt: Buffer | undefined
  private scramIterations: number | undefined

  private resolve(sql: string, params: (string | null)[], record = true): FakeResponse {
    if (record) this.queries.push({ sql, params })
    const custom = this.options.handler?.(sql, params)
    if (custom) return custom
    const normalized = sql.trim().replace(/;$/, "")
    if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i.test(normalized)) {
      return { command: normalized.split(/\s+/)[0]!.toUpperCase() }
    }
    if (/^SELECT 1$/i.test(normalized)) {
      return { columns: [{ name: "?column?", oid: 23 }], rows: [["1"]], command: "SELECT 1" }
    }
    if (/^LISTEN|^UNLISTEN/i.test(normalized)) return { command: normalized.split(/\s+/)[0]!.toUpperCase() }
    return { columns: [{ name: "sql", oid: 25 }], rows: [[normalized]], command: "SELECT 1" }
  }

  private respond(state: ClientState, sql: string, params: (string | null)[]): void {
    const response = this.resolve(sql, params)
    if (response.error) {
      state.socket.write(Buffer.concat([errorResponse(response.error.code, response.error.message, response.error.detail), readyForQuery()]))
      return
    }
    const chunks: Buffer[] = []
    if (response.notice) chunks.push(noticeResponse(response.notice))
    if (response.columns && response.columns.length > 0) {
      chunks.push(rowDescription(response.columns))
      for (const row of response.rows ?? []) chunks.push(dataRow(row))
    }
    chunks.push(commandComplete(response.command ?? "SELECT 0"), readyForQuery())
    state.socket.write(Buffer.concat(chunks))
  }
}

class BufferReader {
  private offset = 0
  constructor(private readonly buffer: Buffer) {}
  int8(): number {
    return this.buffer.readInt8(this.offset++)
  }
  int16(): number {
    const value = this.buffer.readInt16BE(this.offset)
    this.offset += 2
    return value
  }
  int32(): number {
    const value = this.buffer.readInt32BE(this.offset)
    this.offset += 4
    return value
  }
  bytes(length: number): Buffer {
    const value = this.buffer.subarray(this.offset, this.offset + length)
    this.offset += length
    return value
  }
  cstring(): string {
    const end = this.buffer.indexOf(0, this.offset)
    const value = this.buffer.toString("utf8", this.offset, end)
    this.offset = end + 1
    return value
  }
}
