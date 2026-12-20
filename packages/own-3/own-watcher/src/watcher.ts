// Copyright (c) 2026 onelpawarai. All rights reserved.

import { watch as fsWatch, type FSWatcher } from "node:fs"
import { DbError, Metrics, type MetricsSnapshot } from "@zyraxon-ai/own-db"
import { createMatcher, matchesParent, type Matcher } from "./glob.ts"
import { collapseEvents, diffSnapshots, scan, type ScanOptions, type Snapshot, type WatchEvent } from "./snapshot.ts"

export type BackendKind = "fs" | "poll"

export interface WatcherOptions {
  /** Glob patterns for files to report. Defaults to everything. */
  include?: readonly string[]
  /** Glob patterns to ignore (applies to files and directories). */
  ignore?: readonly string[]
  /** Batch window in milliseconds. */
  debounceMs?: number
  /** `fs` uses OS notifications plus rescans; `poll` scans on an interval. */
  backend?: "auto" | BackendKind
  pollIntervalMs?: number
  maxDepth?: number
  followSymlinks?: boolean
  metrics?: Metrics
}

export type WatchHandler = (events: WatchEvent[]) => void | Promise<void>

/** Recursive watcher built on OS notifications with snapshot diffing. */
export class Watcher {
  private readonly matcher: Matcher
  private readonly ignoreMatcher: Matcher
  private readonly metrics: Metrics
  private readonly options: Required<Pick<WatcherOptions, "debounceMs" | "pollIntervalMs">> & WatcherOptions
  private backendKind: BackendKind = "poll"
  private snapshot: Snapshot = new Map()
  private handler: WatchHandler | undefined
  private watchers: FSWatcher[] = []
  private timer: ReturnType<typeof setInterval> | undefined
  private debounce: ReturnType<typeof setTimeout> | undefined
  private rescanning = false
  private closed = false
  private started = false

  constructor(
    readonly root: string,
    options: WatcherOptions = {},
  ) {
    this.options = { debounceMs: 50, pollIntervalMs: 250, ...options }
    this.matcher = createMatcher({ include: options.include ?? ["**"] })
    this.ignoreMatcher = createMatcher({ include: options.ignore ?? [] })
    this.metrics = options.metrics ?? new Metrics()
  }

  get backend(): BackendKind {
    return this.backendKind
  }

  metricsSnapshot(): MetricsSnapshot {
    return this.metrics.snapshot()
  }

  private scanOptions(): ScanOptions {
    return {
      maxDepth: this.options.maxDepth,
      followSymlinks: this.options.followSymlinks,
      ignore: (relativePath) => this.isIgnored(relativePath),
    }
  }

  private isIgnored(relativePath: string): boolean {
    if (this.options.ignore?.length && (this.ignoreMatcher.matches(relativePath) || matchesParent(relativePath, (parent) => this.ignoreMatcher.matches(parent)))) return true
    return false
  }

  async start(handler: WatchHandler): Promise<void> {
    if (this.started) throw new DbError({ code: "WATCHER_STARTED", category: "internal", message: "watcher already started" })
    this.handler = handler
    this.snapshot = await scan(this.root, this.scanOptions())
    this.metrics.increment("watcher.scans")
    const requested = this.options.backend ?? "auto"
    const useFs = requested === "fs" || (requested === "auto" && process.platform !== "aix")
    if (useFs) {
      try {
        this.startFsBackend()
        this.backendKind = "fs"
      } catch {
        this.startPollBackend()
        this.backendKind = "poll"
      }
    } else {
      this.startPollBackend()
      this.backendKind = "poll"
    }
    this.started = true
  }

  private startFsBackend(): void {
    const recursive = process.platform === "darwin" || process.platform === "win32" || Number(process.versions.node.split(".")[0]) >= 20
    if (recursive) {
      const watcher = fsWatch(this.root, { recursive: true, persistent: true }, () => this.schedule())
      watcher.on("error", (error) => this.metrics.increment("watcher.errors"))
      this.watchers.push(watcher)
      return
    }
    for (const directory of this.directories(this.snapshot)) {
      const watcher = fsWatch(directory, { persistent: true }, () => this.schedule())
      watcher.on("error", () => this.metrics.increment("watcher.errors"))
      this.watchers.push(watcher)
    }
  }

  private directories(snapshot: Snapshot): string[] {
    const directories = new Set<string>([this.root])
    for (const [path, entry] of snapshot) {
      if (!entry.isDirectory) continue
      directories.add(`${this.root}/${path}`)
    }
    return [...directories]
  }

  private startPollBackend(): void {
    this.timer = setInterval(() => this.schedule(), this.options.pollIntervalMs)
    this.timer.unref?.()
  }

  private schedule(): void {
    if (this.closed || this.debounce) return
    this.debounce = setTimeout(() => {
      this.debounce = undefined
      void this.rescan()
    }, this.options.debounceMs)
    this.debounce.unref?.()
  }

  /** Forces a rescan and returns the events that were emitted. */
  async rescan(): Promise<WatchEvent[]> {
    if (this.closed || this.rescanning) return []
    this.rescanning = true
    try {
      const next = await scan(this.root, this.scanOptions())
      this.metrics.increment("watcher.scans")
      const events = collapseEvents(diffSnapshots(this.root, this.snapshot, next)).filter((event) => !this.isIgnored(event.relativePath) && this.matcher.matches(event.relativePath))
      const previousDirectories = this.directories(this.snapshot).length
      this.snapshot = next
      if (this.backendKind === "fs" && previousDirectories !== this.directories(next).length && this.watchers.length > 1) this.rebuildWatchers()
      if (events.length === 0) return []
      this.metrics.increment("watcher.batches")
      this.metrics.increment("watcher.events", events.length)
      await this.handler?.(events)
      return events
    } catch (error) {
      this.metrics.increment("watcher.errors")
      throw DbError.from(error, { code: "WATCHER_SCAN", category: "internal", driver: "watcher" })
    } finally {
      this.rescanning = false
    }
  }

  private rebuildWatchers(): void {
    for (const watcher of this.watchers) watcher.close()
    this.watchers = []
    try {
      this.startFsBackend()
    } catch {
      this.startPollBackend()
      this.backendKind = "poll"
    }
  }

  async close(): Promise<void> {
    this.closed = true
    if (this.debounce) clearTimeout(this.debounce)
    if (this.timer) clearInterval(this.timer)
    for (const watcher of this.watchers) watcher.close()
    this.watchers = []
    this.debounce = undefined
    this.timer = undefined
  }
}

export interface AsyncSubscription {
  unsubscribe(): Promise<void>
  get closed(): boolean
}

/** `@parcel/watcher`-style subscription helper. */
export async function subscribe(root: string, callback: WatchHandler, options: WatcherOptions = {}): Promise<AsyncSubscription> {
  const watcher = new Watcher(root, options)
  await watcher.start(callback)
  return {
    get closed() {
      return false
    },
    async unsubscribe() {
      await watcher.close()
    },
  }
}
