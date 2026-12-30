// Copyright (c) 2026 onelpawarai. All rights reserved.

import { decode as decodePng } from "@zyraxon-ai/own-png"
import { rsDecode } from "./gf"
import { alignmentPositions, blocksFor, EC_LEVEL_FROM_BITS, MAX_SUPPORTED_VERSION, sizeForVersion, totalCodewords, type EcLevel } from "./spec"

export interface QrPoint {
  x: number
  y: number
}

export interface QrDecodeResult {
  data: string
  bytes: Uint8Array
  version: number
  ecLevel: EcLevel
  mask: number
  corrected: number
  location: { topLeft: QrPoint; topRight: QrPoint; bottomLeft: QrPoint; alignment?: QrPoint }
}

export interface DecodeOptions {
  inversionAttempts?: "dontInvert" | "onlyInvert" | "attemptBoth" | "invertFirst"
}

interface Finder {
  x: number
  y: number
  moduleSize: number
  count: number
}

function grayscale(image: { data: Uint8Array; width: number; height: number }): Uint8Array {
  const { data, width, height } = image
  const gray = new Uint8Array(width * height)
  const channels = data.length / (width * height)
  for (let index = 0; index < gray.length; index += 1) {
    const offset = index * channels
    if (channels >= 3) gray[index] = Math.round(0.299 * data[offset]! + 0.587 * data[offset + 1]! + 0.114 * data[offset + 2]!)
    else gray[index] = data[offset]!
  }
  return gray
}

function otsu(gray: Uint8Array): number {
  const histogram = new Uint32Array(256)
  for (const value of gray) histogram[value]! += 1
  const total = gray.length
  let sum = 0
  for (let index = 0; index < 256; index += 1) sum += index * histogram[index]!
  let sumBackground = 0
  let weightBackground = 0
  let best = 0
  let threshold = 127
  for (let index = 0; index < 256; index += 1) {
    weightBackground += histogram[index]!
    if (weightBackground === 0) continue
    const weightForeground = total - weightBackground
    if (weightForeground === 0) break
    sumBackground += index * histogram[index]!
    const meanBackground = sumBackground / weightBackground
    const meanForeground = (sum - sumBackground) / weightForeground
    const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2
    if (variance > best) {
      best = variance
      threshold = index
    }
  }
  return threshold
}

function binarize(gray: Uint8Array, width: number, height: number, invert: boolean): Uint8Array {
  const threshold = otsu(gray)
  const out = new Uint8Array(gray.length)
  for (let index = 0; index < gray.length; index += 1) {
    const dark = gray[index]! <= threshold
    out[index] = (invert ? !dark : dark) ? 1 : 0
  }
  void width
  void height
  return out
}

function isFinderRun(runs: number[]): boolean {
  const total = runs.reduce((sum, run) => sum + run, 0)
  if (total < 7) return false
  const moduleSize = total / 7
  const tolerance = moduleSize * 0.6
  const expected = [1, 1, 3, 1, 1]
  for (let index = 0; index < 5; index += 1) {
    if (Math.abs(runs[index]! - expected[index]! * moduleSize) > tolerance) return false
  }
  return true
}

function findFinders(binary: Uint8Array, width: number, height: number): Finder[] {
  const candidates: Finder[] = []
  for (let y = 0; y < height; y += 1) {
    let x = 0
    while (x < width) {
      if (binary[y * width + x] !== 1) {
        x += 1
        continue
      }
      const runs: number[] = []
      let cursor = x
      let color = 1
      while (cursor < width && runs.length < 5) {
        let run = 0
        while (cursor < width && binary[y * width + cursor] === color) {
          run += 1
          cursor += 1
        }
        runs.push(run)
        color = color === 1 ? 0 : 1
      }
      if (runs.length !== 5 || !isFinderRun(runs)) {
        x += 1
        continue
      }
      const total = runs.reduce((sum, run) => sum + run, 0)
      const centerX = x + runs[0]! + runs[1]! + Math.floor(runs[2]! / 2)
      const moduleSize = total / 7
      // Verify the full 7x7 finder template around the candidate centre. This is
      // more robust than vertical run ratios because adjacent data modules can
      // extend the light runs above and below the pattern.
      const template = [
        [1, 1, 1, 1, 1, 1, 1],
        [1, 0, 0, 0, 0, 0, 1],
        [1, 0, 1, 1, 1, 0, 1],
        [1, 0, 1, 1, 1, 0, 1],
        [1, 0, 1, 1, 1, 0, 1],
        [1, 0, 0, 0, 0, 0, 1],
        [1, 1, 1, 1, 1, 1, 1],
      ]
      let top = y
      let bottom = y
      while (top - 1 >= 0 && binary[(top - 1) * width + centerX] === 1) top -= 1
      while (bottom + 1 < height && binary[(bottom + 1) * width + centerX] === 1) bottom += 1
      const centerY = Math.round((top + bottom) / 2)
      let mismatches = 0
      let sampled = 0
      for (let row = 0; row < 7; row += 1) {
        for (let columnIndex = 0; columnIndex < 7; columnIndex += 1) {
          const px = Math.round(centerX + (columnIndex - 3) * moduleSize)
          const py = Math.round(centerY + (row - 3) * moduleSize)
          if (px < 0 || py < 0 || px >= width || py >= height) {
            mismatches += 1
            continue
          }
          sampled += 1
          if ((binary[py * width + px] === 1 ? 1 : 0) !== template[row]![columnIndex]!) mismatches += 1
        }
      }
      if (sampled < 40 || mismatches > 8) {
        x += 1
        continue
      }
      candidates.push({ x: centerX, y: centerY, moduleSize, count: 1 })
      x = Math.max(cursor, x + 1)
    }
  }
  // Cluster candidates that describe the same finder pattern.
  const clusters: Finder[] = []
  for (const candidate of candidates) {
    const existing = clusters.find((cluster) => Math.abs(cluster.x - candidate.x) <= cluster.moduleSize * 2 && Math.abs(cluster.y - candidate.y) <= cluster.moduleSize * 2)
    if (existing) {
      existing.x = (existing.x * existing.count + candidate.x) / (existing.count + 1)
      existing.y = (existing.y * existing.count + candidate.y) / (existing.count + 1)
      existing.moduleSize = (existing.moduleSize * existing.count + candidate.moduleSize) / (existing.count + 1)
      existing.count += 1
    } else clusters.push({ ...candidate })
  }
  return clusters.sort((a, b) => b.count - a.count).slice(0, 8)
}

function distance(a: QrPoint, b: QrPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function functionModules(version: number): Uint8Array {
  const size = sizeForVersion(version)
  const reserved = new Uint8Array(size * size)
  const mark = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < size && y < size) reserved[y * size + x] = 1
  }
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) mark(cx + dx, cy + dy)
  }
  finder(3, 3)
  finder(size - 4, 3)
  finder(3, size - 4)
  for (let index = 0; index < size; index += 1) {
    mark(6, index)
    mark(index, 6)
  }
  const positions = alignmentPositions(version)
  for (const y of positions) {
    for (const x of positions) {
      if ((x === 6 && y === 6) || (x === 6 && y === size - 7) || (x === size - 7 && y === 6)) continue
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) mark(x + dx, y + dy)
    }
  }
  for (let index = 0; index <= 8; index += 1) {
    if (index !== 6) {
      mark(8, index)
      mark(index, 8)
    }
  }
  for (let index = 0; index < 8; index += 1) {
    mark(size - 1 - index, 8)
    mark(8, size - 1 - index)
  }
  mark(8, size - 8)
  if (version >= 7) {
    for (let index = 0; index < 18; index += 1) {
      const a = size - 11 + (index % 3)
      const b = Math.floor(index / 3)
      mark(a, b)
      mark(b, a)
    }
  }
  return reserved
}

const MASKS = [
  (x: number, y: number) => (x + y) % 2 === 0,
  (_x: number, y: number) => y % 2 === 0,
  (x: number) => x % 3 === 0,
  (x: number, y: number) => (x + y) % 3 === 0,
  (x: number, y: number) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

function readFormat(matrix: Uint8Array, size: number): { level: EcLevel; mask: number; distance: number } | undefined {
  const at = (x: number, y: number) => matrix[y * size + x]!
  let bits = 0
  const set = (position: number, value: number) => {
    bits |= value << position
  }
  for (let index = 0; index <= 5; index += 1) set(index, at(8, index))
  set(6, at(8, 7))
  set(7, at(8, 8))
  set(8, at(7, 8))
  for (let index = 9; index < 15; index += 1) set(index, at(14 - index, 8))
  let best: { level: EcLevel; mask: number; distance: number } | undefined
  for (let levelBits = 0; levelBits < 4; levelBits += 1) {
    const level = EC_LEVEL_FROM_BITS[levelBits]
    if (!level) continue
    for (let mask = 0; mask < 8; mask += 1) {
      const data = (levelBits << 3) | mask
      let remainder = data
      for (let index = 0; index < 10; index += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537)
      const expected = ((data << 10) | remainder) ^ 0x5412
      let difference = 0
      let xor = bits ^ expected
      while (xor !== 0) {
        difference += xor & 1
        xor >>>= 1
      }
      if (!best || difference < best.distance) best = { level, mask, distance: difference }
    }
  }
  if (!best || best.distance > 3) return undefined
  return best
}

function readVersion(matrix: Uint8Array, size: number): number | undefined {
  const at = (x: number, y: number) => matrix[y * size + x]!
  let bits = 0
  for (let index = 0; index < 18; index += 1) {
    const a = size - 11 + (index % 3)
    const b = Math.floor(index / 3)
    bits |= at(b, a) << index
  }
  for (let version = 7; version <= MAX_SUPPORTED_VERSION; version += 1) {
    let remainder = version
    for (let index = 0; index < 12; index += 1) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25)
    const expected = (version << 12) | remainder
    let difference = 0
    let xor = bits ^ expected
    while (xor !== 0) {
      difference += xor & 1
      xor >>>= 1
    }
    if (difference <= 3) return version
  }
  return undefined
}

function sampleMatrix(binary: Uint8Array, width: number, height: number, topLeft: Finder, topRight: Finder, bottomLeft: Finder, version: number): Uint8Array {
  const size = sizeForVersion(version)
  const span = size - 7
  const ax = (topRight.x - topLeft.x) / span
  const ay = (topRight.y - topLeft.y) / span
  const bx = (bottomLeft.x - topLeft.x) / span
  const by = (bottomLeft.y - topLeft.y) / span
  const cx = topLeft.x - ax * 3.5 - bx * 3.5
  const cy = topLeft.y - ay * 3.5 - by * 3.5
  const matrix = new Uint8Array(size * size)
  // Never average over more than half a module: at 1-2px modules a 3x3 window
  // would straddle module boundaries and corrupt sampling.
  const moduleWidth = Math.hypot(ax, ay)
  const moduleHeight = Math.hypot(bx, by)
  const radius = Math.max(0, Math.floor(Math.min(moduleWidth, moduleHeight) / 4))
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x + 0.5
      const v = y + 0.5
      const px = Math.round(cx + ax * u + bx * v)
      const py = Math.round(cy + ay * u + by * v)
      let dark = 0
      let samples = 0
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const sx = px + dx
          const sy = py + dy
          if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue
          dark += binary[sy * width + sx]!
          samples += 1
        }
      }
      matrix[y * size + x] = samples > 0 && dark * 2 >= samples ? 1 : 0
    }
  }
  return matrix
}

function readCodewords(matrix: Uint8Array, version: number, mask: number): Uint8Array {
  const size = sizeForVersion(version)
  const reserved = functionModules(version)
  const maskFn = MASKS[mask]!
  const bits: number[] = []
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let offset = 0; offset < 2; offset += 1) {
        const x = right - offset
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vertical : vertical
        if (reserved[y * size + x] === 1) continue
        const bit = matrix[y * size + x]! ^ (maskFn(x, y) ? 1 : 0)
        bits.push(bit)
      }
    }
  }
  const total = totalCodewords(version)
  const bytes = new Uint8Array(total)
  for (let index = 0; index < total * 8 && index < bits.length; index += 1) {
    if (bits[index] === 1) bytes[index >> 3] = bytes[index >> 3]! | (0x80 >> (index & 7))
  }
  return bytes
}

function deinterleave(codewords: Uint8Array, version: number, level: EcLevel): { data: Uint8Array; corrected: number } {
  const blocks = blocksFor(version, level)
  const dataBlocks = blocks.map(() => new Uint8Array(0) as Uint8Array)
  const ecBlocks = blocks.map(() => new Uint8Array(0) as Uint8Array)
  const dataParts: number[][] = blocks.map(() => [])
  const ecParts: number[][] = blocks.map(() => [])
  let cursor = 0
  const maxData = Math.max(...blocks.map((block) => block.dataCodewords))
  for (let index = 0; index < maxData; index += 1) {
    for (let block = 0; block < blocks.length; block += 1) {
      if (index < blocks[block]!.dataCodewords) dataParts[block]!.push(codewords[cursor++]!)
    }
  }
  const maxEc = Math.max(...blocks.map((block) => block.ecCodewords))
  for (let index = 0; index < maxEc; index += 1) {
    for (let block = 0; block < blocks.length; block += 1) {
      if (index < blocks[block]!.ecCodewords) ecParts[block]!.push(codewords[cursor++]!)
    }
  }
  let corrected = 0
  const output: number[] = []
  for (let block = 0; block < blocks.length; block += 1) {
    const codeword = new Uint8Array([...dataParts[block]!, ...ecParts[block]!])
    const result = rsDecode(codeword, blocks[block]!.ecCodewords)
    corrected += result.corrected
    output.push(...result.data)
  }
  void dataBlocks
  void ecBlocks
  return { data: Uint8Array.from(output), corrected }
}

class BitReader {
  #data: Uint8Array
  #position = 0

  constructor(data: Uint8Array) {
    this.#data = data
  }

  get position(): number {
    return this.#position
  }

  get remaining(): number {
    return this.#data.length * 8 - this.#position
  }

  read(count: number): number {
    let value = 0
    for (let index = 0; index < count; index += 1) {
      const byte = this.#data[this.#position >> 3]
      if (byte === undefined) throw new Error("QR payload truncated")
      value = (value << 1) | ((byte >> (7 - (this.#position & 7))) & 1)
      this.#position += 1
    }
    return value
  }
}

const ALPHANUMERIC = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:"

function countBits(mode: number, version: number): number {
  const group = version <= 9 ? 0 : version <= 26 ? 1 : 2
  if (mode === 1) return [10, 12, 14][group]!
  if (mode === 2) return [9, 11, 13][group]!
  if (mode === 4) return [8, 16, 16][group]!
  return 0
}

function parsePayload(data: Uint8Array, version: number): { text: string; bytes: Uint8Array } {
  const reader = new BitReader(data)
  const chunks: string[] = []
  const raw: number[] = []
  while (reader.remaining >= 4) {
    const mode = reader.read(4)
    if (mode === 0) break
    if (mode === 7) {
      // ECI designator: consume the assignment number.
      const first = reader.read(8)
      if ((first & 0x80) === 0) continue
      if ((first & 0xc0) === 0x80) continue
      if ((first & 0xe0) === 0xc0) reader.read(8)
      continue
    }
    const count = reader.read(countBits(mode, version))
    if (mode === 1) {
      let index = 0
      while (index < count) {
        const group = Math.min(3, count - index)
        const value = reader.read(group === 3 ? 10 : group === 2 ? 7 : 4)
        chunks.push(value.toString().padStart(group, "0"))
        index += group
      }
    } else if (mode === 2) {
      let index = 0
      while (index < count) {
        const group = Math.min(2, count - index)
        const value = reader.read(group === 2 ? 11 : 6)
        if (group === 2) {
          chunks.push(ALPHANUMERIC[Math.floor(value / 45)]! + ALPHANUMERIC[value % 45]!)
        } else chunks.push(ALPHANUMERIC[value]!)
        index += group
      }
    } else if (mode === 4) {
      for (let index = 0; index < count; index += 1) {
        const byte = reader.read(8)
        raw.push(byte)
      }
      chunks.push(new TextDecoder().decode(Uint8Array.from(raw.slice(-count))))
    } else if (mode === 8) {
      throw new Error("kanji QR segments are not supported")
    } else {
      throw new Error(`unsupported QR mode ${mode}`)
    }
  }
  return { text: chunks.join(""), bytes: Uint8Array.from(raw) }
}

function attempt(binary: Uint8Array, width: number, height: number): QrDecodeResult | undefined {
  const finders = findFinders(binary, width, height)
  if (finders.length < 3) return undefined
  const triple = finders.slice(0, 3)
  // The top-left finder is the vertex opposite the longest side.
  const sides = [
    { a: triple[0]!, b: triple[1]!, c: triple[2]! },
    { a: triple[1]!, b: triple[2]!, c: triple[0]! },
    { a: triple[2]!, b: triple[0]!, c: triple[1]! },
  ]
  const chosen = sides.reduce((best, current) => (distance(current.a, current.b) > distance(best.a, best.b) ? current : best))
  const topLeft = chosen.c
  let topRight = chosen.a
  let bottomLeft = chosen.b
  const cross = (topRight.x - topLeft.x) * (bottomLeft.y - topLeft.y) - (topRight.y - topLeft.y) * (bottomLeft.x - topLeft.x)
  if (cross < 0) [topRight, bottomLeft] = [bottomLeft, topRight]

  const moduleSize = (topLeft.moduleSize + topRight.moduleSize + bottomLeft.moduleSize) / 3
  const horizontal = distance(topLeft, topRight) / moduleSize
  const vertical = distance(topLeft, bottomLeft) / moduleSize
  const estimate = (horizontal + vertical) / 2 + 7
  let version = Math.round((estimate - 17) / 4)
  version = Math.max(1, Math.min(MAX_SUPPORTED_VERSION, version))
  for (const candidate of [version, version + 1, version - 1, version + 2, version - 2]) {
    if (candidate < 1 || candidate > MAX_SUPPORTED_VERSION) continue
    const size = sizeForVersion(candidate)
    if (Math.abs(size - estimate) > 6) continue
    const matrix = sampleMatrix(binary, width, height, topLeft, topRight, bottomLeft, candidate)
    const format = readFormat(matrix, size)
    if (!format) continue
    const versionFromBits = candidate >= 7 ? readVersion(matrix, size) : candidate
    if (versionFromBits === undefined) continue
    try {
      const codewords = readCodewords(matrix, candidate, format.mask)
      const { data, corrected } = deinterleave(codewords, candidate, format.level)
      const payload = parsePayload(data, candidate)
      return {
        data: payload.text,
        bytes: payload.bytes,
        version: candidate,
        ecLevel: format.level,
        mask: format.mask,
        corrected,
        location: { topLeft: { x: topLeft.x, y: topLeft.y }, topRight: { x: topRight.x, y: topRight.y }, bottomLeft: { x: bottomLeft.x, y: bottomLeft.y } },
      }
    } catch {
      continue
    }
  }
  return undefined
}

export interface InspectResult {
  finders: Finder[]
  version?: number
  estimate?: number
  format?: { level: EcLevel; mask: number; distance: number }
  error?: string
}

/** Diagnostic view of the detection pipeline (finder patterns, version, format). */
export function inspectImage(image: { data: Uint8Array; width: number; height: number }, options: DecodeOptions = {}): InspectResult {
  const gray = grayscale(image)
  const binary = binarize(gray, image.width, image.height, options.inversionAttempts === "onlyInvert")
  const finders = findFinders(binary, image.width, image.height)
  if (finders.length < 3) return { finders, error: `only ${finders.length} finder patterns` }
  const triple = finders.slice(0, 3)
  const sides = [
    { a: triple[0]!, b: triple[1]!, c: triple[2]! },
    { a: triple[1]!, b: triple[2]!, c: triple[0]! },
    { a: triple[2]!, b: triple[0]!, c: triple[1]! },
  ]
  const chosen = sides.reduce((best, current) => (distance(current.a, current.b) > distance(best.a, best.b) ? current : best))
  const topLeft = chosen.c
  let topRight = chosen.a
  let bottomLeft = chosen.b
  const cross = (topRight.x - topLeft.x) * (bottomLeft.y - topLeft.y) - (topRight.y - topLeft.y) * (bottomLeft.x - topLeft.x)
  if (cross < 0) [topRight, bottomLeft] = [bottomLeft, topRight]
  const moduleSize = (topLeft.moduleSize + topRight.moduleSize + bottomLeft.moduleSize) / 3
  const estimate = (distance(topLeft, topRight) / moduleSize + distance(topLeft, bottomLeft) / moduleSize) / 2 + 7
  const version = Math.max(1, Math.min(MAX_SUPPORTED_VERSION, Math.round((estimate - 17) / 4)))
  const size = sizeForVersion(version)
  const matrix = sampleMatrix(binary, image.width, image.height, topLeft, topRight, bottomLeft, version)
  return { finders, version, estimate, format: readFormat(matrix, size) }
}

/** Decodes a QR code from RGBA/RGB/gray pixels. */
export function decodeImage(image: { data: Uint8Array; width: number; height: number }, options: DecodeOptions = {}): QrDecodeResult {
  if (image.width <= 0 || image.height <= 0) throw new Error("image dimensions must be positive")
  const gray = grayscale(image)
  const mode = options.inversionAttempts ?? "attemptBoth"
  const attempts: boolean[] = mode === "dontInvert" ? [false] : mode === "onlyInvert" ? [true] : mode === "invertFirst" ? [true, false] : [false, true]
  for (const invert of attempts) {
    const binary = binarize(gray, image.width, image.height, invert)
    const result = attempt(binary, image.width, image.height)
    if (result) return result
  }
  throw new Error("no QR code found")
}

/** Decodes a QR code from a PNG buffer using the own-png decoder. */
export function decodePNG(buffer: Uint8Array, options: DecodeOptions = {}): QrDecodeResult {
  const image = decodePng(buffer)
  return decodeImage({ data: image.data, width: image.width, height: image.height }, options)
}

export interface JsQrResult {
  binaryData: number[]
  data: string
  chunks: Array<{ type: string; text?: string; bytes?: number[] }>
  version: number
  location: { topLeftCorner: QrPoint; topRightCorner: QrPoint; bottomLeftCorner: QrPoint; topRightFinderPattern: QrPoint; topLeftFinderPattern: QrPoint; bottomLeftFinderPattern: QrPoint }
}

/** jsQR-compatible entry point: returns null when no code is found. */
export function jsQR(data: Uint8Array | Uint8ClampedArray, width: number, height: number, options: DecodeOptions = {}): JsQrResult | null {
  try {
    const result = decodeImage({ data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height }, options)
    return {
      binaryData: Array.from(result.bytes),
      data: result.data,
      chunks: [{ type: "byte", text: result.data, bytes: Array.from(result.bytes) }],
      version: result.version,
      location: {
        topLeftCorner: result.location.topLeft,
        topRightCorner: result.location.topRight,
        bottomLeftCorner: result.location.bottomLeft,
        topRightFinderPattern: result.location.topRight,
        topLeftFinderPattern: result.location.topLeft,
        bottomLeftFinderPattern: result.location.bottomLeft,
      },
    }
  } catch {
    return null
  }
}
