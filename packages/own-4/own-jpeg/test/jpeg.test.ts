// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { chromium } from "@zyraxon-ai/own-playwright"
import { decode, encode, jpeg, ZIGZAG } from "../src/index.ts"

function picture(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4
      data[index] = Math.min(255, 30 + x * 3)
      data[index + 1] = Math.min(255, 60 + y * 2)
      data[index + 2] = (x * y) % 256
      data[index + 3] = 255
    }
  }
  return data
}

function meanError(a: Uint8Array, b: Uint8Array): number {
  let total = 0
  let count = 0
  for (let index = 0; index < a.length; index += 1) {
    if (index % 4 === 3) continue
    total += Math.abs(a[index]! - b[index]!)
    count += 1
  }
  return total / count
}

describe("jpeg codec", () => {
  test("round-trips an RGB image within lossy tolerance", () => {
    const width = 48
    const height = 40
    const source = picture(width, height)
    const encoded = encode({ width, height, data: source }, { quality: 92, sampling: "444" })
    expect(encoded[0]).toBe(0xff)
    expect(encoded[1]).toBe(0xd8)
    expect(encoded.at(-2)).toBe(0xff)
    expect(encoded.at(-1)).toBe(0xd9)
    const decoded = decode(encoded)
    expect(decoded.width).toBe(width)
    expect(decoded.height).toBe(height)
    expect(decoded.components).toBe(3)
    expect(decoded.progressive).toBe(false)
    expect(meanError(source, decoded.data)).toBeLessThan(8)
    expect(decoded.comments[0]).toContain("own-jpeg")
  })

  test("round-trips 4:2:0 sampling and grayscale", () => {
    const width = 33
    const height = 27
    const source = picture(width, height)
    const subsampled = decode(encode({ width, height, data: source }, { quality: 90, sampling: "420" }))
    expect(subsampled.width).toBe(width)
    expect(meanError(source, subsampled.data)).toBeLessThan(18)

    const graySource = new Uint8Array(width * height * 4)
    for (let index = 0; index < graySource.length; index += 4) {
      const value = (index * 3) % 256
      graySource[index] = value
      graySource[index + 1] = value
      graySource[index + 2] = value
      graySource[index + 3] = 255
    }
    const gray = decode(encode({ width, height, data: graySource }, { quality: 95, grayscale: true }))
    expect(gray.components).toBe(1)
    expect(gray.data[0]).toBe(gray.data[1])
    expect(gray.data[0]).toBe(gray.data[2])
    expect(meanError(graySource, gray.data)).toBeLessThan(6)
  })

  test("keeps flat colours accurate", () => {
    const width = 16
    const height = 16
    const source = new Uint8Array(width * height * 4)
    for (let index = 0; index < source.length; index += 4) {
      source[index] = 200
      source[index + 1] = 40
      source[index + 2] = 90
      source[index + 3] = 255
    }
    const decoded = decode(encode({ width, height, data: source }, { quality: 100, sampling: "444" }))
    expect(Math.abs(decoded.data[0]! - 200)).toBeLessThanOrEqual(2)
    expect(Math.abs(decoded.data[1]! - 40)).toBeLessThanOrEqual(2)
    expect(Math.abs(decoded.data[2]! - 90)).toBeLessThanOrEqual(2)
  })

  test("rejects progressive JPEGs and corrupt input with clear errors", () => {
    const progressive = Uint8Array.from([0xff, 0xd8, 0xff, 0xc2, 0x00, 0x0b, 0x08, 0x00, 0x10, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00])
    expect(() => decode(progressive)).toThrow(/progressive JPEG/)
    expect(() => decode(Uint8Array.from([0x00, 0x01]))).toThrow(/not a JPEG/)
    expect(() => decode(Uint8Array.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x02]))).toThrow()
    expect(() => encode({ width: 2, height: 2, data: new Uint8Array(5) })).toThrow(/RGBA or RGB/)
  })

  test("exposes a jpeg-js compatible facade and zigzag table", () => {
    const width = 8
    const height = 8
    const data = picture(width, height)
    const result = jpeg.encode({ width, height, data }, 80)
    expect(result.width).toBe(8)
    expect(jpeg.decode(result.data).height).toBe(8)
    expect(ZIGZAG.length).toBe(64)
    expect(new Set(ZIGZAG).size).toBe(64)
  })

  test("decodes a real Chromium JPEG screenshot", async () => {
    const browser = await chromium.launch({ headless: true, timeoutMs: 45_000 })
    try {
      const page = await browser.newPage()
      await page.setContent(
        "<body style='margin:0;background:#f2f2f2'><div style='width:120px;height:80px;background:#1e88e5'></div><div style='width:120px;height:80px;background:#e53935'></div></body>",
      )
      const shot = await page.screenshot({ type: "jpeg", quality: 95 })
      const decoded = decode(shot)
      expect(decoded.width).toBe(1280)
      expect(decoded.height).toBeGreaterThan(400)
      const pixel = (x: number, y: number) => {
        const offset = (y * decoded.width + x) * 4
        return [decoded.data[offset]!, decoded.data[offset + 1]!, decoded.data[offset + 2]!]
      }
      const blue = pixel(60, 40)
      expect(Math.abs(blue[0]! - 0x1e)).toBeLessThan(12)
      expect(Math.abs(blue[1]! - 0x88)).toBeLessThan(12)
      expect(Math.abs(blue[2]! - 0xe5)).toBeLessThan(12)
      const red = pixel(60, 120)
      expect(red[0]).toBeGreaterThan(200)
      expect(red[1]).toBeLessThan(90)
    } finally {
      await browser.close()
    }
  }, 120_000)
})
