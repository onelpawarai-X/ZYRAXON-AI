// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createHash, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto"

export const PROTOCOL_VERSION = 196608

export const MESSAGE = {
  authentication: 0x52,
  parameterStatus: 0x53,
  backendKeyData: 0x4b,
  readyForQuery: 0x5a,
  rowDescription: 0x54,
  dataRow: 0x44,
  commandComplete: 0x43,
  errorResponse: 0x45,
  noticeResponse: 0x4e,
  emptyQuery: 0x49,
  parseComplete: 0x31,
  bindComplete: 0x32,
  closeComplete: 0x33,
  noData: 0x6e,
  portalSuspended: 0x73,
  notification: 0x41,
  copyInResponse: 0x47,
  copyOutResponse: 0x48,
  copyData: 0x64,
  copyDone: 0x63,
  parameterDescription: 0x74,
} as const

export class Reader {
  offset = 0

  constructor(readonly buffer: Buffer) {}

  get remaining(): number {
    return this.buffer.length - this.offset
  }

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

  uint32(): number {
    const value = this.buffer.readUInt32BE(this.offset)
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
    const stop = end === -1 ? this.buffer.length : end
    const value = this.buffer.toString("utf8", this.offset, stop)
    this.offset = stop + 1
    return value
  }

  rest(): Buffer {
    const value = this.buffer.subarray(this.offset)
    this.offset = this.buffer.length
    return value
  }
}

export class Writer {
  private readonly chunks: Buffer[] = []

  int8(value: number): this {
    this.chunks.push(Buffer.from([value & 0xff]))
    return this
  }

  int16(value: number): this {
    const buffer = Buffer.allocUnsafe(2)
    buffer.writeInt16BE(value)
    this.chunks.push(buffer)
    return this
  }

  int32(value: number): this {
    const buffer = Buffer.allocUnsafe(4)
    buffer.writeInt32BE(value)
    this.chunks.push(buffer)
    return this
  }

  bytes(value: Buffer | Uint8Array): this {
    this.chunks.push(Buffer.from(value))
    return this
  }

  cstring(value: string): this {
    this.chunks.push(Buffer.from(value, "utf8"), Buffer.from([0]))
    return this
  }

  build(): Buffer {
    return Buffer.concat(this.chunks)
  }
}

export function frame(type: string, payload: Buffer): Buffer {
  const header = Buffer.allocUnsafe(5)
  header.write(type, 0, "latin1")
  header.writeInt32BE(payload.length + 4, 1)
  return Buffer.concat([header, payload])
}

export function startupMessage(fields: Record<string, string>): Buffer {
  const writer = new Writer().int32(PROTOCOL_VERSION)
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue
    writer.cstring(key).cstring(value)
  }
  writer.int8(0)
  const payload = writer.build()
  const header = Buffer.allocUnsafe(4)
  header.writeInt32BE(payload.length + 4)
  return Buffer.concat([header, payload])
}

export const sslRequestMessage = (() => {
  const buffer = Buffer.allocUnsafe(8)
  buffer.writeInt32BE(8, 0)
  buffer.writeInt32BE(80877103, 4)
  return buffer
})()

export function passwordMessage(password: string): Buffer {
  return frame("p", new Writer().cstring(password).build())
}

export function saslInitialResponse(mechanism: string, data: string): Buffer {
  return frame("p", new Writer().cstring(mechanism).int32(Buffer.byteLength(data)).bytes(Buffer.from(data, "utf8")).build())
}

export function saslResponse(data: string): Buffer {
  return frame("p", Buffer.from(data, "utf8"))
}

export function queryMessage(sql: string): Buffer {
  return frame("Q", new Writer().cstring(sql).build())
}

export function parseMessage(name: string, sql: string, paramTypes: number[] = []): Buffer {
  const writer = new Writer().cstring(name).cstring(sql).int16(paramTypes.length)
  for (const type of paramTypes) writer.int32(type)
  return frame("P", writer.build())
}

export function bindMessage(portal: string, statement: string, params: readonly unknown[]): Buffer {
  const writer = new Writer().cstring(portal).cstring(statement)
  writer.int16(0)
  writer.int16(params.length)
  for (const param of params) {
    const encoded = encodeParam(param)
    if (encoded === null) writer.int32(-1)
    else writer.int32(encoded.length).bytes(encoded)
  }
  writer.int16(0)
  return frame("B", writer.build())
}

export function describeMessage(kind: "S" | "P", name: string): Buffer {
  return frame("D", new Writer().int8(kind.charCodeAt(0)).cstring(name).build())
}

export function executeMessage(portal = "", maxRows = 0): Buffer {
  return frame("E", new Writer().cstring(portal).int32(maxRows).build())
}

export function syncMessage(): Buffer {
  return frame("S", Buffer.alloc(0))
}

export function flushMessage(): Buffer {
  return frame("H", Buffer.alloc(0))
}

export function terminateMessage(): Buffer {
  return frame("X", Buffer.alloc(0))
}

export function copyDataMessage(chunk: Buffer): Buffer {
  return frame("d", chunk)
}

export function copyDoneMessage(): Buffer {
  return frame("c", Buffer.alloc(0))
}

export function copyFailMessage(reason: string): Buffer {
  return frame("f", new Writer().cstring(reason).build())
}

export function encodeParam(value: unknown): Buffer | null {
  if (value === null || value === undefined) return null
  if (Buffer.isBuffer(value)) return Buffer.from(`\\x${value.toString("hex")}`)
  if (value instanceof Uint8Array) return Buffer.from(`\\x${Buffer.from(value).toString("hex")}`)
  if (value instanceof Date) return Buffer.from(value.toISOString())
  if (typeof value === "boolean") return Buffer.from(value ? "true" : "false")
  if (typeof value === "bigint") return Buffer.from(value.toString())
  if (typeof value === "number") return Buffer.from(Number.isFinite(value) ? String(value) : "NaN")
  if (Array.isArray(value)) return Buffer.from(toArrayLiteral(value))
  if (typeof value === "object") return Buffer.from(JSON.stringify(value))
  return Buffer.from(String(value))
}

export function toArrayLiteral(values: readonly unknown[]): string {
  const parts = values.map((value) => {
    if (value === null || value === undefined) return "NULL"
    if (Array.isArray(value)) return toArrayLiteral(value)
    if (typeof value === "boolean") return value ? "t" : "f"
    if (typeof value === "number" || typeof value === "bigint") return String(value)
    if (value instanceof Date) return `"${value.toISOString()}"`
    if (typeof value === "object") return `"${JSON.stringify(value).replace(/(["\\])/g, "\\$1")}"`
    return `"${String(value).replace(/(["\\])/g, "\\$1")}"`
  })
  return `{${parts.join(",")}}`
}

export interface Field {
  name: string
  tableOid: number
  columnId: number
  dataTypeOid: number
  dataTypeSize: number
  typeModifier: number
  format: number
}

export function parseRowDescription(payload: Buffer): Field[] {
  const reader = new Reader(payload)
  const count = reader.int16()
  const fields: Field[] = []
  for (let index = 0; index < count; index += 1) {
    fields.push({
      name: reader.cstring(),
      tableOid: reader.uint32(),
      columnId: reader.int16(),
      dataTypeOid: reader.uint32(),
      dataTypeSize: reader.int16(),
      typeModifier: reader.int32(),
      format: reader.int16(),
    })
  }
  return fields
}

export function parseDataRow(payload: Buffer): (string | null)[] {
  const reader = new Reader(payload)
  const count = reader.int16()
  const values: (string | null)[] = []
  for (let index = 0; index < count; index += 1) {
    const length = reader.int32()
    if (length === -1) values.push(null)
    else values.push(reader.bytes(length).toString("utf8"))
  }
  return values
}

export interface PgErrorFields {
  severity?: string
  code?: string
  message?: string
  detail?: string
  hint?: string
  position?: string
  where?: string
  schema?: string
  table?: string
  column?: string
  dataType?: string
  constraint?: string
  routine?: string
}

const ERROR_FIELDS: Record<string, keyof PgErrorFields> = {
  S: "severity",
  C: "code",
  M: "message",
  D: "detail",
  H: "hint",
  P: "position",
  W: "where",
  s: "schema",
  t: "table",
  c: "column",
  d: "dataType",
  n: "constraint",
  R: "routine",
}

export function parseErrorResponse(payload: Buffer): PgErrorFields {
  const reader = new Reader(payload)
  const fields: PgErrorFields = {}
  while (reader.remaining > 0) {
    const code = reader.int8()
    if (code === 0) break
    const mapped = ERROR_FIELDS[String.fromCharCode(code)]
    const value = reader.cstring()
    if (mapped) fields[mapped] = value
  }
  return fields
}

export interface Notification {
  processId: number
  channel: string
  payload: string
}

export function parseNotification(payload: Buffer): Notification {
  const reader = new Reader(payload)
  return { processId: reader.int32(), channel: reader.cstring(), payload: reader.cstring() }
}

export function parseParameterStatus(payload: Buffer): [string, string] {
  const reader = new Reader(payload)
  return [reader.cstring(), reader.cstring()]
}

export interface AuthRequest {
  code: number
  salt?: Buffer
  mechanisms?: string[]
  data?: Buffer
}

export function parseAuthentication(payload: Buffer): AuthRequest {
  const reader = new Reader(payload)
  const code = reader.int32()
  if (code === 5) return { code, salt: reader.bytes(4) }
  if (code === 10) {
    const mechanisms: string[] = []
    while (reader.remaining > 0) {
      const mechanism = reader.cstring()
      if (mechanism.length === 0) break
      mechanisms.push(mechanism)
    }
    return { code, mechanisms }
  }
  if (code === 11 || code === 12) return { code, data: reader.rest() }
  return { code }
}

export function md5Password(user: string, password: string, salt: Buffer): string {
  const inner = createHash("md5").update(`${password}${user}`).digest("hex")
  const outer = createHash("md5").update(Buffer.concat([Buffer.from(inner, "utf8"), salt])).digest("hex")
  return `md5${outer}`
}

export interface ScramClientState {
  clientNonce: string
  clientFirstBare: string
  serverFirst?: string
  saltedPassword?: Buffer
  authMessage?: string
  expectedServerSignature?: string
}

export function scramClientFirst(user: string): { message: string; state: ScramClientState } {
  const clientNonce = randomBytes(18).toString("base64")
  const escapedUser = user.replace(/=/g, "=3D").replace(/,/g, "=2C")
  const clientFirstBare = `n=${escapedUser},r=${clientNonce}`
  return { message: `n,,${clientFirstBare}`, state: { clientNonce, clientFirstBare } }
}

export function scramClientFinal(state: ScramClientState, serverFirst: string, password: string): { message: string; serverSignature: string } {
  const attributes = new Map<string, string>()
  for (const part of serverFirst.split(",")) {
    const index = part.indexOf("=")
    if (index > 0) attributes.set(part.slice(0, index), part.slice(index + 1))
  }
  const serverNonce = attributes.get("r")
  const salt = attributes.get("s")
  const iterations = Number(attributes.get("i"))
  if (!serverNonce || !salt || !Number.isFinite(iterations) || iterations <= 0) {
    throw new Error("malformed SCRAM server-first-message")
  }
  if (!serverNonce.startsWith(state.clientNonce)) throw new Error("SCRAM server nonce does not extend the client nonce")

  const saltedPassword = pbkdf2Sync(password, Buffer.from(salt, "base64"), iterations, 32, "sha256")
  const clientKey = createHmac("sha256", saltedPassword).update("Client Key").digest()
  const storedKey = createHash("sha256").update(clientKey).digest()
  const clientFinalWithoutProof = `c=biws,r=${serverNonce}`
  const authMessage = `${state.clientFirstBare},${serverFirst},${clientFinalWithoutProof}`
  const clientSignature = createHmac("sha256", storedKey).update(authMessage).digest()
  const proof = Buffer.alloc(clientKey.length)
  for (let index = 0; index < clientKey.length; index += 1) proof[index] = clientKey[index]! ^ clientSignature[index]!
  const serverKey = createHmac("sha256", saltedPassword).update("Server Key").digest()
  const serverSignature = createHmac("sha256", serverKey).update(authMessage).digest("base64")

  state.serverFirst = serverFirst
  state.saltedPassword = saltedPassword
  state.authMessage = authMessage
  state.expectedServerSignature = serverSignature
  return { message: `${clientFinalWithoutProof},p=${proof.toString("base64")}`, serverSignature }
}

export function verifyScramFinal(state: ScramClientState, serverFinal: string): boolean {
  const match = /^v=([A-Za-z0-9+/=]+)$/.exec(serverFinal)
  if (!match || !state.expectedServerSignature) return false
  const expected = Buffer.from(state.expectedServerSignature, "base64")
  const actual = Buffer.from(match[1]!, "base64")
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export interface DecodeOptions {
  /** Return int8/numeric values as strings instead of numbers. */
  bigIntAsString?: boolean
}

const TEXT_OIDS = new Set([18, 19, 25, 1042, 1043, 705, 1560, 1562, 3614, 3615, 1082, 1083, 1266, 790])
const ARRAY_OIDS: Record<number, number> = {
  1000: 16,
  1001: 17,
  1005: 21,
  1007: 23,
  1009: 25,
  1014: 1042,
  1015: 1043,
  1016: 20,
  1021: 700,
  1022: 701,
  1231: 1700,
  1182: 1082,
  1115: 1114,
  1185: 1184,
  199: 114,
  3807: 3802,
  2951: 2950,
}

/** Decodes a text-format column into a JS value based on its type OID. */
export function decodeValue(value: string | null, oid: number, options: DecodeOptions = {}): unknown {
  if (value === null) return null
  const elementOid = ARRAY_OIDS[oid]
  if (elementOid) return parseArrayLiteral(value).map((item) => decodeValue(item, elementOid, options))
  switch (oid) {
    case 16:
      return value === "t" || value === "true"
    case 17:
      return value.startsWith("\\x") ? Buffer.from(value.slice(2), "hex") : Buffer.from(value, "utf8")
    case 20: {
      if (options.bigIntAsString) return value
      const big = BigInt(value)
      return big <= BigInt(Number.MAX_SAFE_INTEGER) && big >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(big) : big
    }
    case 1114:
      return new Date(value.includes("T") ? value : value.replace(" ", "T"))
    case 1184: {
      const iso = value.includes("T") ? value : value.replace(" ", "T")
      return new Date(iso.replace(/([+-]\d\d)$/, "$1:00"))
    }
    case 21:
    case 23:
    case 26:
    case 28:
    case 29:
      return Number(value)
    case 1700:
      return options.bigIntAsString ? value : Number(value)
    case 700:
    case 701:
      return Number(value)
    case 114:
    case 3802:
      try {
        return JSON.parse(value)
      } catch {
        return value
      }
    default:
      return value
  }
}

/** Parses a Postgres array literal (`{a,"b c",NULL}`). */
export function parseArrayLiteral(input: string): (string | null)[] {
  const text = input.trim()
  if (!text.startsWith("{") || !text.endsWith("}")) throw new Error(`invalid array literal: ${input}`)
  const values: (string | null)[] = []
  let index = 1
  let current = ""
  let quoted = false
  let wasQuoted = false
  while (index < text.length - 1) {
    const char = text[index]!
    if (quoted) {
      if (char === "\\") {
        current += text[index + 1] ?? ""
        index += 2
        continue
      }
      if (char === '"') {
        quoted = false
        index += 1
        continue
      }
      current += char
      index += 1
      continue
    }
    if (char === '"') {
      quoted = true
      wasQuoted = true
      index += 1
      continue
    }
    if (char === ",") {
      values.push(finishArrayValue(current, wasQuoted))
      current = ""
      wasQuoted = false
      index += 1
      continue
    }
    if (char === "{" || char === "}") {
      index += 1
      continue
    }
    current += char
    index += 1
  }
  if (quoted) throw new Error(`unterminated quoted array element: ${input}`)
  values.push(finishArrayValue(current, wasQuoted))
  return values
}

function finishArrayValue(value: string, wasQuoted: boolean): string | null {
  if (!wasQuoted && (value === "NULL" || value === "")) return value === "" ? "" : null
  return value
}
