// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * RFC 6455 framing: encoding, incremental decoding, masking, close payloads
 * and UTF-8 validation.
 */

export const Opcodes = {
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa,
} as const

export type Opcode = (typeof Opcodes)[keyof typeof Opcodes]

export const CloseCodes = {
  NORMAL: 1000,
  GOING_AWAY: 1001,
  PROTOCOL_ERROR: 1002,
  UNSUPPORTED_DATA: 1003,
  NO_STATUS: 1005,
  ABNORMAL: 1006,
  INVALID_PAYLOAD: 1007,
  POLICY_VIOLATION: 1008,
  MESSAGE_TOO_BIG: 1009,
  MANDATORY_EXTENSION: 1010,
  INTERNAL_ERROR: 1011,
  SERVICE_RESTART: 1012,
  TRY_AGAIN_LATER: 1013,
  BAD_GATEWAY: 1014,
} as const

const VALID_CLOSE_CODES = new Set<number>([
  1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014,
])

export function isValidCloseCode(code: number): boolean {
  return VALID_CLOSE_CODES.has(code) || (code >= 3000 && code <= 4999)
}

export class FrameError extends Error {
  readonly closeCode: number

  constructor(message: string, closeCode: number = CloseCodes.PROTOCOL_ERROR) {
    super(message)
    this.name = "FrameError"
    this.closeCode = closeCode
  }
}

export interface Frame {
  fin: boolean
  opcode: number
  payload: Buffer
  masked: boolean
  rsv1: boolean
}

export interface EncodeOptions {
  fin?: boolean
  mask?: boolean
  rsv1?: boolean
  maskKey?: Buffer
}

/** Encodes a single WebSocket frame. */
export function encodeFrame(opcode: number, payload: Buffer, options: EncodeOptions = {}): Buffer {
  const fin = options.fin ?? true
  const mask = options.mask ?? false
  const rsv1 = options.rsv1 ?? false
  const length = payload.length

  let headerLength = 2
  if (length >= 126 && length <= 0xffff) headerLength += 2
  else if (length > 0xffff) headerLength += 8
  if (mask) headerLength += 4

  const header = Buffer.alloc(headerLength)
  header[0] = (fin ? 0x80 : 0) | (rsv1 ? 0x40 : 0) | opcode

  let offset = 2
  if (length < 126) {
    header[1] = (mask ? 0x80 : 0) | length
  } else if (length <= 0xffff) {
    header[1] = (mask ? 0x80 : 0) | 126
    header.writeUInt16BE(length, 2)
    offset = 4
  } else {
    header[1] = (mask ? 0x80 : 0) | 127
    header.writeBigUInt64BE(BigInt(length), 2)
    offset = 10
  }

  if (!mask) return Buffer.concat([header, payload])

  const key = options.maskKey ?? Buffer.from([0x12, 0x34, 0x56, 0x78])
  key.copy(header, offset)
  const masked = Buffer.allocUnsafe(length)
  for (let index = 0; index < length; index++) masked[index] = payload[index]! ^ key[index & 3]!
  return Buffer.concat([header, masked])
}

export interface DecoderOptions {
  maxPayload?: number
  /** Server-side decoders require masked frames; client-side decoders require unmasked frames. */
  requireMask?: boolean
  /** Client-side decoders must reject masked frames from servers. */
  rejectMask?: boolean
}

/** Incremental frame decoder that tolerates arbitrary TCP chunking. */
export class FrameDecoder {
  private buffer: Buffer = Buffer.alloc(0)
  private readonly maxPayload: number
  private readonly requireMask: boolean
  private readonly rejectMask: boolean
  private fragmentedOpcode: number | null = null
  private fragmentedSize = 0

  constructor(options: DecoderOptions = {}) {
    this.maxPayload = options.maxPayload ?? 100 * 1024 * 1024
    this.requireMask = options.requireMask ?? false
    this.rejectMask = options.rejectMask ?? false
  }

  /** Appends bytes and returns every complete frame that became available. */
  push(chunk: Buffer): Frame[] {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk
    const frames: Frame[] = []

    for (;;) {
      const frame = this.readFrame()
      if (!frame) break
      frames.push(frame)
    }
    return frames
  }

  private readFrame(): Frame | null {
    const buffer = this.buffer
    if (buffer.length < 2) return null

    const first = buffer[0]!
    const second = buffer[1]!
    const fin = (first & 0x80) !== 0
    const rsv1 = (first & 0x40) !== 0
    const rsv23 = first & 0x30
    const opcode = first & 0x0f
    const masked = (second & 0x80) !== 0
    let length = second & 0x7f
    let offset = 2

    if (rsv23 !== 0) throw new FrameError("RSV2/RSV3 must be zero")
    if (opcode >= 0x8 && opcode !== Opcodes.CLOSE && opcode !== Opcodes.PING && opcode !== Opcodes.PONG) {
      throw new FrameError(`unknown opcode ${opcode}`)
    }
    if (opcode > 0xa) throw new FrameError(`unknown opcode ${opcode}`)
    if (this.requireMask && !masked) throw new FrameError("client frames must be masked")
    if (this.rejectMask && masked) throw new FrameError("server frames must not be masked")

    if (length === 126) {
      if (buffer.length < 4) return null
      length = buffer.readUInt16BE(2)
      offset = 4
    } else if (length === 127) {
      if (buffer.length < 10) return null
      const big = buffer.readBigUInt64BE(2)
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new FrameError("payload length exceeds safe integer", CloseCodes.MESSAGE_TOO_BIG)
      length = Number(big)
      offset = 10
    }

    if (length > this.maxPayload) throw new FrameError("payload exceeds maxPayload", CloseCodes.MESSAGE_TOO_BIG)

    const isControl = opcode >= 0x8
    if (isControl) {
      if (!fin) throw new FrameError("control frames must not be fragmented")
      if (length > 125) throw new FrameError("control frame payload too large")
    }

    let maskKey: Buffer | null = null
    if (masked) {
      if (buffer.length < offset + 4) return null
      maskKey = buffer.subarray(offset, offset + 4)
      offset += 4
    }

    if (buffer.length < offset + length) return null

    let payload = buffer.subarray(offset, offset + length)
    if (maskKey) {
      const unmasked = Buffer.allocUnsafe(length)
      for (let index = 0; index < length; index++) unmasked[index] = payload[index]! ^ maskKey[index & 3]!
      payload = unmasked
    } else {
      payload = Buffer.from(payload)
    }

    this.buffer = buffer.subarray(offset + length)

    // Fragment bookkeeping keeps the accumulated message size bounded.
    if (opcode === Opcodes.TEXT || opcode === Opcodes.BINARY) {
      if (this.fragmentedOpcode !== null) throw new FrameError("new data frame while a fragmented message is open")
      if (!fin) {
        this.fragmentedOpcode = opcode
        this.fragmentedSize = length
      }
    } else if (opcode === Opcodes.CONTINUATION) {
      if (this.fragmentedOpcode === null) throw new FrameError("unexpected continuation frame")
      this.fragmentedSize += length
      if (this.fragmentedSize > this.maxPayload) throw new FrameError("message exceeds maxPayload", CloseCodes.MESSAGE_TOO_BIG)
      if (fin) {
        this.fragmentedOpcode = null
        this.fragmentedSize = 0
      }
    }

    return { fin, opcode, payload, masked, rsv1 }
  }
}

const utf8 = new TextDecoder("utf-8", { fatal: true })

/** Strict UTF-8 decoding used for text frames and close reasons. */
export function decodeUtf8(payload: Buffer): string {
  try {
    return utf8.decode(payload)
  } catch {
    throw new FrameError("invalid UTF-8 payload", CloseCodes.INVALID_PAYLOAD)
  }
}

export function isValidUtf8(payload: Buffer): boolean {
  try {
    utf8.decode(payload)
    return true
  } catch {
    return false
  }
}

export interface ClosePayload {
  code: number
  reason: string
}

/** Parses a close frame payload. */
export function parseClosePayload(payload: Buffer): ClosePayload {
  if (payload.length === 0) return { code: CloseCodes.NO_STATUS, reason: "" }
  if (payload.length === 1) throw new FrameError("close payload must be empty or at least 2 bytes")
  const code = payload.readUInt16BE(0)
  if (!isValidCloseCode(code)) throw new FrameError(`invalid close code ${code}`)
  return { code, reason: decodeUtf8(payload.subarray(2)) }
}

/** Serialises a close payload, validating the code and reason length. */
export function encodeClosePayload(code: number = CloseCodes.NORMAL, reason = ""): Buffer {
  if (code === CloseCodes.NO_STATUS) return Buffer.alloc(0)
  if (!isValidCloseCode(code)) throw new RangeError(`invalid close code: ${code}`)
  const reasonBuffer = Buffer.from(reason, "utf8")
  if (reasonBuffer.length > 123) throw new RangeError("close reason must be at most 123 bytes")
  const payload = Buffer.alloc(2 + reasonBuffer.length)
  payload.writeUInt16BE(code, 0)
  reasonBuffer.copy(payload, 2)
  return payload
}
