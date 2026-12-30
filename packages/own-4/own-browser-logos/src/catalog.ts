// Copyright (c) 2026 onelpawarai. All rights reserved.

export type Engine = "blink" | "gecko" | "webkit"
export type Channel = "stable" | "beta" | "canary" | "dev" | "nightly" | "preview"

export interface BrowserLogoMeta {
  id: string
  name: string
  vendor: string
  engine: Engine
  channel: Channel
  /** Primary brand colour used for the mark background. */
  brandColor: string
  /** Secondary colour used for the inner disc / accents. */
  accentColor: string
  /** Automation protocols the browser speaks. */
  protocols: Array<"cdp" | "bidi" | "webkit">
  /** Typical executable names per platform. */
  binaries: { linux: string[]; darwin: string[]; win32: string[] }
  /** Default DevTools/BiDi port hint for the channel. */
  defaultPort: number
  /** Whether the channel is a pre-release build. */
  prerelease: boolean
  /** Sort weight for dashboards. */
  order: number
  userAgentTokens: string[]
}

const chromiumBinaries = {
  linux: ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"],
  darwin: ["Google Chrome", "Chromium"],
  win32: ["chrome.exe", "chromium.exe"],
}

const firefoxBinaries = {
  linux: ["firefox", "firefox-bin"],
  darwin: ["firefox", "Firefox"],
  win32: ["firefox.exe"],
}

export const BROWSER_LOGOS: BrowserLogoMeta[] = [
  {
    id: "chrome",
    name: "Chrome",
    vendor: "Google",
    engine: "blink",
    channel: "stable",
    brandColor: "#1a73e8",
    accentColor: "#ea4335",
    protocols: ["cdp", "bidi"],
    binaries: chromiumBinaries,
    defaultPort: 9222,
    prerelease: false,
    order: 1,
    userAgentTokens: ["Chrome/"],
  },
  {
    id: "chrome-beta",
    name: "Chrome Beta",
    vendor: "Google",
    engine: "blink",
    channel: "beta",
    brandColor: "#1a73e8",
    accentColor: "#f9ab00",
    protocols: ["cdp", "bidi"],
    binaries: { linux: ["google-chrome-beta"], darwin: ["Google Chrome Beta"], win32: ["chrome-beta.exe"] },
    defaultPort: 9223,
    prerelease: true,
    order: 2,
    userAgentTokens: ["Chrome/"],
  },
  {
    id: "chrome-canary",
    name: "Chrome Canary",
    vendor: "Google",
    engine: "blink",
    channel: "canary",
    brandColor: "#202124",
    accentColor: "#fbbc04",
    protocols: ["cdp", "bidi"],
    binaries: { linux: ["google-chrome-canary"], darwin: ["Google Chrome Canary"], win32: ["chrome-canary.exe"] },
    defaultPort: 9224,
    prerelease: true,
    order: 3,
    userAgentTokens: ["Chrome/"],
  },
  {
    id: "chrome-dev",
    name: "Chrome Dev",
    vendor: "Google",
    engine: "blink",
    channel: "dev",
    brandColor: "#1a73e8",
    accentColor: "#34a853",
    protocols: ["cdp", "bidi"],
    binaries: { linux: ["google-chrome-unstable"], darwin: ["Google Chrome Dev"], win32: ["chrome-dev.exe"] },
    defaultPort: 9225,
    prerelease: true,
    order: 4,
    userAgentTokens: ["Chrome/"],
  },
  {
    id: "chromium",
    name: "Chromium",
    vendor: "The Chromium Project",
    engine: "blink",
    channel: "stable",
    brandColor: "#5f9dd6",
    accentColor: "#1c3f6e",
    protocols: ["cdp", "bidi"],
    binaries: { linux: ["chromium", "chromium-browser"], darwin: ["Chromium"], win32: ["chromium.exe"] },
    defaultPort: 9222,
    prerelease: false,
    order: 5,
    userAgentTokens: ["Chromium/"],
  },
  {
    id: "edge",
    name: "Edge",
    vendor: "Microsoft",
    engine: "blink",
    channel: "stable",
    brandColor: "#0f6cbd",
    accentColor: "#50e6ff",
    protocols: ["cdp", "bidi"],
    binaries: { linux: ["microsoft-edge", "microsoft-edge-stable"], darwin: ["Microsoft Edge"], win32: ["msedge.exe"] },
    defaultPort: 9222,
    prerelease: false,
    order: 6,
    userAgentTokens: ["Edg/"],
  },
  {
    id: "firefox",
    name: "Firefox",
    vendor: "Mozilla",
    engine: "gecko",
    channel: "stable",
    brandColor: "#ff7139",
    accentColor: "#9059ff",
    protocols: ["bidi", "cdp"],
    binaries: firefoxBinaries,
    defaultPort: 9222,
    prerelease: false,
    order: 7,
    userAgentTokens: ["Firefox/"],
  },
  {
    id: "firefox-beta",
    name: "Firefox Beta",
    vendor: "Mozilla",
    engine: "gecko",
    channel: "beta",
    brandColor: "#ff7139",
    accentColor: "#0060df",
    protocols: ["bidi", "cdp"],
    binaries: { linux: ["firefox-beta"], darwin: ["Firefox Beta"], win32: ["firefox-beta.exe"] },
    defaultPort: 9223,
    prerelease: true,
    order: 8,
    userAgentTokens: ["Firefox/"],
  },
  {
    id: "firefox-nightly",
    name: "Firefox Nightly",
    vendor: "Mozilla",
    engine: "gecko",
    channel: "nightly",
    brandColor: "#1f2340",
    accentColor: "#ff7139",
    protocols: ["bidi", "cdp"],
    binaries: { linux: ["firefox-nightly"], darwin: ["Firefox Nightly"], win32: ["firefox-nightly.exe"] },
    defaultPort: 9224,
    prerelease: true,
    order: 9,
    userAgentTokens: ["Firefox/"],
  },
  {
    id: "safari",
    name: "Safari",
    vendor: "Apple",
    engine: "webkit",
    channel: "stable",
    brandColor: "#006cff",
    accentColor: "#f5f5f7",
    protocols: ["webkit"],
    binaries: { linux: [], darwin: ["Safari"], win32: [] },
    defaultPort: 4444,
    prerelease: false,
    order: 10,
    userAgentTokens: ["Safari/", "Version/"],
  },
]

const BY_ID = new Map(BROWSER_LOGOS.map((logo) => [logo.id, logo]))

export function getLogo(id: string): BrowserLogoMeta {
  const logo = BY_ID.get(id)
  if (!logo) throw new Error(`unknown browser logo "${id}"`)
  return logo
}

export function hasLogo(id: string): boolean {
  return BY_ID.has(id)
}

export function listByEngine(engine: Engine): BrowserLogoMeta[] {
  return BROWSER_LOGOS.filter((logo) => logo.engine === engine)
}

export function listPrerelease(): BrowserLogoMeta[] {
  return BROWSER_LOGOS.filter((logo) => logo.prerelease)
}

/**
 * Best-effort browser identification from a User-Agent string. Chromium-based
 * browsers are checked before Chrome because their tokens are more specific.
 */
export function detectFromUserAgent(userAgent: string): BrowserLogoMeta | undefined {
  const ua = userAgent.toLowerCase()
  if (ua.includes("edg/") || ua.includes("edge/")) return BY_ID.get("edge")
  if (ua.includes("chrome/") || ua.includes("chromium/")) {
    if (ua.includes("canary")) return BY_ID.get("chrome-canary")
    return BY_ID.get("chrome")
  }
  if (ua.includes("firefox/")) {
    if (ua.includes("nightly")) return BY_ID.get("firefox-nightly")
    return BY_ID.get("firefox")
  }
  if (ua.includes("safari/")) return BY_ID.get("safari")
  return undefined
}
