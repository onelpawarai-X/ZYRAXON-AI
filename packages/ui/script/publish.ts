#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.


import { Script } from "@zyraxon-ai/script"
import { $ } from "bun"
import { rm } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { pack } from "./pack"

process.chdir(fileURLToPath(new URL("..", import.meta.url)))
const dryRun = process.env.ZYRAXON_NPM_DRY_RUN === "1"

const pkg = (await Bun.file("package.json").json()) as {
  name: string
  version: string
  scripts?: Record<string, string>
}
const tarball = `${pkg.name.replace("@", "").replace("/", "-")}-${pkg.version}.tgz`

if (!dryRun && (await $`npm view ${pkg.name}@${pkg.version} version`.nothrow()).exitCode === 0) {
  console.log(`already published ${pkg.name}@${pkg.version}`)
  process.exit(0)
}

try {
  await $`bun run typecheck`
  if (pkg.scripts?.test) await $`bun run test`
  await pack()
  if (dryRun) console.log(`dry run: packed ${tarball}`)
  else await $`npm publish ${tarball} --access public --tag ${Script.channel}`
} finally {
  if (!dryRun) await rm(tarball, { force: true })
}
