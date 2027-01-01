// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createHash } from "node:crypto"
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { join, resolve, sep } from "node:path"

export type ArtifactKind = "screenshot" | "trace" | "timeline" | "video" | "download" | "body" | "json" | "log" | "other"

export interface ArtifactEntry {
  name: string
  path: string
  kind: ArtifactKind
  bytes: number
  sha256: string
  createdAt: string
  meta?: Record<string, unknown>
}

export interface ArtifactIndex {
  dir: string
  entries: ArtifactEntry[]
  totalBytes: number
}

/**
 * Content-addressed artifact directory. Every write is hashed, indexed and
 * name-sanitised so page-controlled strings can never escape the directory.
 */
export class ArtifactStore {
  readonly dir: string
  #entries = new Map<string, ArtifactEntry>()
  readonly maxBytes: number

  constructor(dir: string, options: { maxBytes?: number } = {}) {
    this.dir = resolve(dir)
    this.maxBytes = options.maxBytes ?? 256 * 1024 * 1024
  }

  async init(): Promise<void> {
    await mkdir(this.dir, { recursive: true })
  }

  static sanitize(name: string): string {
    const cleaned = name
      .replace(/\\/g, "/")
      .split("/")
      .filter((part) => part !== "" && part !== "." && part !== "..")
      .join("-")
      .replace(/[^\w.\-@]+/g, "_")
      .slice(0, 180)
    return cleaned === "" ? "artifact" : cleaned
  }

  pathFor(name: string): string {
    const target = resolve(this.dir, ArtifactStore.sanitize(name))
    if (!target.startsWith(this.dir + sep) && target !== this.dir) {
      throw new Error(`artifact path escapes store: ${name}`)
    }
    return target
  }

  async write(name: string, data: Uint8Array | string, kind: ArtifactKind = "other", meta?: Record<string, unknown>): Promise<ArtifactEntry> {
    await this.init()
    const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data)
    if (bytes.byteLength > this.maxBytes) throw new Error(`artifact ${name} exceeds ${this.maxBytes} bytes`)
    const path = this.pathFor(name)
    await writeFile(path, bytes)
    const entry: ArtifactEntry = {
      name: ArtifactStore.sanitize(name),
      path,
      kind,
      bytes: bytes.byteLength,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      createdAt: new Date().toISOString(),
      meta,
    }
    this.#entries.set(entry.name, entry)
    await this.flushIndex()
    return entry
  }

  async writeJson(name: string, value: unknown, kind: ArtifactKind = "json"): Promise<ArtifactEntry> {
    return this.write(name, `${JSON.stringify(value, null, 2)}\n`, kind)
  }

  async read(name: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.pathFor(name)))
  }

  list(): ArtifactEntry[] {
    return [...this.#entries.values()]
  }

  index(): ArtifactIndex {
    const entries = this.list()
    return { dir: this.dir, entries, totalBytes: entries.reduce((total, entry) => total + entry.bytes, 0) }
  }

  async flushIndex(): Promise<void> {
    await writeFile(join(this.dir, "index.json"), `${JSON.stringify(this.index(), null, 2)}\n`, "utf8")
  }

  async loadIndex(): Promise<ArtifactIndex> {
    const index = this.index()
    if (index.entries.length > 0) return index
    try {
      const raw = await readFile(join(this.dir, "index.json"), "utf8")
      const parsed = JSON.parse(raw) as ArtifactIndex
      for (const entry of parsed.entries) this.#entries.set(entry.name, entry)
      return this.index()
    } catch {
      return index
    }
  }

  async size(): Promise<number> {
    try {
      const files = await readdir(this.dir)
      let total = 0
      for (const file of files) {
        const info = await stat(join(this.dir, file))
        if (info.isFile()) total += info.size
      }
      return total
    } catch {
      return 0
    }
  }

  async clear(): Promise<void> {
    this.#entries.clear()
    await rm(this.dir, { recursive: true, force: true })
    await this.init()
  }
}

export interface TimelineStep {
  index: number
  name: string
  status: "ok" | "error" | "retry"
  startedAt: string
  durationMs: number
  selector?: string
  strategy?: string
  healed?: boolean
  attempts?: number
  error?: string
  artifacts?: string[]
  data?: Record<string, unknown>
}

/** Records every automation step so failures are diagnosable after the fact. */
export class Timeline {
  readonly steps: TimelineStep[] = []
  readonly startedAt = new Date().toISOString()
  #artifacts?: ArtifactStore

  constructor(artifacts?: ArtifactStore) {
    this.#artifacts = artifacts
  }

  record(step: Omit<TimelineStep, "index" | "startedAt"> & { startedAt?: string }): TimelineStep {
    const entry: TimelineStep = {
      index: this.steps.length,
      startedAt: step.startedAt ?? new Date().toISOString(),
      ...step,
    }
    this.steps.push(entry)
    return entry
  }

  async finish(extra: Record<string, unknown> = {}): Promise<ArtifactEntry | undefined> {
    if (!this.#artifacts) return undefined
    return this.#artifacts.writeJson(
      "timeline.json",
      {
        startedAt: this.startedAt,
        finishedAt: new Date().toISOString(),
        steps: this.steps,
        ...extra,
      },
      "timeline",
    )
  }

  summary(): { steps: number; failures: number; retries: number; healed: number; totalMs: number } {
    return {
      steps: this.steps.length,
      failures: this.steps.filter((step) => step.status === "error").length,
      retries: this.steps.filter((step) => step.status === "retry").length,
      healed: this.steps.filter((step) => step.healed).length,
      totalMs: this.steps.reduce((total, step) => total + step.durationMs, 0),
    }
  }
}
