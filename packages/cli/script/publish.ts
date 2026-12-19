#!/usr/bin/env bun
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { $ } from "bun"
import pkg from "../package.json"
import { Script } from "@zyraxon-ai/script"
import { fileURLToPath } from "url"

const dir = fileURLToPath(new URL("..", import.meta.url))
process.chdir(dir)
const dryRun = process.env.ZYRAXON_NPM_DRY_RUN === "1"

async function published(name: string, version: string) {
  if (dryRun) return false
  return (await $`npm view ${name}@${version} version`.nothrow()).exitCode === 0
}

async function publish(dir: string, name: string, version: string) {
  if (process.platform !== "win32") await $`chmod -R 755 .`.cwd(dir)
  if (await published(name, version)) return console.log(`already published ${name}@${version}`)
  await $`bun pm pack`.cwd(dir)
  if (dryRun) return console.log(`dry run: packed ${name}@${version}`)
  await $`npm publish *.tgz --access public --tag ${Script.channel}`.cwd(dir)
}

const binaries: Record<string, string> = {}
for (const filepath of new Bun.Glob("*/package.json").scanSync({ cwd: "./dist" })) {
  const item = await Bun.file(`./dist/${filepath}`).json()
  binaries[item.name] = item.version
}
console.log("binaries", binaries)
const version = Object.values(binaries)[0]

await $`mkdir -p ./dist/${pkg.name}/bin`
await $`cp ./bin/zyraxon.cjs ./dist/${pkg.name}/bin/zyraxon`
await Bun.file(`./dist/${pkg.name}/package.json`).write(
  JSON.stringify(
    {
      name: pkg.name,
      bin: { zyraxon: "./bin/zyraxon" },
      version,
      license: pkg.license,
      repository: { type: "git", url: "git+https://github.com/onelpawarai-X/ZYRAXON-AI.git" },
      os: ["darwin", "linux", "win32"],
      cpu: ["arm64", "x64"],
      optionalDependencies: binaries,
    },
    null,
    2,
  ),
)

await Promise.all(
  Object.entries(binaries).map(([name, version]) =>
    publish(`./dist/${name.replace("@zyraxon-ai/", "")}`, name, version),
  ),
)
await publish(`./dist/${pkg.name}`, pkg.name, version)
