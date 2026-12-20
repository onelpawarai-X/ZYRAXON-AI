// Copyright (c) 2026 onelpawarai. All rights reserved.

import { EventEmitter } from "node:events"
import { statSync } from "node:fs"
import { relative, resolve, sep } from "node:path"
import { Watcher, type WatchEvent } from "@zyraxon-ai/own-watcher"

export interface ChokidarOptions {
  /** Emit events for files that already exist when watching starts. */
  ignoreInitial?: boolean
  /** Glob patterns or predicate deciding what to ignore. */
  ignored?: readonly string[] | ((path: string) => boolean)
  /** Maximum directory depth (0 = only the watched directory). */
  depth?: number
  /** Use polling instead of OS notifications. */
  usePolling?: boolean
  interval?: number
  binaryInterval?: number
  persistent?: boolean
  cwd?: string
  followSymlinks?: boolean
  /** Wait until writes settle before emitting `change`. */
  awaitWriteFinish?: boolean | { stabilityThreshold?: number; pollInterval?: number }
  /** Treat atomic writes (rename) as a single change. */
  atomic?: boolean | number
  ignorePermissionErrors?: boolean
}

export interface WatchEventInfo {
  path: string
  stats?: { size: number; mtimeMs: number }
}

type Listener = (...args: unknown[]) => void

const EVENTS = ["add", "change", "unlink", "addDir", "unlinkDir", "ready", "error", "all", "raw"] as const
export type ChokidarEvent = (typeof EVENTS)[number]

/** chokidar-compatible watcher built on the own-watcher core. */
export class FSWatcher extends EventEmitter {
  private watcher: Watcher | undefined
  private readonly watched = new Map<string, Set<string>>()
  private readonly pendingChanges = new Map<string, { timer: ReturnType<typeof setTimeout>; event: WatchEvent }>()
  private closed = false
  private root: string | undefined
  private readonly paths: string[]

  constructor(private readonly options: ChokidarOptions = {}) {
    super()
    this.paths = []
  }

  private toRelative(absolute: string): string {
    const base = this.options.cwd ? resolve(this.options.cwd) : this.root
    return (base ? relative(base, absolute) : absolute).split(sep).join("/") || "."
  }

  private isIgnored(relativePath: string): boolean {
    const ignored = this.options.ignored
    if (!ignored) return false
    if (typeof ignored === "function") return ignored(relativePath)
    return ignored.some((pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*").replace(/\?/g, ".")}$`).test(relativePath))
  }

  add(paths: string | readonly string[]): this {
    const list = Array.isArray(paths) ? paths : [paths]
    for (const path of list) {
      if (this.paths.includes(path)) continue
      this.paths.push(path)
      if (this.watcher) void this.watchRoot(path)
    }
    return this
  }

  async start(): Promise<this> {
    for (const path of this.paths) await this.watchRoot(path)
    return this
  }

  private async watchRoot(root: string): Promise<void> {
    this.root ??= root
    const watcher = new Watcher(root, {
      backend: this.options.usePolling ? "poll" : "fs",
      pollIntervalMs: this.options.interval ?? 100,
      debounceMs: 20,
      maxDepth: this.options.depth,
      followSymlinks: this.options.followSymlinks,
      ignore: typeof this.options.ignored === "object" ? this.options.ignored : undefined,
    })
    await watcher.start((events) => this.dispatch(events))
    this.watcher ??= watcher
    const initial = await watcher.rescan()
    void initial
    this.emit("ready")
  }

  private dispatch(events: WatchEvent[]): void {
    for (const event of events) {
      const relativePath = this.toRelative(event.path)
      if (this.isIgnored(relativePath)) continue
      if (this.options.awaitWriteFinish && event.type === "update") {
        const existing = this.pendingChanges.get(event.path)
        if (existing) clearTimeout(existing.timer)
        const delay = typeof this.options.awaitWriteFinish === "object" ? this.options.awaitWriteFinish.stabilityThreshold ?? 100 : 100
        const timer = setTimeout(() => {
          this.pendingChanges.delete(event.path)
          this.emitFor(event, relativePath)
        }, delay)
        timer.unref?.()
        this.pendingChanges.set(event.path, { timer, event })
        continue
      }
      this.emitFor(event, relativePath)
    }
  }

  private emitFor(event: WatchEvent, relativePath: string): void {
    const name = event.type === "create" ? (event.isDirectory ? "addDir" : "add") : event.type === "delete" ? (event.isDirectory ? "unlinkDir" : "unlink") : "change"
    this.track(event.isDirectory, relativePath)
    const info: WatchEventInfo = { path: relativePath }
    try {
      const stats = statSync(event.path)
      info.stats = { size: stats.size, mtimeMs: stats.mtimeMs }
    } catch {
      void 0
    }
    this.emit(name, relativePath, info.stats)
    this.emit("all", name, relativePath, info.stats)
    this.emit("raw", name, relativePath, info)
  }

  private track(isDirectory: boolean, relativePath: string): void {
    const directory = relativePath.includes("/") ? relativePath.slice(0, relativePath.lastIndexOf("/")) : "."
    let set = this.watched.get(directory)
    if (!set) {
      set = new Set()
      this.watched.set(directory, set)
    }
    if (relativePath !== ".") set.add(relativePath)
    if (isDirectory) this.watched.set(relativePath, this.watched.get(relativePath) ?? new Set())
  }

  unwatch(paths: string | readonly string[]): this {
    const list = Array.isArray(paths) ? paths : [paths]
    for (const path of list) {
      const normalized = path.split(sep).join("/")
      for (const [directory, entries] of this.watched) {
        entries.delete(normalized)
        if (entries.size === 0) this.watched.delete(directory)
      }
    }
    return this
  }

  getWatched(): Record<string, string[]> {
    const result: Record<string, string[]> = {}
    for (const [directory, entries] of this.watched) result[directory] = [...entries].sort()
    return result
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    for (const { timer } of this.pendingChanges.values()) clearTimeout(timer)
    this.pendingChanges.clear()
    await this.watcher?.close()
    this.emit("close")
  }

  override on(event: ChokidarEvent | string, listener: (...args: any[]) => void): this {
    return super.on(event, listener)
  }
}

/** Creates a watcher (chokidar's `watch()` API). */
export function watch(paths: string | readonly string[], options: ChokidarOptions = {}): FSWatcher {
  const watcher = new FSWatcher(options)
  watcher.add(paths)
  void watcher.start().catch((error: unknown) => watcher.emit("error", error))
  return watcher
}

export default { watch, FSWatcher }
