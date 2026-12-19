#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.
//
// Each platform builds its own packs on its own runner, so each writes a
// `manifest-<platform>-<arch>.json`. This folds those files into the single
// `manifest.json` the app reads, keeping every platform's artifact entry.
//
//   bun run scripts/tools/merge.ts <directory> [output]

import { readdirSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"

import type { ToolManifest, ToolPack } from "../../src/main/tools/manifest"
import { BASE_URL } from "./packs"

const input = path.resolve(process.argv[2] ?? "dist/tools")
const output = path.resolve(process.argv[3] ?? path.join(input, "manifest.json"))

const packs = new Map<string, ToolPack>()
const sources: string[] = []

for (const name of readdirSync(input).sort()) {
  if (!name.startsWith("manifest-") || !name.endsWith(".json")) continue
  const parsed = JSON.parse(await readFile(path.join(input, name), "utf8")) as ToolManifest
  sources.push(name)
  for (const pack of parsed.packs) {
    const previous = packs.get(pack.id)
    packs.set(pack.id, {
      ...pack,
      platforms: { ...(previous?.platforms ?? {}), ...pack.platforms },
    })
  }
}

if (sources.length === 0) {
  console.error(`[merge] no manifest-*.json files in ${input}`)
  process.exit(1)
}

const merged: ToolManifest = {
  version: 1,
  generatedAt: new Date().toISOString(),
  baseUrl: BASE_URL,
  packs: [...packs.values()],
}

await writeFile(output, `${JSON.stringify(merged, null, 2)}\n`)

for (const pack of merged.packs) {
  console.log(`[merge] ${pack.id}: ${Object.keys(pack.platforms).join(", ") || "no platforms"}`)
}
console.log(`[merge] ${sources.length} source manifest(s) → ${output}`)
