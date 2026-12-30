// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * AWS event-stream (application/vnd.amazon.eventstream) codec used by
 * Bedrock's ConverseStream API, implemented on plain Uint8Array maths so the
 * own stack keeps zero runtime dependencies.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export type AwsHeaderValue =
  | { type: "bool"; value: boolean }
  | { type: "byte"; value: number }
  | { type: "short"; value: number }
  | { type: "integer"; value: number }
  | { type: "long"; value: number }
  | { type: "bytes"; value: Uint8Array }
  | { type: "string"; value: string }
  | { type: "timestamp"; value: Date }
  | { type: "uuid"; value: string }

export interface AwsEventStreamMessage {
  headers: Record<string, AwsHeaderValue>
  payload: Uint8Array
}

const HEADER_TYPE = {
  BOOL_TRUE: 0,
  BOOL_FALSE: 1,
  BYTE: 2,
  SHORT: 3,
  INTEGER: 4,
  LONG: 5,
  BYTE_ARRAY: 6,
  STRING: 7,
  TIMESTAMP: 8,
  UUID: 9,
} as const

const decoder = new TextDecoder()

function readUint32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, false)
}

function readUint16(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 2).getUint16(0, false)
}

function parseHeaders(bytes: Uint8Array): Record<string, AwsHeaderValue> {
  const headers: Record<string, AwsHeaderValue> = {}
  let offset = 0
  while (offset < bytes.length) {
    const nameLength = bytes[offset]
    offset += 1
    const name = decoder.decode(bytes.subarray(offset, offset + nameLength))
    offset += nameLength
    const type = bytes[offset]
    offset += 1
    switch (type) {
      case HEADER_TYPE.BOOL_TRUE:
        headers[name] = { type: "bool", value: true }
        break
      case HEADER_TYPE.BOOL_FALSE:
        headers[name] = { type: "bool", value: false }
        break
      case HEADER_TYPE.BYTE:
        headers[name] = { type: "byte", value: new DataView(bytes.buffer, bytes.byteOffset + offset, 1).getInt8(0) }
        offset += 1
        break
      case HEADER_TYPE.SHORT:
        headers[name] = { type: "short", value: new DataView(bytes.buffer, bytes.byteOffset + offset, 2).getInt16(0, false) }
        offset += 2
        break
      case HEADER_TYPE.INTEGER:
        headers[name] = { type: "integer", value: new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getInt32(0, false) }
        offset += 4
        break
      case HEADER_TYPE.LONG: {
        const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8)
        headers[name] = { type: "long", value: Number(view.getBigInt64(0, false)) }
        offset += 8
        break
      }
      case HEADER_TYPE.BYTE_ARRAY: {
        const length = readUint16(bytes, offset)
        offset += 2
        headers[name] = { type: "bytes", value: bytes.slice(offset, offset + length) }
        offset += length
        break
      }
      case HEADER_TYPE.STRING: {
        const length = readUint16(bytes, offset)
        offset += 2
        headers[name] = { type: "string", value: decoder.decode(bytes.subarray(offset, offset + length)) }
        offset += length
        break
      }
      case HEADER_TYPE.TIMESTAMP: {
        const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8)
        headers[name] = { type: "timestamp", value: new Date(Number(view.getBigInt64(0, false))) }
        offset += 8
        break
      }
      case HEADER_TYPE.UUID: {
        const hex = [...bytes.slice(offset, offset + 16)].map((b) => b.toString(16).padStart(2, "0")).join("")
        headers[name] = {
          type: "uuid",
          value: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
        }
        offset += 16
        break
      }
      default:
        throw new Error(`Unsupported event-stream header type: ${type}`)
    }
  }
  return headers
}

function encodeHeaders(headers: Record<string, AwsHeaderValue>): Uint8Array {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  for (const [name, header] of Object.entries(headers)) {
    const nameBytes = encoder.encode(name)
    chunks.push(new Uint8Array([nameBytes.length]), nameBytes)
    switch (header.type) {
      case "bool":
        chunks.push(new Uint8Array([header.value ? HEADER_TYPE.BOOL_TRUE : HEADER_TYPE.BOOL_FALSE]))
        break
      case "byte":
        chunks.push(new Uint8Array([HEADER_TYPE.BYTE, header.value & 0xff]))
        break
      case "short": {
        const buf = new Uint8Array(3)
        buf[0] = HEADER_TYPE.SHORT
        new DataView(buf.buffer).setInt16(1, header.value, false)
        chunks.push(buf)
        break
      }
      case "integer": {
        const buf = new Uint8Array(5)
        buf[0] = HEADER_TYPE.INTEGER
        new DataView(buf.buffer).setInt32(1, header.value, false)
        chunks.push(buf)
        break
      }
      case "long": {
        const buf = new Uint8Array(9)
        buf[0] = HEADER_TYPE.LONG
        new DataView(buf.buffer).setBigInt64(1, BigInt(header.value), false)
        chunks.push(buf)
        break
      }
      case "bytes": {
        const buf = new Uint8Array(3)
        buf[0] = HEADER_TYPE.BYTE_ARRAY
        new DataView(buf.buffer).setUint16(1, header.value.length, false)
        chunks.push(buf, header.value)
        break
      }
      case "string": {
        const value = encoder.encode(header.value)
        const buf = new Uint8Array(3)
        buf[0] = HEADER_TYPE.STRING
        new DataView(buf.buffer).setUint16(1, value.length, false)
        chunks.push(buf, value)
        break
      }
      case "timestamp": {
        const buf = new Uint8Array(9)
        buf[0] = HEADER_TYPE.TIMESTAMP
        new DataView(buf.buffer).setBigInt64(1, BigInt(header.value.getTime()), false)
        chunks.push(buf)
        break
      }
      case "uuid": {
        const hex = header.value.replace(/-/g, "")
        const bytes = new Uint8Array(17)
        bytes[0] = HEADER_TYPE.UUID
        for (let i = 0; i < 16; i++) bytes[i + 1] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
        chunks.push(bytes)
        break
      }
    }
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

export function encodeAwsEventStreamMessage(message: AwsEventStreamMessage): Uint8Array {
  const headers = encodeHeaders(message.headers)
  const totalLength = 12 + headers.length + message.payload.length + 4
  const buffer = new Uint8Array(totalLength)
  const view = new DataView(buffer.buffer)
  view.setUint32(0, totalLength, false)
  view.setUint32(4, headers.length, false)
  view.setUint32(8, crc32(buffer.subarray(0, 8)), false)
  buffer.set(headers, 12)
  buffer.set(message.payload, 12 + headers.length)
  view.setUint32(totalLength - 4, crc32(buffer.subarray(0, totalLength - 4)), false)
  return buffer
}

/** Incremental decoder: feed arbitrary byte chunks, receive whole messages. */
export class AwsEventStreamDecoder {
  private buffer = new Uint8Array(0)
  private readonly verifyCrc: boolean

  constructor(options: { verifyCrc?: boolean } = {}) {
    this.verifyCrc = options.verifyCrc ?? true
  }

  push(chunk: Uint8Array): AwsEventStreamMessage[] {
    const merged = new Uint8Array(this.buffer.length + chunk.length)
    merged.set(this.buffer, 0)
    merged.set(chunk, this.buffer.length)
    this.buffer = merged
    const messages: AwsEventStreamMessage[] = []
    while (this.buffer.length >= 12) {
      const totalLength = readUint32(this.buffer, 0)
      if (totalLength < 16 || totalLength > 16 * 1024 * 1024) throw new Error(`Invalid event-stream message length: ${totalLength}`)
      if (this.buffer.length < totalLength) break
      const frame = this.buffer.subarray(0, totalLength)
      if (this.verifyCrc) {
        const expectedPrelude = readUint32(frame, 8)
        if (crc32(frame.subarray(0, 8)) !== expectedPrelude) throw new Error("Event-stream prelude CRC mismatch")
        const expectedMessage = readUint32(frame, totalLength - 4)
        if (crc32(frame.subarray(0, totalLength - 4)) !== expectedMessage) throw new Error("Event-stream message CRC mismatch")
      }
      const headersLength = readUint32(frame, 4)
      const headers = parseHeaders(frame.subarray(12, 12 + headersLength))
      const payload = frame.slice(12 + headersLength, totalLength - 4)
      messages.push({ headers, payload })
      this.buffer = this.buffer.slice(totalLength)
    }
    return messages
  }

  get pending(): number {
    return this.buffer.length
  }
}

export function eventStreamPayloadText(message: AwsEventStreamMessage): string {
  return decoder.decode(message.payload)
}

export function eventStreamHeaderString(message: AwsEventStreamMessage, name: string): string | undefined {
  const header = message.headers[name]
  return header?.type === "string" ? header.value : undefined
}

export async function* decodeAwsEventStream(stream: ReadableStream<Uint8Array>): AsyncGenerator<AwsEventStreamMessage> {
  const decoderImpl = new AwsEventStreamDecoder()
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      for (const message of decoderImpl.push(value)) yield message
    }
    if (decoderImpl.pending > 0) throw new Error(`Truncated event-stream: ${decoderImpl.pending} trailing bytes`)
  } finally {
    reader.releaseLock()
  }
}
