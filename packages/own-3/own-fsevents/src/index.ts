// Copyright (c) 2026 onelpawarai. All rights reserved.

import { EventEmitter } from "node:events"
import { statSync } from "node:fs"
import { DbError } from "@zyraxon-ai/own-db"
import { Watcher, type WatchEvent } from "@zyraxon-ai/own-watcher"

export const ITEM_CREATED = 0x00000100
export const ITEM_REMOVED = 0x00000200
export const ITEM_INODE_META_MOD = 0x00000400
export const ITEM_RENAMED = 0x00000800
export const ITEM_MODIFIED = 0x00001000
export const ITEM_ROOT_CHANGED = 0x00002000
export const ITEM_FINDER_INFO_MOD = 0x00004000
export const ITEM_CHANGE_OWNER = 0x00008000
export const ITEM_XATTR_MOD = 0x00010000
export const ITEM_IS_FILE = 0x00020000
export const ITEM_IS_DIR = 0x00040000
export const ITEM_IS_SYMLINK = 0x00080000
export const ITEM_OWN_EVENT = 0x00100000
export const ITEM_IS_HARDLINK = 0x00200000
export const ITEM_IS_LAST_HARDLINK = 0x00400000
export const ITEM_IS_PACKAGE = 0x00800000
export const ITEM_EVENT_IDS_WRAPPED = 0x01000000
export const ITEM_MUST_SCAN_SUBDIRS = 0x02000000
export const ITEM_USER_DROPPED = 0x04000000
export const ITEM_KERNEL_DROPPED = 0x08000000
export const ITEM_MOUNT = 0x10000000
export const ITEM_UNMOUNT = 0x20000000

export interface WatchOptions {
  /** Debounce window in milliseconds. */
  debounceMs?: number
  pollIntervalMs?: number
  persistent?: boolean
  ignore?: readonly string[]
}

export interface EventInfo {
  eventId: number
  path: string
  flags: number
  type: "file" | "directory" | "symlink"
  size: number
  mtimeMs: number
}

export type WatchCallback = (path: string, flags: number, eventId: number, info?: EventInfo) => void

let nextEventId = 1

function flagsFor(event: WatchEvent): number {
  const base = event.isDirectory ? ITEM_IS_DIR : ITEM_IS_FILE
  if (event.type === "create") return ITEM_CREATED | base
  if (event.type === "delete") return ITEM_REMOVED | base
  return ITEM_MODIFIED | base
}

function infoFor(path: string, flags: number, eventId: number): EventInfo | undefined {
  try {
    const info = statSync(path)
    return {
      eventId,
      path,
      flags,
      type: info.isDirectory() ? "directory" : info.isSymbolicLink() ? "symlink" : "file",
      size: info.size,
      mtimeMs: info.mtimeMs,
    }
  } catch {
    return { eventId, path, flags, type: flags & ITEM_IS_DIR ? "directory" : "file", size: 0, mtimeMs: 0 }
  }
}

/** FSEvents-style watcher over the portable watcher core. */
export class FSWatcher extends EventEmitter {
  private watcher: Watcher | undefined
  private readonly seen = new Map<string, EventInfo>()
  private closed = false

  constructor(
    private readonly path: string,
    private readonly callback: WatchCallback,
    private readonly options: WatchOptions = {},
  ) {
    super()
  }

  async start(): Promise<this> {
    if (process.platform !== "darwin") this.emit("warning", new DbError({ code: "FSEVENTS_FALLBACK", category: "unsupported", message: "fsevents is macOS-only; using the portable polling backend" }))
    this.watcher = new Watcher(this.path, {
      backend: "poll",
      pollIntervalMs: this.options.pollIntervalMs ?? 100,
      debounceMs: this.options.debounceMs ?? 20,
      ignore: this.options.ignore,
    })
    await this.watcher.start((events) => this.dispatch(events))
    return this
  }

  private dispatch(events: WatchEvent[]): void {
    for (const event of events) {
      const eventId = nextEventId++
      const flags = flagsFor(event)
      const info = infoFor(event.path, flags, eventId)
      if (info) this.seen.set(event.path, info)
      this.callback(event.path, flags, eventId, info)
      this.emit("change", event.path, flags, eventId, info)
    }
  }

  /** Returns the last known info for a path (or reads it from disk). */
  getInfo(path: string, eventId = 0): EventInfo {
    return this.seen.get(path) ?? infoFor(path, ITEM_MODIFIED, eventId) ?? { eventId, path, flags: 0, type: "file", size: 0, mtimeMs: 0 }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    void this.watcher?.close()
    this.emit("end")
    this.emit("close")
  }
}

/** Starts watching a path; resolves once the watcher is active. */
export async function watch(path: string, callback: WatchCallback, options: WatchOptions = {}): Promise<FSWatcher> {
  const watcher = new FSWatcher(path, callback, options)
  return watcher.start()
}

export default { watch, constants: { ITEM_CREATED, ITEM_REMOVED, ITEM_MODIFIED, ITEM_IS_DIR, ITEM_IS_FILE } }
