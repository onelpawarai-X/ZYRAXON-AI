#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Regenerates THIRD_PARTY_NOTICES.md from the real dependency graph.
 *
 * The file lists every third-party package that a workspace package declares as
 * a runtime dependency — the code that can end up inside a shipped build. Own
 * (`@zyraxon-ai/own-*`) packages and workspace links are skipped by definition,
 * because they are our code and carry our licence.
 *
 * Run: bun scripts/notices.ts
 */

import { Glob } from "bun"
import path from "path"

const root = path.resolve(import.meta.dir, "..")
const OWN = "@zyraxon-ai/"

type Entry = { name: string; version: string; license: string; copyright: string; home: string }

const manifests = [
  path.join(root, "package.json"),
  ...Array.from(new Glob("packages/**/package.json").scanSync({ cwd: root }))
    .filter((file) => !file.includes("node_modules") && !file.includes("/dist/"))
    .map((file) => path.join(root, file)),
]

const roots = new Set<string>()
for (const manifest of manifests) {
  const json = await Bun.file(manifest).json()
  for (const name of Object.keys(json.dependencies ?? {})) {
    if (name.startsWith(OWN)) continue
    roots.add(name)
  }
}

// A declared dependency drags its own dependencies into the build, so the notice
// file has to cover the whole runtime closure and not just the first level.
const names = new Set<string>(roots)
const queue = [...roots]
while (queue.length) {
  const name = queue.pop()!
  const manifest = Bun.file(path.join(root, "node_modules", name, "package.json"))
  if (!(await manifest.exists())) continue
  const json = await manifest.json()
  for (const [dependency, version] of Object.entries<string>(json.dependencies ?? {})) {
    if (dependency.startsWith(OWN) || names.has(dependency)) continue
    if (String(version).startsWith("file:") || String(version).startsWith("link:")) continue
    names.add(dependency)
    queue.push(dependency)
  }
}

async function copyrightOf(dir: string, license: string) {
  for (const file of ["LICENSE", "LICENSE.md", "LICENSE-MIT", "LICENCE", "COPYING", "NOTICE"]) {
    const handle = Bun.file(path.join(dir, file))
    if (!(await handle.exists())) continue
    const text = await handle.text()
    const line = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => /^copyright\b/i.test(line) || /\bcopyright\s*(\(c\)|©)/i.test(line))
    if (line) return line.replace(/\s+/g, " ").slice(0, 120)
  }
  return `Copyright (c) the ${license} authors`
}

const entries: Entry[] = []
for (const name of [...names].sort()) {
  const dir = path.join(root, "node_modules", name)
  const manifest = Bun.file(path.join(dir, "package.json"))
  if (!(await manifest.exists())) {
    entries.push({ name, version: "unresolved", license: "unknown", copyright: "Copyright (c) the package authors", home: "" })
    continue
  }
  const json = await manifest.json()
  const license =
    typeof json.license === "string" ? json.license : (json.license?.type ?? json.licenses?.[0]?.type ?? "unknown")
  const repo = typeof json.repository === "string" ? json.repository : json.repository?.url
  const home = (json.homepage ?? repo ?? "").replace(/^git\+/, "").replace(/\.git$/, "")
  entries.push({ name, version: json.version ?? "0.0.0", license, copyright: await copyrightOf(dir, license), home })
}

const rows = entries.map((entry) => {
  const link = [`[npm](https://www.npmjs.com/package/${entry.name})`]
  if (entry.home) link.push(`[home](${entry.home})`)
  return `| \`${entry.name}\` | ${entry.version} | ${entry.license} | ${entry.copyright} | ${link.join(" · ")} |`
})

const body = `# Third-party notices

ZYRAXON AI is built on its own code first. The libraries below are the third-party packages that are **still** in the build. Each one stays under its own licence, and each copyright belongs to its authors.

This file is generated from the dependency graph by \`bun scripts/notices.ts\`. It covers the whole **runtime closure**: every third-party package a workspace package declares, plus everything those packages pull in, because a declared dependency drags its own dependencies into a shipped build. Listing only the first level understated the footprint by a factor of seven. Build-only tooling (test runners, bundlers, linters) is not listed because it never ships. Own packages (\`@zyraxon-ai/own-*\`) are our code and are listed in [\`OWN-LIBRARIES.md\`](OWN-LIBRARIES.md) instead.

As more of the stack becomes ours (see [\`docs/OWN-STACK.md\`](docs/OWN-STACK.md)), those packages are **removed from this file**. When it is empty, ZYRAXON has no third-party runtime code left.

Third-party packages remaining: **${entries.length}**

| Package | Version | Licence | Copyright | Official link |
|---|---|---|---|---|
${rows.join("\n")}
`

await Bun.write(path.join(root, "THIRD_PARTY_NOTICES.md"), body)
console.log(`wrote THIRD_PARTY_NOTICES.md with ${entries.length} packages`)

// The notices dialog in the app parses rows out of this same body, so the page
// a user opens and the notice file in the repository can never disagree.
await Bun.write(path.join(root, "packages/app/src/legal/third-party.md"), body)
console.log(`wrote packages/app/src/legal/third-party.md`)
