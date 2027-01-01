// Copyright (c) 2027 onelpawarai. All rights reserved.

import { encode as encodePng } from "@zyraxon-ai/own-png"
import { rsEncode } from "./gf"
import {
  alignmentPositions,
  assertSpec,
  blocksFor,
  dataCodewordCount,
  EC_LEVEL_BITS,
  MAX_SUPPORTED_VERSION,
  sizeForVersion,
  type EcLevel,
} from "./spec"

export interface QrOptions {
  ecLevel?: EcLevel
  /** Forces a version (1-10); by default the smallest that fits is chosen. */
  version?: number
  mask?: number
  boostEcc?: boolean
}

export interface QrCode {
  version: number
  size: number
  ecLevel: EcLevel
  mask: number
  /** Row-major modules: 1 = dark, 0 = light. */
  modules: Uint8Array
  data: Uint8Array
}

class BitBuffer {
  bits: number[] = []

  append(value: number, length: number): void {
    for (let index = length - 1; index >= 0; index -= 1) this.bits.push((value >>> index) & 1)
  }

  get length(): number {
    return this.bits.length
  }

  toBytes(): Uint8Array {
    const bytes = new Uint8Array(Math.ceil(this.bits.length / 8))
    for (let index = 0; index < this.bits.length; index += 1) {
      if (this.bits[index] === 1) bytes[index >> 3] = bytes[index >> 3]! | (0x80 >> (index & 7))
    }
    return bytes
  }
}

const MODE_BYTE = 0b0100

function charCountBits(version: number): number {
  return version <= 9 ? 8 : 16
}

export function encodeText(text: string, options: QrOptions = {}): QrCode {
  const bytes = new TextEncoder().encode(text)
  const requestedLevel = options.ecLevel ?? "M"
  const order: EcLevel[] = ["L", "M", "Q", "H"]
  const candidates = options.boostEcc
    ? order.slice(order.indexOf(requestedLevel)).concat(order.slice(0, order.indexOf(requestedLevel))).reverse().slice(0, 1)
    : [requestedLevel]
  let lastError: unknown
  for (const level of candidates.length > 0 ? candidates : [requestedLevel]) {
    try {
      return encodeWithLevel(bytes, level, options)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error("could not encode QR code")
}

function encodeWithLevel(bytes: Uint8Array, level: EcLevel, options: QrOptions): QrCode {
  let version = options.version ?? 0
  if (version === 0) {
    for (let candidate = 1; candidate <= MAX_SUPPORTED_VERSION; candidate += 1) {
      const capacity = dataCodewordCount(candidate, level) * 8
      const needed = 4 + charCountBits(candidate) + bytes.length * 8
      if (needed <= capacity) {
        version = candidate
        break
      }
    }
    if (version === 0) throw new Error(`data too long for a version ${MAX_SUPPORTED_VERSION} QR code at level ${level} (${bytes.length} bytes)`)
  }
  if (version < 1 || version > MAX_SUPPORTED_VERSION) throw new Error(`unsupported QR version ${version}; supported 1-${MAX_SUPPORTED_VERSION}`)
  const spec = assertSpec(version, level)
  const capacityBits = dataCodewordCount(version, level) * 8
  const buffer = new BitBuffer()
  buffer.append(MODE_BYTE, 4)
  buffer.append(bytes.length, charCountBits(version))
  for (const byte of bytes) buffer.append(byte, 8)
  if (buffer.length > capacityBits) throw new Error(`data does not fit in version ${version}-${level}`)
  const terminator = Math.min(4, capacityBits - buffer.length)
  buffer.append(0, terminator)
  while (buffer.length % 8 !== 0) buffer.append(0, 1)
  const data = buffer.toBytes()
  const capacityBytes = capacityBits / 8
  const padded = new Uint8Array(capacityBytes)
  padded.set(data)
  for (let index = data.length, toggle = 0; index < capacityBytes; index += 1, toggle += 1) padded[index] = toggle % 2 === 0 ? 0xec : 0x11

  const blocks = blocksFor(version, level)
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let cursor = 0
  for (const block of blocks) {
    const chunk = padded.subarray(cursor, cursor + block.dataCodewords)
    cursor += block.dataCodewords
    dataBlocks.push(chunk)
    ecBlocks.push(rsEncode(chunk, block.ecCodewords))
  }
  const maxData = Math.max(...dataBlocks.map((block) => block.length))
  const maxEc = Math.max(...ecBlocks.map((block) => block.length))
  const interleaved: number[] = []
  for (let index = 0; index < maxData; index += 1) {
    for (const block of dataBlocks) if (index < block.length) interleaved.push(block[index]!)
  }
  for (let index = 0; index < maxEc; index += 1) {
    for (const block of ecBlocks) if (index < block.length) interleaved.push(block[index]!)
  }
  const codewords = Uint8Array.from(interleaved)
  if (codewords.length !== spec.groups.reduce((sum, group) => sum + group.count * (group.dataCodewords + spec.ecCodewords), 0)) {
    throw new Error("internal error: codeword count mismatch")
  }

  const size = sizeForVersion(version)
  const matrix = new Uint8Array(size * size)
  const reserved = new Uint8Array(size * size)
  const set = (x: number, y: number, dark: boolean, reserve = true) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    matrix[y * size + x] = dark ? 1 : 0
    if (reserve) reserved[y * size + x] = 1
  }

  const finder = (centerX: number, centerY: number) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy))
        set(centerX + dx, centerY + dy, distance !== 2 && distance !== 4)
      }
    }
  }
  finder(3, 3)
  finder(size - 4, 3)
  finder(3, size - 4)

  for (let index = 0; index < size; index += 1) {
    set(6, index, index % 2 === 0)
    set(index, 6, index % 2 === 0)
  }

  const alignment = alignmentPositions(version)
  for (const y of alignment) {
    for (const x of alignment) {
      if ((x === 6 && y === 6) || (x === 6 && y === size - 7) || (x === size - 7 && y === 6)) continue
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) set(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
      }
    }
  }

  // Reserve format information areas and the dark module.
  for (let index = 0; index <= 8; index += 1) {
    if (index !== 6) {
      set(8, index, false)
      set(index, 8, false)
    }
  }
  for (let index = 0; index < 8; index += 1) {
    set(size - 1 - index, 8, false)
    set(8, size - 1 - index, false)
  }
  set(8, size - 8, true)

  if (version >= 7) {
    for (let index = 0; index < 18; index += 1) {
      const a = size - 11 + (index % 3)
      const b = Math.floor(index / 3)
      set(a, b, false)
      set(b, a, false)
    }
  }

  let bitIndex = 0
  const totalBits = codewords.length * 8
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let offset = 0; offset < 2; offset += 1) {
        const x = right - offset
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vertical : vertical
        if (reserved[y * size + x] === 1) continue
        let dark = false
        if (bitIndex < totalBits) dark = ((codewords[bitIndex >> 3]! >> (7 - (bitIndex & 7))) & 1) === 1
        matrix[y * size + x] = dark ? 1 : 0
        bitIndex += 1
      }
    }
  }

  const maskPatterns = [
    (x: number, y: number) => (x + y) % 2 === 0,
    (_x: number, y: number) => y % 2 === 0,
    (x: number) => x % 3 === 0,
    (x: number, y: number) => (x + y) % 3 === 0,
    (x: number, y: number) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
    (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ]

  const drawFormat = (target: Uint8Array, mask: number) => {
    const data = (EC_LEVEL_BITS[level] << 3) | mask
    let remainder = data
    for (let index = 0; index < 10; index += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537)
    const bits = ((data << 10) | remainder) ^ 0x5412
    const bit = (position: number) => ((bits >> position) & 1) === 1
    const put = (x: number, y: number, dark: boolean) => {
      target[y * size + x] = dark ? 1 : 0
    }
    for (let index = 0; index <= 5; index += 1) put(8, index, bit(index))
    put(8, 7, bit(6))
    put(8, 8, bit(7))
    put(7, 8, bit(8))
    for (let index = 9; index < 15; index += 1) put(14 - index, 8, bit(index))
    for (let index = 0; index < 8; index += 1) put(size - 1 - index, 8, bit(index))
    for (let index = 8; index < 15; index += 1) put(8, size - 15 + index, bit(index))
    put(8, size - 8, true)
  }

  const drawVersion = (target: Uint8Array) => {
    if (version < 7) return
    let remainder = version
    for (let index = 0; index < 12; index += 1) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25)
    const bits = (version << 12) | remainder
    for (let index = 0; index < 18; index += 1) {
      const dark = ((bits >> index) & 1) === 1
      const a = size - 11 + (index % 3)
      const b = Math.floor(index / 3)
      target[b * size + a] = dark ? 1 : 0
      target[a * size + b] = dark ? 1 : 0
    }
  }

  const applyMask = (mask: number): Uint8Array => {
    const result = Uint8Array.from(matrix)
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (reserved[y * size + x] === 1) continue
        if (maskPatterns[mask]!(x, y)) result[y * size + x] = result[y * size + x]! ^ 1
      }
    }
    drawFormat(result, mask)
    drawVersion(result)
    return result
  }

  const candidates = options.mask !== undefined ? [options.mask] : [0, 1, 2, 3, 4, 5, 6, 7]
  let best: { mask: number; modules: Uint8Array; penalty: number } | undefined
  for (const mask of candidates) {
    const modules = applyMask(mask)
    const penalty = penaltyScore(modules, size)
    if (!best || penalty < best.penalty) best = { mask, modules, penalty }
  }
  return { version, size, ecLevel: level, mask: best!.mask, modules: best!.modules, data: codewords }
}

export function penaltyScore(modules: Uint8Array, size: number): number {
  let penalty = 0
  const at = (x: number, y: number) => modules[y * size + x]!
  // Rule 1: runs of five or more identical modules.
  for (let y = 0; y < size; y += 1) {
    let run = 1
    for (let x = 1; x < size; x += 1) {
      if (at(x, y) === at(x - 1, y)) run += 1
      else {
        if (run >= 5) penalty += 3 + (run - 5)
        run = 1
      }
    }
    if (run >= 5) penalty += 3 + (run - 5)
  }
  for (let x = 0; x < size; x += 1) {
    let run = 1
    for (let y = 1; y < size; y += 1) {
      if (at(x, y) === at(x, y - 1)) run += 1
      else {
        if (run >= 5) penalty += 3 + (run - 5)
        run = 1
      }
    }
    if (run >= 5) penalty += 3 + (run - 5)
  }
  // Rule 2: 2x2 blocks of identical modules.
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const value = at(x, y)
      if (value === at(x + 1, y) && value === at(x, y + 1) && value === at(x + 1, y + 1)) penalty += 3
    }
  }
  // Rule 3: finder-like patterns.
  const patterns = ["10111010000", "00001011101"]
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x <= size - 11; x += 1) {
      let row = ""
      let column = ""
      for (let offset = 0; offset < 11; offset += 1) {
        row += String(at(x + offset, y))
        column += String(at(y, x + offset))
      }
      if (patterns.includes(row)) penalty += 40
      if (patterns.includes(column)) penalty += 40
    }
  }
  // Rule 4: deviation from 50% dark modules.
  let dark = 0
  for (const value of modules) dark += value
  const percent = (dark * 100) / (size * size)
  penalty += Math.floor(Math.abs(percent - 50) / 5) * 10
  return penalty
}

export interface RenderOptions {
  scale?: number
  margin?: number
  dark?: [number, number, number]
  light?: [number, number, number]
  transparent?: boolean
}

/** Renders a QR code as RGBA pixels. */
export function toRGBA(code: QrCode, options: RenderOptions = {}): { width: number; height: number; data: Uint8Array } {
  const scale = Math.max(1, Math.floor(options.scale ?? 8))
  const margin = Math.max(0, Math.floor(options.margin ?? 4))
  const dimension = (code.size + margin * 2) * scale
  const dark = options.dark ?? [0, 0, 0]
  const light = options.light ?? [255, 255, 255]
  const data = new Uint8Array(dimension * dimension * 4)
  for (let y = 0; y < dimension; y += 1) {
    for (let x = 0; x < dimension; x += 1) {
      const moduleX = Math.floor(x / scale) - margin
      const moduleY = Math.floor(y / scale) - margin
      const inside = moduleX >= 0 && moduleY >= 0 && moduleX < code.size && moduleY < code.size
      const isDark = inside && code.modules[moduleY * code.size + moduleX] === 1
      const offset = (y * dimension + x) * 4
      const color = isDark ? dark : light
      data[offset] = color[0]
      data[offset + 1] = color[1]
      data[offset + 2] = color[2]
      data[offset + 3] = !isDark && options.transparent ? 0 : 255
    }
  }
  return { width: dimension, height: dimension, data }
}

/** Renders a QR code as a PNG buffer using the own-png codec. */
export function toPNG(code: QrCode, options: RenderOptions = {}): Uint8Array {
  const rgba = toRGBA(code, options)
  return encodePng(rgba, { filter: "adaptive", text: { Software: "zyraxon-own-qr" } })
}

/** ASCII rendering, handy for logs and tests. */
export function toString(code: QrCode, options: { margin?: number } = {}): string {
  const margin = options.margin ?? 2
  const lines: string[] = []
  for (let y = -margin; y < code.size + margin; y += 1) {
    let line = ""
    for (let x = -margin; x < code.size + margin; x += 1) {
      const inside = x >= 0 && y >= 0 && x < code.size && y < code.size
      line += inside && code.modules[y * code.size + x] === 1 ? "██" : "  "
    }
    lines.push(line)
  }
  return lines.join("\n")
}
