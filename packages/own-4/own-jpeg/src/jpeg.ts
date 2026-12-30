// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  STD_CHROMINANCE_AC_BITS,
  STD_CHROMINANCE_AC_VALUES,
  STD_CHROMINANCE_DC_BITS,
  STD_CHROMINANCE_DC_VALUES,
  STD_CHROMINANCE_QUANT,
  STD_LUMINANCE_AC_BITS,
  STD_LUMINANCE_AC_VALUES,
  STD_LUMINANCE_DC_BITS,
  STD_LUMINANCE_DC_VALUES,
  STD_LUMINANCE_QUANT,
  ZIGZAG,
} from "./tables"

export interface JpegImage {
  width: number
  height: number
  /** RGBA, 8 bits per channel. */
  data: Uint8Array
  comments: string[]
  components: number
  progressive: boolean
  density?: { x: number; y: number; unit: number }
}

export interface DecodeOptions {
  formatAsRGBA?: boolean
}

export interface EncodeOptions {
  quality?: number
  grayscale?: boolean
  sampling?: "444" | "420"
}

interface HuffmanTable {
  minCode: Int32Array
  maxCode: Int32Array
  valPtr: Int32Array
  values: Uint8Array
}

interface Component {
  id: number
  h: number
  v: number
  tq: number
  td: number
  ta: number
  dcTable?: HuffmanTable
  acTable?: HuffmanTable
  quant?: Int32Array
  plane?: Int32Array
  stride: number
  rows: number
}

class ByteReader {
  #data: Uint8Array
  pos = 0
  bit = 0

  constructor(data: Uint8Array, start = 0) {
    this.#data = data
    this.pos = start
  }

  get position(): number {
    return this.pos
  }

  byte(): number {
    if (this.pos >= this.#data.length) return 0
    return this.#data[this.pos++]!
  }

  peek(): number {
    return this.#data[this.pos] ?? 0
  }

  u16(): number {
    return (this.byte() << 8) | this.byte()
  }

  /** Reads one entropy-coded bit, honouring 0xFF00 byte stuffing. */
  readBit(): number {
    if (this.bit === 0) {
      const value = this.byte()
      if (value === 0xff) {
        const next = this.peek()
        if (next === 0x00) this.pos += 1
        else throw new Error(`unexpected marker 0xFF${next.toString(16)} in entropy stream`)
      }
      this.#current = value
    }
    const bit = (this.#current >> (7 - this.bit)) & 1
    this.bit = (this.bit + 1) & 7
    return bit
  }

  #current = 0

  readBits(count: number): number {
    let value = 0
    for (let index = 0; index < count; index += 1) value = (value << 1) | this.readBit()
    return value
  }

  receiveExtend(size: number): number {
    if (size === 0) return 0
    const value = this.readBits(size)
    return value < 1 << (size - 1) ? value - (1 << size) + 1 : value
  }

  align(): void {
    this.bit = 0
  }

  /** Skips to and consumes the next marker, returning its code. */
  nextMarker(): number {
    this.align()
    while (this.pos < this.#data.length && this.#data[this.pos] !== 0xff) this.pos += 1
    while (this.pos < this.#data.length && this.#data[this.pos] === 0xff) this.pos += 1
    return this.byte()
  }
}

function buildHuffman(bits: number[], values: number[]): HuffmanTable {
  const minCode = new Int32Array(17).fill(-1)
  const maxCode = new Int32Array(18).fill(-1)
  const valPtr = new Int32Array(17)
  let code = 0
  let index = 0
  for (let length = 1; length <= 16; length += 1) {
    const count = bits[length - 1] ?? 0
    valPtr[length] = index
    if (count > 0) {
      minCode[length] = code
      code += count
      maxCode[length] = code - 1
    }
    index += count
    code <<= 1
  }
  maxCode[17] = 0x7fffffff
  return { minCode, maxCode, valPtr, values: Uint8Array.from(values) }
}

function decodeHuffman(reader: ByteReader, table: HuffmanTable): number {
  let code = 0
  for (let length = 1; length <= 16; length += 1) {
    code = (code << 1) | reader.readBit()
    if (table.maxCode[length] !== -1 && code <= table.maxCode[length]!) return table.values[table.valPtr[length]! + code - table.minCode[length]!]!
  }
  throw new Error("invalid Huffman code")
}

const IDCT_COS = (() => {
  const table = new Float64Array(64)
  for (let u = 0; u < 8; u += 1) {
    const scale = u === 0 ? Math.SQRT1_2 : 1
    for (let x = 0; x < 8; x += 1) table[u * 8 + x] = (scale * Math.cos(((2 * x + 1) * u * Math.PI) / 16)) / 2
  }
  return table
})()

function idct(block: Float64Array, output: Int32Array, offset: number, stride: number): void {
  const temp = new Float64Array(64)
  for (let v = 0; v < 8; v += 1) {
    for (let x = 0; x < 8; x += 1) {
      let sum = 0
      for (let u = 0; u < 8; u += 1) sum += IDCT_COS[u * 8 + x]! * block[v * 8 + u]!
      temp[v * 8 + x] = sum
    }
  }
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      let sum = 0
      for (let v = 0; v < 8; v += 1) sum += IDCT_COS[v * 8 + y]! * temp[v * 8 + x]!
      const value = Math.round(sum + 128)
      output[offset + y * stride + x] = value < 0 ? 0 : value > 255 ? 255 : value
    }
  }
}

function fdct(samples: Float64Array): Float64Array {
  const temp = new Float64Array(64)
  const out = new Float64Array(64)
  for (let y = 0; y < 8; y += 1) {
    for (let u = 0; u < 8; u += 1) {
      let sum = 0
      for (let x = 0; x < 8; x += 1) sum += IDCT_COS[u * 8 + x]! * samples[y * 8 + x]!
      temp[y * 8 + u] = sum
    }
  }
  for (let v = 0; v < 8; v += 1) {
    for (let u = 0; u < 8; u += 1) {
      let sum = 0
      for (let y = 0; y < 8; y += 1) sum += IDCT_COS[v * 8 + y]! * temp[y * 8 + u]!
      out[v * 8 + u] = sum
    }
  }
  return out
}

/** Decodes a baseline (SOF0/SOF1) JPEG into RGBA. */
export function decode(buffer: Uint8Array, options: DecodeOptions = {}): JpegImage {
  const formatAsRGBA = options.formatAsRGBA !== false
  const reader = new ByteReader(buffer)
  if (reader.u16() !== 0xffd8) throw new Error("not a JPEG file (missing SOI)")
  const quantTables = new Map<number, Int32Array>()
  const dcTables = new Map<number, HuffmanTable>()
  const acTables = new Map<number, HuffmanTable>()
  const components: Component[] = []
  const comments: string[] = []
  let width = 0
  let height = 0
  let maxH = 1
  let maxV = 1
  let restartInterval = 0
  let progressive = false
  let density: JpegImage["density"]
  let adobeTransform: number | undefined

  for (;;) {
    let marker = reader.byte()
    while (marker !== 0xff) {
      if (reader.position >= buffer.length) throw new Error("truncated JPEG: no frame found")
      marker = reader.byte()
    }
    let code = reader.byte()
    while (code === 0xff) code = reader.byte()
    if (code === 0xd9) break
    if (code === 0xd8 || (code >= 0xd0 && code <= 0xd7) || code === 0x01) continue
    const length = reader.u16()
    const start = reader.position
    if (code === 0xdb) {
      let cursor = start
      while (cursor < start + length - 2) {
        const info = buffer[cursor++]!
        const precision = info >> 4
        const id = info & 0x0f
        const table = new Int32Array(64)
        for (let index = 0; index < 64; index += 1) {
          const value = precision === 0 ? buffer[cursor++]! : (buffer[cursor++]! << 8) | buffer[cursor++]!
          table[ZIGZAG[index]!] = value
        }
        quantTables.set(id, table)
      }
    } else if (code === 0xc4) {
      let cursor = start
      while (cursor < start + length - 2) {
        const info = buffer[cursor++]!
        const tableClass = info >> 4
        const id = info & 0x0f
        const bits: number[] = []
        for (let index = 0; index < 16; index += 1) bits.push(buffer[cursor++]!)
        const total = bits.reduce((sum, value) => sum + value, 0)
        const values: number[] = []
        for (let index = 0; index < total; index += 1) values.push(buffer[cursor++]!)
        const table = buildHuffman(bits, values)
        if (tableClass === 0) dcTables.set(id, table)
        else acTables.set(id, table)
      }
    } else if (code === 0xc0 || code === 0xc1 || code === 0xc2) {
      if (code === 0xc2) progressive = true
      reader.pos = start
      const precision = reader.byte()
      if (precision !== 8) throw new Error(`unsupported JPEG precision ${precision}`)
      height = reader.u16()
      width = reader.u16()
      const count = reader.byte()
      for (let index = 0; index < count; index += 1) {
        const id = reader.byte()
        const sampling = reader.byte()
        const h = sampling >> 4
        const v = sampling & 0x0f
        maxH = Math.max(maxH, h)
        maxV = Math.max(maxV, v)
        components.push({ id, h, v, tq: reader.byte(), td: 0, ta: 0, stride: 0, rows: 0 })
      }
      if (progressive) {
        throw new Error("progressive JPEG (SOF2) is not supported by @zyraxon-ai/own-jpeg; re-encode as baseline")
      }
    } else if (code === 0xdd) {
      restartInterval = reader.u16()
    } else if (code === 0xee) {
      if (buffer[start] === 0x41 && buffer[start + 1] === 0x64 && buffer[start + 2] === 0x6f && buffer[start + 3] === 0x62 && buffer[start + 4] === 0x65) {
        adobeTransform = buffer[start + 11]
      }
    } else if (code === 0xfe) {
      comments.push(Buffer.from(buffer.subarray(start, start + length - 2)).toString("latin1"))
    } else if (code === 0xe0) {
      if (buffer[start] === 0x4a && buffer[start + 1] === 0x46 && buffer[start + 2] === 0x49 && buffer[start + 3] === 0x46) {
        density = { x: buffer[start + 8]! * 256 + buffer[start + 9]!, y: buffer[start + 10]! * 256 + buffer[start + 11]!, unit: buffer[start + 7]! }
      }
    } else if (code === 0xda) {
      reader.pos = start
      const count = reader.byte()
      for (let index = 0; index < count; index += 1) {
        const id = reader.byte()
        const tables = reader.byte()
        const component = components.find((entry) => entry.id === id)
        if (!component) throw new Error(`scan references unknown component ${id}`)
        component.td = tables >> 4
        component.ta = tables & 0x0f
        component.dcTable = dcTables.get(component.td)
        component.acTable = acTables.get(component.ta)
        component.quant = quantTables.get(component.tq)
        if (!component.dcTable || !component.acTable || !component.quant) throw new Error("scan is missing Huffman or quantisation tables")
        component.stride = Math.ceil((width * component.h) / maxH / 8) * 8
        component.rows = Math.ceil((height * component.v) / maxV / 8) * 8
        component.plane = new Int32Array(component.stride * component.rows)
      }
      reader.byte()
      reader.byte()
      reader.byte()

      const mcuCols = Math.ceil(width / (8 * maxH))
      const mcuRows = Math.ceil(height / (8 * maxV))
      const block = new Float64Array(64)
      const predictors = new Map<number, number>()
      let mcuCount = 0
      for (let mcuY = 0; mcuY < mcuRows; mcuY += 1) {
        for (let mcuX = 0; mcuX < mcuCols; mcuX += 1) {
          if (restartInterval > 0 && mcuCount > 0 && mcuCount % restartInterval === 0) {
            reader.align()
            const marker = reader.nextMarker()
            if (marker < 0xd0 || marker > 0xd7) throw new Error(`expected restart marker, found 0xFF${marker.toString(16)}`)
            predictors.clear()
          }
          for (const component of components) {
            for (let blockY = 0; blockY < component.v; blockY += 1) {
              for (let blockX = 0; blockX < component.h; blockX += 1) {
                block.fill(0)
                const dcSize = decodeHuffman(reader, component.dcTable!)
                const diff = reader.receiveExtend(dcSize)
                const previous = predictors.get(component.id) ?? 0
                const dc = previous + diff
                predictors.set(component.id, dc)
                block[0] = dc * component.quant![0]!
                for (let coefficient = 1; coefficient < 64; ) {
                  const symbol = decodeHuffman(reader, component.acTable!)
                  if (symbol === 0) break
                  const run = symbol >> 4
                  const size = symbol & 0x0f
                  if (size === 0) {
                    if (run === 15) {
                      coefficient += 16
                      continue
                    }
                    break
                  }
                  coefficient += run
                  if (coefficient > 63) throw new Error("AC coefficient index out of range")
                  block[ZIGZAG[coefficient]!] = reader.receiveExtend(size) * component.quant![ZIGZAG[coefficient]!]!
                  coefficient += 1
                }
                const offsetX = (mcuX * component.h + blockX) * 8
                const offsetY = (mcuY * component.v + blockY) * 8
                idct(block, component.plane!, offsetY * component.stride + offsetX, component.stride)
              }
            }
          }
          mcuCount += 1
        }
      }
      break
    }
    reader.pos = start + length - 2
  }

  if (width === 0 || height === 0 || components.length === 0) throw new Error("JPEG has no frame")
  const data = new Uint8Array(width * height * 4)
  const sample = (component: Component, x: number, y: number): number => {
    const sx = Math.floor((x * component.h) / maxH)
    const sy = Math.floor((y * component.v) / maxV)
    return component.plane![sy * component.stride + sx] ?? 128
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const target = (y * width + x) * 4
      if (components.length === 1) {
        const gray = sample(components[0]!, x, y)
        data[target] = gray
        data[target + 1] = gray
        data[target + 2] = gray
        data[target + 3] = 255
      } else if (components.length === 3) {
        const yv = sample(components[0]!, x, y)
        const cb = sample(components[1]!, x, y) - 128
        const cr = sample(components[2]!, x, y) - 128
        data[target] = clamp(yv + 1.402 * cr)
        data[target + 1] = clamp(yv - 0.344136 * cb - 0.714136 * cr)
        data[target + 2] = clamp(yv + 1.772 * cb)
        data[target + 3] = 255
      } else {
        const c = sample(components[0]!, x, y)
        const m = sample(components[1]!, x, y)
        const yv = sample(components[2]!, x, y)
        const k = sample(components[3]!, x, y)
        if (adobeTransform === 2) {
          const cb = m - 128
          const cr = yv - 128
          const r = clamp(c + 1.402 * cr)
          const g = clamp(c - 0.344136 * cb - 0.714136 * cr)
          const b = clamp(c + 1.772 * cb)
          data[target] = Math.round((r * k) / 255)
          data[target + 1] = Math.round((g * k) / 255)
          data[target + 2] = Math.round((b * k) / 255)
        } else {
          data[target] = Math.round((c * k) / 255)
          data[target + 1] = Math.round((m * k) / 255)
          data[target + 2] = Math.round((yv * k) / 255)
        }
        data[target + 3] = 255
      }
    }
  }
  void formatAsRGBA
  return { width, height, data, comments, components: components.length, progressive, density }
}

function clamp(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value)
}

class BitWriter {
  #bytes: number[] = []
  #current = 0
  #bit = 0

  writeBits(value: number, count: number): void {
    for (let index = count - 1; index >= 0; index -= 1) {
      this.#current = (this.#current << 1) | ((value >> index) & 1)
      this.#bit += 1
      if (this.#bit === 8) {
        this.#bytes.push(this.#current)
        if (this.#current === 0xff) this.#bytes.push(0x00)
        this.#current = 0
        this.#bit = 0
      }
    }
  }

  finish(): number[] {
    if (this.#bit > 0) {
      this.#current <<= 8 - this.#bit
      this.#current |= (1 << (8 - this.#bit)) - 1
      this.#bytes.push(this.#current)
      if (this.#current === 0xff) this.#bytes.push(0x00)
      this.#current = 0
      this.#bit = 0
    }
    return this.#bytes
  }
}

interface EncoderTable {
  codes: Map<number, { code: number; length: number }>
}

function buildEncoderTable(bits: number[], values: number[]): EncoderTable {
  const codes = new Map<number, { code: number; length: number }>()
  let code = 0
  let index = 0
  for (let length = 1; length <= 16; length += 1) {
    const count = bits[length - 1] ?? 0
    for (let entry = 0; entry < count; entry += 1) {
      codes.set(values[index++]!, { code, length })
      code += 1
    }
    code <<= 1
  }
  return { codes }
}

const DC_LUMINANCE = buildEncoderTable(STD_LUMINANCE_DC_BITS, STD_LUMINANCE_DC_VALUES)
const AC_LUMINANCE = buildEncoderTable(STD_LUMINANCE_AC_BITS, STD_LUMINANCE_AC_VALUES)
const DC_CHROMINANCE = buildEncoderTable(STD_CHROMINANCE_DC_BITS, STD_CHROMINANCE_DC_VALUES)
const AC_CHROMINANCE = buildEncoderTable(STD_CHROMINANCE_AC_BITS, STD_CHROMINANCE_AC_VALUES)

function scaledQuant(base: number[], quality: number): Int32Array {
  const clamped = Math.min(100, Math.max(1, quality))
  const scale = clamped < 50 ? 5000 / clamped : 200 - clamped * 2
  const table = new Int32Array(64)
  for (let index = 0; index < 64; index += 1) table[index] = Math.min(255, Math.max(1, Math.floor((base[index]! * scale + 50) / 100)))
  return table
}

function magnitude(value: number): { size: number; bits: number } {
  const absolute = Math.abs(value)
  let size = 0
  while (absolute >> size) size += 1
  const bits = value < 0 ? value + (1 << size) - 1 : value
  return { size, bits }
}

function writeBlock(writer: BitWriter, coefficients: Float64Array, quant: Int32Array, previousDc: number, dc: EncoderTable, ac: EncoderTable): number {
  const quantised = new Int32Array(64)
  for (let index = 0; index < 64; index += 1) quantised[index] = Math.round(coefficients[index]! / quant[index]!)
  const dcValue = quantised[0]!
  const dcDiff = dcValue - previousDc
  const dcMag = magnitude(dcDiff)
  const dcCode = dc.codes.get(dcMag.size)!
  writer.writeBits(dcCode.code, dcCode.length)
  if (dcMag.size > 0) writer.writeBits(dcMag.bits, dcMag.size)

  let run = 0
  for (let index = 1; index < 64; index += 1) {
    const value = quantised[ZIGZAG[index]!]!
    if (value === 0) {
      run += 1
      continue
    }
    while (run > 15) {
      const zrl = ac.codes.get(0xf0)!
      writer.writeBits(zrl.code, zrl.length)
      run -= 16
    }
    const mag = magnitude(value)
    const symbol = (run << 4) | mag.size
    const code = ac.codes.get(symbol)
    if (!code) throw new Error(`no Huffman code for AC symbol 0x${symbol.toString(16)}`)
    writer.writeBits(code.code, code.length)
    writer.writeBits(mag.bits, mag.size)
    run = 0
  }
  if (run > 0) {
    const eob = ac.codes.get(0x00)!
    writer.writeBits(eob.code, eob.length)
  }
  return dcValue
}

/** Encodes RGBA (or RGB) pixels as a baseline JPEG. */
export function encode(image: { width: number; height: number; data: Uint8Array }, options: EncodeOptions = {}): Uint8Array {
  const { width, height, data } = image
  if (width <= 0 || height <= 0) throw new Error("JPEG dimensions must be positive")
  const quality = options.quality ?? 85
  const grayscale = options.grayscale === true
  const sampling = options.sampling ?? "420"
  const bytesPerPixel = data.length / (width * height)
  if (bytesPerPixel !== 4 && bytesPerPixel !== 3) throw new Error("expected RGBA or RGB input")
  const luminanceQuant = scaledQuant(STD_LUMINANCE_QUANT, quality)
  const chrominanceQuant = scaledQuant(STD_CHROMINANCE_QUANT, quality)

  const out: number[] = []
  const push = (...values: number[]) => out.push(...values)
  const pushU16 = (value: number) => push((value >> 8) & 0xff, value & 0xff)
  const segment = (marker: number, payload: number[]) => {
    push(0xff, marker)
    pushU16(payload.length + 2)
    push(...payload)
  }

  push(0xff, 0xd8)
  segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])
  segment(0xfe, Array.from(Buffer.from("Created by @zyraxon-ai/own-jpeg", "latin1")))

  const dqt = (id: number, table: Int32Array) => {
    const payload = [id]
    for (let index = 0; index < 64; index += 1) payload.push(table[ZIGZAG[index]!]!)
    segment(0xdb, payload)
  }
  dqt(0, luminanceQuant)
  if (!grayscale) dqt(1, chrominanceQuant)

  const h = grayscale ? 1 : sampling === "420" ? 2 : 1
  const v = grayscale ? 1 : sampling === "420" ? 2 : 1
  segment(0xc0, [8, ...toU16(height), ...toU16(width), grayscale ? 1 : 3, 1, (h << 4) | v, 0, ...(grayscale ? [] : [2, 0x11, 1, 3, 0x11, 1])])

  const dht = (classId: number, id: number, bits: number[], values: number[]) => segment(0xc4, [(classId << 4) | id, ...bits, ...values])
  dht(0, 0, STD_LUMINANCE_DC_BITS, STD_LUMINANCE_DC_VALUES)
  dht(1, 0, STD_LUMINANCE_AC_BITS, STD_LUMINANCE_AC_VALUES)
  if (!grayscale) {
    dht(0, 1, STD_CHROMINANCE_DC_BITS, STD_CHROMINANCE_DC_VALUES)
    dht(1, 1, STD_CHROMINANCE_AC_BITS, STD_CHROMINANCE_AC_VALUES)
  }

  segment(0xda, [grayscale ? 1 : 3, 1, 0x00, ...(grayscale ? [] : [2, 0x11, 3, 0x11]), 0, 63, 0])

  const writer = new BitWriter()
  const block = new Float64Array(64)
  const samplePlane = (x: number, y: number): { y: number; cb: number; cr: number } => {
    const clampedX = Math.min(width - 1, Math.max(0, x))
    const clampedY = Math.min(height - 1, Math.max(0, y))
    const offset = (clampedY * width + clampedX) * bytesPerPixel
    const r = data[offset]!
    const g = data[offset + 1]!
    const b = data[offset + 2]!
    return { y: 0.299 * r + 0.587 * g + 0.114 * b, cb: -0.168736 * r - 0.331264 * g + 0.5 * b + 128, cr: 0.5 * r - 0.418688 * g - 0.081312 * b + 128 }
  }

  const mcuSize = 8 * h
  let previousY = 0
  let previousCb = 0
  let previousCr = 0
  for (let mcuY = 0; mcuY < Math.ceil(height / mcuSize); mcuY += 1) {
    for (let mcuX = 0; mcuX < Math.ceil(width / mcuSize); mcuX += 1) {
      for (let blockY = 0; blockY < v; blockY += 1) {
        for (let blockX = 0; blockX < h; blockX += 1) {
          for (let y = 0; y < 8; y += 1) {
            for (let x = 0; x < 8; x += 1) {
              const sourceX = mcuX * mcuSize + blockX * 8 + x
              const sourceY = mcuY * mcuSize + blockY * 8 + y
              block[y * 8 + x] = samplePlane(sourceX, sourceY).y - 128
            }
          }
          previousY = writeBlock(writer, fdct(block), luminanceQuant, previousY, DC_LUMINANCE, AC_LUMINANCE)
        }
      }
      if (!grayscale) {
        for (const channel of ["cb", "cr"] as const) {
          for (let y = 0; y < 8; y += 1) {
            for (let x = 0; x < 8; x += 1) {
              const sourceX = mcuX * mcuSize + x * (sampling === "420" ? 2 : 1)
              const sourceY = mcuY * mcuSize + y * (sampling === "420" ? 2 : 1)
              block[y * 8 + x] = samplePlane(sourceX, sourceY)[channel] - 128
            }
          }
          if (channel === "cb") previousCb = writeBlock(writer, fdct(block), chrominanceQuant, previousCb, DC_CHROMINANCE, AC_CHROMINANCE)
          else previousCr = writeBlock(writer, fdct(block), chrominanceQuant, previousCr, DC_CHROMINANCE, AC_CHROMINANCE)
        }
      }
    }
  }
  push(...writer.finish())
  push(0xff, 0xd9)
  return Uint8Array.from(out)
}

function toU16(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff]
}

/** jpeg-js compatible facade. */
export const jpeg = {
  decode: (buffer: Uint8Array, options: DecodeOptions = {}) => decode(buffer, options),
  encode: (image: { width: number; height: number; data: Uint8Array }, quality = 85) => ({ data: encode(image, { quality }), width: image.width, height: image.height }),
}
