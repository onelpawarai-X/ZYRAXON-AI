// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { createServer, type Server } from "node:http"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Arborist, ArboristError, createTarball, integrityOf, nodeAncestors } from "../src/index.ts"
import type { Lockfile } from "../src/index.ts"

interface Pkg {
  name: string
  version: string
  dependencies?: Record<string, string>
}

const packages: Pkg[] = [
  { name: "a", version: "1.0.0", dependencies: { c: "^1.0.0", d: "^2.0.0" } },
  { name: "b", version: "1.0.0", dependencies: { c: "^1.0.0", d: "^1.0.0" } },
  { name: "c", version: "1.0.0" },
  { name: "c", version: "1.1.0" },
  { name: "d", version: "1.0.0" },
  { name: "d", version: "2.0.0" },
]

let root: string
let server: Server
let registry: string
const tarballs = new Map<string, Buffer>()
const integrity = new Map<string, string>()

function packumentFor(name: string): unknown {
  const versions: Record<string, unknown> = {}
  for (const pkg of packages.filter((candidate) => candidate.name === name)) {
    versions[pkg.version] = {
      name,
      version: pkg.version,
      dependencies: pkg.dependencies,
      dist: {
        tarball: `${registry}${name}/-/${name}-${pkg.version}.tgz`,
        integrity: integrity.get(`${name}@${pkg.version}`),
      },
    }
  }
  const sorted = Object.keys(versions).sort()
  return { name, "dist-tags": { latest: sorted[sorted.length - 1] }, versions }
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "own-arborist-"))
  for (const pkg of packages) {
    const tarball = createTarball({
      "package/package.json": JSON.stringify({
        name: pkg.name,
        version: pkg.version,
        dependencies: pkg.dependencies,
      }),
      "package/index.js": `module.exports = ${JSON.stringify(`${pkg.name}@${pkg.version}`)}\n`,
    })
    tarballs.set(`${pkg.name}@${pkg.version}`, tarball)
    integrity.set(`${pkg.name}@${pkg.version}`, integrityOf(tarball))
  }

  server = createServer((request, response) => {
    const url = request.url ?? ""
    const tarballMatch = /^\/([^/]+)\/-\/\1-(.+)\.tgz$/.exec(url)
    if (tarballMatch) {
      const tarball = tarballs.get(`${tarballMatch[1]}@${tarballMatch[2]}`)
      if (!tarball) {
        response.writeHead(404)
        response.end()
        return
      }
      response.writeHead(200, { "content-type": "application/octet-stream" })
      response.end(tarball)
      return
    }
    const name = url.replace(/^\//, "")
    if (packages.some((pkg) => pkg.name === name)) {
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify(packumentFor(name)))
      return
    }
    response.writeHead(404)
    response.end("not found")
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address() as { port: number }
  registry = `http://127.0.0.1:${address.port}/`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(root, { recursive: true, force: true })
})

function project(name: string, manifest: Record<string, unknown>): string {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0", ...manifest }))
  return dir
}

describe("ideal tree", () => {
  test("hoists shared dependencies and nests conflicts", async () => {
    const dir = project("hoist", { dependencies: { a: "^1.0.0", b: "^1.0.0" } })
    const arb = new Arborist({ path: dir, registry, cache: join(root, "cache-hoist") })
    await arb.buildIdealTree()

    const paths = [...arb.tree.keys()].sort()
    expect(paths).toEqual([
      "node_modules/a",
      "node_modules/b",
      "node_modules/b/node_modules/d",
      "node_modules/c",
      "node_modules/d",
    ])
    expect(arb.tree.get("node_modules/c")!.version).toBe("1.1.0")
    expect(arb.tree.get("node_modules/d")!.version).toBe("2.0.0")
    expect(arb.tree.get("node_modules/b/node_modules/d")!.version).toBe("1.0.0")
    expect(arb.metrics.deduped).toBeGreaterThan(0)
  })

  test("resolves dev and optional dependencies", async () => {
    const dir = project("devdeps", { devDependencies: { c: "^1.0.0" }, optionalDependencies: { ghost: "^1.0.0" } })
    const arb = new Arborist({ path: dir, registry, cache: join(root, "cache-dev") })
    await arb.buildIdealTree()
    expect(arb.tree.get("node_modules/c")!.dev).toBe(true)
    expect(arb.tree.has("node_modules/ghost")).toBe(false)
  })

  test("deduplicates identical ranges across the tree", async () => {
    const dir = project("dedupe", { dependencies: { a: "^1.0.0", b: "^1.0.0" } })
    const arb = new Arborist({ path: dir, registry, cache: join(root, "cache-dedupe") })
    await arb.buildIdealTree()
    const duplicates = arb.duplicates()
    expect(duplicates.has("d")).toBe(true)
    expect(duplicates.get("d")).toHaveLength(2)
    expect(duplicates.has("c")).toBe(false)
  })

  test("requires a package.json", () => {
    expect(() => new Arborist({ path: join(root, "nope") })).toThrow(ArboristError)
  })
})

describe("lockfile", () => {
  test("serialises and reloads a v3 lockfile", async () => {
    const dir = project("lock", { dependencies: { a: "^1.0.0" } })
    const arb = new Arborist({ path: dir, registry, cache: join(root, "cache-lock") })
    await arb.buildIdealTree()
    const lockfile = arb.toLockfile()
    expect(lockfile.lockfileVersion).toBe(3)
    expect(lockfile.packages[""]!.name).toBe("lock")
    expect(lockfile.packages["node_modules/a"]!.version).toBe("1.0.0")
    expect(lockfile.packages["node_modules/c"]!.integrity).toStartWith("sha512-")

    const saved = arb.saveLockfile()
    expect(existsSync(saved)).toBe(true)

    const reloaded = new Arborist({ path: dir, registry, cache: join(root, "cache-lock") }).loadVirtual()
    expect([...reloaded.tree.keys()].sort()).toEqual([...arb.tree.keys()].sort())
    expect(reloaded.tree.get("node_modules/c")!.version).toBe("1.1.0")
    expect(reloaded.diff(lockfile)).toEqual([])
  })

  test("diffs two lockfiles", async () => {
    const dir = project("diff", { dependencies: { a: "^1.0.0" } })
    const arb = new Arborist({ path: dir, registry, cache: join(root, "cache-diff") })
    await arb.buildIdealTree()
    const lockfile = arb.toLockfile()
    const changed = JSON.parse(JSON.stringify(lockfile)) as Lockfile
    changed.packages["node_modules/c"]!.version = "9.9.9"
    delete changed.packages["node_modules/a"]
    const diff = arb.diff(changed)
    expect(diff).toContainEqual({ path: "node_modules/a", name: "a", from: null, to: "1.0.0" })
    expect(diff).toContainEqual({ path: "node_modules/c", name: "c", from: "9.9.9", to: "1.1.0" })
  })

  test("collapses duplicate identical versions with dedupe()", () => {
    const dir = project("collapse", { dependencies: {} })
    const arb = new Arborist({ path: dir, registry })
    arb.loadVirtual({
      lockfileVersion: 3,
      packages: {
        "": { name: "collapse" },
        "node_modules/c": { name: "c", version: "1.0.0", integrity: "sha512-x" },
        "node_modules/a/node_modules/c": { name: "c", version: "1.0.0", integrity: "sha512-x" },
      },
    })
    expect(arb.dedupe()).toBe(1)
    expect(arb.tree.has("node_modules/a/node_modules/c")).toBe(false)
  })
})

describe("install", () => {
  test("extracts packages, writes a lockfile and reuses installed nodes", async () => {
    const dir = project("install", { dependencies: { a: "^1.0.0", b: "^1.0.0" } })
    const cache = join(root, "cache-install")
    const arb = new Arborist({ path: dir, registry, cache })
    const result = await arb.install()
    expect(result.extracted).toBe(5)
    expect(existsSync(join(dir, "node_modules/a/index.js"))).toBe(true)
    expect(readFileSync(join(dir, "node_modules/c/index.js"), "utf8")).toContain("c@1.1.0")
    expect(readFileSync(join(dir, "node_modules/b/node_modules/d/index.js"), "utf8")).toContain("d@1.0.0")
    expect(existsSync(join(dir, "node_modules/.package-lock.json"))).toBe(true)
    expect(JSON.parse(readFileSync(result.lockfile, "utf8")).lockfileVersion).toBe(3)

    const second = new Arborist({ path: dir, registry, cache })
    await second.buildIdealTree()
    const again = await second.reify()
    expect(again.extracted).toBe(0)
    expect(again.reused).toBe(5)
  })

  test("installs offline from a warm cache", async () => {
    const dir = project("offline", { dependencies: { a: "^1.0.0" } })
    const cache = join(root, "cache-offline")
    await new Arborist({ path: dir, registry, cache }).install()

    const offlineDir = project("offline2", { dependencies: { a: "^1.0.0" } })
    const offline = new Arborist({ path: offlineDir, registry, cache, offline: true })
    const result = await offline.install()
    expect(result.extracted).toBe(3)
    expect(offline.fetcher.metrics.requests).toBe(0)
  })

  test("fails on unknown non-optional packages", async () => {
    const dir = project("missing", { dependencies: { ghost: "^1.0.0" } })
    const arb = new Arborist({ path: dir, registry, cache: join(root, "cache-missing") })
    await expect(arb.buildIdealTree()).rejects.toMatchObject({ code: "E404" })
  })

  test("links workspace-style dependencies", async () => {
    const dir = project("linked", { dependencies: { local: "file:./local-pkg" } })
    mkdirSync(join(dir, "local-pkg"), { recursive: true })
    writeFileSync(join(dir, "local-pkg", "package.json"), JSON.stringify({ name: "local", version: "0.0.0" }))
    const arb = new Arborist({ path: dir, registry })
    await arb.buildIdealTree()
    expect(arb.tree.get("node_modules/local")!.link).toBe(true)
    const result = await arb.reify()
    expect(result.added).toBe(1)
    expect(existsSync(join(dir, "node_modules/local/package.json"))).toBe(true)
  })

  test("audits the installed tree", async () => {
    const dir = project("audit", { dependencies: { a: "^1.0.0" } })
    const arb = new Arborist({ path: dir, registry, cache: join(root, "cache-audit") })
    await arb.install()
    expect(arb.audit()).toEqual({ valid: 3, invalid: [] })

    writeFileSync(join(dir, "node_modules/c/package.json"), JSON.stringify({ name: "c", version: "0.0.1" }))
    const audit = arb.audit()
    expect(audit.invalid).toContainEqual({ path: "node_modules/c", reason: "version mismatch: 0.0.1" })
    rmSync(join(dir, "node_modules/a/package.json"))
    expect(arb.audit().invalid).toContainEqual({ path: "node_modules/a", reason: "missing" })
  })
})

describe("helpers", () => {
  test("nodeAncestors walks up the tree", () => {
    expect(nodeAncestors("node_modules/a")).toEqual(["", ""])
    expect(nodeAncestors("node_modules/a/node_modules/b")).toEqual(["node_modules/a", "", ""])
    expect(nodeAncestors("")).toEqual([""])
  })

  test("treeHash is stable and content sensitive", async () => {
    const dir = project("hash", { dependencies: { a: "^1.0.0" } })
    const arb = new Arborist({ path: dir, registry, cache: join(root, "cache-hash") })
    await arb.buildIdealTree()
    const first = arb.treeHash()
    expect(arb.treeHash()).toBe(first)
    expect(first).toMatch(/^[0-9a-f]{64}$/)
    arb.tree.delete("node_modules/c")
    expect(arb.treeHash()).not.toBe(first)
  })

  test("loadActual scans node_modules", async () => {
    const dir = project("actual", { dependencies: { a: "^1.0.0", b: "^1.0.0" } })
    await new Arborist({ path: dir, registry, cache: join(root, "cache-actual") }).install()
    const actual = new Arborist({ path: dir, registry }).loadActual()
    expect(actual.tree.get("node_modules/a")!.version).toBe("1.0.0")
    expect(actual.tree.get("node_modules/b/node_modules/d")!.version).toBe("1.0.0")
  })
})
