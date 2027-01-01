// Copyright (c) 2027 onelpawarai. All rights reserved.

import { crc32, zlibDeflate, zlibInflate } from "./zlib"

export const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export interface PngImage {
  width: number
  height: number
  /** RGBA, 8 bits per channel, row-major. */
  data: Uint8Array
  depth: number
  colorType: number
  interlaced: boolean
  gamma?: number
  text: Record<string, string>
  palette?: Uint8Array
}

export interface EncodeOptions {
  colorType?: 0 | 2 | 6
  filter?: "none" | "adaptive"
  level?: number
  text?: Record<string, string>
  gamma?: number
  /** Adam7 interlacing (progressive rendering). */
  interlace?: boolean
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function unfilter(type: number, row: Uint8Array, previous: Uint8Array, bpp: number): void {
  for (let index = 0; index < row.length; index += 1) {
    const left = index >= bpp ? row[index - bpp]! : 0
    const up = previous[index] ?? 0
    const upLeft = index >= bpp ? (previous[index - bpp] ?? 0) : 0
    switch (type) {
      case 0:
        break
      case 1:
        row[index] = (row[index]! + left) & 0xff
        break
      case 2:
        row[index] = (row[index]! + up) & 0xff
        break
      case 3:
        row[index] = (row[index]! + ((left + up) >> 1)) & 0xff
        break
      case 4:
        row[index] = (row[index]! + paeth(left, up, upLeft)) & 0xff
        break
      default:
        throw new Error(`invalid PNG filter type ${type}`)
    }
  }
}

function readChunks(buffer: Uint8Array): Array<{ type: string; data: Uint8Array }> {
  if (buffer.length < 8 || !PNG_SIGNATURE.every((byte, index) => buffer[index] === byte)) throw new Error("not a PNG file")
  const chunks: Array<{ type: string; data: Uint8Array }> = []
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  let offset = 8
  while (offset + 8 <= buffer.length) {
    const length = view.getUint32(offset)
    const type = String.fromCharCode(buffer[offset + 4]!, buffer[offset + 5]!, buffer[offset + 6]!, buffer[offset + 7]!)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    if (data.length !== length) throw new Error(`truncated PNG chunk ${type}`)
    const expected = view.getUint32(offset + 8 + length)
    const actual = crc32(buffer.subarray(offset + 4, offset + 8 + length))
    if (expected !== actual) throw new Error(`CRC mismatch in PNG chunk ${type}`)
    chunks.push({ type, data })
    offset += 12 + length
    if (type === "IEND") break
  }
  return chunks
}

function sampleAt(row: Uint8Array, index: number, depth: number): number {
  if (depth === 8) return row[index]!
  if (depth === 16) return (row[index * 2]! << 8) | row[index * 2 + 1]!
  const bitOffset = index * depth
  const byte = row[bitOffset >> 3] ?? 0
  const shift = 8 - depth - (bitOffset & 7)
  return (byte >> shift) & ((1 << depth) - 1)
}

/** Decodes a PNG buffer into 8-bit RGBA. */
export function decode(buffer: Uint8Array): PngImage {
  const chunks = readChunks(buffer)
  const ihdr = chunks.find((chunk) => chunk.type === "IHDR")
  if (!ihdr) throw new Error("PNG is missing IHDR")
  const view = new DataView(ihdr.data.buffer, ihdr.data.byteOffset, ihdr.data.byteLength)
  const width = view.getUint32(0)
  const height = view.getUint32(4)
  const depth = ihdr.data[8]!
  const colorType = ihdr.data[9]!
  const compression = ihdr.data[10]!
  const filterMethod = ihdr.data[11]!
  const interlaced = ihdr.data[12] === 1
  if (compression !== 0 || filterMethod !== 0) throw new Error("unsupported PNG compression/filter method")
  const channels = CHANNELS[colorType]
  if (channels === undefined) throw new Error(`unsupported PNG color type ${colorType}`)
  if (![1, 2, 4, 8, 16].includes(depth)) throw new Error(`unsupported PNG bit depth ${depth}`)

  const paletteChunk = chunks.find((chunk) => chunk.type === "PLTE")
  const palette = paletteChunk?.data
  const transparency = chunks.find((chunk) => chunk.type === "tRNS")?.data
  const text: Record<string, string> = {}
  let gamma: number | undefined
  for (const chunk of chunks) {
    if (chunk.type === "gAMA") gamma = new DataView(chunk.data.buffer, chunk.data.byteOffset, 4).getUint32(0) / 100_000
    if (chunk.type === "tEXt") {
      const separator = chunk.data.indexOf(0)
      if (separator > 0) {
        const key = Buffer.from(chunk.data.subarray(0, separator)).toString("latin1")
        text[key] = Buffer.from(chunk.data.subarray(separator + 1)).toString("latin1")
      }
    }
  }

  const idat = Buffer.concat(chunks.filter((chunk) => chunk.type === "IDAT").map((chunk) => Buffer.from(chunk.data)))
  const raw = zlibInflate(new Uint8Array(idat))
  const data = new Uint8Array(width * height * 4)
  const bitsPerPixel = channels * depth
  const bpp = Math.max(1, Math.ceil(bitsPerPixel / 8))

  const convert = (passData: Uint8Array, passWidth: number, passHeight: number, xStart: number, yStart: number, xStep: number, yStep: number) => {
    const rowBytes = Math.ceil((passWidth * bitsPerPixel) / 8)
    let previous: Uint8Array<ArrayBufferLike> = new Uint8Array(rowBytes)
    let offset = 0
    for (let y = 0; y < passHeight; y += 1) {
      const filterType = passData[offset]!
      const row = passData.subarray(offset + 1, offset + 1 + rowBytes)
      if (row.length !== rowBytes) throw new Error("truncated PNG image data")
      unfilter(filterType, row, previous, bpp)
      offset += 1 + rowBytes
      for (let x = 0; x < passWidth; x += 1) {
        const targetX = xStart + x * xStep
        const targetY = yStart + y * yStep
        if (targetX >= width || targetY >= height) continue
        const target = (targetY * width + targetX) * 4
        const read = (channel: number) => {
          const value = sampleAt(row, x * channels + channel, depth)
          return depth === 16 ? value >> 8 : depth === 8 ? value : Math.round((value * 255) / ((1 << depth) - 1))
        }
        if (colorType === 0) {
          const gray = read(0)
          data[target] = gray
          data[target + 1] = gray
          data[target + 2] = gray
          data[target + 3] = 255
        } else if (colorType === 2) {
          data[target] = read(0)
          data[target + 1] = read(1)
          data[target + 2] = read(2)
          data[target + 3] = 255
        } else if (colorType === 3) {
          const index = sampleAt(row, x, depth)
          if (!palette || index * 3 + 2 >= palette.length) throw new Error("PNG palette index out of range")
          data[target] = palette[index * 3]!
          data[target + 1] = palette[index * 3 + 1]!
          data[target + 2] = palette[index * 3 + 2]!
          data[target + 3] = transparency && index < transparency.length ? transparency[index]! : 255
        } else if (colorType === 4) {
          const gray = read(0)
          data[target] = gray
          data[target + 1] = gray
          data[target + 2] = gray
          data[target + 3] = read(1)
        } else {
          data[target] = read(0)
          data[target + 1] = read(1)
          data[target + 2] = read(2)
          data[target + 3] = read(3)
        }
      }
      previous = row
    }
  }

  if (interlaced) {
    let offset = 0
    for (const [xStart, yStart, xStep, yStep] of ADAM7) {
      const passWidth = Math.ceil((width - xStart) / xStep)
      const passHeight = Math.ceil((height - yStart) / yStep)
      if (passWidth <= 0 || passHeight <= 0) continue
      const rowBytes = Math.ceil((passWidth * bitsPerPixel) / 8)
      const length = passHeight * (rowBytes + 1)
      convert(raw.subarray(offset, offset + length), passWidth, passHeight, xStart, yStart, xStep, yStep)
      offset += length
    }
  } else {
    convert(raw, width, height, 0, 0, 1, 1)
  }

  return { width, height, data, depth, colorType, interlaced, gamma, text, palette: palette ? new Uint8Array(palette) : undefined }
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let index = 0; index < 4; index += 1) out[4 + index] = type.charCodeAt(index)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

function filterRow(type: number, row: Uint8Array, previous: Uint8Array, bpp: number): Uint8Array {
  const out = new Uint8Array(row.length)
  for (let index = 0; index < row.length; index += 1) {
    const left = index >= bpp ? row[index - bpp]! : 0
    const up = previous[index] ?? 0
    const upLeft = index >= bpp ? (previous[index - bpp] ?? 0) : 0
    switch (type) {
      case 0:
        out[index] = row[index]!
        break
      case 1:
        out[index] = (row[index]! - left) & 0xff
        break
      case 2:
        out[index] = (row[index]! - up) & 0xff
        break
      case 3:
        out[index] = (row[index]! - ((left + up) >> 1)) & 0xff
        break
      case 4:
        out[index] = (row[index]! - paeth(left, up, upLeft)) & 0xff
        break
    }
  }
  return out
}

function score(row: Uint8Array): number {
  let total = 0
  for (const byte of row) total += byte < 128 ? byte : 256 - byte
  return total
}

/** Encodes RGBA (or RGB when colorType is 2) data into a PNG buffer. */
export function encode(image: { width: number; height: number; data: Uint8Array }, options: EncodeOptions = {}): Uint8Array {
  const { width, height, data } = image
  if (width <= 0 || height <= 0) throw new Error("PNG dimensions must be positive")
  const hasAlpha = options.colorType !== 2 && data.some((value, index) => index % 4 === 3 && value !== 255)
  const colorType = options.colorType ?? (hasAlpha ? 6 : 2)
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1
  if (data.length !== width * height * 4) throw new Error("expected RGBA input (4 bytes per pixel)")
  const buildPass = (passWidth: number, passHeight: number, xStart: number, yStart: number, xStep: number, yStep: number): Uint8Array => {
    const rowBytes = passWidth * channels
    const out = new Uint8Array(passHeight * (rowBytes + 1))
    let previous = new Uint8Array(rowBytes)
    let offset = 0
    for (let y = 0; y < passHeight; y += 1) {
      const sourceY = yStart + y * yStep
      const row = new Uint8Array(rowBytes)
      for (let x = 0; x < passWidth; x += 1) {
        const sourceX = xStart + x * xStep
        const source = (sourceY * width + sourceX) * 4
        if (colorType === 6) {
          row[x * 4] = data[source]!
          row[x * 4 + 1] = data[source + 1]!
          row[x * 4 + 2] = data[source + 2]!
          row[x * 4 + 3] = data[source + 3]!
        } else if (colorType === 2) {
          row[x * 3] = data[source]!
          row[x * 3 + 1] = data[source + 1]!
          row[x * 3 + 2] = data[source + 2]!
        } else {
          row[x] = Math.round((data[source]! * 299 + data[source + 1]! * 587 + data[source + 2]! * 114) / 1000)
        }
      }
      let type = 0
      let filteredRow = filterRow(0, row, previous, channels)
      if (options.filter === "adaptive") {
        let best = score(filteredRow)
        for (let candidate = 1; candidate <= 4; candidate += 1) {
          const attempt = filterRow(candidate, row, previous, channels)
          const attemptScore = score(attempt)
          if (attemptScore < best) {
            best = attemptScore
            type = candidate
            filteredRow = attempt
          }
        }
      }
      out[offset] = type
      out.set(filteredRow, offset + 1)
      offset += rowBytes + 1
      previous = row
    }
    return out
  }

  let filtered: Uint8Array
  if (options.interlace) {
    const passes: Uint8Array[] = []
    for (const [xStart, yStart, xStep, yStep] of ADAM7) {
      const passWidth = Math.ceil((width - xStart) / xStep)
      const passHeight = Math.ceil((height - yStart) / yStep)
      if (passWidth <= 0 || passHeight <= 0) continue
      passes.push(buildPass(passWidth, passHeight, xStart, yStart, xStep, yStep))
    }
    filtered = new Uint8Array(passes.reduce((sum, pass) => sum + pass.length, 0))
    let cursor = 0
    for (const pass of passes) {
      filtered.set(pass, cursor)
      cursor += pass.length
    }
  } else {
    filtered = buildPass(width, height, 0, 0, 1, 1)
  }

  const ihdr = new Uint8Array(13)
  const ihdrView = new DataView(ihdr.buffer)
  ihdrView.setUint32(0, width)
  ihdrView.setUint32(4, height)
  ihdr[8] = 8
  ihdr[9] = colorType
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = options.interlace ? 1 : 0

  const parts: Uint8Array[] = [PNG_SIGNATURE, chunk("IHDR", ihdr)]
  if (options.gamma !== undefined) {
    const gama = new Uint8Array(4)
    new DataView(gama.buffer).setUint32(0, Math.round(options.gamma * 100_000))
    parts.push(chunk("gAMA", gama))
  }
  for (const [key, value] of Object.entries(options.text ?? {})) {
    const keyBytes = Buffer.from(key, "latin1")
    const valueBytes = Buffer.from(value, "latin1")
    const payload = new Uint8Array(keyBytes.length + 1 + valueBytes.length)
    payload.set(keyBytes, 0)
    payload.set(valueBytes, keyBytes.length + 1)
    parts.push(chunk("tEXt", payload))
  }
  parts.push(chunk("IDAT", zlibDeflate(filtered, { level: options.level })))
  parts.push(chunk("IEND", new Uint8Array(0)))
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let cursor = 0
  for (const part of parts) {
    out.set(part, cursor)
    cursor += part.length
  }
  return out
}

/** pngjs-compatible facade. */
export class PNG {
  width = 0
  height = 0
  data: Uint8Array = new Uint8Array(0)
  gamma?: number
  depth = 8
  colorType = 6

  static sync = {
    read: (buffer: Uint8Array): PNG => {
      const image = decode(buffer)
      const png = new PNG()
      png.width = image.width
      png.height = image.height
      png.data = image.data
      png.gamma = image.gamma
      png.depth = image.depth
      png.colorType = image.colorType
      return png
    },
    write: (png: { width: number; height: number; data: Uint8Array; gamma?: number }, options: EncodeOptions = {}): Uint8Array =>
      encode(png, { ...options, gamma: options.gamma ?? png.gamma }),
  }

  parse(buffer: Uint8Array, callback?: (error: Error | null, data?: PNG) => void): this {
    try {
      const image = decode(buffer)
      this.width = image.width
      this.height = image.height
      this.data = image.data
      this.gamma = image.gamma
      this.depth = image.depth
      this.colorType = image.colorType
      callback?.(null, this)
    } catch (error) {
      if (!callback) throw error
      callback(error as Error)
    }
    return this
  }

  pack(options: EncodeOptions = {}): Uint8Array {
    return encode(this, options)
  }
}

export const sync = PNG.sync
