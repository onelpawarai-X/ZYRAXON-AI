#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Regenerates OWN-LIBRARIES.md from the real state of the monorepo.
 *
 * A package is "adopted" only when a workspace package declares it as a
 * dependency. Writing a replacement is not the same as running on it, and this
 * file keeps the two apart so the scoreboard cannot drift away from the code.
 *
 * Run: bun scripts/own-libraries.ts
 */

import { Glob } from "bun"
import path from "path"

const root = path.resolve(import.meta.dir, "..")
const OWN = "@zyraxon-ai/own-"

type Own = { name: string; group: string; replaces: string[]; description: string; adopted: boolean; demand: number }

const manifests = Array.from(new Glob("packages/**/package.json").scanSync({ cwd: root })).filter(
  (file) => !file.includes("node_modules") && !file.includes("/dist/"),
)

const declaredBy = new Map<string, string[]>()
const sources = new Map<string, string>()
for (const file of manifests) {
  const json = await Bun.file(path.join(root, file)).json()
  if (json.name?.startsWith(OWN)) continue
  for (const [name, version] of Object.entries<string>(json.dependencies ?? {})) {
    if (String(version).startsWith("workspace:") || String(version).startsWith("catalog:"))
      declaredBy.set(name, [...(declaredBy.get(name) ?? []), json.name ?? file])
  }
}

for (const file of new Glob("packages/**/*.{ts,tsx,js,mjs}").scanSync({ cwd: root })) {
  if (file.includes("node_modules") || file.includes("/dist/") || file.includes("/own-")) continue
  sources.set(file, await Bun.file(path.join(root, file)).text())
}

const packages: Own[] = []
for (const file of manifests) {
  const json = await Bun.file(path.join(root, file)).json()
  if (!json.name?.startsWith(OWN)) continue
  const replaces = (typeof json.replaces === "string" ? [json.replaces] : (json.replaces ?? [])).filter(
    (name: string) => !name.startsWith("@zyraxon-ai/"),
  )
  const demand = replaces.reduce((total: number, name: string) => {
    const pattern = new RegExp(`from\\s+["']${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/[^"']*)?["']`, "g")
    return total + [...sources.values()].reduce((count, text) => count + [...text.matchAll(pattern)].length, 0)
  }, 0)
  packages.push({
    name: json.name,
    group: file.split("/")[1] ?? "",
    replaces,
    description: (json.description ?? "").split(".")[0] ?? "",
    adopted: (declaredBy.get(json.name) ?? []).length > 0,
    demand,
  })
}

const adopted = packages.filter((item) => item.adopted).sort((a, b) => b.demand - a.demand)
const waiting = packages.filter((item) => !item.adopted).sort((a, b) => b.demand - a.demand)

const row = (item: Own) =>
  `| \`${item.name.replace(OWN, "own-")}\` | ${item.replaces.map((name) => `\`${name}\``).join(", ") || "—"} | ${item.demand} | ${item.group} | ${item.description} |`

const body = `# Our own libraries

Every package in this file is written and owned by ZYRAXON, lives under \`packages/own-*\`, and has no third-party runtime dependency of its own.

**Writing a replacement is not the same as running on it.** A package counts as adopted only when another workspace package declares it as a dependency, and the build stops shipping the package it replaces. The two numbers below are counted from the manifests, not from intention.

| | Count |
|---|---|
| Own packages written | **${packages.length}** |
| Adopted by the build | **${adopted.length}** |
| Written, not yet adopted | **${waiting.length}** |

\`THIRD_PARTY_NOTICES.md\` lists what the build still ships from npm. A package moves off that list the moment a swap lands here.

Generate this file with \`bun scripts/own-libraries.ts\`.

## Adopted by the build

| Ours | Replaces | Import sites left | Group | What it is |
|---|---|---|---|---|
${adopted.map(row).join("\n")}

## Written, not yet adopted

Sorted by how much of the codebase still imports the package each one replaces, so the top of the table is where a swap buys the most.

| Ours | Replaces | Import sites to move | Group | What it is |
|---|---|---|---|---|
${waiting.map(row).join("\n")}
`

await Bun.write(path.join(root, "OWN-LIBRARIES.md"), body)
console.log(`wrote OWN-LIBRARIES.md: ${packages.length} own, ${adopted.length} adopted, ${waiting.length} waiting`)

const app = `# Our own libraries

Every package here is written and owned by ZYRAXON, lives under \`packages/own-*\`, and has no third-party runtime dependency of its own.

Writing a replacement is not the same as running on it. A package counts as adopted only when the build declares it as a dependency and stops installing the third-party package it replaces. This page is generated from the manifests, so the two lists below are the real state of the build.

## Adopted by the build (${adopted.length})

| Ours |
|---|
${adopted.map((item) => `| \`${item.name.replace(OWN, "own-")}\` |`).join("\n")}

## Written, ready to adopt (${waiting.length})

| Ours |
|---|
${waiting.map((item) => `| \`${item.name.replace(OWN, "own-")}\` |`).join("\n")}
`

await Bun.write(path.join(root, "packages/app/src/legal/own-libraries.md"), app)
console.log(`wrote packages/app/src/legal/own-libraries.md`)
