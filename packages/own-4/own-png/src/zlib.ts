// Copyright (c) 2026 onelpawarai. All rights reserved.

/** CRC-32 (PNG chunks) and Adler-32 (zlib) checksums. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array, seed = 0): number {
  let crc = (seed ^ 0xffffffff) >>> 0
  for (let index = 0; index < data.length; index += 1) crc = CRC_TABLE[(crc ^ data[index]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export function adler32(data: Uint8Array): number {
  let a = 1
  let b = 0
  for (let index = 0; index < data.length; index += 1) {
    a = (a + data[index]!) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

class BitReader {
  #data: Uint8Array
  #pos = 0
  #bit = 0

  constructor(data: Uint8Array) {
    this.#data = data
  }

  bits(count: number): number {
    let value = 0
    for (let index = 0; index < count; index += 1) {
      const byte = this.#data[this.#pos]
      if (byte === undefined) throw new Error("unexpected end of deflate stream")
      value |= ((byte >> this.#bit) & 1) << index
      this.#bit += 1
      if (this.#bit === 8) {
        this.#bit = 0
        this.#pos += 1
      }
    }
    return value
  }

  align(): void {
    if (this.#bit !== 0) {
      this.#bit = 0
      this.#pos += 1
    }
  }

  bytes(count: number): Uint8Array {
    if (this.#bit !== 0) throw new Error("unaligned byte read")
    const slice = this.#data.subarray(this.#pos, this.#pos + count)
    if (slice.length !== count) throw new Error("unexpected end of deflate stream")
    this.#pos += count
    return slice
  }

  get exhausted(): boolean {
    return this.#pos >= this.#data.length
  }

}

interface Huffman {
  counts: Uint16Array
  symbols: Uint16Array
}

function buildHuffman(lengths: Uint8Array): Huffman {
  const counts = new Uint16Array(16)
  for (const length of lengths) counts[length] = (counts[length] ?? 0) + 1
  counts[0] = 0
  const offsets = new Uint16Array(16)
  for (let index = 1; index < 16; index += 1) offsets[index] = (offsets[index - 1] ?? 0) + (counts[index - 1] ?? 0)
  const symbols = new Uint16Array(lengths.length)
  for (let symbol = 0; symbol < lengths.length; symbol += 1) {
    const length = lengths[symbol]!
    if (length !== 0) symbols[offsets[length]!++] = symbol
  }
  return { counts, symbols }
}

function decodeSymbol(reader: BitReader, huffman: Huffman): number {
  let code = 0
  let first = 0
  let index = 0
  for (let length = 1; length < 16; length += 1) {
    code |= reader.bits(1)
    const count = huffman.counts[length]!
    if (code - first < count) return huffman.symbols[index + (code - first)]!
    index += count
    first = (first + count) << 1
    code <<= 1
  }
  throw new Error("invalid huffman code")
}

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]

let FIXED_LITERAL: Huffman | undefined
let FIXED_DISTANCE: Huffman | undefined

function fixedTables(): { literal: Huffman; distance: Huffman } {
  if (!FIXED_LITERAL) {
    const lengths = new Uint8Array(288)
    for (let index = 0; index < 144; index += 1) lengths[index] = 8
    for (let index = 144; index < 256; index += 1) lengths[index] = 9
    for (let index = 256; index < 280; index += 1) lengths[index] = 7
    for (let index = 280; index < 288; index += 1) lengths[index] = 8
    FIXED_LITERAL = buildHuffman(lengths)
    FIXED_DISTANCE = buildHuffman(new Uint8Array(30).fill(5))
  }
  return { literal: FIXED_LITERAL, distance: FIXED_DISTANCE! }
}

/** Raw DEFLATE decompression (RFC 1951). */
export function inflateRaw(input: Uint8Array): Uint8Array {
  const reader = new BitReader(input)
  const output: number[] = []
  const push = (value: number) => {
    output.push(value)
  }
  let final = 0
  while (!final) {
    final = reader.bits(1)
    const type = reader.bits(2)
    if (type === 0) {
      reader.align()
      const header = reader.bytes(4)
      const length = header[0]! | (header[1]! << 8)
      const complement = header[2]! | (header[3]! << 8)
      if ((length ^ 0xffff) !== complement) throw new Error("invalid stored block length")
      const data = reader.bytes(length)
      for (const byte of data) push(byte)
      continue
    }
    let literal: Huffman
    let distance: Huffman
    if (type === 1) {
      const tables = fixedTables()
      literal = tables.literal
      distance = tables.distance
    } else if (type === 2) {
      const literalCount = reader.bits(5) + 257
      const distanceCount = reader.bits(5) + 1
      const codeLengthCount = reader.bits(4) + 4
      const codeLengths = new Uint8Array(19)
      for (let index = 0; index < codeLengthCount; index += 1) codeLengths[CODE_LENGTH_ORDER[index]!] = reader.bits(3)
      const codeLengthHuffman = buildHuffman(codeLengths)
      const lengths = new Uint8Array(literalCount + distanceCount)
      let index = 0
      while (index < lengths.length) {
        const symbol = decodeSymbol(reader, codeLengthHuffman)
        if (symbol < 16) lengths[index++] = symbol
        else if (symbol === 16) {
          if (index === 0) throw new Error("repeat with no previous length")
          const previous = lengths[index - 1]!
          const repeat = reader.bits(2) + 3
          for (let count = 0; count < repeat; count += 1) lengths[index++] = previous
        } else if (symbol === 17) {
          const repeat = reader.bits(3) + 3
          for (let count = 0; count < repeat; count += 1) lengths[index++] = 0
        } else {
          const repeat = reader.bits(7) + 11
          for (let count = 0; count < repeat; count += 1) lengths[index++] = 0
        }
      }
      literal = buildHuffman(lengths.subarray(0, literalCount))
      distance = buildHuffman(lengths.subarray(literalCount))
    } else {
      throw new Error("invalid deflate block type")
    }
    for (;;) {
      const symbol = decodeSymbol(reader, literal)
      if (symbol === 256) break
      if (symbol < 256) {
        push(symbol)
        continue
      }
      const lengthIndex = symbol - 257
      if (lengthIndex >= LENGTH_BASE.length) throw new Error("invalid length code")
      const length = LENGTH_BASE[lengthIndex]! + reader.bits(LENGTH_EXTRA[lengthIndex]!)
      const distSymbol = decodeSymbol(reader, distance)
      if (distSymbol >= DIST_BASE.length) throw new Error("invalid distance code")
      const dist = DIST_BASE[distSymbol]! + reader.bits(DIST_EXTRA[distSymbol]!)
      if (dist > output.length) throw new Error("distance exceeds output")
      const start = output.length - dist
      for (let copy = 0; copy < length; copy += 1) push(output[start + copy]!)
    }
  }
  return Uint8Array.from(output)
}

class BitWriter {
  #bytes: number[] = []
  #current = 0
  #bit = 0

  writeBits(value: number, count: number): void {
    for (let index = 0; index < count; index += 1) {
      this.#current |= ((value >> index) & 1) << this.#bit
      this.#bit += 1
      if (this.#bit === 8) {
        this.#bytes.push(this.#current)
        this.#current = 0
        this.#bit = 0
      }
    }
  }

  writeHuffman(code: number, length: number): void {
    let reversed = 0
    for (let index = 0; index < length; index += 1) reversed |= ((code >> index) & 1) << (length - 1 - index)
    this.writeBits(reversed, length)
  }

  align(): void {
    if (this.#bit !== 0) {
      this.#bytes.push(this.#current)
      this.#current = 0
      this.#bit = 0
    }
  }

  finish(): Uint8Array {
    this.align()
    return Uint8Array.from(this.#bytes)
  }
}

function literalCode(symbol: number): { code: number; length: number } {
  if (symbol < 144) return { code: 0x30 + symbol, length: 8 }
  if (symbol < 256) return { code: 0x190 + symbol - 144, length: 9 }
  if (symbol < 280) return { code: symbol - 256, length: 7 }
  return { code: 0xc0 + symbol - 280, length: 8 }
}

function lengthCode(length: number): { symbol: number; extra: number; extraBits: number } {
  for (let index = LENGTH_BASE.length - 1; index >= 0; index -= 1) {
    if (length >= LENGTH_BASE[index]!) {
      return { symbol: 257 + index, extra: length - LENGTH_BASE[index]!, extraBits: LENGTH_EXTRA[index]! }
    }
  }
  return { symbol: 257, extra: 0, extraBits: 0 }
}

function distanceCode(distance: number): { symbol: number; extra: number; extraBits: number } {
  for (let index = DIST_BASE.length - 1; index >= 0; index -= 1) {
    if (distance >= DIST_BASE[index]!) {
      return { symbol: index, extra: distance - DIST_BASE[index]!, extraBits: DIST_EXTRA[index]! }
    }
  }
  return { symbol: 0, extra: 0, extraBits: 0 }
}

/**
 * Raw DEFLATE compression: LZ77 with hash chains encoded with the fixed
 * Huffman tables, falling back to stored blocks when that is smaller.
 */
export function deflateRaw(input: Uint8Array, options: { level?: number } = {}): Uint8Array {
  const maxChain = options.level === 0 ? 0 : options.level && options.level >= 9 ? 256 : 64
  const windowSize = 32_768
  const head = new Int32Array(65_536).fill(-1)
  const prev = new Int32Array(windowSize).fill(-1)
  const tokens: Array<{ literal?: number; length?: number; distance?: number }> = []
  const hash = (index: number) => ((input[index]! << 10) ^ (input[index + 1]! << 5) ^ input[index + 2]!) & 0xffff
  let index = 0
  while (index < input.length) {
    let bestLength = 0
    let bestDistance = 0
    if (maxChain > 0 && index + 2 < input.length) {
      const key = hash(index)
      let candidate = head[key]!
      let chain = 0
      while (candidate >= 0 && index - candidate <= windowSize && chain < maxChain) {
        let length = 0
        const maxLength = Math.min(258, input.length - index)
        while (length < maxLength && input[candidate + length] === input[index + length]) length += 1
        if (length > bestLength) {
          bestLength = length
          bestDistance = index - candidate
          if (length >= 258) break
        }
        candidate = prev[candidate % windowSize]!
        chain += 1
      }
      prev[index % windowSize] = head[key]!
      head[key] = index
    }
    if (bestLength >= 3) {
      tokens.push({ length: bestLength, distance: bestDistance })
      for (let step = 1; step < bestLength; step += 1) {
        const position = index + step
        if (position + 2 < input.length) {
          const key = hash(position)
          prev[position % windowSize] = head[key]!
          head[key] = position
        }
      }
      index += bestLength
    } else {
      tokens.push({ literal: input[index]! })
      index += 1
    }
  }

  const writer = new BitWriter()
  writer.writeBits(1, 1)
  writer.writeBits(1, 2)
  for (const token of tokens) {
    if (token.literal !== undefined) {
      const { code, length } = literalCode(token.literal)
      writer.writeHuffman(code, length)
    } else {
      const lc = lengthCode(token.length!)
      const literal = literalCode(lc.symbol)
      writer.writeHuffman(literal.code, literal.length)
      if (lc.extraBits > 0) writer.writeBits(lc.extra, lc.extraBits)
      const dc = distanceCode(token.distance!)
      writer.writeHuffman(dc.symbol, 5)
      if (dc.extraBits > 0) writer.writeBits(dc.extra, dc.extraBits)
    }
  }
  const end = literalCode(256)
  writer.writeHuffman(end.code, end.length)
  const compressed = writer.finish()

  if (compressed.length >= input.length + 5) {
    const stored = new BitWriter()
    stored.writeBits(1, 1)
    stored.writeBits(0, 2)
    stored.align()
    const length = input.length
    stored.writeBits(length & 0xffff, 16)
    stored.writeBits((~length) & 0xffff, 16)
    const bytes: number[] = []
    for (let index = 0; index < input.length; index += 1) bytes.push(input[index]!)
    const header = stored.finish()
    const out = new Uint8Array(header.length + bytes.length)
    out.set(header, 0)
    out.set(Uint8Array.from(bytes), header.length)
    return out
  }
  return compressed
}

/** zlib stream (RFC 1950) helpers. */
export function zlibInflate(input: Uint8Array): Uint8Array {
  if (input.length < 6) throw new Error("zlib stream too short")
  const cmf = input[0]!
  const flg = input[1]!
  if ((cmf & 0x0f) !== 8) throw new Error("unsupported zlib compression method")
  if (((cmf << 8) | flg) % 31 !== 0) throw new Error("invalid zlib header checksum")
  const hasDictionary = (flg & 0x20) !== 0
  if (hasDictionary) throw new Error("zlib preset dictionaries are not supported")
  return inflateRaw(input.subarray(2))
}

export function zlibDeflate(input: Uint8Array, options: { level?: number } = {}): Uint8Array {
  const deflated = deflateRaw(input, options)
  const out = new Uint8Array(deflated.length + 6)
  out[0] = 0x78
  out[1] = 0x01
  out.set(deflated, 2)
  const adler = adler32(input)
  out[out.length - 4] = (adler >>> 24) & 0xff
  out[out.length - 3] = (adler >>> 16) & 0xff
  out[out.length - 2] = (adler >>> 8) & 0xff
  out[out.length - 1] = adler & 0xff
  return out
}
