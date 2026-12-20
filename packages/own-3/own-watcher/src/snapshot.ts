// Copyright (c) 2026 onelpawarai. All rights reserved.

import { readdir, stat } from "node:fs/promises"
import { join, relative, sep } from "node:path"

export interface SnapshotEntry {
  mtimeMs: number
  size: number
  mode: number
  isDirectory: boolean
}

export type Snapshot = Map<string, SnapshotEntry>

export type WatchEventType = "create" | "update" | "delete"

export interface WatchEvent {
  type: WatchEventType
  path: string
  relativePath: string
  isDirectory: boolean
}

export interface ScanOptions {
  ignore?: (relativePath: string, isDirectory: boolean) => boolean
  maxDepth?: number
  followSymlinks?: boolean
}

/** Recursively scans a directory into a sorted relative-path snapshot. */
export async function scan(root: string, options: ScanOptions = {}): Promise<Snapshot> {
  const snapshot: Snapshot = new Map()
  const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY
  const visit = async (directory: string, depth: number): Promise<void> => {
    let entries: string[]
    try {
      entries = await readdir(directory)
    } catch {
      return
    }
    for (const name of entries.sort()) {
      const absolute = join(directory, name)
      const path = relative(root, absolute).split(sep).join("/")
      let info
      try {
        info = await stat(absolute)
      } catch {
        continue
      }
      const isDirectory = info.isDirectory()
      if (options.ignore?.(path, isDirectory)) continue
      snapshot.set(path, { mtimeMs: info.mtimeMs, size: info.size, mode: info.mode, isDirectory })
      if (isDirectory && depth < maxDepth && (options.followSymlinks !== false || !info.isSymbolicLink())) {
        await visit(absolute, depth + 1)
      }
    }
  }
  await visit(root, 0)
  return snapshot
}

/** Diffs two snapshots into create/update/delete events. */
export function diffSnapshots(root: string, previous: Snapshot, next: Snapshot): WatchEvent[] {
  const events: WatchEvent[] = []
  for (const [path, entry] of next) {
    const before = previous.get(path)
    if (!before) {
      events.push({ type: "create", path: join(root, path), relativePath: path, isDirectory: entry.isDirectory })
      continue
    }
    if (before.mtimeMs !== entry.mtimeMs || before.size !== entry.size || before.mode !== entry.mode) {
      events.push({ type: "update", path: join(root, path), relativePath: path, isDirectory: entry.isDirectory })
    }
  }
  for (const [path, entry] of previous) {
    if (!next.has(path)) events.push({ type: "delete", path: join(root, path), relativePath: path, isDirectory: entry.isDirectory })
  }
  return events
}

/** Drops child events whose parent directory was deleted in the same batch. */
export function collapseEvents(events: readonly WatchEvent[]): WatchEvent[] {
  const removedDirectories = new Set(events.filter((event) => event.type === "delete" && event.isDirectory).map((event) => event.relativePath))
  return events.filter((event) => {
    const parent = event.relativePath.includes("/") ? event.relativePath.slice(0, event.relativePath.lastIndexOf("/")) : undefined
    return !(parent && removedDirectories.has(parent))
  })
}
