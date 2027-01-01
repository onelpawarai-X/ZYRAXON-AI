#!/usr/bin/env bun
// Copyright (c) 2027 onelpawarai. All rights reserved.


import { Script } from "@zyraxon-ai/script"
import { $ } from "bun"
import { fileURLToPath } from "url"

// The test workflow sets ZYRAXON_NPM_DRY_RUN=1 to build every tarball without
// uploading one. npm_config_dry_run reaches the publish scripts this file
// spawns, so their own `npm publish` calls stay dry as well.
const dryRun = process.env.ZYRAXON_NPM_DRY_RUN === "1"
if (dryRun) process.env.npm_config_dry_run = "1"

console.log(dryRun ? "=== publishing (dry run, nothing is uploaded) ===\n" : "=== publishing ===\n")

const dir = fileURLToPath(new URL("..", import.meta.url))
process.chdir(dir)
const tag = `v${Script.version}`

const pkgjsons = await Array.fromAsync(
  new Bun.Glob("**/package.json").scan({
    absolute: true,
  }),
).then((arr) => arr.filter((x) => !x.includes("node_modules") && !x.includes("dist")))

async function prepareReleaseFiles() {
  for (const file of pkgjsons) {
    let pkg = await Bun.file(file).text()
    pkg = pkg.replaceAll(/"version": "[^"]+"/g, `"version": "${Script.version}"`)
    console.log("updated:", file)
    await Bun.file(file).write(pkg)
  }

  await $`bun install`
  await $`bun ./packages/sdk/js/script/build.ts`
}

if (Script.release && !Script.preview) {
  await $`git fetch origin --tags`
  await $`git switch --detach`
}

await prepareReleaseFiles()

console.log("\n=== cli ===\n")
await $`bun ./packages/zyraxon/script/publish.ts`

console.log("\n=== preview cli ===\n")
await $`bun ./packages/cli/script/publish.ts`

console.log("\n=== sdk ===\n")
await $`bun ./packages/sdk/js/script/publish.ts`

console.log("\n=== plugin ===\n")
await $`bun ./packages/plugin/script/publish.ts`

console.log("\n=== ui ===\n")
await $`bun ./packages/ui/script/publish.ts`

console.log("\n=== libraries ===\n")
for (const dir of [
  "packages/core",
  "packages/client",
  "packages/llm",
  "packages/protocol",
  "packages/schema",
  "packages/server",
  "packages/sdk-next",
  "packages/effect-drizzle-sqlite",
  "packages/effect-sqlite-node",
  "packages/http-recorder",
]) {
  const pkg = await Bun.file(`${dir}/package.json`).json()
  // A version already on the registry is not an error: a release that failed
  // after publishing half its packages must be re-runnable, and npm refuses to
  // overwrite a published version.
  const seen = await $`npm view ${pkg.name}@${pkg.version} version`.nothrow().quiet()
  if (seen.exitCode === 0) {
    console.log(`already published ${pkg.name}@${pkg.version}`)
    continue
  }
  await $`npm ${["publish", "--access", "public", "--tag", Script.channel, ...(dryRun ? ["--dry-run"] : [])]}`.cwd(dir)
}

if (Script.release) {
  await $`bun ./packages/desktop/scripts/finalize-latest-json.ts`
  await $`bun ./packages/desktop/scripts/finalize-latest-yml.ts`
}

if (Script.release && !Script.preview) {
  await $`git commit -am "release: ${tag}"`
  await $`git tag -d ${tag}`.nothrow()
  await $`git tag ${tag}`
  await $`git push origin refs/tags/${tag} --force-with-lease --no-verify`
  await new Promise((resolve) => setTimeout(resolve, 5_000))
  await $`git fetch origin`
  await $`git checkout -B dev origin/dev`
  await prepareReleaseFiles()
  await $`git commit -am "sync release versions for ${tag}"`
  await $`git push origin HEAD:dev --no-verify`
}

if (Script.release) {
  await $`gh release edit ${tag} --draft=false --repo ${process.env.GH_REPO}`
}
