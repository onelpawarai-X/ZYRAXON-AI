// Copyright (c) 2026 onelpawarai. All rights reserved.

import { getLogo, logoDataUri, logoPng, logoSvg, type BrowserLogoMeta, type RenderOptions } from "@zyraxon-ai/own-browser-logos"

export const LOGO_ID = "firefox-beta" as const

/** Catalogue entry for the firefox-beta browser. */
export const logo: BrowserLogoMeta = getLogo(LOGO_ID)

/** Inline SVG markup for the firefox-beta emblem. */
export function svg(options: { size?: number } = {}): string {
  return logoSvg(LOGO_ID, options)
}

/** PNG bytes for the firefox-beta emblem. */
export function png(options: RenderOptions = {}): Uint8Array {
  return logoPng(LOGO_ID, options)
}

/** data: URI for embedding the firefox-beta emblem. */
export function dataUri(options: RenderOptions & { format?: "png" | "svg" } = {}): string {
  return logoDataUri(LOGO_ID, options)
}

export type { BrowserLogoMeta, RenderOptions }
export default logo
