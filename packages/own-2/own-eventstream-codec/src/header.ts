// Copyright (c) 2026 onelpawarai. All rights reserved.

import { fromUtf8 } from "@zyraxon-ai/own-utf8"
import { EventStreamCodecError } from "./errors.ts"

export type HeaderValue = boolean | number | bigint | Uint8Array | string | Date

export interface MessageHeader {
  readonly name: string
  readonly value: HeaderValue
}

export const HeaderType = {
  boolTrue: 0,
  boolFalse: 1,
  byte: 2,
  short: 3,
  integer: 4,
  long: 5,
  byteArray: 6,
  string: 7,
  timestamp: 8,
  uuid: 9,
} as const

const TEXT = new TextEncoder()

function typeOf(value: HeaderValue): number {
  if (typeof value === "boolean") return value ? HeaderType.boolTrue : HeaderType.boolFalse
  if (typeof value === "string") return HeaderType.string
  if (typeof value === "bigint") return HeaderType.long
  if (value instanceof Date) return HeaderType.timestamp
  if (value instanceof Uint8Array) return HeaderType.byteArray
  if (typeof value === "number") {
    if (!Number.isInteger(value))
      throw new EventStreamCodecError("INVALID_HEADER_TYPE", `non-integer numeric header value: ${value}`)
    if (value >= -128 && value <= 127) return HeaderType.byte
    if (value >= -32768 && value <= 32767) return HeaderType.short
    if (value >= -2147483648 && value <= 2147483647) return HeaderType.integer
    return HeaderType.long
  }
  throw new EventStreamCodecError("INVALID_HEADER_TYPE", `unsupported header value: ${String(value)}`)
}

export function encodeHeaders(headers: readonly MessageHeader[]): Uint8Array {
  const parts: Uint8Array[] = []
  const view = new DataView(new ArrayBuffer(8))
  for (const header of headers) {
    const name = TEXT.encode(header.name)
    if (name.length > 255) throw new EventStreamCodecError("INVALID_HEADER_LENGTH", `header name too long: ${header.name}`)
    const type = typeOf(header.value)
    const prefix = new Uint8Array(2 + name.length)
    prefix[0] = name.length
    prefix.set(name, 1)
    prefix[1 + name.length] = type
    parts.push(prefix)
    switch (type) {
      case HeaderType.boolTrue:
      case HeaderType.boolFalse:
        break
      case HeaderType.byte:
        parts.push(new Uint8Array([(header.value as number) & 0xff]))
        break
      case HeaderType.short:
        view.setInt16(0, header.value as number, false)
        parts.push(new Uint8Array(view.buffer.slice(0, 2)))
        break
      case HeaderType.integer:
        view.setInt32(0, header.value as number, false)
        parts.push(new Uint8Array(view.buffer.slice(0, 4)))
        break
      case HeaderType.long:
        view.setBigInt64(0, header.value as bigint, false)
        parts.push(new Uint8Array(view.buffer.slice(0, 8)))
        break
      case HeaderType.timestamp:
        view.setBigInt64(0, BigInt((header.value as Date).getTime()), false)
        parts.push(new Uint8Array(view.buffer.slice(0, 8)))
        break
      case HeaderType.byteArray: {
        const bytes = header.value as Uint8Array
        view.setUint16(0, bytes.length, false)
        parts.push(new Uint8Array(view.buffer.slice(0, 2)), bytes)
        break
      }
      case HeaderType.string: {
        const bytes = TEXT.encode(header.value as string)
        view.setUint16(0, bytes.length, false)
        parts.push(new Uint8Array(view.buffer.slice(0, 2)), bytes)
        break
      }
      case HeaderType.uuid: {
        const bytes = header.value as Uint8Array
        if (bytes.length !== 16) throw new EventStreamCodecError("INVALID_HEADER_LENGTH", "uuid headers need 16 bytes")
        parts.push(bytes)
        break
      }
    }
  }
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

export function decodeHeaders(bytes: Uint8Array): MessageHeader[] {
  const headers: MessageHeader[] = []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 0
  const need = (count: number, what: string) => {
    if (offset + count > bytes.length)
      throw new EventStreamCodecError("INVALID_HEADER_LENGTH", `truncated header while reading ${what}`, { offset })
  }
  while (offset < bytes.length) {
    need(1, "name length")
    const nameLength = bytes[offset]!
    offset += 1
    need(nameLength + 1, "name")
    const name = fromUtf8(bytes.subarray(offset, offset + nameLength))
    offset += nameLength
    const type = bytes[offset]!
    offset += 1
    let value: HeaderValue
    switch (type) {
      case HeaderType.boolTrue:
        value = true
        break
      case HeaderType.boolFalse:
        value = false
        break
      case HeaderType.byte:
        need(1, "byte")
        value = view.getInt8(offset)
        offset += 1
        break
      case HeaderType.short:
        need(2, "short")
        value = view.getInt16(offset, false)
        offset += 2
        break
      case HeaderType.integer:
        need(4, "integer")
        value = view.getInt32(offset, false)
        offset += 4
        break
      case HeaderType.long:
        need(8, "long")
        value = view.getBigInt64(offset, false)
        offset += 8
        break
      case HeaderType.timestamp:
        need(8, "timestamp")
        value = new Date(Number(view.getBigInt64(offset, false)))
        offset += 8
        break
      case HeaderType.byteArray: {
        need(2, "byte array length")
        const length = view.getUint16(offset, false)
        offset += 2
        need(length, "byte array")
        value = bytes.slice(offset, offset + length)
        offset += length
        break
      }
      case HeaderType.string: {
        need(2, "string length")
        const length = view.getUint16(offset, false)
        offset += 2
        need(length, "string")
        value = fromUtf8(bytes.subarray(offset, offset + length))
        offset += length
        break
      }
      case HeaderType.uuid:
        need(16, "uuid")
        value = bytes.slice(offset, offset + 16)
        offset += 16
        break
      default:
        throw new EventStreamCodecError("INVALID_HEADER_TYPE", `unknown header type ${type} for ${name}`, { type, name })
    }
    headers.push({ name, value })
  }
  return headers
}
