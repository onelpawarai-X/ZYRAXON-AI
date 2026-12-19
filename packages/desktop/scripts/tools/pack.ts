#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.
//
// Builds one platform's tool packs into ZIPs and writes the artifact manifest
// that the desktop app reads before downloading.
//
//   bun run scripts/tools/pack.ts --platform linux --arch x64
//   bun run scripts/tools/pack.ts --platform win32 --arch x64 --only browser,media
//
// Output: dist/tools/<pack>-<platform>-<arch>.zip, dist/tools/manifest-<platform>-<arch>.json
// and a merged dist/tools/manifest.json that keeps every platform built so far.

import { existsSync } from "node:fs"
import { mkdir, stat, writeFile } from "node:fs/promises"
import path from "node:path"

import { BASE_URL, PACKS, entryFor, fallbackManifest, packageDir, resourcesDir } from "./packs"
import { fileSha256, readJsonFile, writeZip } from "../../src/main/tools/zip"
import type { ToolManifest, ToolPack } from "../../src/main/tools/manifest"

function flag(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index < 0) return fallback
  const value = process.argv[index + 1]
  return value && !value.startsWith("--") ? value : ""
}

const platform = (flag("platform", process.platform) || process.platform) as NodeJS.Platform
const arch = flag("arch", process.arch) || process.arch
const out = path.resolve(packageDir, flag("out", "dist/tools") || "dist/tools")
const only = (flag("only", "") || "").split(",").filter(Boolean)
const key = `${platform}-${arch}`
const context = { platform, arch }

function log(message: string) {
  process.stdout.write(`[packs] ${message}\n`)
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

await mkdir(out, { recursive: true })

const built: ToolPack[] = []

for (const spec of PACKS) {
  if (only.length > 0 && !only.includes(spec.id)) continue

  const files = spec.files(context)
  if (files.length === 0) {
    log(`skip ${spec.id}: nothing to package for ${key}`)
    continue
  }
  if (spec.id === "browser" && !files.some((file) => file.name.startsWith("browsers/chromium-"))) {
    log("skip browser: chromium is not provisioned (run scripts/provision-browsers.ts)")
    continue
  }

  const destination = path.join(out, `${spec.id}-${key}.zip`)
  let lastBucket = -1
  log(`packing ${spec.id} (${files.length} files) …`)
  await writeZip(destination, files, {
    onProgress: (written, total) => {
      const bucket = Math.floor(written / (64 * 1024 * 1024))
      if (written === total || bucket > lastBucket) {
        lastBucket = bucket
        log(`  ${spec.id}: ${megabytes(written)} / ${megabytes(total)}`)
      }
    },
  })

  const sha256 = await fileSha256(destination)
  const size = (await stat(destination)).size
  const unpackedSize = (
    await Promise.all(files.map(async (file) => (await stat(file.file)).size))
  ).reduce((sum, value) => sum + value, 0)

  built.push({
    id: spec.id,
    name: spec.name,
    description: spec.description,
    group: spec.group,
    dest: spec.dest,
    ...(entryFor(spec, context) ? { entry: entryFor(spec, context) } : {}),
    auto: spec.auto,
    version: sha256.slice(0, 12),
    platforms: {
      [key]: { path: `${spec.id}-${key}.zip`, size, sha256, version: sha256.slice(0, 12), unpackedSize },
    },
  })

  log(`  ${spec.id}: ${megabytes(size)} → ${megabytes(unpackedSize)} unpacked, sha ${sha256.slice(0, 12)}`)
}

const platformManifest: ToolManifest = {
  version: 1,
  generatedAt: new Date().toISOString(),
  baseUrl: BASE_URL,
  packs: built,
}
await writeFile(path.join(out, `manifest-${key}.json`), `${JSON.stringify(platformManifest, null, 2)}\n`, "utf8")

const merged = (await readJsonFile<ToolManifest>(path.join(out, "manifest.json"))) ?? {
  version: 1 as const,
  generatedAt: new Date().toISOString(),
  baseUrl: BASE_URL,
  packs: [],
}

const packs = new Map(merged.packs.map((pack) => [pack.id, pack]))
for (const entry of built) {
  const previous = packs.get(entry.id)
  packs.set(entry.id, {
    ...entry,
    platforms: { ...(previous?.platforms ?? {}), ...entry.platforms },
  })
}
// Packs that have no build for this platform still belong in the release
// manifest, so the app can list them as "not published yet" instead of
// pretending they do not exist.
for (const spec of PACKS) {
  if (packs.has(spec.id)) continue
  packs.set(spec.id, {
    id: spec.id,
    name: spec.name,
    description: spec.description,
    group: spec.group,
    dest: spec.dest,
    ...(entryFor(spec, context) ? { entry: entryFor(spec, context) } : {}),
    auto: spec.auto,
    version: "0",
    platforms: {},
  })
}

const manifest: ToolManifest = {
  version: 1,
  generatedAt: new Date().toISOString(),
  baseUrl: BASE_URL,
  packs: PACKS.flatMap((spec) => {
    const entry = packs.get(spec.id)
    return entry ? [entry] : []
  }),
}
await writeFile(path.join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8")

const fallbackPath = path.join(resourcesDir, "tools-manifest.json")
await writeFile(fallbackPath, `${JSON.stringify(fallbackManifest(), null, 2)}\n`, "utf8")

log(`built ${built.length} packs for ${key} into ${out}`)
log(`fallback manifest written to ${fallbackPath}`)
if (!existsSync(path.join(out, "manifest.json"))) {
  log("warning: merged manifest was not written")
  process.exit(1)
}
