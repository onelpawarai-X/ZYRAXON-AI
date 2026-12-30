// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Package fetching: packuments, manifest resolution, tarballs, integrity
 * verification, an on-disk cache, offline mode, retries and metrics.
 */

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { homedir } from "node:os"
import npa from "@zyraxon-ai/own-npa"
import { SemVer, maxSatisfying, validRange } from "@zyraxon-ai/own-semver"
import { setTimeout as delay } from "node:timers/promises"
import { createTarball, isSafeTarPath, readTarball, type TarFile } from "./tar.ts"

export * from "./tar.ts"

export interface PackageManifest {
  name: string
  version: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  bin?: string | Record<string, string>
  dist?: { tarball?: string; integrity?: string; shasum?: string }
  [key: string]: unknown
}

export interface PackumentVersion extends PackageManifest {
  dist: { tarball: string; integrity?: string; shasum?: string }
}

export interface Packument {
  name: string
  "dist-tags": Record<string, string>
  versions: Record<string, PackumentVersion>
  time?: Record<string, string>
  modified?: string
}

export interface AuthOptions {
  token?: string
  auth?: string
  username?: string
  password?: string
}

export interface FetchOptions {
  registry?: string
  cache?: string
  offline?: boolean
  preferOffline?: boolean
  preferOnline?: boolean
  auth?: AuthOptions
  headers?: Record<string, string>
  timeout?: number
  retries?: number
  integrity?: string
  signal?: AbortSignal
  /** Maximum concurrent tarball downloads. Default 8. */
  concurrency?: number
}

export interface Metrics {
  requests: number
  cacheHits: number
  cacheMisses: number
  revalidations: number
  bytesDownloaded: number
  retries: number
  errors: number
}

export class PacoteError extends Error {
  readonly code: string
  readonly status?: number

  constructor(message: string, code = "EPACOTE", status?: number) {
    super(message)
    this.name = "PacoteError"
    this.code = code
    this.status = status
  }
}

export interface FetchedManifest {
  manifest: PackageManifest
  resolved: string
  integrity: string | null
  fromCache: boolean
  packument: Packument
}

export interface FetchedTarball {
  data: Buffer
  integrity: string
  resolved: string
  fromCache: boolean
}

export interface CacheEntry {
  etag?: string
  lastModified?: string
  body: string
}

function sha512(buffer: Buffer | string): string {
  return `sha512-${createHash("sha512").update(buffer).digest("base64")}`
}

function sha1(buffer: Buffer): string {
  return createHash("sha1").update(buffer).digest("hex")
}

/** Verifies an SRI integrity string (`sha512-…`, `sha1-…`, multiple hashes). */
export function verifyIntegrity(buffer: Buffer, integrity: string): boolean {
  for (const entry of integrity.trim().split(/\s+/)) {
    const [algorithm, expected] = entry.split("-", 2)
    if (!algorithm || !expected) continue
    if (!["sha512", "sha256", "sha1"].includes(algorithm)) continue
    const digest = createHash(algorithm).update(buffer)
    // SRI uses base64; legacy npm shasums are hex, so accept both encodings.
    if (digest.digest("base64") === expected) return true
    if (createHash(algorithm).update(buffer).digest("hex") === expected) return true
  }
  return false
}

/** Picks the version that satisfies a spec (range or dist-tag). */
export function pickVersion(packument: Packument, spec: string): string | null {
  const trimmed = spec.trim()
  if (trimmed === "" || trimmed === "*" || trimmed === "latest") {
    return packument["dist-tags"]?.latest ?? Object.keys(packument.versions).sort(compareVersions).pop() ?? null
  }
  if (packument["dist-tags"]?.[trimmed]) return packument["dist-tags"][trimmed]!
  if (packument.versions[trimmed]) return trimmed
  if (validRange(trimmed)) {
    return maxSatisfying(Object.keys(packument.versions), trimmed) ?? null
  }
  return null
}

function compareVersions(a: string, b: string): number {
  try {
    return new SemVer(a).compare(new SemVer(b))
  } catch {
    return a.localeCompare(b)
  }
}

export class Fetcher {
  readonly metrics: Metrics = {
    requests: 0,
    cacheHits: 0,
    cacheMisses: 0,
    revalidations: 0,
    bytesDownloaded: 0,
    retries: 0,
    errors: 0,
  }

  readonly options: FetchOptions
  readonly cacheDir: string

  constructor(options: FetchOptions = {}) {
    this.options = options
    this.cacheDir = options.cache ?? join(homedir(), ".zyraxon", "cache")
  }

  private registry(): string {
    return (this.options.registry ?? "https://registry.npmjs.org/").replace(/\/?$/, "/")
  }

  private authHeaders(): Record<string, string> {
    const auth = this.options.auth
    if (!auth) return {}
    if (auth.token) return { authorization: `Bearer ${auth.token}` }
    if (auth.auth) return { authorization: `Basic ${auth.auth}` }
    if (auth.username && auth.password) {
      return { authorization: `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString("base64")}` }
    }
    return {}
  }

  private async request(url: string, headers: Record<string, string> = {}): Promise<Response> {
    const retries = this.options.retries ?? 2
    let attempt = 0
    for (;;) {
      attempt++
      this.metrics.requests++
      const controller = new AbortController()
      const timeout = this.options.timeout ?? 30_000
      const timer = setTimeout(() => controller.abort(), timeout)
      const signal = this.options.signal
        ? AbortSignal.any([controller.signal, this.options.signal])
        : controller.signal
      try {
        const response = await fetch(url, { headers: { ...this.authHeaders(), ...headers }, signal })
        if (response.status >= 500 && attempt <= retries) {
          this.metrics.retries++
          await delay(50 * 2 ** (attempt - 1))
          continue
        }
        return response
      } catch (error) {
        if (attempt > retries) {
          this.metrics.errors++
          throw new PacoteError(`request failed for ${url}: ${(error as Error).message}`, "EREQUEST")
        }
        this.metrics.retries++
        await delay(50 * 2 ** (attempt - 1))
      } finally {
        clearTimeout(timer)
      }
    }
  }

  private packumentPath(name: string): string {
    return join(this.cacheDir, "_cacache", "packuments", `${name.replace("/", "%2f")}.json`)
  }

  /** Fetches (and caches) a packument, revalidating with ETag when online. */
  async packument(name: string, options: FetchOptions = {}): Promise<Packument> {
    const merged = { ...this.options, ...options }
    const path = this.packumentPath(name)
    const cached = this.readCache(path)

    if (merged.offline) {
      if (!cached) throw new PacoteError(`no cached packument for ${name} (offline mode)`, "ENOTCACHED")
      this.metrics.cacheHits++
      return JSON.parse(cached.body) as Packument
    }
    if (cached && merged.preferOffline) {
      this.metrics.cacheHits++
      return JSON.parse(cached.body) as Packument
    }

    const headers: Record<string, string> = {
      accept: "application/vnd.npm.install-v1+json, application/json",
      ...merged.headers,
    }
    if (cached?.etag && !merged.preferOnline) headers["if-none-match"] = cached.etag
    else if (cached?.lastModified && !merged.preferOnline) headers["if-modified-since"] = cached.lastModified

    const url = `${merged.registry ?? this.registry()}${name.replace("/", "%2f")}`
    const response = await this.request(url, headers)

    if (response.status === 304 && cached) {
      this.metrics.cacheHits++
      this.metrics.revalidations++
      return JSON.parse(cached.body) as Packument
    }
    if (response.status === 404) {
      this.metrics.errors++
      throw new PacoteError(`package not found: ${name}`, "E404", 404)
    }
    if (!response.ok) {
      this.metrics.errors++
      throw new PacoteError(`registry responded ${response.status} for ${name}`, "EHTTP", response.status)
    }

    const body = await response.text()
    this.metrics.bytesDownloaded += Buffer.byteLength(body)
    this.metrics.cacheMisses++
    const packument = JSON.parse(body) as Packument
    this.writeCache(path, {
      etag: response.headers.get("etag") ?? undefined,
      lastModified: response.headers.get("last-modified") ?? undefined,
      body,
    })
    return packument
  }

  /** Resolves a registry spec to a concrete manifest with tarball metadata. */
  async manifest(spec: string, where: string = process.cwd(), options: FetchOptions = {}): Promise<FetchedManifest> {
    const parsed = npa(spec, where)
    if (parsed.type === "file" || parsed.type === "directory") {
      const path = join(parsed.fetchSpec!, "package.json")
      if (!existsSync(path)) throw new PacoteError(`no package.json in ${parsed.fetchSpec}`, "ENOMANIFEST")
      return {
        manifest: JSON.parse(readFileSync(path, "utf8")) as PackageManifest,
        resolved: parsed.fetchSpec!,
        integrity: null,
        fromCache: false,
        packument: { name: "", "dist-tags": {}, versions: {} },
      }
    }
    if (parsed.type !== "version" && parsed.type !== "range" && parsed.type !== "tag") {
      throw new PacoteError(`unsupported spec type for manifest(): ${parsed.type}`, "EUNSUPPORTED")
    }
    const name = parsed.name!
    const packument = await this.packument(name, options)
    const version = pickVersion(packument, parsed.rawSpec || "*")
    if (!version) throw new PacoteError(`no version of ${name} satisfies ${parsed.rawSpec || "*"}`, "ETARGET")
    const manifest = packument.versions[version]
    if (!manifest) throw new PacoteError(`missing version ${version} in packument for ${name}`, "EINVALIDPACKUMENT")
    return {
      manifest,
      resolved: manifest.dist?.tarball ?? "",
      integrity: manifest.dist?.integrity ?? (manifest.dist?.shasum ? `sha1-${manifest.dist.shasum}` : null),
      fromCache: false,
      packument,
    }
  }

  /** Downloads a tarball, verifying integrity and using the on-disk cache. */
  async tarball(url: string, options: FetchOptions = {}): Promise<FetchedTarball> {
    const merged = { ...this.options, ...options }
    const cachePath = join(this.cacheDir, "_cacache", "tarballs", `${createHash("sha512").update(url).digest("hex")}.tgz`)
    const expected = merged.integrity ?? undefined

    if (existsSync(cachePath)) {
      const data = readFileSync(cachePath)
      if (!expected || verifyIntegrity(data, expected)) {
        this.metrics.cacheHits++
        return { data, integrity: expected ?? sha512(data), resolved: url, fromCache: true }
      }
      rmSync(cachePath, { force: true })
    }
    if (merged.offline) throw new PacoteError(`no cached tarball for ${url} (offline mode)`, "ENOTCACHED")

    const response = await this.request(url, merged.headers ?? {})
    if (!response.ok) {
      this.metrics.errors++
      throw new PacoteError(`failed to download ${url}: ${response.status}`, "EHTTP", response.status)
    }
    const data = Buffer.from(await response.arrayBuffer())
    this.metrics.bytesDownloaded += data.length
    this.metrics.cacheMisses++

    if (expected && !verifyIntegrity(data, expected)) {
      this.metrics.errors++
      throw new PacoteError(`integrity verification failed for ${url}`, "EINTEGRITY")
    }
    this.writeCacheBinary(cachePath, data)
    return { data, integrity: expected ?? sha512(data), resolved: url, fromCache: false }
  }

  /** Fetches a manifest and its tarball in one call. */
  async fetch(
    spec: string,
    where: string = process.cwd(),
    options: FetchOptions = {},
  ): Promise<FetchedManifest & { tarball: Buffer }> {
    const fetched = await this.manifest(spec, where, options)
    const tarball = await this.tarball(fetched.resolved, {
      ...options,
      integrity: fetched.integrity ?? undefined,
    })
    return { ...fetched, tarball: tarball.data }
  }

  private readCache(path: string): CacheEntry | null {
    try {
      return JSON.parse(readFileSync(path, "utf8")) as CacheEntry
    } catch {
      return null
    }
  }

  private writeCache(path: string, entry: CacheEntry): void {
    mkdirSync(dirname(path), { recursive: true })
    const temporary = `${path}.${process.pid}.tmp`
    writeFileSync(temporary, JSON.stringify(entry))
    renameSync(temporary, path)
  }

  private writeCacheBinary(path: string, data: Buffer): void {
    mkdirSync(dirname(path), { recursive: true })
    const temporary = `${path}.${process.pid}.tmp`
    writeFileSync(temporary, data)
    renameSync(temporary, path)
  }

  /** Removes every cached packument and tarball. */
  clearCache(): void {
    rmSync(join(this.cacheDir, "_cacache"), { recursive: true, force: true })
  }
}

export interface ExtractOptions {
  /** Number of leading path segments to strip. Default 0. */
  strip?: number
  /** Reject symlinks and special entries. Default false. */
  ignoreLinks?: boolean
}

/** Extracts a tarball buffer into `destination`, returning the written paths. */
export function extractTarball(data: Buffer, destination: string, options: ExtractOptions = {}): string[] {
  const entries = readTarball(data)
  const written: string[] = []
  const strip = options.strip ?? 0

  for (const entry of entries) {
    const parts = entry.path.split("/").filter(Boolean)
    const relative = parts.slice(strip).join("/")
    if (!relative) continue
    if (!isSafeTarPath(relative)) throw new PacoteError(`unsafe tar entry: ${entry.path}`, "EUNSAFETAR")

    const target = join(destination, relative)
    if (entry.type === "directory") {
      mkdirSync(target, { recursive: true })
      continue
    }
    if (entry.type === "symlink") {
      if (options.ignoreLinks || !entry.linkname || !isSafeTarPath(entry.linkname)) continue
      mkdirSync(dirname(target), { recursive: true })
      rmSync(target, { force: true })
      symlinkSync(entry.linkname, target)
      written.push(target)
      continue
    }
    if (entry.type !== "file") continue
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, entry.data, { mode: entry.mode & 0o777 })
    written.push(target)
  }
  return written
}

/** Reads `package.json` from a directory or from a tarball buffer. */
export function readManifest(source: string | Buffer): PackageManifest {
  if (Buffer.isBuffer(source)) {
    const entries = readTarball(source)
    const entry = entries.find((candidate) => candidate.path.replace(/^\.\//, "").split("/").slice(1).join("/") === "package.json") ??
      entries.find((candidate) => candidate.path === "package.json")
    if (!entry) throw new PacoteError("tarball has no package.json", "ENOMANIFEST")
    return JSON.parse(entry.data.toString("utf8")) as PackageManifest
  }
  const path = statSync(source).isDirectory() ? join(source, "package.json") : source
  return JSON.parse(readFileSync(path, "utf8")) as PackageManifest
}

/** Computes the integrity string for a buffer. */
export function integrityOf(data: Buffer | string): string {
  return sha512(data)
}

/** Computes the legacy shasum for a buffer. */
export function shasumOf(data: Buffer): string {
  return sha1(data)
}

/** Builds a tarball for a package directory (like `npm pack`). */
export function pack(directory: string, options: { files?: string[] } = {}): Buffer {
  const manifest = readManifest(directory)
  const files = options.files ?? ["package.json"]
  const entries: TarFile[] = files.map((file) => ({
    path: `package/${file}`,
    data: readFileSync(join(directory, file)),
  }))
  return createTarball(entries)
}

export interface PacoteApi {
  Fetcher: typeof Fetcher
  extractTarball: typeof extractTarball
  readManifest: typeof readManifest
  pack: typeof pack
  pickVersion: typeof pickVersion
  verifyIntegrity: typeof verifyIntegrity
  integrityOf: typeof integrityOf
  shasumOf: typeof shasumOf
  PacoteError: typeof PacoteError
  extract: typeof extractTarball
  manifest: (spec: string, where?: string, options?: FetchOptions) => Promise<FetchedManifest>
  tarball: (spec: string, where?: string, options?: FetchOptions) => Promise<FetchedTarball>
}

const api: PacoteApi = {
  Fetcher,
  extractTarball,
  readManifest,
  pack,
  pickVersion,
  verifyIntegrity,
  integrityOf,
  shasumOf,
  PacoteError,
  extract: extractTarball,
  manifest: (spec, where, options) => new Fetcher(options).manifest(spec, where, options),
  tarball: async (spec, where, options) => {
    const fetcher = new Fetcher(options)
    const parsed = npa(spec, where)
    if (parsed.type === "remote") return fetcher.tarball(parsed.fetchSpec!, options)
    const manifest = await fetcher.manifest(spec, where, options)
    return fetcher.tarball(manifest.resolved, { ...options, integrity: manifest.integrity ?? undefined })
  },
}

export default api
