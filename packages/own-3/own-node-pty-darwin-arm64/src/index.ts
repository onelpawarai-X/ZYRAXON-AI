// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError } from "@zyraxon-ai/own-db"
import { detectPtySupport, spawn as spawnPty, type IPty, type PtyOptions } from "@zyraxon-ai/own-node-pty"

export const platform = "darwin" as const
export const arch = "arm64" as const
export const target = "darwin-arm64"
export const binaryName = "zyraxon_pty.node"
export const backend = "posix_spawn" as const

export function isAvailable(): boolean {
  return process.platform === platform && process.arch === arch
}

export interface NativePty {
  spawn(file: string, args?: readonly string[], options?: PtyOptions): IPty
  support: ReturnType<typeof detectPtySupport>
}

/** Loads the native descriptor; throws a structured error on the wrong platform. */
export function loadPty(): NativePty {
  if (!isAvailable()) {
    throw new DbError({
      code: "PTY_PLATFORM_MISMATCH",
      category: "unsupported",
      message: `@zyraxon-ai/own-node-pty-darwin-arm64 only supports darwin/arm64, running on ${process.platform}/${process.arch}`,
    })
  }
  return { spawn: spawnPty, support: detectPtySupport() }
}
