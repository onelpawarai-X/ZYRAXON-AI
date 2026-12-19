// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Tool packs are the heavy binaries that ship outside the installer. The
 * renderer only ever sees this contract: a list of packs with live progress and
 * the four actions a user can take on one.
 */

export type ToolPackGroup = "browser" | "media" | "desktop" | "automation"

export type ToolStatus = "missing" | "queued" | "downloading" | "verifying" | "extracting" | "ready" | "error"

export type ToolPackView = {
  id: string
  name: string
  description: string
  group: ToolPackGroup
  dest: string
  entry?: string
  auto: boolean
  version: string
  /** False when no build exists for this platform yet. */
  available: boolean
  status: ToolStatus
  size: number
  unpackedSize?: number
  received: number
  percent: number
  bytesPerSecond: number
  installedVersion?: string
  installedAt?: number
  error?: string
}

export type ToolsPlatform = {
  list(): Promise<ToolPackView[]>
  download(id: string): Promise<ToolPackView[]>
  downloadAll(): Promise<ToolPackView[]>
  cancel(id: string): Promise<ToolPackView[]>
  remove(id: string): Promise<ToolPackView[]>
  openFolder(): Promise<void>
  root(): Promise<string>
  subscribe(callback: (packs: ToolPackView[]) => void): () => void
}
