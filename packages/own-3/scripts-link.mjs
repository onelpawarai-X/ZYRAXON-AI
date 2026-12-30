#!/usr/bin/env node
// Copyright (c) 2026 onelpawarai. All rights reserved.

// Creates the intra-group workspace links bun/npm would normally install.
// `bun install` does this automatically once packages/own-3/* is in the root
// workspace list; this script keeps the suites runnable from a bare worktree.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { join, relative } from "node:path"

const root = import.meta.dirname
const packages = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "package.json")))
  .map((entry) => entry.name)

for (const name of packages) {
  const manifest = JSON.parse(readFileSync(join(root, name, "package.json"), "utf8"))
  const declared = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter((dep) => dep.startsWith("@zyraxon-ai/own-"))
  const target = join(root, name, "node_modules", "@zyraxon-ai")
  rmSync(join(root, name, "node_modules"), { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  // Link every sibling so typecheck and tests resolve regardless of hoisting.
  for (const sibling of packages) {
    if (sibling === name) continue
    symlinkSync(relative(target, join(root, sibling)), join(target, sibling), "dir")
  }
  for (const dep of declared) {
    if (!packages.includes(dep.slice("@zyraxon-ai/".length))) continue
  }
}
// Group-level links so ad-hoc scripts and cross-package tests resolve too.
const groupTarget = join(root, "node_modules", "@zyraxon-ai")
rmSync(join(root, "node_modules"), { recursive: true, force: true })
mkdirSync(groupTarget, { recursive: true })
for (const name of packages) symlinkSync(relative(groupTarget, join(root, name)), join(groupTarget, name), "dir")

process.stdout.write(`linked ${packages.length} packages\n`)
