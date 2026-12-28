// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Tool packs are the heavy parts of the app (Chromium, ffmpeg, the vendored MCP
 * servers) that ship outside the installer and are downloaded on first run.
 * This module owns the manifest contract: what a pack is, which artifact
 * belongs to the running machine, and how an untrusted manifest is validated.
 */

export const DEFAULT_MANIFEST_URL = "https://zyraxonaix.lovable.app/tools/manifest.json"

export type ToolPackGroup = "browser" | "media" | "desktop" | "automation"

export type ToolArtifact = {
  /** Path relative to the manifest `baseUrl`, or an absolute URL. */
  path: string
  size: number
  sha256: string
  /** Content version of this platform's archive, used to decide a reinstall. */
  version: string
  unpackedSize?: number
}

export type ToolPack = {
  id: string
  name: string
  description: string
  group: ToolPackGroup
  /** Directory under the tools root that the archive extracts into. */
  dest: string
  /** Entry point used by the MCP launcher, relative to `dest`. */
  entry?: string
  /** Download automatically on first launch. */
  auto: boolean
  version: string
  /** Artifact per platform key, e.g. `linux-x64`. Empty until a build is published. */
  platforms: Record<string, ToolArtifact>
}

export type ToolPackMeta = Omit<ToolPack, "version" | "platforms">

/**
 * The site manifest (`/tools/manifest.json`) is the stable contract: what the
 * packs are and where their bytes live. It carries no sizes or hashes, so it
 * never has to be redeployed when a pack is rebuilt.
 */
export type ToolCatalog = {
  version: 1
  generatedAt: string
  baseUrl: string
  /** File name, relative to `baseUrl`, that carries sizes, hashes and platforms. */
  artifacts: string
  packs: ToolPackMeta[]
}

export type ToolManifest = {
  version: 1
  generatedAt: string
  baseUrl: string
  packs: ToolPack[]
}

export type ToolStatus = "missing" | "queued" | "downloading" | "verifying" | "extracting" | "ready" | "error"

export type ToolView = {
  id: string
  name: string
  description: string
  group: ToolPackGroup
  dest: string
  entry?: string
  auto: boolean
  version: string
  /** False when no build exists for this platform yet. */
  available: boolean
  status: ToolStatus
  size: number
  unpackedSize?: number
  received: number
  percent: number
  bytesPerSecond: number
  installedVersion?: string
  installedAt?: number
  error?: string
}

export function platformKey(platform = process.platform, arch = process.arch): string {
  const normalised = arch === "arm64" ? "arm64" : arch === "x64" ? "x64" : arch
  return `${platform}-${normalised}`
}

const GROUPS: readonly ToolPackGroup[] = ["browser", "media", "desktop", "automation"]

function fail(path: string, reason: string): never {
  throw new Error(`invalid tool manifest at ${path}: ${reason}`)
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) fail(path, "expected a non-empty string")
  return value
}

function number(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) fail(path, "expected a non-negative number")
  return value
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(path, "expected a boolean")
  return value
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "expected an object")
  return value as Record<string, unknown>
}

function artifact(value: unknown, path: string): ToolArtifact {
  const input = record(value, path)
  const result: ToolArtifact = {
    path: string(input.path, `${path}.path`),
    size: number(input.size, `${path}.size`),
    sha256: string(input.sha256, `${path}.sha256`),
    version: typeof input.version === "string" && input.version.length > 0 ? input.version : string(input.sha256, `${path}.sha256`).slice(0, 12),
  }
  if (!/^[a-f0-9]{64}$/.test(result.sha256)) fail(`${path}.sha256`, "expected a lowercase hex sha256")
  if (input.unpackedSize !== undefined) result.unpackedSize = number(input.unpackedSize, `${path}.unpackedSize`)
  return result
}

function pack(value: unknown, path: string): ToolPack {
  const input = record(value, path)
  const group = string(input.group, `${path}.group`)
  if (!GROUPS.includes(group as ToolPackGroup)) fail(`${path}.group`, `unknown group "${group}"`)
  const platformsInput = record(input.platforms, `${path}.platforms`)
  const platforms = Object.fromEntries(
    Object.entries(platformsInput).map(([key, value]) => [key, artifact(value, `${path}.platforms.${key}`)]),
  )
  const dest = string(input.dest, `${path}.dest`)
  if (dest.includes("..") || dest.startsWith("/") || dest.includes("\\")) fail(`${path}.dest`, "must be a relative directory")
  const result: ToolPack = {
    id: string(input.id, `${path}.id`),
    name: string(input.name, `${path}.name`),
    description: string(input.description, `${path}.description`),
    group: group as ToolPackGroup,
    dest,
    auto: boolean(input.auto, `${path}.auto`),
    version: string(input.version, `${path}.version`),
    platforms,
  }
  if (input.entry !== undefined) result.entry = string(input.entry, `${path}.entry`)
  return result
}

export function parseManifest(value: unknown): ToolManifest {
  const input = record(value, "manifest")
  if (input.version !== 1) fail("manifest.version", "expected 1")
  const packsInput = input.packs
  if (!Array.isArray(packsInput)) fail("manifest.packs", "expected an array")
  const packs = packsInput.map((entry, index) => pack(entry, `manifest.packs[${index}]`))
  const seen = new Set<string>()
  for (const entry of packs) {
    if (seen.has(entry.id)) fail(`manifest.packs.${entry.id}`, "duplicate pack id")
    seen.add(entry.id)
  }
  return {
    version: 1,
    generatedAt: string(input.generatedAt, "manifest.generatedAt"),
    baseUrl: string(input.baseUrl, "manifest.baseUrl"),
    packs,
  }
}

export function artifactFor(manifest: ToolManifest, pack: ToolPack, key = platformKey()): ToolArtifact | undefined {
  const artifact = pack.platforms[key]
  if (artifact) return artifact
  // Playwright Chromium and the static ffmpeg builds have no Windows arm64
  // release, but Windows 11 on arm64 runs x64 binaries under emulation. Fall
  // back so a native arm64 installer still gets working packs instead of an
  // empty Tools page.
  if (key === "win32-arm64") return pack.platforms["win32-x64"]
  return undefined
}

export function artifactUrl(manifest: ToolManifest, artifact: ToolArtifact): string {
  if (/^https?:\/\//.test(artifact.path)) return artifact.path
  return `${manifest.baseUrl.replace(/\/$/, "")}/${artifact.path.replace(/^\//, "")}`
}

function packMeta(value: unknown, path: string): ToolPackMeta {
  const input = record(value, path)
  const group = string(input.group, `${path}.group`)
  if (!GROUPS.includes(group as ToolPackGroup)) fail(`${path}.group`, `unknown group "${group}"`)
  const dest = string(input.dest, `${path}.dest`)
  if (dest.includes("..") || dest.startsWith("/") || dest.includes("\\")) fail(`${path}.dest`, "must be a relative directory")
  const result: ToolPackMeta = {
    id: string(input.id, `${path}.id`),
    name: string(input.name, `${path}.name`),
    description: string(input.description, `${path}.description`),
    group: group as ToolPackGroup,
    dest,
    auto: boolean(input.auto, `${path}.auto`),
  }
  if (input.entry !== undefined) result.entry = string(input.entry, `${path}.entry`)
  return result
}

export function parseCatalog(value: unknown): ToolCatalog {
  const input = record(value, "catalog")
  if (input.version !== 1) fail("catalog.version", "expected 1")
  const packsInput = input.packs
  if (!Array.isArray(packsInput)) fail("catalog.packs", "expected an array")
  const packs = packsInput.map((entry, index) => packMeta(entry, `catalog.packs[${index}]`))
  const seen = new Set<string>()
  for (const entry of packs) {
    if (seen.has(entry.id)) fail(`catalog.packs.${entry.id}`, "duplicate pack id")
    seen.add(entry.id)
  }
  return {
    version: 1,
    generatedAt: string(input.generatedAt, "catalog.generatedAt"),
    baseUrl: string(input.baseUrl, "catalog.baseUrl"),
    artifacts: typeof input.artifacts === "string" && input.artifacts.length > 0 ? input.artifacts : "manifest.json",
    packs,
  }
}

export function catalogArtifactsUrl(catalog: ToolCatalog): string {
  if (/^https?:\/\//.test(catalog.artifacts)) return catalog.artifacts
  return `${catalog.baseUrl.replace(/\/$/, "")}/${catalog.artifacts.replace(/^\//, "")}`
}

/**
 * Join the site catalog (what the packs are) with the published artifact
 * manifest (where this platform's bytes are). A pack with no published build
 * still appears in the list, marked unavailable, instead of vanishing.
 */
export function mergeCatalog(catalog: ToolCatalog, published: ToolManifest | undefined): ToolManifest {
  const byId = new Map((published?.packs ?? []).map((pack) => [pack.id, pack]))
  return {
    version: 1,
    generatedAt: published?.generatedAt ?? catalog.generatedAt,
    baseUrl: catalog.baseUrl,
    packs: catalog.packs.map((meta) => {
      const entry = byId.get(meta.id)
      return { ...meta, version: entry?.version ?? "0", platforms: entry?.platforms ?? {} }
    }),
  }
}
