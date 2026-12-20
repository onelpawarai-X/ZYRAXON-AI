// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Watcher, matchesTarget, subscribe, type AsyncSubscription, type WatchHandler, type WatcherOptions } from "@zyraxon-ai/own-watcher"

export const target = "linux-arm64-glibc"
export const platform = "linux" as const
export const arch = "arm64" as const
export const libc = "glibc" as const
export const binaryName = "zyraxon_watcher.node"

const descriptor = { platform, arch, libc, target }

/** True when this package matches the current platform/arch/libc. */
export function isAvailable(): boolean {
  return matchesTarget(descriptor)
}

/** Creates a watcher pinned to the OS-notification backend for this target. */
export function createWatcher(root: string, options: WatcherOptions = {}): Watcher {
  return new Watcher(root, { backend: "fs", ...options })
}

export function subscribeOnTarget(root: string, handler: WatchHandler, options: WatcherOptions = {}): Promise<AsyncSubscription> {
  return subscribe(root, handler, { backend: "fs", ...options })
}
