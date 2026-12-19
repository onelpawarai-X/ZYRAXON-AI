#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.
//
// Uploads the built pack archives and the merged manifest to the website
// repository's `tools-v1` release — the place the site manifest points at.
//
//   GITHUB_TOKEN=… bun run scripts/tools/publish.ts
//
// Re-running is safe: an asset that is already published with the same name and
// size is left alone, and a changed one is replaced.

import { stat } from "node:fs/promises"
import path from "node:path"

import { packageDir } from "./packs"
import { readJsonFile } from "../../src/main/tools/zip"
import type { ToolManifest } from "../../src/main/tools/manifest"

const repo = process.env.ZYRAXON_TOOLS_REPO || "onelpawarai-X/zyraxonai-website"
const tag = process.env.ZYRAXON_TOOLS_TAG || "tools-v1"
const token = process.env.GITHUB_TOKEN || process.env.WEBSITE_TOKEN || ""
const directory = path.resolve(packageDir, process.env.ZYRAXON_TOOLS_DIR || "dist/tools")

if (!token) {
  console.error("[publish] GITHUB_TOKEN (or WEBSITE_TOKEN) is required")
  process.exit(1)
}

function log(message: string) {
  process.stdout.write(`[publish] ${message}\n`)
}

async function api(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      ...(init.headers ?? {}),
    },
  })
}

const manifest = await readJsonFile<ToolManifest>(path.join(directory, "manifest.json"))
if (!manifest) {
  console.error(`[publish] no manifest at ${directory}/manifest.json — run scripts/tools/pack.ts first`)
  process.exit(1)
}

let release = await api(`https://api.github.com/repos/${repo}/releases/tags/${tag}`)
if (release.status === 404) {
  log(`creating release ${tag} in ${repo}`)
  release = await api(`https://api.github.com/repos/${repo}/releases`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      tag_name: tag,
      name: "Tool packs v1",
      body: "Heavy binaries the ZYRAXON desktop app downloads after installation. Every asset is listed with its size and SHA-256 in manifest.json.",
    }),
  })
}
if (!release.ok) {
  console.error(`[publish] release lookup failed: ${release.status} ${await release.text()}`)
  process.exit(1)
}
const releaseData = (await release.json()) as { id: number; upload_url: string }
const uploadUrl = `https://uploads.github.com/repos/${repo}/releases/${releaseData.id}/assets`

const assets = new Map<string, { id: number; size: number }>()
const listing = await api(`https://api.github.com/repos/${repo}/releases/${releaseData.id}/assets?per_page=100`)
if (listing.ok) {
  for (const asset of (await listing.json()) as Array<{ id: number; name: string; size: number }>) {
    assets.set(asset.name, { id: asset.id, size: asset.size })
  }
}

async function upload(name: string, file: string, contentType: string) {
  const size = (await stat(file)).size
  const existing = assets.get(name)
  if (existing && existing.size === size) {
    log(`skip ${name} (already published, ${(size / 1024 / 1024).toFixed(1)} MB)`)
    return
  }
  if (existing) {
    log(`replacing ${name}`)
    const removed = await api(`https://api.github.com/repos/${repo}/releases/assets/${existing.id}`, { method: "DELETE" })
    if (!removed.ok && removed.status !== 404) {
      console.error(`[publish] could not delete ${name}: ${removed.status}`)
      process.exit(1)
    }
  }
  log(`uploading ${name} (${(size / 1024 / 1024).toFixed(1)} MB) …`)
  const response = await fetch(`${uploadUrl}?name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": contentType },
    body: Bun.file(file),
  })
  if (!response.ok) {
    console.error(`[publish] upload failed for ${name}: ${response.status} ${await response.text()}`)
    process.exit(1)
  }
  log(`  ${name} published`)
}

const paths = new Set<string>()
for (const pack of manifest.packs) {
  for (const artifact of Object.values(pack.platforms)) {
    if (!/^https?:\/\//.test(artifact.path)) paths.add(artifact.path)
  }
}

for (const name of [...paths].sort()) {
  const file = path.join(directory, name)
  const exists = await stat(file).catch(() => undefined)
  if (!exists) {
    log(`missing local archive ${name} — build it first, or publish from the machine that did`)
    continue
  }
  await upload(name, file, "application/zip")
}

await upload("manifest.json", path.join(directory, "manifest.json"), "application/json")

log(`done — https://github.com/${repo}/releases/tag/${tag}`)
