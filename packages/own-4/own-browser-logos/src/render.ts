// Copyright (c) 2027 onelpawarai. All rights reserved.

import { encode as encodePng } from "@zyraxon-ai/own-png"
import { getLogo, type BrowserLogoMeta } from "./catalog"

export interface LogoImage {
  width: number
  height: number
  /** RGBA, 8 bits per channel. */
  data: Uint8Array
}

export interface RenderOptions {
  size?: number
  /** Transparent padding as a fraction of the size (0 - 0.25). */
  padding?: number
  /** Optional backdrop colour [r, g, b, a]; default is transparent. */
  background?: [number, number, number, number]
  /** Supersampling factor per axis (1 - 4). */
  samples?: number
}

type RGB = [number, number, number]
type Sample = RGB | null

function hex(value: string): RGB {
  const normalized = value.replace("#", "")
  return [Number.parseInt(normalized.slice(0, 2), 16), Number.parseInt(normalized.slice(2, 4), 16), Number.parseInt(normalized.slice(4, 6), 16)]
}

function mix(a: RGB, b: RGB, amount: number): RGB {
  return [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount]
}

function distance(x: number, y: number, cx = 0, cy = 0): number {
  return Math.hypot(x - cx, y - cy)
}

function inPolygon(x: number, y: number, points: Array<[number, number]>): boolean {
  let inside = false
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index++) {
    const [xi, yi] = points[index]!
    const [xj, yj] = points[previous]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Original stylised emblems (not the vendors' trademarked artwork). */
function paint(logo: BrowserLogoMeta, x: number, y: number): Sample {
  const brand = hex(logo.brandColor)
  const accent = hex(logo.accentColor)
  const white: RGB = [255, 255, 255]
  const radius = distance(x, y)
  // Pre-release channels carry a badge overlapping the lower-right rim.
  if (logo.prerelease) {
    const badgeRadius = distance(x, y, 0.55, 0.55)
    if (badgeRadius <= 0.22) return accent
    if (badgeRadius <= 0.3) return white
  }

  if (logo.id.startsWith("chrome")) {
    if (radius > 1) return null
    if (radius > 0.52) {
      if (y < -0.15) return hex("#ea4335")
      if (x < -0.15) return hex("#34a853")
      if (y > 0.2) return hex("#fbbc04")
      return hex("#ea4335")
    }
    if (radius > 0.42) return white
    return brand
  }

  if (logo.id === "chromium") {
    if (radius > 1) return null
    if (radius > 0.55) {
      if (y < 0) return hex("#8ab4f8")
      return hex("#5f9dd6")
    }
    if (radius > 0.45) return white
    return brand
  }

  if (logo.id === "edge") {
    if (radius > 1) return null
    if (radius > 0.55) {
      const t = Math.min(1, Math.max(0, (x + y + 2) / 4))
      return mix(accent, brand, t)
    }
    if (radius > 0.44 && distance(x, y, 0.22, -0.18) > 0.34) return white
    return brand
  }

  if (logo.id.startsWith("firefox")) {
    if (radius > 1) return null
    if (radius > 0.86) return mix(accent, brand, 0.35)
    if (distance(x, y, -0.34, -0.3) < 0.62) return accent
    return brand
  }

  if (logo.id === "safari") {
    if (radius > 1) return null
    if (radius > 0.86) return white
    if (radius > 0.74) return brand
    if (radius > 0.62) return white
    const needleTop: Array<[number, number]> = [
      [0.52, -0.52],
      [0.12, 0.12],
      [-0.52, 0.52],
    ]
    const needleBottom: Array<[number, number]> = [
      [0.12, 0.12],
      [-0.12, -0.12],
      [-0.52, 0.52],
    ]
    if (inPolygon(x, y, needleTop)) return hex("#ff3b30")
    if (inPolygon(x, y, needleBottom)) return white
    return brand
  }

  if (radius > 1) return null
  return brand
}

/** Rasterises a browser logo into RGBA pixels. */
export function renderLogo(id: string, options: RenderOptions = {}): LogoImage {
  const logo = getLogo(id)
  const size = Math.max(8, Math.floor(options.size ?? 128))
  const padding = Math.min(0.25, Math.max(0, options.padding ?? 0))
  const samples = Math.max(1, Math.min(4, Math.floor(options.samples ?? 3)))
  const inner = 1 - padding
  const data = new Uint8Array(size * size * 4)
  const background = options.background
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let red = 0
      let green = 0
      let blue = 0
      let alpha = 0
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = (((px + (sx + 0.5) / samples) / size) * 2 - 1) / inner
          const y = (((py + (sy + 0.5) / samples) / size) * 2 - 1) / inner
          const color = paint(logo, x, y)
          if (color) {
            red += color[0]
            green += color[1]
            blue += color[2]
            alpha += 255
          }
        }
      }
      const total = samples * samples
      const offset = (py * size + px) * 4
      const coverage = alpha / (total * 255)
      if (background) {
        const blended: RGB = [red / total, green / total, blue / total]
        const base: RGB = [background[0], background[1], background[2]]
        const out = mix(base, blended, coverage)
        data[offset] = Math.round(out[0])
        data[offset + 1] = Math.round(out[1])
        data[offset + 2] = Math.round(out[2])
        data[offset + 3] = Math.round(background[3] + (255 - background[3]) * coverage)
      } else if (alpha > 0) {
        data[offset] = Math.round(red / (alpha / 255))
        data[offset + 1] = Math.round(green / (alpha / 255))
        data[offset + 2] = Math.round(blue / (alpha / 255))
        data[offset + 3] = Math.round(alpha / total)
      }
    }
  }
  return { width: size, height: size, data }
}

/** PNG bytes for a logo (uses the own-png encoder). */
export function logoPng(id: string, options: RenderOptions = {}): Uint8Array {
  return encodePng(renderLogo(id, options), { filter: "adaptive", text: { Software: "zyraxon-own-browser-logos" } })
}

/** Inline SVG markup for a logo. */
export function logoSvg(id: string, options: { size?: number } = {}): string {
  const logo = getLogo(id)
  const size = Math.max(8, Math.floor(options.size ?? 64))
  const brand = logo.brandColor
  const accent = logo.accentColor
  const badge = logo.prerelease
    ? `<circle cx="42" cy="42" r="11" fill="#ffffff"/><circle cx="42" cy="42" r="8" fill="${accent}"/>`
    : ""
  let body: string
  if (logo.id.startsWith("chrome")) {
    body = `
    <circle cx="32" cy="32" r="30" fill="#ffffff"/>
    <path d="M32 2a30 30 0 0 1 26 15H32z" fill="#ea4335"/>
    <path d="M6 47a30 30 0 0 1-2-15 30 30 0 0 1 28-30l-13 23z" fill="#34a853"/>
    <path d="M32 62a30 30 0 0 1-26-15h30z" fill="#fbbc04"/>
    <circle cx="32" cy="32" r="15" fill="#ffffff"/>
    <circle cx="32" cy="32" r="12" fill="${brand}"/>`
  } else if (logo.id === "chromium") {
    body = `
    <circle cx="32" cy="32" r="30" fill="${brand}"/>
    <path d="M2 32a30 30 0 0 1 30-30v15a15 15 0 0 0-15 15z" fill="#8ab4f8"/>
    <circle cx="32" cy="32" r="16" fill="#ffffff"/>
    <circle cx="32" cy="32" r="12" fill="${logo.accentColor}"/>`
  } else if (logo.id === "edge") {
    body = `
    <circle cx="32" cy="32" r="30" fill="${brand}"/>
    <path d="M32 2a30 30 0 0 1 28 20c-6-6-16-9-26-7-12 3-20 13-20 24a30 30 0 0 1-10-23A30 30 0 0 1 32 2z" fill="${accent}"/>
    <path d="M8 39c8 9 22 12 34 6 8-4 12-11 12-19a30 30 0 0 1-46 13z" fill="#ffffff"/>`
  } else if (logo.id.startsWith("firefox")) {
    body = `
    <circle cx="32" cy="32" r="30" fill="${brand}"/>
    <path d="M32 2c14 0 26 9 29 22-6-8-16-13-27-11-9 2-16 8-19 16 2-11 8-20 17-27z" fill="${accent}"/>
    <circle cx="36" cy="34" r="14" fill="#ffffff" opacity="0.15"/>`
  } else {
    body = `
    <circle cx="32" cy="32" r="30" fill="${brand}"/>
    <circle cx="32" cy="32" r="22" fill="#ffffff"/>
    <circle cx="32" cy="32" r="18" fill="${brand}"/>
    <path d="M48 16 34 34 16 48 30 30z" fill="#ff3b30"/>
    <path d="M30 30 16 48 34 34z" fill="#ffffff"/>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${logo.name}">${body}${badge}</svg>`
}

/** data: URI for embedding a logo in HTML or Markdown. */
export function logoDataUri(id: string, options: RenderOptions & { format?: "png" | "svg" } = {}): string {
  if (options.format === "svg") return `data:image/svg+xml;base64,${Buffer.from(logoSvg(id, options)).toString("base64")}`
  return `data:image/png;base64,${Buffer.from(logoPng(id, options)).toString("base64")}`
}

/** Catalogue entry plus its rendered assets, used by dashboards. */
export function logoBundle(id: string, options: RenderOptions = {}): { meta: BrowserLogoMeta; svg: string; png: Uint8Array; dataUri: string } {
  return { meta: getLogo(id), svg: logoSvg(id, options), png: logoPng(id, options), dataUri: logoDataUri(id, options) }
}
