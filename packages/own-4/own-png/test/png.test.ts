// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { adler32, crc32, deflateRaw, inflateRaw, PNG, decode, encode, zlibDeflate, zlibInflate } from "../src/index.ts"

function gradient(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4
      data[index] = (x * 7 + y * 3) & 0xff
      data[index + 1] = (x * 2 + y * 11) & 0xff
      data[index + 2] = (x ^ y) & 0xff
      data[index + 3] = x % 5 === 0 ? 128 : 255
    }
  }
  return data
}

function chunk(type: string, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + payload.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, payload.length)
  for (let index = 0; index < 4; index += 1) out[4 + index] = type.charCodeAt(index)
  out.set(payload, 8)
  view.setUint32(8 + payload.length, crc32(out.subarray(4, 8 + payload.length)))
  return out
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let cursor = 0
  for (const part of parts) {
    out.set(part, cursor)
    cursor += part.length
  }
  return out
}

describe("checksums and zlib", () => {
  test("matches known CRC-32 and Adler-32 vectors", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926)
    expect(adler32(Buffer.from("Wikipedia"))).toBe(0x11e60398)
  })

  test("round-trips raw deflate for repetitive, random and tiny inputs", () => {
    const samples = [
      new Uint8Array(0),
      new Uint8Array([1]),
      Buffer.from("hello hello hello hello hello"),
      Buffer.from("a".repeat(70_000)),
      Uint8Array.from({ length: 20_000 }, (_, index) => (index * 37 + (index >> 3)) & 0xff),
      Uint8Array.from({ length: 5_000 }, () => Math.floor(Math.random() * 256)),
    ]
    for (const sample of samples) {
      const compressed = deflateRaw(sample, { level: 9 })
      const restored = inflateRaw(compressed)
      expect(restored.length).toBe(sample.length)
      expect(Buffer.from(restored).equals(Buffer.from(sample))).toBe(true)
    }
  })

  test("round-trips zlib streams and compresses repetitive data", () => {
    const source = Buffer.from("zyraxon ".repeat(5_000))
    const compressed = zlibDeflate(source)
    expect(compressed.length).toBeLessThan(source.length / 10)
    expect(Buffer.from(zlibInflate(compressed)).toString()).toBe(source.toString())
    expect(() => zlibInflate(new Uint8Array([0x78, 0x9c, 0x01]))).toThrow()
  })
})

describe("png codec", () => {
  test("round-trips RGBA with adaptive filters", () => {
    const width = 61
    const height = 37
    const data = gradient(width, height)
    const png = encode({ width, height, data }, { filter: "adaptive", text: { Software: "zyraxon" } })
    const decoded = decode(png)
    expect(decoded.width).toBe(width)
    expect(decoded.height).toBe(height)
    expect(decoded.colorType).toBe(6)
    expect(Buffer.from(decoded.data).equals(Buffer.from(data))).toBe(true)
    expect(decoded.text.Software).toBe("zyraxon")
  })

  test("round-trips interlaced RGBA", () => {
    const width = 33
    const height = 29
    const data = gradient(width, height)
    const png = encode({ width, height, data }, { interlace: true, filter: "adaptive" })
    const decoded = decode(png)
    expect(decoded.interlaced).toBe(true)
    expect(Buffer.from(decoded.data).equals(Buffer.from(data))).toBe(true)
  })

  test("encodes RGB and grayscale, and detects alpha automatically", () => {
    const width = 16
    const height = 8
    const opaque = gradient(width, height).map((value, index) => (index % 4 === 3 ? 255 : value))
    const rgb = encode({ width, height, data: opaque })
    const rgbDecoded = decode(rgb)
    expect(rgbDecoded.colorType).toBe(2)
    expect(rgbDecoded.data[3]).toBe(255)
    expect(rgbDecoded.data[0]).toBe(opaque[0])

    const gray = encode({ width, height, data: opaque }, { colorType: 0 })
    const grayDecoded = decode(gray)
    expect(grayDecoded.colorType).toBe(0)
    expect(grayDecoded.data[0]).toBe(grayDecoded.data[1])
    expect(grayDecoded.data[0]).toBe(grayDecoded.data[2])
  })

  test("decodes palette images with tRNS transparency", () => {
    const width = 4
    const height = 1
    const palette = Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9])
    const transparency = Uint8Array.from([255, 0])
    const indices = Uint8Array.from([0, 1, 2, 3])
    const ihdr = new Uint8Array(13)
    const ihdrView = new DataView(ihdr.buffer)
    ihdrView.setUint32(0, width)
    ihdrView.setUint32(4, height)
    ihdr[8] = 8
    ihdr[9] = 3
    const raw = new Uint8Array(height * (width + 1))
    raw[0] = 0
    raw.set(indices, 1)
    const png = concat([
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("PLTE", palette),
      chunk("tRNS", transparency),
      chunk("IDAT", zlibDeflate(raw)),
      chunk("IEND", new Uint8Array(0)),
    ])
    const decoded = decode(png)
    expect(Array.from(decoded.data.subarray(0, 4))).toEqual([255, 0, 0, 255])
    expect(Array.from(decoded.data.subarray(4, 8))).toEqual([0, 255, 0, 0])
    expect(Array.from(decoded.data.subarray(8, 12))).toEqual([0, 0, 255, 255])
  })

  test("decodes 16-bit and low bit-depth grayscale", () => {
    const makeGray = (depth: number, width: number, height: number, rows: number[][]): Uint8Array => {
      const ihdr = new Uint8Array(13)
      const view = new DataView(ihdr.buffer)
      view.setUint32(0, width)
      view.setUint32(4, height)
      ihdr[8] = depth
      ihdr[9] = 0
      const raw: number[] = []
      for (const row of rows) {
        raw.push(0, ...row)
      }
      return concat([
        Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", ihdr),
        chunk("IDAT", zlibDeflate(Uint8Array.from(raw))),
        chunk("IEND", new Uint8Array(0)),
      ])
    }
    const sixteen = decode(makeGray(16, 2, 1, [[0x12, 0x34, 0xab, 0xcd]]))
    expect(Array.from(sixteen.data.subarray(0, 4))).toEqual([0x12, 0x12, 0x12, 255])
    expect(Array.from(sixteen.data.subarray(4, 8))).toEqual([0xab, 0xab, 0xab, 255])

    const four = decode(makeGray(4, 4, 1, [[0x0f, 0x80]]))
    expect(Array.from(four.data.filter((_, index) => index % 4 === 0))).toEqual([0, 255, 136, 0])
  })

  test("rejects corrupt inputs with precise errors", () => {
    expect(() => decode(new Uint8Array([1, 2, 3]))).toThrow(/not a PNG/)
    const valid = encode({ width: 2, height: 2, data: new Uint8Array(16).fill(255) })
    const corrupt = Uint8Array.from(valid)
    corrupt[29] ^= 0xff
    expect(() => decode(corrupt)).toThrow(/CRC mismatch|truncated|invalid/)
    expect(() => encode({ width: 2, height: 2, data: new Uint8Array(8) })).toThrow(/RGBA/)
  })

  test("pngjs-compatible facade reads and writes", () => {
    const width = 5
    const height = 5
    const data = gradient(width, height)
    const png = new PNG()
    png.width = width
    png.height = height
    png.data = data
    const buffer = png.pack({ filter: "adaptive" })
    const parsed = PNG.sync.read(buffer)
    expect(parsed.width).toBe(5)
    expect(Buffer.from(parsed.data).equals(Buffer.from(data))).toBe(true)

    let received: PNG | undefined
    new PNG().parse(buffer, (error, result) => {
      expect(error).toBeNull()
      received = result
    })
    expect(received?.height).toBe(5)
    new PNG().parse(new Uint8Array([0, 1, 2]), (error) => {
      expect(error).toBeInstanceOf(Error)
    })
  })
})

describe("real-world interop", () => {
  test("inflates dynamic-Huffman zlib streams like node's zlib", () => {
    const { deflateSync, inflateSync } = require("node:zlib") as typeof import("node:zlib")
    const samples = [
      Buffer.from("abcdefghij".repeat(500)),
      Buffer.from(Array.from({ length: 90_000 }, (_, index) => String.fromCharCode((index * 37 + (index >> 5)) & 0xff)).join(""), "latin1"),
      Uint8Array.from({ length: 40_000 }, () => Math.floor(Math.random() * 256)),
    ]
    for (const sample of samples) {
      for (const level of [1, 6, 9] as const) {
        const compressed = deflateSync(sample, { level })
        const expected = inflateSync(compressed)
        const actual = zlibInflate(new Uint8Array(compressed))
        expect(Buffer.from(actual).equals(Buffer.from(expected))).toBe(true)
        expect(Buffer.from(actual).equals(Buffer.from(sample))).toBe(true)
      }
    }
  })

  test("decodes a PNG screenshot produced by Chromium", async () => {
    const { chromium } = await import("@zyraxon-ai/own-playwright")
    const browser = await chromium.launch({ headless: true, timeoutMs: 45_000 })
    try {
      const page = await browser.newPage()
      await page.setViewportSize({ width: 240, height: 160 })
      await page.setContent("<body style='margin:0'><div style='width:120px;height:80px;background:#1e88e5'></div><div style='width:120px;height:80px;background:#e53935'></div></body>")
      const shot = await page.screenshot()
      const decoded = decode(shot)
      expect(decoded.width).toBe(240)
      expect(decoded.height).toBe(160)
      const pixel = (x: number, y: number) => Array.from(decoded.data.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 4))
      expect(pixel(60, 40)).toEqual([0x1e, 0x88, 0xe5, 255])
      expect(pixel(60, 120)).toEqual([0xe5, 0x39, 0x35, 255])
      // Re-encoding and decoding must be lossless.
      const reencoded = encode({ width: decoded.width, height: decoded.height, data: decoded.data }, { filter: "adaptive" })
      const roundTripped = decode(reencoded)
      expect(Buffer.from(roundTripped.data).equals(Buffer.from(decoded.data))).toBe(true)
    } finally {
      await browser.close()
    }
  }, 120_000)
})
