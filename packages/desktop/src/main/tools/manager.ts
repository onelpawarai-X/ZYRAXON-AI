// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Downloads, verifies and installs the heavy tool packs that used to live
 * inside the installer. The manager is the single owner of pack state: the
 * settings UI reads `list()`, the MCP launcher and the ffmpeg resolver read
 * `entryPath()`/`resolve()`, and every transition is broadcast as `change`.
 */

import { EventEmitter, once } from "node:events"
import { createWriteStream } from "node:fs"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import {
  DEFAULT_MANIFEST_URL,
  artifactFor,
  artifactUrl,
  catalogArtifactsUrl,
  mergeCatalog,
  parseCatalog,
  parseManifest,
  platformKey,
  type ToolManifest,
  type ToolPack,
  type ToolStatus,
  type ToolView,
} from "./manifest"
import { extractZip, fileSha256, readJsonFile, replaceDirectory } from "./zip"

type InstalledPack = {
  version: string
  sha256: string
  installedAt: number
  unpackedSize?: number
}

type InstalledState = {
  version: 1
  packs: Record<string, InstalledPack>
}

type Runtime = {
  status: ToolStatus
  received: number
  total: number
  bytesPerSecond: number
  error?: string
  controller?: AbortController
  startedAt?: number
  lastSampleAt?: number
  lastSampleBytes?: number
}

export type ToolManagerOptions = {
  toolsDir: string
  manifestUrl?: string
  /** Manifest shipped with the app, used when the network is unavailable. */
  fallbackManifest?: ToolManifest
  maxConcurrent?: number
  fetch?: typeof fetch
}

const EMPTY: Runtime = { status: "missing", received: 0, total: 0, bytesPerSecond: 0 }

export class ToolManager extends EventEmitter {
  private readonly toolsDir: string
  private readonly manifestUrl: string
  private readonly maxConcurrent: number
  private readonly fetchImpl: typeof fetch
  private readonly fallbackManifest?: ToolManifest
  private readonly runtime = new Map<string, Runtime>()
  private readonly queue: string[] = []
  private readonly active = new Set<string>()
  private manifest?: ToolManifest
  private installed: InstalledState = { version: 1, packs: {} }
  private notifyTimer?: ReturnType<typeof setTimeout>

  constructor(options: ToolManagerOptions) {
    super()
    this.toolsDir = options.toolsDir
    this.manifestUrl = options.manifestUrl ?? DEFAULT_MANIFEST_URL
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? 3)
    this.fetchImpl = options.fetch ?? fetch
    this.fallbackManifest = options.fallbackManifest
  }

  get root(): string {
    return this.toolsDir
  }

  async init(): Promise<void> {
    await mkdir(this.toolsDir, { recursive: true })
    await mkdir(join(this.toolsDir, ".tmp"), { recursive: true })
    this.installed = (await readJsonFile<InstalledState>(this.installedFile)) ?? { version: 1, packs: {} }
    this.manifest = await this.loadManifest()
  }

  list(): ToolView[] {
    if (!this.manifest) return []
    const key = platformKey()
    return this.manifest.packs
      .map((pack) => this.view(pack, key))
      .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))
  }

  has(id: string): boolean {
    return this.list().some((pack) => pack.id === id && pack.status === "ready")
  }

  /** Absolute directory of an installed pack, or undefined when it is missing. */
  resolve(id: string): string | undefined {
    const pack = this.pack(id)
    if (!pack) return undefined
    const artifact = artifactFor(this.manifest!, pack)
    const installed = this.installed.packs[id]
    if (!artifact || !installed || installed.version !== artifact.version) return undefined
    return join(this.toolsDir, pack.dest)
  }

  /** Absolute path of a pack entry point, or undefined when the pack is missing. */
  entryPath(id: string): string | undefined {
    const pack = this.pack(id)
    const directory = this.resolve(id)
    if (!pack || !directory) return undefined
    return pack.entry ? join(directory, pack.entry) : directory
  }

  download(id: string): void {
    const pack = this.pack(id)
    if (!pack) return
    if (!artifactFor(this.manifest!, pack)) {
      this.set(id, {
        status: "error",
        received: 0,
        total: 0,
        bytesPerSecond: 0,
        error: `No ${platformKey()} build of this pack is published yet.`,
      })
      return
    }
    const current = this.state(id)
    if (current.status === "ready" || current.status === "queued" || current.status === "downloading") return
    if (current.status === "verifying" || current.status === "extracting") return
    this.set(id, { status: "queued", received: 0, total: this.artifactSize(pack), bytesPerSecond: 0, error: undefined })
    this.queue.push(id)
    this.pump()
  }

  downloadAll(): void {
    for (const pack of this.list()) {
      if (pack.auto && pack.available && pack.status !== "ready") this.download(pack.id)
    }
  }

  cancel(id: string): void {
    const queued = this.queue.indexOf(id)
    if (queued >= 0) this.queue.splice(queued, 1)
    const runtime = this.runtime.get(id)
    runtime?.controller?.abort()
    if (runtime && runtime.status !== "ready") {
      this.set(id, { status: "missing", received: 0, total: 0, bytesPerSecond: 0, error: undefined })
    }
  }

  async remove(id: string): Promise<void> {
    const pack = this.pack(id)
    if (!pack) return
    await rm(join(this.toolsDir, pack.dest), { recursive: true, force: true })
    delete this.installed.packs[id]
    await this.writeInstalled()
    this.set(id, { status: "missing", received: 0, total: 0, bytesPerSecond: 0, error: undefined })
  }

  /** Start every auto pack that is not installed yet. */
  startAuto(): void {
    this.downloadAll()
  }

  dispose(): void {
    if (this.notifyTimer) clearTimeout(this.notifyTimer)
    for (const runtime of this.runtime.values()) runtime.controller?.abort()
    this.removeAllListeners()
  }

  private get installedFile(): string {
    return join(this.toolsDir, "installed.json")
  }

  private pack(id: string): ToolPack | undefined {
    return this.manifest?.packs.find((pack) => pack.id === id)
  }

  private state(id: string): Runtime {
    return this.runtime.get(id) ?? EMPTY
  }

  private artifactSize(pack: ToolPack): number {
    return artifactFor(this.manifest!, pack)?.size ?? 0
  }

  private view(pack: ToolPack, key: string): ToolView {
    const artifact = artifactFor(this.manifest!, pack, key)
    const runtime = this.state(pack.id)
    const installed = this.installed.packs[pack.id]
    const installedHere = installed !== undefined && artifact !== undefined && installed.version === artifact.version
    const status: ToolStatus = installedHere ? "ready" : runtime.status
    const total = runtime.total || artifact?.size || 0
    return {
      id: pack.id,
      name: pack.name,
      description: pack.description,
      group: pack.group,
      dest: pack.dest,
      entry: pack.entry,
      auto: pack.auto,
      version: artifact?.version ?? pack.version,
      available: artifact !== undefined,
      status,
      size: artifact?.size ?? 0,
      unpackedSize: artifact?.unpackedSize,
      received: status === "ready" ? total : runtime.received,
      percent: status === "ready" ? 100 : total > 0 ? Math.min(100, Math.round((runtime.received / total) * 100)) : 0,
      bytesPerSecond: status === "downloading" ? runtime.bytesPerSecond : 0,
      installedVersion: installed?.version,
      installedAt: installed?.installedAt,
      error: status === "error" ? runtime.error : undefined,
    }
  }

  private set(id: string, patch: Partial<Runtime>): void {
    this.runtime.set(id, { ...this.state(id), ...patch })
    this.notify()
  }

  /** Coalesce progress into ~8 updates a second; status changes flush immediately. */
  private notify(immediate = false): void {
    if (immediate) {
      if (this.notifyTimer) clearTimeout(this.notifyTimer)
      this.notifyTimer = undefined
      this.emit("change", this.list())
      return
    }
    if (this.notifyTimer) return
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = undefined
      this.emit("change", this.list())
    }, 120)
  }

  private async loadManifest(): Promise<ToolManifest> {
    const cached = await readJsonFile<ToolManifest>(join(this.toolsDir, "manifest.json"))
    let parsedCache: ToolManifest | undefined
    if (cached) {
      try {
        parsedCache = parseManifest(cached)
      } catch {
        parsedCache = undefined
      }
    }

    try {
      const manifest = await this.fetchManifest()
      await writeFile(join(this.toolsDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8")
      return manifest
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      this.emit("manifest-error", reason)
      const fallback = parsedCache ?? this.fallbackManifest
      if (fallback) return fallback
      throw new Error(`tool manifest unavailable: ${reason}`)
    }
  }

  /**
   * The site publishes the pack list; the release publishes sizes, hashes and
   * which platforms exist. Reading them separately keeps a pack rebuild from
   * needing a site deploy.
   */
  private async fetchManifest(): Promise<ToolManifest> {
    const catalogResponse = await this.fetchImpl(this.manifestUrl, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    })
    if (!catalogResponse.ok) throw new Error(`catalog HTTP ${catalogResponse.status}`)
    const catalog = parseCatalog(await catalogResponse.json())

    try {
      const artifactsResponse = await this.fetchImpl(catalogArtifactsUrl(catalog), {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      })
      if (!artifactsResponse.ok) return mergeCatalog(catalog, undefined)
      return mergeCatalog(catalog, parseManifest(await artifactsResponse.json()))
    } catch {
      // A catalog with no published builds is a normal state on a fresh
      // release: the packs are listed and wait for their first build.
      return mergeCatalog(catalog, undefined)
    }
  }

  private pump(): void {
    while (this.active.size < this.maxConcurrent && this.queue.length > 0) {
      const id = this.queue.shift()!
      this.active.add(id)
      void this.install(id).finally(() => {
        this.active.delete(id)
        this.pump()
      })
    }
  }

  private async install(id: string): Promise<void> {
    const pack = this.pack(id)
    if (!pack) return
    const artifact = artifactFor(this.manifest!, pack)
    if (!artifact) {
      this.set(id, { status: "error", error: `not available for ${platformKey()}` })
      return
    }

    const controller = new AbortController()
    const tmpZip = join(this.toolsDir, ".tmp", `${id}-${artifact.version}.zip`)
    const staging = join(this.toolsDir, ".tmp", `${id}-${artifact.version}-staging`)

    try {
      this.set(id, {
        status: "downloading",
        received: 0,
        total: artifact.size,
        bytesPerSecond: 0,
        error: undefined,
        controller,
        startedAt: Date.now(),
        lastSampleAt: Date.now(),
        lastSampleBytes: 0,
      })

      await rm(tmpZip, { force: true })
      await this.fetchTo(id, artifactUrl(this.manifest!, artifact), tmpZip, artifact.size, controller.signal)

      this.set(id, { status: "verifying", bytesPerSecond: 0 })
      const digest = await fileSha256(tmpZip)
      if (digest !== artifact.sha256) throw new Error(`checksum mismatch (expected ${artifact.sha256.slice(0, 12)}…)`)

      this.set(id, { status: "extracting", received: 0, total: artifact.unpackedSize ?? artifact.size })
      await rm(staging, { recursive: true, force: true })
      await mkdir(staging, { recursive: true })
      await extractZip(tmpZip, staging, {
        signal: controller.signal,
        onProgress: (done, total) => this.set(id, { received: done, total }),
      })

      await replaceDirectory(staging, join(this.toolsDir, pack.dest))
      this.installed.packs[id] = {
        version: artifact.version,
        sha256: artifact.sha256,
        installedAt: Date.now(),
        unpackedSize: artifact.unpackedSize,
      }
      await this.writeInstalled()
      await rm(tmpZip, { force: true })

      this.set(id, { status: "ready", received: artifact.size, total: artifact.size, bytesPerSecond: 0, controller: undefined })
      this.emit("installed", id)
    } catch (error) {
      const aborted = controller.signal.aborted
      const reason = aborted ? "cancelled" : error instanceof Error ? error.message : String(error)
      await rm(staging, { recursive: true, force: true }).catch(() => {})
      await rm(tmpZip, { force: true }).catch(() => {})
      this.set(id, {
        status: aborted ? "missing" : "error",
        received: 0,
        bytesPerSecond: 0,
        error: aborted ? undefined : reason,
        controller: undefined,
      })
    }
  }

  private async fetchTo(id: string, url: string, destination: string, expected: number, signal: AbortSignal): Promise<void> {
    const response = await this.fetchImpl(url, { signal, redirect: "follow" })
    if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`)
    const body = response.body
    if (!body) throw new Error("download failed: empty response body")

    const total = Number(response.headers.get("content-length")) || expected
    const file = createWriteStream(destination)
    let received = 0
    let sampleAt = Date.now()
    let sampleBytes = 0

    this.set(id, { total })

    try {
      for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
        signal.throwIfAborted()
        received += chunk.length
        if (!file.write(chunk)) await once(file, "drain")

        const now = Date.now()
        if (now - sampleAt >= 400) {
          const speed = Math.round(((received - sampleBytes) * 1000) / (now - sampleAt))
          sampleAt = now
          sampleBytes = received
          this.set(id, { received, bytesPerSecond: speed })
        }
      }
    } finally {
      await new Promise<void>((resolve, reject) => {
        file.once("error", reject)
        file.end(() => resolve())
      })
    }

    if (received === 0) throw new Error("download failed: zero bytes received")
    this.set(id, { received, total: total || received })
  }

  private async writeInstalled(): Promise<void> {
    await writeFile(this.installedFile, JSON.stringify(this.installed, null, 2), "utf8")
  }
}
