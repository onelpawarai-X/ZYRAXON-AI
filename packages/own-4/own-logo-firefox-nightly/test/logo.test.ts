// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { decode } from "@zyraxon-ai/own-png"
import logo, { LOGO_ID, dataUri, logo as metadata, png, svg } from "../src/index.ts"

describe("own-logo-firefox-nightly", () => {
  test("exposes catalogue metadata", () => {
    expect(LOGO_ID).toBe("firefox-nightly")
    expect(metadata.id).toBe("firefox-nightly")
    expect(logo).toBe(metadata)
    expect(metadata.name.length).toBeGreaterThan(0)
    expect(metadata.vendor.length).toBeGreaterThan(0)
  })

  test("renders SVG and PNG assets", () => {
    const markup = svg({ size: 48 })
    expect(markup).toContain("<svg")
    expect(markup).toContain('aria-label=')
    expect(markup).toContain(metadata.brandColor)
    const bytes = png({ size: 48 })
    const image = decode(bytes)
    expect(image.width).toBe(48)
    expect(image.data[(24 * 48 + 24) * 4 + 3]).toBeGreaterThan(200)
    expect(dataUri({ size: 16 }).startsWith("data:image/png;base64,")).toBe(true)
  })
})
