// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * UTF-8 and byte helpers. Replaces `@smithy/util-utf8` and the ad-hoc
 * Buffer/TextEncoder snippets scattered through the workspace.
 */

export type ByteSource = Uint8Array | ArrayBufferLike | ArrayBufferView | number[]

const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true })

export class Utf8Error extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = "Utf8Error"
    this.code = code
  }
}

export function toUint8Array(input: ByteSource | string): Uint8Array {
  if (typeof input === "string") return encoder.encode(input)
  if (input instanceof Uint8Array) return input
  if (Array.isArray(input)) return Uint8Array.from(input)
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  if (input instanceof ArrayBuffer || typeof SharedArrayBuffer !== "undefined" && input instanceof SharedArrayBuffer)
    return new Uint8Array(input)
  throw new Utf8Error("INVALID_SOURCE", `cannot convert ${typeof input} to bytes`)
}

/** Decodes UTF-8 bytes, stripping a leading BOM (matching Smithy's behaviour). */
export function fromUtf8(input: ByteSource): string {
  const text = decoder.decode(toUint8Array(input))
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

export function toUtf8(input: string): Uint8Array {
  return encoder.encode(input)
}

export function utf8Length(input: string): number {
  let bytes = 0
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = input.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i++
      } else bytes += 3
    } else bytes += 3
  }
  return bytes
}

export function concatBytes(...chunks: ByteSource[]): Uint8Array {
  const parts = chunks.map(toUint8Array)
  let total = 0
  for (const part of parts) total += part.byteLength
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

export function toHex(bytes: ByteSource): string {
  let out = ""
  for (const byte of toUint8Array(bytes)) out += byte.toString(16).padStart(2, "0")
  return out
}

export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Utf8Error("INVALID_HEX", "hex string must have an even length")
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    if (Number.isNaN(byte)) throw new Utf8Error("INVALID_HEX", `invalid hex byte at offset ${i * 2}`)
    out[i] = byte
  }
  return out
}

export function toBase64(bytes: ByteSource): string {
  return Buffer.from(toUint8Array(bytes)).toString("base64")
}

export function fromBase64(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64"))
}

export function toBase64Url(bytes: ByteSource): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4)
  return fromBase64(padded)
}

export function equalsBytes(a: ByteSource, b: ByteSource): boolean {
  const left = toUint8Array(a)
  const right = toUint8Array(b)
  if (left.byteLength !== right.byteLength) return false
  let diff = 0
  for (let i = 0; i < left.byteLength; i++) diff |= left[i]! ^ right[i]!
  return diff === 0
}

/**
 * Incremental decoder for streams whose chunk boundaries can split a
 * multi-byte code point (SSE/NDJSON over the wire). `TextDecoder` keeps the
 * incomplete tail internally when `stream: true`.
 */
export class Utf8StreamDecoder {
  private readonly inner = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true })
  private started = false

  push(chunk: ByteSource): string {
    const text = this.inner.decode(toUint8Array(chunk), { stream: true })
    if (!this.started) {
      this.started = true
      return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
    }
    return text
  }

  flush(): string {
    return this.inner.decode()
  }
}

export function isValidUtf8(bytes: ByteSource): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(toUint8Array(bytes))
    return true
  } catch {
    return false
  }
}
