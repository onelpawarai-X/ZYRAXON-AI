// Copyright (c) 2026 onelpawarai. All rights reserved.

import { existsSync } from "node:fs"

export type Libc = "glibc" | "musl" | "none"

/** Detects the Linux libc family; returns "none" on non-Linux platforms. */
export function detectLibc(): Libc {
  if (process.platform !== "linux") return "none"
  if (existsSync("/lib/ld-musl-x86_64.so.1") || existsSync("/lib/ld-musl-aarch64.so.1")) return "musl"
  const report = process.report?.getReport?.() as { header?: { glibcVersionRuntime?: string } } | undefined
  if (report?.header?.glibcVersionRuntime) return "glibc"
  return existsSync("/lib64/ld-linux-x86-64.so.2") || existsSync("/lib/ld-linux-aarch64.so.1") ? "glibc" : "musl"
}

export interface PlatformTarget {
  platform: NodeJS.Platform
  arch: string
  libc: Libc
  target: string
}

export function currentTarget(): PlatformTarget {
  const libc = detectLibc()
  return { platform: process.platform, arch: process.arch, libc, target: `${process.platform}-${process.arch}${libc === "none" ? "" : `-${libc}`}` }
}

export function matchesTarget(expected: PlatformTarget): boolean {
  const actual = currentTarget()
  return actual.platform === expected.platform && actual.arch === expected.arch && (expected.libc === "none" || actual.libc === expected.libc)
}
