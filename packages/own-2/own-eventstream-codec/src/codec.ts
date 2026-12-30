// Copyright (c) 2026 onelpawarai. All rights reserved.

import { crc32 } from "./crc32.ts"
import { EventStreamCodecError } from "./errors.ts"
import { decodeHeaders, encodeHeaders, type MessageHeader } from "./header.ts"

export interface Message {
  headers: MessageHeader[]
  body: Uint8Array
}

export const PRELUDE_LENGTH = 8
export const FRAMING_OVERHEAD = 16 // prelude (8) + prelude CRC (4) + message CRC (4)

export class Encoder {
  encode(message: Message): Uint8Array {
    const headerBytes = encodeHeaders(message.headers)
    const totalLength = FRAMING_OVERHEAD + headerBytes.length + message.body.length
    const out = new Uint8Array(totalLength)
    const view = new DataView(out.buffer)
    view.setUint32(0, totalLength, false)
    view.setUint32(4, headerBytes.length, false)
    view.setUint32(8, crc32(out.subarray(0, PRELUDE_LENGTH)), false)
    out.set(headerBytes, 12)
    out.set(message.body, 12 + headerBytes.length)
    view.setUint32(totalLength - 4, crc32(out.subarray(0, totalLength - 4)), false)
    return out
  }
}

export interface DecoderOptions {
  /** Hard cap on a single frame, guarding against hostile length prefixes. */
  maxMessageLength?: number
}

/**
 * Incremental decoder. Frames may arrive split at arbitrary byte boundaries
 * (chunked HTTP bodies), so incomplete tails are buffered until the next feed.
 */
export class Decoder {
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0)
  private readonly maxMessageLength: number

  constructor(options: DecoderOptions = {}) {
    this.maxMessageLength = options.maxMessageLength ?? 16 * 1024 * 1024
  }

  feed(chunk: Uint8Array): Message[] {
    this.buffer = this.buffer.length === 0 ? chunk.slice() : concat(this.buffer, chunk)
    const messages: Message[] = []
    for (;;) {
      if (this.buffer.length < PRELUDE_LENGTH) break
      const view = new DataView(this.buffer.buffer, this.buffer.byteOffset, this.buffer.byteLength)
      const totalLength = view.getUint32(0, false)
      const headersLength = view.getUint32(4, false)
      if (totalLength < FRAMING_OVERHEAD || headersLength > totalLength - FRAMING_OVERHEAD)
        throw new EventStreamCodecError("INVALID_MESSAGE", "invalid frame lengths", { totalLength, headersLength })
      if (totalLength > this.maxMessageLength)
        throw new EventStreamCodecError("MAX_MESSAGE_LENGTH_EXCEEDED", `frame of ${totalLength} bytes exceeds limit`, {
          totalLength,
          maxMessageLength: this.maxMessageLength,
        })
      if (this.buffer.length < totalLength) break
      messages.push(this.decodeFrame(this.buffer.subarray(0, totalLength)))
      this.buffer = this.buffer.subarray(totalLength).slice()
    }
    return messages
  }

  /** Flushes buffered bytes; throws when a partial frame is left behind. */
  flush(): Message[] {
    if (this.buffer.length === 0) return []
    const pending = this.buffer.length
    this.buffer = new Uint8Array(0)
    throw new EventStreamCodecError("INCOMPLETE_MESSAGE", `stream ended with ${pending} buffered bytes`, { pending })
  }

  private decodeFrame(frame: Uint8Array): Message {
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength)
    const totalLength = view.getUint32(0, false)
    const headersLength = view.getUint32(4, false)
    const preludeCrc = view.getUint32(8, false)
    const expectedPreludeCrc = crc32(frame.subarray(0, PRELUDE_LENGTH))
    if (preludeCrc !== expectedPreludeCrc)
      throw new EventStreamCodecError("PRELUDE_CRC_MISMATCH", "prelude CRC mismatch", { preludeCrc, expectedPreludeCrc })
    const messageCrc = view.getUint32(totalLength - 4, false)
    const expectedMessageCrc = crc32(frame.subarray(0, totalLength - 4))
    if (messageCrc !== expectedMessageCrc)
      throw new EventStreamCodecError("MESSAGE_CRC_MISMATCH", "message CRC mismatch", { messageCrc, expectedMessageCrc })
    const headers = decodeHeaders(frame.subarray(12, 12 + headersLength))
    const body = frame.slice(12 + headersLength, totalLength - 4)
    return { headers, body }
  }
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}
