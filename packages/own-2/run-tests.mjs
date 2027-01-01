#!/usr/bin/env node
// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Typechecks and tests every `own-2` package under Bun or Node.
 *
 *   bun packages/own-2/run-tests.mjs
 *   node packages/own-2/run-tests.mjs
 *
 * Exit code is non-zero when any package fails typecheck or has a failing test,
 * so the script can be used directly in CI. Node runs the suites through the
 * repository `bun:test` shim because the packages are written against `bun:test`.
 */
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"

const root = import.meta.dirname
const isBun = typeof globalThis.Bun !== "undefined"
const tsgo = join(root, "..", "..", "node_modules", ".bin", "tsgo")

const packages = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "tsconfig.json")))
  .map((entry) => entry.name)
  .sort()

const failures = []
let tests = 0

for (const name of packages) {
  const cwd = join(root, name)
  const typecheck = spawnSync(tsgo, ["--noEmit", "-p", "tsconfig.json"], { cwd, encoding: "utf8" })
  if (typecheck.status !== 0) {
    failures.push(`${name} (typecheck)`)
    process.stdout.write(`✖ ${name} typecheck\n${typecheck.stdout}${typecheck.stderr}`)
    continue
  }
  if (!existsSync(join(cwd, "test"))) {
    process.stdout.write(`✔ ${name} typecheck (no tests)\n`)
    continue
  }

  const command = isBun ? "bun" : process.execPath
  const args = isBun
    ? ["test"]
    : [
        "--import",
        join(root, "..", "..", "scripts", "node-test", "loader.mjs"),
        "--experimental-transform-types",
        "--test",
        "--test-force-exit",
        "test/**/*.test.ts",
      ]
  const result = spawnSync(command, args, { cwd, encoding: "utf8" })
  const output = `${result.stdout}${result.stderr}`
  const passed = Number(/^ℹ pass (\d+)$/m.exec(output)?.[1] ?? 0)
  const failed = Number(/^ℹ fail (\d+)$/m.exec(output)?.[1] ?? 0)
  tests += passed
  if (result.status !== 0 || failed > 0) {
    failures.push(`${name} (${failed} failing test${failed === 1 ? "" : "s"})`)
    process.stdout.write(`✖ ${name} tests\n${output}`)
  } else {
    process.stdout.write(`✔ ${name} typecheck + ${passed} tests\n`)
  }
}

process.stdout.write(`\n${packages.length - failures.length}/${packages.length} packages green, ${tests} tests passed\n`)
if (failures.length > 0) {
  process.stdout.write(`failures:\n${failures.map((item) => `  - ${item}`).join("\n")}\n`)
  process.exit(1)
}
