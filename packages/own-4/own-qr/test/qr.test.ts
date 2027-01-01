// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { chromium } from "@zyraxon-ai/own-playwright"
import {
  alignmentPositions,
  assertSpec,
  dataCodewordCount,
  decodeImage,
  decodePNG,
  encodeText,
  inspectImage,
  jsQR,
  MAX_SUPPORTED_VERSION,
  penaltyScore,
  rsDecode,
  rsEncode,
  sizeForVersion,
  toPNG,
  toRGBA,
  toString,
  totalCodewords,
  type EcLevel,
} from "../src/index.ts"

const LEVELS: EcLevel[] = ["L", "M", "Q", "H"]

function rotate(image: { width: number; height: number; data: Uint8Array }, turns: number) {
  let current = image
  for (let turn = 0; turn < turns; turn += 1) {
    const { width, height, data } = current
    const rotated = new Uint8Array(data.length)
    for (let y = 0; y < width; y += 1) {
      for (let x = 0; x < height; x += 1) {
        const source = (y * width + x) * 4
        const target = (x * height + (height - 1 - y)) * 4
        rotated.set(data.subarray(source, source + 4), target)
      }
    }
    current = { width: height, height: width, data: rotated }
  }
  return current
}

describe("qr spec", () => {
  test("derives codeword totals that match the standard", () => {
    const expected = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346]
    for (let version = 1; version <= MAX_SUPPORTED_VERSION; version += 1) expect(totalCodewords(version)).toBe(expected[version - 1]!)
  })

  test("validates every block layout against the module count", () => {
    for (let version = 1; version <= MAX_SUPPORTED_VERSION; version += 1) {
      for (const level of LEVELS) {
        const spec = assertSpec(version, level)
        const blocks = spec.groups.reduce((sum, group) => sum + group.count, 0)
        const total = spec.groups.reduce((sum, group) => sum + group.count * (group.dataCodewords + spec.ecCodewords), 0)
        expect(total).toBe(totalCodewords(version))
        expect(blocks).toBeGreaterThan(0)
        expect(dataCodewordCount(version, level)).toBeGreaterThan(0)
      }
    }
  })

  test("computes alignment patterns for higher versions", () => {
    expect(alignmentPositions(1)).toEqual([])
    expect(alignmentPositions(2)).toEqual([6, 18])
    expect(alignmentPositions(7)).toEqual([6, 22, 38])
    expect(alignmentPositions(10)).toEqual([6, 28, 50])
    expect(sizeForVersion(10)).toBe(57)
  })
})

describe("reed-solomon", () => {
  test("round-trips and corrects injected errors", () => {
    const data = Uint8Array.from({ length: 20 }, (_, index) => (index * 7 + 3) & 0xff)
    const ec = rsEncode(data, 10)
    const codeword = new Uint8Array([...data, ...ec])
    const clean = rsDecode(codeword, 10)
    expect(clean.corrected).toBe(0)
    expect(Buffer.from(clean.data).equals(Buffer.from(data))).toBe(true)

    for (const errorCount of [1, 2, 3, 4, 5]) {
      const damaged = codeword.slice()
      for (let index = 0; index < errorCount; index += 1) damaged[(index * 5 + 1) % damaged.length] ^= 0x5a
      const repaired = rsDecode(damaged, 10)
      expect(repaired.corrected).toBe(errorCount)
      expect(Buffer.from(repaired.data).equals(Buffer.from(data))).toBe(true)
    }

    const broken = codeword.slice()
    for (let index = 0; index < 9; index += 1) broken[index * 3] ^= 0xff
    expect(() => rsDecode(broken, 10)).toThrow(/too many errors|could not locate|failed to converge|located 0 errors/)
  })
})

describe("qr encoder/decoder", () => {
  test("round-trips text across all EC levels and versions", () => {
    const samples = ["HELLO WORLD", "https://zyraxon.ai/own-stack?group=4&pkg=qr", "unicode: héllo — ✓", "x".repeat(120), ""]
    for (const level of LEVELS) {
      for (const text of samples) {
        let code
        try {
          code = encodeText(text, { ecLevel: level })
        } catch (error) {
          expect(String(error)).toContain("data too long")
          continue
        }
        const png = toPNG(code, { scale: 5, margin: 4 })
        expect(Buffer.from(png.subarray(0, 8)).toString("hex")).toBe("89504e470d0a1a0a")
        const decoded = decodePNG(png)
        expect(decoded.data).toBe(text)
        expect(decoded.version).toBe(code.version)
        expect(decoded.ecLevel).toBe(level)
        expect(decoded.mask).toBe(code.mask)
      }
    }
  })

  test("round-trips at many render scales, margins and colours", () => {
    const text = "scale test 12345"
    for (const scale of [1, 2, 3, 7, 11]) {
      for (const margin of [0, 1, 4, 8]) {
        const code = encodeText(text, { ecLevel: "M" })
        const rgba = toRGBA(code, { scale, margin })
        const decoded = decodeImage(rgba)
        expect(decoded.data).toBe(text)
      }
    }
    const colored = toRGBA(encodeText("colored", { ecLevel: "Q" }), { scale: 6, dark: [10, 30, 120], light: [250, 250, 240] })
    expect(decodeImage(colored).data).toBe("colored")
  })

  test("decodes rotated and inverted renders", () => {
    const code = encodeText("rotation", { ecLevel: "H" })
    const rgba = toRGBA(code, { scale: 6, margin: 4 })
    for (const turns of [1, 2, 3]) {
      expect(decodeImage(rotate(rgba, turns)).data).toBe("rotation")
    }
    const inverted = new Uint8Array(rgba.data.length)
    for (let index = 0; index < rgba.data.length; index += 4) {
      inverted[index] = 255 - rgba.data[index]!
      inverted[index + 1] = 255 - rgba.data[index + 1]!
      inverted[index + 2] = 255 - rgba.data[index + 2]!
      inverted[index + 3] = 255
    }
    expect(decodeImage({ ...rgba, data: inverted }).data).toBe("rotation")
    expect(() => decodeImage({ ...rgba, data: inverted }, { inversionAttempts: "dontInvert" })).toThrow(/no QR code/)
  })

  test("corrects damaged modules using Reed-Solomon", () => {
    const text = "damage-tolerant payload"
    const code = encodeText(text, { ecLevel: "H" })
    const damaged = Uint8Array.from(code.modules)
    // Flip a handful of modules in the data area (avoid finder patterns).
    for (const [x, y] of [[10, 10], [12, 14], [16, 10], [20, 12], [10, 18], [18, 20]]) {
      if (x < code.size && y < code.size) damaged[y * code.size + x] = damaged[y * code.size + x]! ^ 1
    }
    const decoded = decodeImage(toRGBA({ ...code, modules: damaged }, { scale: 6, margin: 4 }))
    expect(decoded.data).toBe(text)
    expect(decoded.corrected).toBeGreaterThan(0)
  })

  test("reports diagnostics and rejects images without a code", () => {
    const code = encodeText("diagnostics", { ecLevel: "M" })
    const rgba = toRGBA(code, { scale: 5, margin: 4 })
    const info = inspectImage(rgba)
    expect(info.finders.length).toBe(3)
    expect(info.version).toBe(code.version)
    expect(info.format?.level).toBe("M")
    const blank = { width: 40, height: 40, data: new Uint8Array(40 * 40 * 4).fill(255) }
    expect(inspectImage(blank).error).toContain("finder patterns")
    expect(() => decodeImage(blank)).toThrow(/no QR code found/)
    expect(jsQR(new Uint8Array(blank.data), 40, 40)).toBeNull()
    expect(jsQR(new Uint8Array(rgba.data), rgba.width, rgba.height)?.data).toBe("diagnostics")
    expect(toString(code)).toContain("██")
    expect(penaltyScore(code.modules, code.size)).toBeGreaterThan(0)
  })

  test("rejects unsupported requests with clear errors", () => {
    expect(() => encodeText("x".repeat(500), { ecLevel: "H" })).toThrow(/data too long/)
    expect(() => encodeText("x", { version: 25 })).toThrow(/unsupported QR version/)
    expect(() => encodeText("x", { ecLevel: "M", version: 1 })).not.toThrow()
    expect(() => encodeText("x".repeat(20), { ecLevel: "M", version: 1 })).toThrow(/does not fit/)
  })

  test("decodes a QR rendered and scaled by Chromium", async () => {
    const text = "rendered by chromium 1280"
    const code = encodeText(text, { ecLevel: "Q" })
    const base64 = Buffer.from(toPNG(code, { scale: 8, margin: 4 })).toString("base64")
    const browser = await chromium.launch({ headless: true, timeoutMs: 45_000 })
    try {
      const page = await browser.newPage()
      await page.setViewportSize({ width: 600, height: 600 })
      await page.setContent(
        `<body style="margin:0;background:#fff;display:flex;align-items:center;justify-content:center;height:100vh">
           <img src="data:image/png;base64,${base64}" style="width:320px;height:320px;image-rendering:pixelated" />
         </body>`,
      )
      const shot = await page.screenshot()
      const decoded = decodePNG(shot)
      expect(decoded.data).toBe(text)
    } finally {
      await browser.close()
    }
  }, 120_000)
})
