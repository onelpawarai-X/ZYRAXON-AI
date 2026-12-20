// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createHash } from "node:crypto"

export const CLIENT = {
  longPassword: 0x00000001,
  foundRows: 0x00000002,
  longFlag: 0x00000004,
  connectWithDatabase: 0x00000008,
  protocol41: 0x00000200,
  ssl: 0x00000800,
  transactions: 0x00002000,
  secureConnection: 0x00008000,
  multiStatements: 0x00010000,
  multiResults: 0x00020000,
  psMultiResults: 0x00040000,
  pluginAuth: 0x00080000,
  connectAttrs: 0x00100000,
  pluginAuthLenencClientData: 0x00200000,
  deprecateEof: 0x01000000,
} as const

export const COMMAND = {
  quit: 0x01,
  initDb: 0x02,
  query: 0x03,
  fieldList: 0x04,
  ping: 0x0e,
  stmtPrepare: 0x16,
  stmtExecute: 0x17,
  stmtSendLongData: 0x18,
  stmtClose: 0x19,
  stmtReset: 0x1a,
} as const

export const COLUMN_TYPE = {
  decimal: 0x00,
  tiny: 0x01,
  short: 0x02,
  long: 0x03,
  float: 0x04,
  double: 0x05,
  null: 0x06,
  timestamp: 0x07,
  longlong: 0x08,
  int24: 0x09,
  date: 0x0a,
  time: 0x0b,
  datetime: 0x0c,
  year: 0x0d,
  newdate: 0x0e,
  varchar: 0x0f,
  bit: 0x10,
  json: 0xf5,
  newdecimal: 0xf6,
  enum: 0xf7,
  set: 0xf8,
  tinyBlob: 0xf9,
  mediumBlob: 0xfa,
  longBlob: 0xfb,
  blob: 0xfc,
  varString: 0xfd,
  string: 0xfe,
  geometry: 0xff,
} as const

export const SERVER_STATUS = {
  inTrans: 0x0001,
  autocommit: 0x0002,
  moreResults: 0x0008,
  noGoodIndex: 0x0010,
  noIndex: 0x0020,
  cursorExists: 0x0040,
  lastRowSent: 0x0080,
  dbDropped: 0x0100,
  noBackslashEscapes: 0x0200,
  metadataChanged: 0x0400,
  queryWasSlow: 0x0800,
  psOutParams: 0x1000,
} as const

export class PacketReader {
  offset = 0

  constructor(readonly buffer: Buffer) {}

  get remaining(): number {
    return this.buffer.length - this.offset
  }

  int1(): number {
    return this.buffer.readUInt8(this.offset++)
  }

  int2(): number {
    const value = this.buffer.readUInt16LE(this.offset)
    this.offset += 2
    return value
  }

  int3(): number {
    const value = this.buffer.readUIntLE(this.offset, 3)
    this.offset += 3
    return value
  }

  int4(): number {
    const value = this.buffer.readUInt32LE(this.offset)
    this.offset += 4
    return value
  }

  int8(): bigint {
    const value = this.buffer.readBigUInt64LE(this.offset)
    this.offset += 8
    return value
  }

  bytes(length: number): Buffer {
    const value = this.buffer.subarray(this.offset, this.offset + length)
    this.offset += length
    return value
  }

  nullTerminated(): string {
    const end = this.buffer.indexOf(0, this.offset)
    const stop = end === -1 ? this.buffer.length : end
    const value = this.buffer.toString("utf8", this.offset, stop)
    this.offset = stop + 1
    return value
  }

  lenencInt(): bigint | null {
    const first = this.int1()
    if (first < 0xfb) return BigInt(first)
    if (first === 0xfb) return null
    if (first === 0xfc) return BigInt(this.int2())
    if (first === 0xfd) return BigInt(this.int3())
    return this.int8()
  }

  lenencString(): string | null {
    const length = this.lenencInt()
    if (length === null) return null
    return this.bytes(Number(length)).toString("utf8")
  }

  rest(): Buffer {
    const value = this.buffer.subarray(this.offset)
    this.offset = this.buffer.length
    return value
  }
}

export class PacketWriter {
  private readonly chunks: Buffer[] = []

  int1(value: number): this {
    this.chunks.push(Buffer.from([value & 0xff]))
    return this
  }

  int2(value: number): this {
    const buffer = Buffer.allocUnsafe(2)
    buffer.writeUInt16LE(value)
    this.chunks.push(buffer)
    return this
  }

  int3(value: number): this {
    const buffer = Buffer.allocUnsafe(3)
    buffer.writeUIntLE(value, 0, 3)
    this.chunks.push(buffer)
    return this
  }

  int4(value: number): this {
    const buffer = Buffer.allocUnsafe(4)
    buffer.writeUInt32LE(value >>> 0)
    this.chunks.push(buffer)
    return this
  }

  int8(value: bigint): this {
    const buffer = Buffer.allocUnsafe(8)
    buffer.writeBigUInt64LE(value)
    this.chunks.push(buffer)
    return this
  }

  bytes(value: Buffer | Uint8Array): this {
    this.chunks.push(Buffer.from(value))
    return this
  }

  nullTerminated(value: string): this {
    this.chunks.push(Buffer.from(value, "utf8"), Buffer.from([0]))
    return this
  }

  lenencInt(value: number | bigint): this {
    const big = typeof value === "bigint" ? value : BigInt(value)
    if (big < 251n) return this.int1(Number(big))
    if (big < 65536n) return this.int1(0xfc).int2(Number(big))
    if (big < 16777216n) return this.int1(0xfd).int3(Number(big))
    return this.int1(0xfe).int8(big)
  }

  lenencString(value: string | Buffer): this {
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value, "utf8")
    return this.lenencInt(bytes.length).bytes(bytes)
  }

  build(): Buffer {
    return Buffer.concat(this.chunks)
  }
}

export function writePacket(sequence: number, payload: Buffer): Buffer {
  const header = Buffer.allocUnsafe(4)
  header.writeUIntLE(payload.length, 0, 3)
  header.writeUInt8(sequence & 0xff, 3)
  return Buffer.concat([header, payload])
}

export interface Handshake {
  protocolVersion: number
  serverVersion: string
  connectionId: number
  capabilityFlags: number
  characterSet: number
  statusFlags: number
  authPluginData: Buffer
  authPluginName: string
}

export function parseHandshake(payload: Buffer): Handshake {
  const reader = new PacketReader(payload)
  const protocolVersion = reader.int1()
  const serverVersion = reader.nullTerminated()
  const connectionId = reader.int4()
  const authPluginData = Buffer.from(reader.bytes(8))
  reader.int1() // filler
  const capabilityLow = reader.int2()
  let characterSet = 0
  let statusFlags = 0
  let capabilityHigh = 0
  let authPluginName = "mysql_native_password"
  let extraAuthData = Buffer.alloc(0)
  if (reader.remaining > 0) {
    characterSet = reader.int1()
    statusFlags = reader.int2()
    capabilityHigh = reader.int2()
    const authLength = reader.int1()
    reader.bytes(10) // reserved
    if ((capabilityLow | (capabilityHigh << 16)) & CLIENT.secureConnection) {
      const length = Math.max(13, authLength - 8)
      extraAuthData = Buffer.from(reader.bytes(length))
      if (extraAuthData.length > 0 && extraAuthData[extraAuthData.length - 1] === 0) extraAuthData = extraAuthData.subarray(0, extraAuthData.length - 1)
    }
    if ((capabilityLow | (capabilityHigh << 16)) & CLIENT.pluginAuth && reader.remaining > 0) authPluginName = reader.nullTerminated()
  }
  return {
    protocolVersion,
    serverVersion,
    connectionId,
    capabilityFlags: (capabilityLow | (capabilityHigh << 16)) >>> 0,
    characterSet,
    statusFlags,
    authPluginData: Buffer.concat([authPluginData, extraAuthData]),
    authPluginName,
  }
}

export interface HandshakeResponseOptions {
  user: string
  password?: string
  database?: string
  authPluginName: string
  authPluginData: Buffer
  capabilities?: number
  characterSet?: number
  maxPacketSize?: number
}

export function defaultCapabilities(): number {
  return (
    CLIENT.longPassword |
    CLIENT.longFlag |
    CLIENT.protocol41 |
    CLIENT.transactions |
    CLIENT.secureConnection |
    CLIENT.multiResults |
    CLIENT.psMultiResults |
    CLIENT.pluginAuth |
    CLIENT.pluginAuthLenencClientData |
    CLIENT.deprecateEof
  )
}

export function authResponse(plugin: string, password: string, scramble: Buffer): Buffer {
  if (!password) return Buffer.alloc(0)
  if (plugin === "mysql_native_password") return nativePassword(password, scramble)
  if (plugin === "caching_sha2_password") return cachingSha2Password(password, scramble)
  if (plugin === "mysql_clear_password") return Buffer.concat([Buffer.from(password, "utf8"), Buffer.from([0])])
  return nativePassword(password, scramble)
}

export function nativePassword(password: string, scramble: Buffer): Buffer {
  const stage1 = createHash("sha1").update(password).digest()
  const stage2 = createHash("sha1").update(stage1).digest()
  const stage3 = createHash("sha1").update(Buffer.concat([scramble, stage2])).digest()
  const token = Buffer.alloc(stage1.length)
  for (let index = 0; index < stage1.length; index += 1) token[index] = stage1[index]! ^ stage3[index]!
  return token
}

export function cachingSha2Password(password: string, scramble: Buffer): Buffer {
  const stage1 = createHash("sha256").update(password).digest()
  const stage2 = createHash("sha256").update(stage1).digest()
  const stage3 = createHash("sha256").update(Buffer.concat([stage2, scramble])).digest()
  const token = Buffer.alloc(stage1.length)
  for (let index = 0; index < stage1.length; index += 1) token[index] = stage1[index]! ^ stage3[index]!
  return token
}

export function handshakeResponse(options: HandshakeResponseOptions): { payload: Buffer; capabilities: number } {
  let capabilities = options.capabilities ?? defaultCapabilities()
  if (options.database) capabilities |= CLIENT.connectWithDatabase
  const writer = new PacketWriter()
    .int4(capabilities)
    .int4(options.maxPacketSize ?? 16 * 1024 * 1024)
    .int1(options.characterSet ?? 45) // utf8mb4_general_ci
  writer.bytes(Buffer.alloc(23))
  writer.nullTerminated(options.user)
  const token = authResponse(options.authPluginName, options.password ?? "", options.authPluginData)
  writer.lenencInt(token.length).bytes(token)
  if (options.database) writer.nullTerminated(options.database)
  writer.nullTerminated(options.authPluginName)
  return { payload: writer.build(), capabilities }
}

export interface OkPacket {
  affectedRows: bigint
  lastInsertId: bigint
  statusFlags: number
  warnings: number
  info?: string
}

export function parseOk(payload: Buffer): OkPacket {
  const reader = new PacketReader(payload)
  reader.int1()
  const affectedRows = reader.lenencInt() ?? 0n
  const lastInsertId = reader.lenencInt() ?? 0n
  const statusFlags = reader.int2()
  const warnings = reader.int2()
  const info = reader.remaining > 0 ? reader.bytes(reader.remaining).toString("utf8") : undefined
  return { affectedRows, lastInsertId, statusFlags, warnings, info }
}

export interface ErrPacket {
  errno: number
  sqlState?: string
  message: string
}

export function parseErr(payload: Buffer): ErrPacket {
  const reader = new PacketReader(payload)
  reader.int1()
  const errno = reader.int2()
  let sqlState: string | undefined
  if (reader.remaining > 0 && payload[reader.offset] === 0x23) {
    reader.int1()
    sqlState = reader.bytes(5).toString("utf8")
  }
  return { errno, sqlState, message: reader.rest().toString("utf8") }
}

export interface ColumnDefinition {
  catalog: string
  schema: string
  table: string
  orgTable: string
  name: string
  orgName: string
  characterSet: number
  columnLength: number
  type: number
  flags: number
  decimals: number
}

export function parseColumnDefinition(payload: Buffer): ColumnDefinition {
  const reader = new PacketReader(payload)
  const catalog = reader.lenencString() ?? ""
  const schema = reader.lenencString() ?? ""
  const table = reader.lenencString() ?? ""
  const orgTable = reader.lenencString() ?? ""
  const name = reader.lenencString() ?? ""
  const orgName = reader.lenencString() ?? ""
  reader.lenencInt()
  const characterSet = reader.int2()
  const columnLength = reader.int4()
  const type = reader.int1()
  const flags = reader.int2()
  const decimals = reader.int1()
  reader.int2()
  return { catalog, schema, table, orgTable, name, orgName, characterSet, columnLength, type, flags, decimals }
}

export function parseTextRow(payload: Buffer, columnCount: number): (string | null)[] {
  const reader = new PacketReader(payload)
  const values: (string | null)[] = []
  for (let index = 0; index < columnCount; index += 1) values.push(reader.lenencString())
  return values
}

export function parseBinaryRow(payload: Buffer, columns: ColumnDefinition[]): (unknown)[] {
  const reader = new PacketReader(payload)
  reader.int1() // 0x00 header
  const bitmapLength = Math.floor((columns.length + 7 + 2) / 8)
  const bitmap = reader.bytes(bitmapLength)
  const isNull = (index: number) => (bitmap[Math.floor((index + 2) / 8)]! >> ((index + 2) % 8)) & 1
  return columns.map((column, index) => {
    if (isNull(index)) return null
    return readBinaryValue(reader, column)
  })
}

export function readBinaryValue(reader: PacketReader, column: ColumnDefinition): unknown {
  switch (column.type) {
    case COLUMN_TYPE.tiny:
      return reader.int1()
    case COLUMN_TYPE.short:
    case COLUMN_TYPE.year:
      return reader.int2()
    case COLUMN_TYPE.long:
    case COLUMN_TYPE.int24:
      return reader.int4()
    case COLUMN_TYPE.longlong:
      return reader.int8()
    case COLUMN_TYPE.float:
      return reader.bytes(4).readFloatLE(0)
    case COLUMN_TYPE.double:
      return reader.bytes(8).readDoubleLE(0)
    case COLUMN_TYPE.date:
    case COLUMN_TYPE.datetime:
    case COLUMN_TYPE.timestamp: {
      const length = reader.int1()
      if (length === 0) return null
      const year = reader.int2()
      const month = reader.int1()
      const day = reader.int1()
      let hour = 0
      let minute = 0
      let second = 0
      let micros = 0
      if (length >= 7) {
        hour = reader.int1()
        minute = reader.int1()
        second = reader.int1()
      }
      if (length >= 11) micros = reader.int4()
      const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second, Math.floor(micros / 1000)))
      return column.type === COLUMN_TYPE.date ? date.toISOString().slice(0, 10) : date
    }
    case COLUMN_TYPE.time: {
      const length = reader.int1()
      if (length === 0) return "00:00:00"
      const negative = reader.int1()
      const days = reader.int4()
      const hour = reader.int1()
      const minute = reader.int1()
      const second = reader.int1()
      const micros = length >= 12 ? reader.int4() : 0
      const totalHours = days * 24 + hour
      const text = `${String(totalHours).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}${
        micros > 0 ? `.${String(micros).padStart(6, "0")}` : ""
      }`
      return negative ? `-${text}` : text
    }
    case COLUMN_TYPE.bit:
      return reader.lenencString()
    case COLUMN_TYPE.json:
    case COLUMN_TYPE.newdecimal:
    case COLUMN_TYPE.decimal: {
      const value = reader.lenencString()
      return column.type === COLUMN_TYPE.json && value !== null ? safeJson(value) : value
    }
    default: {
      const value = reader.lenencString()
      return value
    }
  }
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

export interface EncodedParam {
  type: number
  value: Buffer
}

export function encodeParam(value: unknown): EncodedParam {
  if (value === null || value === undefined) return { type: COLUMN_TYPE.null, value: Buffer.alloc(0) }
  if (typeof value === "boolean") return { type: COLUMN_TYPE.tiny, value: Buffer.from([value ? 1 : 0]) }
  if (typeof value === "bigint") {
    const buffer = Buffer.allocUnsafe(8)
    buffer.writeBigInt64LE(value)
    return { type: COLUMN_TYPE.longlong, value: buffer }
  }
  if (typeof value === "number") {
    if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) {
      const buffer = Buffer.allocUnsafe(4)
      buffer.writeInt32LE(value)
      return { type: COLUMN_TYPE.long, value: buffer }
    }
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      const buffer = Buffer.allocUnsafe(8)
      buffer.writeBigInt64LE(BigInt(value))
      return { type: COLUMN_TYPE.longlong, value: buffer }
    }
    const buffer = Buffer.allocUnsafe(8)
    buffer.writeDoubleLE(value)
    return { type: COLUMN_TYPE.double, value: buffer }
  }
  if (value instanceof Date) {
    const buffer = Buffer.allocUnsafe(12)
    buffer.writeUInt8(11, 0)
    buffer.writeUInt16LE(value.getUTCFullYear(), 1)
    buffer.writeUInt8(value.getUTCMonth() + 1, 3)
    buffer.writeUInt8(value.getUTCDate(), 4)
    buffer.writeUInt8(value.getUTCHours(), 5)
    buffer.writeUInt8(value.getUTCMinutes(), 6)
    buffer.writeUInt8(value.getUTCSeconds(), 7)
    buffer.writeUInt32LE(value.getUTCMilliseconds() * 1000, 8)
    return { type: COLUMN_TYPE.datetime, value: buffer }
  }
  if (value instanceof Uint8Array) return { type: COLUMN_TYPE.blob, value: Buffer.from(value) }
  if (typeof value === "object") {
    const text = JSON.stringify(value)
    return { type: COLUMN_TYPE.varString, value: Buffer.from(text, "utf8") }
  }
  return { type: COLUMN_TYPE.varString, value: Buffer.from(String(value), "utf8") }
}

export function encodeExecuteParams(params: readonly unknown[]): { types: Buffer; values: Buffer } {
  const encoded = params.map(encodeParam)
  const nullBitmap = Buffer.alloc(Math.floor((params.length + 7) / 8))
  encoded.forEach((param, index) => {
    if (param.type === COLUMN_TYPE.null) nullBitmap[index >> 3]! |= 1 << (index & 7)
  })
  const types = Buffer.alloc(encoded.length * 2)
  encoded.forEach((param, index) => types.writeUInt16LE(param.type, index * 2))
  const values: Buffer[] = []
  for (const param of encoded) {
    if (param.type === COLUMN_TYPE.null) continue
    const writer = new PacketWriter()
    if (param.type === COLUMN_TYPE.varString || param.type === COLUMN_TYPE.blob || param.type === COLUMN_TYPE.json) {
      writer.lenencInt(param.value.length).bytes(param.value)
    } else {
      writer.bytes(param.value)
    }
    values.push(writer.build())
  }
  return { types, values: Buffer.concat(values) }
}

export function escapeSql(value: string): string {
  return value.replace(/[\0\n\r\\'"\x1a]/g, (char) => {
    switch (char) {
      case "\0":
        return "\\0"
      case "\n":
        return "\\n"
      case "\r":
        return "\\r"
      case "\\":
        return "\\\\"
      case "'":
        return "\\'"
      case '"':
        return '\\"'
      default:
        return "\\Z"
    }
  })
}

export function isOkPacket(payload: Buffer): boolean {
  return payload.length > 0 && payload[0] === 0x00
}

export function isErrPacket(payload: Buffer): boolean {
  return payload.length > 0 && payload[0] === 0xff
}

export function isEofPacket(payload: Buffer): boolean {
  return payload.length > 0 && payload[0] === 0xfe && payload.length < 9
}

export function isLocalInfilePacket(payload: Buffer): boolean {
  return payload.length > 0 && payload[0] === 0xfb
}
