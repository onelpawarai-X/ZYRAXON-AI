// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * What each tool pack contains, per platform. The desktop app ships the same
 * metadata in `resources/tools-manifest.json`, so a pack that is not published
 * yet still appears in Settings instead of vanishing.
 *
 * Paths are relative to `packages/desktop/resources`. A pack's `dest` is the
 * directory it extracts into under the tools root, and `entry` is the file the
 * MCP launcher starts inside it.
 */

import { existsSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import type { ToolPackGroup } from "../../src/main/tools/manifest"

export const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
export const resourcesDir = path.join(packageDir, "resources")

/** Where the published archives live. The app reads this from the site manifest. */
export const BASE_URL = "https://github.com/onelpawarai-X/ZYRAXON-AI/releases/download/toolpacks-1"

export type PackContext = { platform: NodeJS.Platform; arch: string }
export type PackFile = { name: string; file: string }

export type PackSpec = {
  id: string
  name: string
  description: string
  group: ToolPackGroup
  dest: string
  /** Resolved per platform because a Windows binary keeps its `.exe` suffix. */
  entry?: string | ((context: PackContext) => string)
  auto: boolean
  files: (context: PackContext) => PackFile[]
}

const IGNORED = new Set([".DS_Store", "Thumbs.db", "INSTALLATION_COMPLETE", "__pycache__"])
const IGNORED_SUFFIX = [".pyc", ".pyo", ".map", ".log", ".tmp"]

function ignored(name: string): boolean {
  return IGNORED.has(name) || IGNORED_SUFFIX.some((suffix) => name.endsWith(suffix)) || name === "AGENTS.md"
}

/** Every file under `root`, named relative to it with forward slashes. */
function walk(root: string, accept: (relative: string, name: string) => boolean = () => true): PackFile[] {
  if (!existsSync(root)) return []
  const result: PackFile[] = []
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (ignored(entry.name)) continue
        visit(absolute)
        continue
      }
      if (!entry.isFile() || ignored(entry.name)) continue
      const relative = path.relative(root, absolute).split(path.sep).join("/")
      if (accept(relative, entry.name)) result.push({ name: relative, file: absolute })
    }
  }
  visit(root)
  return result
}

function single(file: string, name: string): PackFile[] {
  return existsSync(file) ? [{ name, file }] : []
}

function byExtension(extensions: readonly string[]) {
  return (_relative: string, name: string) => extensions.some((extension) => name.toLowerCase().endsWith(extension))
}

export const PACKS: PackSpec[] = [
  {
    id: "browser",
    name: "Browser engine",
    description: "Chromium for the Jarvis browser and every web tool: pages, screenshots, forms, logins.",
    group: "browser",
    dest: "jarvis-browser",
    entry: "jarvis-browser-mcp.cjs",
    auto: true,
    files: () => [
      ...single(path.join(resourcesDir, "jarvis-browser-mcp.cjs"), "jarvis-browser-mcp.cjs"),
      // The archives are named relative to the pack directory, so the browsers
      // folder keeps its name and the launcher's `browsers` lookup still works.
      ...walk(path.join(resourcesDir, "jarvis-browser", "browsers")).map((file) => ({
        name: `browsers/${file.name}`,
        file: file.file,
      })),
    ],
  },
  {
    id: "media",
    name: "Media engine",
    description: "FFmpeg and FFprobe: video and audio conversion, thumbnails, YouTube Live streaming.",
    group: "media",
    dest: "bin",
    entry: ({ platform }) => (platform === "win32" ? "ffmpeg.exe" : "ffmpeg"),
    auto: true,
    files: ({ platform }) => {
      const extension = platform === "win32" ? ".exe" : ""
      return ["ffmpeg", "ffprobe"].flatMap((name) =>
        single(path.join(resourcesDir, "bin", `${name}${extension}`), `${name}${extension}`),
      )
    },
  },
  {
    id: "nuphus",
    name: "Nuphus desktop",
    description: "Native desktop control: windows, keyboard, mouse, screen capture and OCR.",
    group: "desktop",
    dest: "nuphus-mcp",
    entry: "nuphus-mcp.cjs",
    auto: true,
    files: ({ platform }) => {
      const root = path.join(resourcesDir, "nuphus-mcp")
      const common = byExtension([".cjs", ".js", ".json", ".md"])
      if (platform === "win32") {
        const windows = byExtension([".exe", ".dll"])
        return walk(root, (relative, name) => common(relative, name) || windows(relative, name))
      }
      const native = platform === "darwin" ? "osx-" : "linux-"
      return walk(root, (relative, name) => common(relative, name) || relative.startsWith(native))
    },
  },
  {
    id: "touchpoint",
    name: "Touchpoint automation",
    description: "UI automation and accessibility bridge for driving other applications.",
    group: "automation",
    dest: "touchpoint-mcp",
    entry: "touchpoint-mcp.cjs",
    auto: true,
    files: ({ platform }) => {
      const root = path.join(resourcesDir, "touchpoint-mcp")
      const common = byExtension([".py", ".cjs", ".js", ".json", ".txt"])
      if (platform === "win32") {
        return walk(root, (relative, name) => common(relative, name) || relative.startsWith("libs/"))
      }
      return walk(root, common)
    },
  },
  {
    id: "desktop-commander",
    name: "Desktop commander",
    description: "File search, process control and terminal sessions outside the workspace.",
    group: "desktop",
    dest: "desktop-commander",
    entry: "desktop-commander.cjs",
    auto: true,
    files: () => walk(path.join(resourcesDir, "desktop-commander")),
  },
]

export function entryFor(pack: PackSpec, context: PackContext): string | undefined {
  return typeof pack.entry === "function" ? pack.entry(context) : pack.entry
}

/** Metadata-only manifest shipped inside the app as a last-resort fallback. */
export function fallbackManifest() {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    packs: PACKS.map((pack) => ({
      id: pack.id,
      name: pack.name,
      description: pack.description,
      group: pack.group,
      dest: pack.dest,
      ...(pack.entry ? { entry: entryFor(pack, { platform: process.platform, arch: process.arch }) } : {}),
      auto: pack.auto,
      version: "0",
      platforms: {},
    })),
  }
}
