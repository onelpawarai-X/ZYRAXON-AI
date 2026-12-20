// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError } from "@zyraxon-ai/own-db"

export interface RespPush {
  push: RespValue[]
}

export type RespValue =
  | string
  | number
  | bigint
  | boolean
  | null
  | Buffer
  | RespValue[]
  | Map<RespValue, RespValue>
  | Set<RespValue>
  | RespPush
  | RespError

export interface RespError extends Error {
  code: string
  isRespError: true
}

export function respError(message: string): RespError {
  const [code] = message.split(" ")
  const error = new Error(message) as RespError
  error.name = "RespError"
  error.code = code ?? "ERR"
  error.isRespError = true
  return error
}

export function isRespError(value: unknown): value is RespError {
  return typeof value === "object" && value !== null && (value as RespError).isRespError === true
}

/** Encodes a command as a RESP array of bulk strings. */
export function encodeCommand(args: readonly unknown[]): Buffer {
  const chunks: Buffer[] = [Buffer.from(`*${args.length}\r\n`)]
  for (const arg of args) {
    const bytes = toBytes(arg)
    chunks.push(Buffer.from(`$${bytes.length}\r\n`), bytes, Buffer.from("\r\n"))
  }
  return Buffer.concat(chunks)
}

export function toBytes(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) return Buffer.from(value)
  if (value instanceof Date) return Buffer.from(value.toISOString())
  if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") return Buffer.from(String(value))
  if (value === null || value === undefined) throw new DbError({ code: "REDIS_INVALID_ARG", category: "internal", message: "cannot encode null argument" })
  return Buffer.from(String(value), "utf8")
}

export class RespDecoder {
  private buffer: Buffer = Buffer.alloc(0)
  private offset = 0

  push(chunk: Buffer): void {
    this.buffer = this.offset === 0 && this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer.subarray(this.offset), chunk])
    this.offset = 0
  }

  get pending(): number {
    return this.buffer.length - this.offset
  }

  /** Returns the next complete value, or undefined when more bytes are needed. */
  next(): RespValue | undefined {
    if (this.buffer.length - this.offset === 0) return undefined
    const start = this.offset
    const result = this.parse()
    if (result === INCOMPLETE) {
      this.offset = start
      return undefined
    }
    return result
  }

  private parse(): RespValue | typeof INCOMPLETE {
    const line = this.readLine()
    if (line === undefined) return INCOMPLETE
    const type = String.fromCharCode(line[0]!)
    const body = line.subarray(1).toString("utf8")
    switch (type) {
      case "+":
        return body
      case "-":
        return respError(body)
      case ":":
        return Number(body)
      case "(":
        return BigInt(body)
      case ",":
        return Number(body)
      case "#":
        return body === "t"
      case "_":
        return null
      case "$": {
        const length = Number(body)
        if (length === -1) return null
        if (this.buffer.length - this.offset < length + 2) return INCOMPLETE
        const value = this.buffer.subarray(this.offset, this.offset + length)
        this.offset += length + 2
        return value.toString("utf8")
      }
      case "=": {
        const length = Number(body)
        if (this.buffer.length - this.offset < length + 2) return INCOMPLETE
        const value = this.buffer.subarray(this.offset, this.offset + length)
        this.offset += length + 2
        return value.toString("utf8")
      }
      case "*":
      case "~": {
        const count = Number(body)
        if (count === -1) return null
        const values: RespValue[] = []
        for (let index = 0; index < count; index += 1) {
          const value = this.parse()
          if (value === INCOMPLETE) return INCOMPLETE
          values.push(value)
        }
        return values
      }
      case "%": {
        const count = Number(body)
        const map = new Map<RespValue, RespValue>()
        for (let index = 0; index < count; index += 1) {
          const key = this.parse()
          if (key === INCOMPLETE) return INCOMPLETE
          const value = this.parse()
          if (value === INCOMPLETE) return INCOMPLETE
          map.set(key, value)
        }
        return map
      }
      case ">": {
        const count = Number(body)
        const values: RespValue[] = []
        for (let index = 0; index < count; index += 1) {
          const value = this.parse()
          if (value === INCOMPLETE) return INCOMPLETE
          values.push(value)
        }
        return { push: values }
      }
      default:
        throw new DbError({ code: "REDIS_PROTOCOL", category: "protocol", message: `unknown RESP type '${type}'` })
    }
  }

  private readLine(): Buffer | undefined {
    const end = this.buffer.indexOf("\r\n", this.offset)
    if (end === -1) return undefined
    const line = this.buffer.subarray(this.offset, end)
    this.offset = end + 2
    return line
  }
}

const INCOMPLETE = Symbol("incomplete")

/** Converts a RESP value into a plain JS value (buffers/strings/maps preserved). */
export function toPlain(value: RespValue): unknown {
  if (typeof value === "object" && value !== null && "push" in value && Array.isArray((value as RespPush).push)) {
    return (value as RespPush).push.map(toPlain)
  }
  if (value instanceof Map) {
    const object: Record<string, unknown> = {}
    for (const [key, entry] of value) object[String(toPlain(key))] = toPlain(entry)
    return object
  }
  if (Array.isArray(value)) return value.map(toPlain)
  if (typeof value === "bigint") return value
  return value
}

/** Encodes any JS value as a RESP3-friendly command argument. */
export function encodeValue(value: unknown): Buffer {
  if (value === null || value === undefined) return Buffer.from("")
  return toBytes(value)
}

export interface RedisReply<T = unknown> {
  value: T
  error?: RespError
}

/** Parses a RESP stream into a single value (for tests and fixtures). */
export function decodeAll(input: Buffer): RespValue[] {
  const decoder = new RespDecoder()
  decoder.push(input)
  const values: RespValue[] = []
  for (;;) {
    const value = decoder.next()
    if (value === undefined) return values
    values.push(value)
  }
}
