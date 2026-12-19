// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  artifactFor,
  artifactUrl,
  mergeCatalog,
  parseCatalog,
  parseManifest,
  platformKey,
} from "../src/main/tools/manifest"

const artifact = (name: string) => ({
  path: `${name}.zip`,
  size: 10,
  sha256: "a".repeat(64),
  version: "v1",
})

const published = {
  version: 1,
  generatedAt: "2026-01-01T00:00:00.000Z",
  baseUrl: "https://example.test/toolpacks",
  packs: [
    {
      id: "browser",
      name: "Browser engine",
      description: "Chromium",
      group: "browser",
      dest: "jarvis-browser",
      entry: "jarvis-browser-mcp.cjs",
      auto: true,
      version: "v1",
      platforms: {
        "linux-x64": artifact("browser-linux-x64"),
        "win32-x64": artifact("browser-win32-x64"),
      },
    },
  ],
}

const catalog = {
  version: 1,
  generatedAt: "2026-01-01T00:00:00.000Z",
  baseUrl: "https://example.test/toolpacks",
  artifacts: "manifest.json",
  packs: [
    {
      id: "browser",
      name: "Browser engine",
      description: "Chromium",
      group: "browser",
      dest: "jarvis-browser",
      entry: "jarvis-browser-mcp.cjs",
      auto: true,
    },
    {
      id: "media",
      name: "Media engine",
      description: "FFmpeg",
      group: "media",
      dest: "bin",
      auto: true,
    },
  ],
}

describe("tool manifest", () => {
  test("the catalog keeps a pack that has no published build", () => {
    const merged = mergeCatalog(parseCatalog(catalog), parseManifest(published))
    expect(merged.packs.map((pack) => pack.id)).toEqual(["browser", "media"])
    expect(merged.packs[1].platforms).toEqual({})
    expect(merged.packs[0].platforms["linux-x64"].path).toBe("browser-linux-x64.zip")
  })

  test("win32-arm64 falls back to the x64 pack that Windows emulates", () => {
    const manifest = mergeCatalog(parseCatalog(catalog), parseManifest(published))
    const browser = manifest.packs[0]
    expect(artifactFor(manifest, browser, "win32-arm64")?.path).toBe("browser-win32-x64.zip")
    expect(artifactFor(manifest, browser, "linux-arm64")).toBeUndefined()
  })

  test("platform keys use the names the pack builder writes", () => {
    expect(platformKey("linux", "x64")).toBe("linux-x64")
    expect(platformKey("darwin", "arm64")).toBe("darwin-arm64")
    expect(platformKey("win32", "x64")).toBe("win32-x64")
  })

  test("artifact URLs join the base URL and absolute paths stay absolute", () => {
    const manifest = parseManifest(published)
    expect(artifactUrl(manifest, artifact("browser-linux-x64"))).toBe(
      "https://example.test/toolpacks/browser-linux-x64.zip",
    )
    expect(artifactUrl(manifest, { ...artifact("x"), path: "https://cdn.test/x.zip" })).toBe("https://cdn.test/x.zip")
  })
})

describe("MCP launcher", () => {
  test("the browser pack resolves through its jarvis-browser directory", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "zyraxon-launcher-"))
    const pack = path.join(root, "jarvis-browser")
    await mkdir(pack, { recursive: true })
    await writeFile(path.join(pack, "entry.cjs"), "process.exit(42)\n")
    try {
      const launcher = path.join(import.meta.dirname, "..", "resources", "mcp-launcher.cjs")
      const result = spawnSync(process.execPath, [launcher, "browser", "entry.cjs"], {
        env: { ...process.env, ZYRAXON_TOOLS_PATH: root, ZYRAXON_RESOURCES_PATH: root },
        timeout: 10_000,
      })
      // 42 proves the entry ran; a missing pack exits 0 with a readable reason.
      expect(result.status).toBe(42)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
