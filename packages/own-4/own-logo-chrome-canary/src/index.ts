// Copyright (c) 2026 onelpawarai. All rights reserved.

import { getLogo, logoDataUri, logoPng, logoSvg, type BrowserLogoMeta, type RenderOptions } from "@zyraxon-ai/own-browser-logos"

export const LOGO_ID = "chrome-canary" as const

/** Catalogue entry for the chrome-canary browser. */
export const logo: BrowserLogoMeta = getLogo(LOGO_ID)

/** Inline SVG markup for the chrome-canary emblem. */
export function svg(options: { size?: number } = {}): string {
  return logoSvg(LOGO_ID, options)
}

/** PNG bytes for the chrome-canary emblem. */
export function png(options: RenderOptions = {}): Uint8Array {
  return logoPng(LOGO_ID, options)
}

/** data: URI for embedding the chrome-canary emblem. */
export function dataUri(options: RenderOptions & { format?: "png" | "svg" } = {}): string {
  return logoDataUri(LOGO_ID, options)
}

export type { BrowserLogoMeta, RenderOptions }
export default logo
