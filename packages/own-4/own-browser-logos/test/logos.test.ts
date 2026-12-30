// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { decode } from "@zyraxon-ai/own-png"
import {
  BROWSER_LOGOS,
  detectFromUserAgent,
  getLogo,
  hasLogo,
  listByEngine,
  listPrerelease,
  logoBundle,
  logoDataUri,
  logoPng,
  logoSvg,
  renderLogo,
} from "../src/index.ts"

const IDS = ["chrome", "chrome-beta", "chrome-canary", "chrome-dev", "chromium", "edge", "firefox", "firefox-beta", "firefox-nightly", "safari"]

describe("catalogue", () => {
  test("exposes all ten browsers with consistent metadata", () => {
    expect(BROWSER_LOGOS).toHaveLength(10)
    expect(BROWSER_LOGOS.map((logo) => logo.id).sort()).toEqual([...IDS].sort())
    expect(new Set(BROWSER_LOGOS.map((logo) => logo.name)).size).toBe(10)
    for (const logo of BROWSER_LOGOS) {
      expect(logo.brandColor).toMatch(/^#[0-9a-f]{6}$/)
      expect(logo.accentColor).toMatch(/^#[0-9a-f]{6}$/)
      expect(logo.protocols.length).toBeGreaterThan(0)
      expect(logo.defaultPort).toBeGreaterThan(0)
      expect(logo.userAgentTokens.length).toBeGreaterThan(0)
    }
    expect(BROWSER_LOGOS.filter((logo) => logo.engine === "gecko")).toHaveLength(3)
    expect(listByEngine("webkit")).toHaveLength(1)
    expect(listPrerelease().map((logo) => logo.id)).toEqual(["chrome-beta", "chrome-canary", "chrome-dev", "firefox-beta", "firefox-nightly"])
    expect(getLogo("edge").vendor).toBe("Microsoft")
    expect(hasLogo("netscape")).toBe(false)
    expect(() => getLogo("netscape")).toThrow(/unknown browser logo/)
  })

  test("detects browsers from User-Agent strings", () => {
    const chromeUa = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36"
    expect(detectFromUserAgent(chromeUa)?.id).toBe("chrome")
    expect(detectFromUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36 Edg/120.0")?.id).toBe("edge")
    expect(detectFromUserAgent("Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/128.0")?.id).toBe("firefox")
    expect(detectFromUserAgent("Mozilla/5.0 (Macintosh) Version/17.0 Safari/605.1.15")?.id).toBe("safari")
    expect(detectFromUserAgent("Mozilla/5.0 (X11; Linux) Chrome/120.0 Safari/537.36 Chromium/120.0")?.id).toBe("chrome")
    expect(detectFromUserAgent("curl/8.0")).toBeUndefined()
  })
})

describe("rendering", () => {
  test("rasterises opaque centres with transparent corners", () => {
    for (const id of IDS) {
      const image = renderLogo(id, { size: 64 })
      expect(image.width).toBe(64)
      expect(image.height).toBe(64)
      expect(image.data).toHaveLength(64 * 64 * 4)
      const centre = (32 * 64 + 32) * 4
      expect(image.data[centre + 3]).toBeGreaterThan(200)
      expect(image.data[3]).toBe(0)
      expect(image.data[63 * 4 + 3]).toBe(0)
    }
  })

  test("is deterministic and distinguishes browsers", () => {
    const first = renderLogo("chrome", { size: 48 })
    const second = renderLogo("chrome", { size: 48 })
    expect(Buffer.from(first.data).equals(Buffer.from(second.data))).toBe(true)
    const chromium = renderLogo("chromium", { size: 48 })
    expect(Buffer.from(first.data).equals(Buffer.from(chromium.data))).toBe(false)
    const beta = renderLogo("chrome-beta", { size: 48 })
    expect(Buffer.from(first.data).equals(Buffer.from(beta.data))).toBe(false)
  })

  test("honours padding, background and sampling options", () => {
    const padded = renderLogo("edge", { size: 40, padding: 0.2 })
    expect(padded.data[3]).toBe(0)
    const backdrop = renderLogo("edge", { size: 40, background: [255, 255, 255, 255] })
    expect(backdrop.data[3]).toBe(255)
    expect(backdrop.data[0]).toBe(255)
    const fast = renderLogo("safari", { size: 24, samples: 1 })
    expect(fast.data.length).toBe(24 * 24 * 4)
    const min = renderLogo("safari", { size: 1 })
    expect(min.width).toBe(8)
  })

  test("produces PNGs that decode back to identical pixels", () => {
    const image = renderLogo("firefox", { size: 72 })
    const png = logoPng("firefox", { size: 72 })
    expect(Buffer.from(png.subarray(0, 8)).toString("hex")).toBe("89504e470d0a1a0a")
    const decoded = decode(png)
    expect(decoded.width).toBe(72)
    expect(decoded.height).toBe(72)
    expect(Buffer.from(decoded.data).equals(Buffer.from(image.data))).toBe(true)
  })

  test("emits SVG and data URIs", () => {
    const svg = logoSvg("chrome-beta", { size: 32 })
    expect(svg.startsWith("<svg")).toBe(true)
    expect(svg).toContain('width="32"')
    expect(svg).toContain('aria-label="Chrome Beta"')
    expect(svg).toContain(getLogo("chrome-beta").brandColor)
    expect(svg).toContain(getLogo("chrome-beta").accentColor)
    expect(logoSvg("chrome")).not.toContain('cx="42"')
    const pngUri = logoDataUri("safari", { size: 16 })
    expect(pngUri.startsWith("data:image/png;base64,")).toBe(true)
    expect(Buffer.from(pngUri.split(",")[1]!, "base64").subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
    const svgUri = logoDataUri("safari", { format: "svg" })
    expect(svgUri.startsWith("data:image/svg+xml;base64,")).toBe(true)
  })

  test("bundles metadata with assets", () => {
    const bundle = logoBundle("edge", { size: 32 })
    expect(bundle.meta.id).toBe("edge")
    expect(bundle.svg).toContain("Edge")
    expect(bundle.png.length).toBeGreaterThan(100)
    expect(bundle.dataUri.startsWith("data:image/png")).toBe(true)
  })
})
