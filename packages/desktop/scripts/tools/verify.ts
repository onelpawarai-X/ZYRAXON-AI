#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.
//
// End-to-end check of the deferred tool packs without starting Electron:
// reads the published manifest, downloads every auto pack into a throwaway
// tools directory, verifies checksums, extracts, and proves the binaries run.
//
//   ZYRAXON_TOOLS_URL=http://127.0.0.1:12000/tools/manifest.json bun run scripts/tools/verify.ts

import { execFile } from "node:child_process"
import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"

import { ToolManager } from "../../src/main/tools/manager"
import { DEFAULT_MANIFEST_URL, platformKey, type ToolView } from "../../src/main/tools/manifest"

const run = promisify(execFile)
const manifestUrl = process.env.ZYRAXON_TOOLS_URL || DEFAULT_MANIFEST_URL
const keep = process.env.ZYRAXON_KEEP_TOOLS === "1"

function log(message: string) {
  process.stdout.write(`${message}\n`)
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const root = await mkdtemp(path.join(tmpdir(), "zyraxon-tools-"))
log(`tools root: ${root}`)
log(`manifest:   ${manifestUrl}`)

const manager = new ToolManager({ toolsDir: root, manifestUrl, maxConcurrent: 3 })
await manager.init()

const listed = manager.list()
log(`platform:   ${platformKey()}`)
for (const pack of listed) {
  log(`  ${pack.id.padEnd(18)} ${pack.available ? megabytes(pack.size).padStart(10) : "  unavailable"}`)
}

const pending = new Set(listed.filter((pack) => pack.available && pack.status !== "ready").map((pack) => pack.id))
if (pending.size === 0) {
  log("nothing to download — every pack is already ready")
}

const settled = new Promise<void>((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error("timed out after 20 minutes")), 20 * 60_000)
  manager.on("change", (packs: ToolView[]) => {
    for (const pack of packs) {
      if (pack.status === "error") {
        clearTimeout(timeout)
        reject(new Error(`${pack.id}: ${pack.error ?? "failed"}`))
        return
      }
      if (pack.status === "ready") pending.delete(pack.id)
    }
    if (pending.size === 0) {
      clearTimeout(timeout)
      resolve()
    }
  })
})

manager.startAuto()
await settled

let failures = 0
for (const pack of manager.list()) {
  if (!pack.available) continue
  const directory = manager.resolve(pack.id)
  const entry = manager.entryPath(pack.id)
  if (!directory || !entry) {
    log(`✗ ${pack.id}: not resolved after install`)
    failures += 1
    continue
  }
  const size = (await stat(directory).catch(() => undefined))?.isDirectory() ? "dir" : "missing"
  log(`✓ ${pack.id}: ${directory} (${size})${pack.entry ? ` entry=${path.basename(entry)}` : ""}`)
}

const ffmpeg = manager.resolve("media")
if (ffmpeg) {
  const binary = path.join(ffmpeg, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg")
  try {
    const { stdout } = await run(binary, ["-version"])
    log(`✓ ffmpeg runs: ${stdout.split("\n")[0]}`)
  } catch (error) {
    log(`✗ ffmpeg failed: ${error instanceof Error ? error.message : String(error)}`)
    failures += 1
  }
}

const browsers = manager.resolve("browser")
if (browsers) {
  const { readdir } = await import("node:fs/promises")
  const entries = await readdir(path.join(browsers, "browsers")).catch(() => [] as string[])
  log(`✓ chromium builds present: ${entries.join(", ") || "none"}`)
  if (entries.length === 0) failures += 1
}

manager.dispose()
if (!keep) await rm(root, { recursive: true, force: true })
else log(`kept ${root}`)

if (failures > 0) {
  log(`\n${failures} check(s) failed`)
  process.exit(1)
}
log("\nall packs downloaded, verified and extracted")
