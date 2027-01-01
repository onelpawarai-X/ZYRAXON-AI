// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * RFC 6455 frame codec: header layout, masking, fragmentation state machine and
 * payload validation. Kept free of I/O so it can be unit tested directly.
 */
import { constants as zlibConstants, deflateRawSync, inflateRawSync } from 'node:zlib'

export const OPCODE = {
  continuation: 0x0,
  text: 0x1,
  binary: 0x2,
  close: 0x8,
  ping: 0x9,
  pong: 0xa,
} as const

export type Opcode = (typeof OPCODE)[keyof typeof OPCODE]

export const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

export const CLOSE_CODE = {
  normal: 1000,
  goingAway: 1001,
  protocolError: 1002,
  unsupportedData: 1003,
  noStatus: 1005,
  abnormal: 1006,
  invalidPayload: 1007,
  policyViolation: 1008,
  messageTooBig: 1009,
  extensionRequired: 1010,
  internalError: 1011,
  tlsHandshake: 1015,
} as const

const INVALID_CLOSE_CODES = new Set([1004, 1005, 1006, 1015])

/** Close codes that may be sent on the wire by an application. */
export function isValidCloseCode(code: number): boolean {
  if (!Number.isInteger(code)) return false
  if (code >= 3000 && code <= 4999) return true
  if (code < 1000 || code > 1014) return false
  return !INVALID_CLOSE_CODES.has(code)
}

export interface FrameHeader {
  fin: boolean
  rsv1: boolean
  opcode: number
  masked: boolean
  payloadLength: number
  /** Total header bytes consumed. */
  headerLength: number
  maskKey?: Buffer
}

export interface DecodeResult {
  header: FrameHeader
  payload: Buffer
  /** Bytes consumed from the input buffer. */
  consumed: number
}

export class FrameError extends Error {
  readonly closeCode: number
  constructor(message: string, closeCode: number = CLOSE_CODE.protocolError) {
    super(message)
    this.name = 'FrameError'
    this.closeCode = closeCode
  }
}

/**
 * Decode a single frame from `buffer`. Returns `undefined` when the buffer does
 * not yet contain a complete frame (streaming friendly).
 */
export function decodeFrame(buffer: Buffer, options: { requireMask?: boolean } = {}): DecodeResult | undefined {
  if (buffer.length < 2) return undefined
  const first = buffer[0]!
  const second = buffer[1]!
  const fin = (first & 0x80) !== 0
  const rsv1 = (first & 0x40) !== 0
  if ((first & 0x30) !== 0) throw new FrameError('reserved bits must be zero')
  const opcode = first & 0x0f
  if (!isKnownOpcode(opcode)) throw new FrameError(`unknown opcode 0x${opcode.toString(16)}`)
  const masked = (second & 0x80) !== 0
  if (options.requireMask && !masked) throw new FrameError('client frames must be masked')
  let length = second & 0x7f
  let offset = 2
  if (length === 126) {
    if (buffer.length < 4) return undefined
    length = buffer.readUInt16BE(2)
    offset = 4
  } else if (length === 127) {
    if (buffer.length < 10) return undefined
    const high = buffer.readUInt32BE(2)
    if (high > 0x1fffff) throw new FrameError('payload length exceeds 2^53')
    length = high * 0x100000000 + buffer.readUInt32BE(6)
    offset = 10
  }
  const maskKey = masked ? buffer.subarray(offset, offset + 4) : undefined
  if (masked) {
    if (buffer.length < offset + 4) return undefined
    offset += 4
  }
  if (buffer.length < offset + length) return undefined
  const raw = Buffer.from(buffer.subarray(offset, offset + length))
  if (maskKey) unmask(raw, maskKey)
  return {
    header: { fin, rsv1, opcode, masked, payloadLength: length, headerLength: offset, maskKey },
    payload: raw,
    consumed: offset + length,
  }
}

export function isKnownOpcode(opcode: number): boolean {
  return opcode === 0 || opcode === 1 || opcode === 2 || opcode === 8 || opcode === 9 || opcode === 10
}

export function isControlOpcode(opcode: number): boolean {
  return opcode >= 0x8
}

/** Apply (or remove) the 4-byte XOR mask in place. */
export function unmask(payload: Buffer, maskKey: Buffer): Buffer {
  for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ maskKey[i & 3]!
  return payload
}

export interface EncodeOptions {
  fin?: boolean
  rsv1?: boolean
  mask?: boolean
  maskKey?: Buffer
  opcode: number
}

/** Encode a single frame, including extended length and optional masking. */
export function encodeFrame(payload: Buffer, options: EncodeOptions): Buffer {
  const { fin = true, rsv1 = false, mask = false, opcode } = options
  const length = payload.length
  let headerLength = 2
  if (length >= 126 && length < 65536) headerLength += 2
  else if (length >= 65536) headerLength += 8
  if (mask) headerLength += 4
  const header = Buffer.allocUnsafe(headerLength)
  header[0] = (fin ? 0x80 : 0) | (rsv1 ? 0x40 : 0) | (opcode & 0x0f)
  let offset = 2
  if (length < 126) {
    header[1] = (mask ? 0x80 : 0) | length
  } else if (length < 65536) {
    header[1] = (mask ? 0x80 : 0) | 126
    header.writeUInt16BE(length, 2)
    offset = 4
  } else {
    header[1] = (mask ? 0x80 : 0) | 127
    header.writeUInt32BE(Math.floor(length / 0x100000000), 2)
    header.writeUInt32BE(length % 0x100000000, 6)
    offset = 10
  }
  if (!mask) return Buffer.concat([header, payload])
  const key = options.maskKey ?? randomMaskKey()
  key.copy(header, offset)
  const masked = Buffer.allocUnsafe(length)
  for (let i = 0; i < length; i++) masked[i] = payload[i]! ^ key[i & 3]!
  return Buffer.concat([header, masked])
}

export function randomMaskKey(): Buffer {
  const key = Buffer.allocUnsafe(4)
  for (let i = 0; i < 4; i++) key[i] = Math.floor(Math.random() * 256)
  return key
}

export interface DeflateOptions {
  /** Context takeover: reuse the zlib stream between messages (default false). */
  contextTakeover?: boolean
  threshold?: number
  level?: number
}

/** Compress a message with the permessage-deflate rules (raw DEFLATE + sync flush trim). */
export function deflateMessage(payload: Buffer, options: DeflateOptions = {}): Buffer {
  const threshold = options.threshold ?? 0
  if (payload.length < threshold) return payload
  const compressed = deflateRawSync(payload, { level: options.level ?? 6, finishFlush: zlibConstants.Z_SYNC_FLUSH } as never)
  // Strip the trailing 0x00 0x00 0xff 0xff empty block as required by RFC 7692.
  return compressed.length >= 4 ? compressed.subarray(0, compressed.length - 4) : compressed
}

export function inflateMessage(payload: Buffer): Buffer {
  if (payload.length === 0) return Buffer.alloc(0)
  const input = Buffer.concat([payload, Buffer.from([0x00, 0x00, 0xff, 0xff])])
  // A sync-flushed stream is not terminated, so inflate must stop at the flush marker.
  return inflateRawSync(input, { finishFlush: zlibConstants.Z_SYNC_FLUSH })
}

/** Decode a close frame payload into code and reason. */
export function decodeClosePayload(payload: Buffer): { code: number; reason: string } {
  if (payload.length === 0) return { code: CLOSE_CODE.noStatus, reason: '' }
  if (payload.length === 1) throw new FrameError('close frame payload must be empty or >= 2 bytes')
  const code = payload.readUInt16BE(0)
  if (!isValidCloseCode(code)) throw new FrameError(`invalid close code ${code}`)
  const reason = new TextDecoder('utf-8', { fatal: true }).decode(payload.subarray(2))
  return { code, reason }
}

export function encodeClosePayload(code: number, reason = ''): Buffer {
  if (code === CLOSE_CODE.noStatus) return Buffer.alloc(0)
  if (!isValidCloseCode(code)) throw new RangeError(`invalid close code ${code}`)
  const reasonBytes = Buffer.from(reason, 'utf8')
  if (reasonBytes.length > 123) throw new RangeError('close reason must be <= 123 bytes')
  const payload = Buffer.allocUnsafe(2 + reasonBytes.length)
  payload.writeUInt16BE(code, 0)
  reasonBytes.copy(payload, 2)
  return payload
}

/** Strict UTF-8 validation for text frames (RFC 6455 §8.1). */
export function isValidUtf8(payload: Buffer): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(payload)
    return true
  } catch {
    return false
  }
}
