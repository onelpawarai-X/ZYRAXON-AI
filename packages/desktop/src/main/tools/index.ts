// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Process-wide access to the tool-pack manager. Everything that needs a pack
 * path (MCP launcher environment, ffmpeg, Playwright browsers) goes through
 * here so there is one download state and one tools root.
 */

import { app } from "electron"
import { existsSync } from "node:fs"
import { join } from "node:path"

import { DEFAULT_MANIFEST_URL, parseManifest, type ToolManifest } from "./manifest"
import { ToolManager } from "./manager"
import { readJsonFile } from "./zip"

let manager: ToolManager | undefined

function resourcesRoot(): string {
  return app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "resources")
}

export function toolsRoot(): string {
  return manager?.root ?? join(app.getPath("userData"), "tools")
}

export function toolManager(): ToolManager | undefined {
  return manager
}

export async function initToolManager(): Promise<ToolManager> {
  if (manager) return manager

  const fallback = await readJsonFile<ToolManifest>(join(resourcesRoot(), "tools-manifest.json"))
  let fallbackManifest: ToolManifest | undefined
  if (fallback) {
    try {
      fallbackManifest = parseManifest(fallback)
    } catch {
      fallbackManifest = undefined
    }
  }

  const instance = new ToolManager({
    toolsDir: join(app.getPath("userData"), "tools"),
    manifestUrl: process.env.ZYRAXON_TOOLS_URL || DEFAULT_MANIFEST_URL,
    fallbackManifest,
  })
  await instance.init()
  manager = instance
  return instance
}

/** Bundled media binaries, used until the media pack finishes downloading. */
export function bundledFfmpeg(): string | undefined {
  const name = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"
  const bundled = join(resourcesRoot(), "bin", name)
  if (existsSync(bundled)) return bundled
  const managed = manager?.resolve("media")
  if (managed) {
    const path = join(managed, name)
    if (existsSync(path)) return path
  }
  return undefined
}

/** Directory Playwright should look for its Chromium build in. */
export function browsersPath(): string | undefined {
  const managed = manager?.resolve("browser")
  if (!managed) return undefined
  const browsers = join(managed, "browsers")
  return existsSync(browsers) ? browsers : undefined
}
