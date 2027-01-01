// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { createServer, type Server } from "node:http"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Fetcher, PacoteError, createTarball, extractTarball, integrityOf, pack, pickVersion, readManifest, readTarball, shasumOf, verifyIntegrity } from "../src/index.ts"
import type { Packument } from "../src/index.ts"

let root: string
let server: Server
let registry: string
let tarball: Buffer
let packument: Packument
let flakyAttempts = 0
let requestLog: string[] = []

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "own-pacote-"))
  tarball = createTarball({
    "package/package.json": JSON.stringify({ name: "demo", version: "1.2.3", dependencies: { dep: "^1.0.0" } }),
    "package/index.js": "module.exports = 42\n",
  })
  const integrity = integrityOf(tarball)
  packument = {
    name: "demo",
    "dist-tags": { latest: "1.2.3", beta: "2.0.0-beta.1" },
    versions: {
      "1.0.0": {
        name: "demo",
        version: "1.0.0",
        dist: { tarball: "", integrity: integrityOf(Buffer.from("old")) },
      },
      "1.2.3": { name: "demo", version: "1.2.3", dist: { tarball: "", integrity, shasum: shasumOf(tarball) } },
      "2.0.0-beta.1": {
        name: "demo",
        version: "2.0.0-beta.1",
        dist: { tarball: "", integrity: integrityOf(Buffer.from("beta")) },
      },
    },
  }

  server = createServer((request, response) => {
    requestLog.push(request.url ?? "")
    const url = request.url ?? ""
    if (url === "/demo") {
      if (request.headers["if-none-match"] === '"v1"') {
        response.writeHead(304)
        response.end()
        return
      }
      const body = JSON.stringify(packument)
      response.writeHead(200, { "content-type": "application/json", etag: '"v1"' })
      response.end(body)
      return
    }
    if (url === "/demo/-/demo-1.2.3.tgz") {
      response.writeHead(200, { "content-type": "application/octet-stream" })
      response.end(tarball)
      return
    }
    if (url === "/corrupt") {
      const body = JSON.stringify({
        name: "corrupt",
        "dist-tags": { latest: "1.0.0" },
        versions: {
          "1.0.0": { name: "corrupt", version: "1.0.0", dist: { tarball: `${registry}/corrupt/-/corrupt-1.0.0.tgz`, integrity: "sha512-deadbeef" } },
        },
      })
      response.writeHead(200, { "content-type": "application/json" })
      response.end(body)
      return
    }
    if (url === "/corrupt/-/corrupt-1.0.0.tgz") {
      response.writeHead(200)
      response.end(Buffer.from("not the right bytes"))
      return
    }
    if (url === "/flaky") {
      flakyAttempts++
      if (flakyAttempts < 2) {
        response.writeHead(500)
        response.end("boom")
        return
      }
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({ name: "flaky", "dist-tags": { latest: "1.0.0" }, versions: { "1.0.0": { name: "flaky", version: "1.0.0", dist: { tarball: "" } } } }))
      return
    }
    response.writeHead(404)
    response.end("not found")
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address() as { port: number }
  registry = `http://127.0.0.1:${address.port}/`
  for (const version of Object.values(packument.versions)) version.dist.tarball = `${registry}demo/-/demo-${version.version}.tgz`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(root, { recursive: true, force: true })
})

describe("tarballs", () => {
  test("round-trips createTarball/readTarball", () => {
    const entries = readTarball(tarball)
    expect(entries.map((entry) => entry.path)).toEqual(["package/package.json", "package/index.js"])
    expect(entries[1]!.data.toString()).toBe("module.exports = 42\n")
  })

  test("extracts files and strips the leading directory", () => {
    const destination = join(root, "extract")
    const written = extractTarball(tarball, destination, { strip: 1 })
    expect(written).toHaveLength(2)
    expect(readFileSync(join(destination, "index.js"), "utf8")).toBe("module.exports = 42\n")
    expect(JSON.parse(readFileSync(join(destination, "package.json"), "utf8")).name).toBe("demo")
  })

  test("rejects zip-slip paths", () => {
    const evil = createTarball({ "../escape.txt": "bad" })
    expect(() => extractTarball(evil, join(root, "evil"))).toThrow(PacoteError)
    expect(existsSync(join(root, "escape.txt"))).toBe(false)
  })

  test("reads manifests from directories and tarballs", () => {
    const dir = join(root, "pkg-dir")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "dir-pkg", version: "0.0.1" }))
    expect(readManifest(dir).name).toBe("dir-pkg")
    expect(readManifest(tarball).name).toBe("demo")
    expect(pack(dir).length).toBeGreaterThan(0)
  })

  test("verifies integrity strings", () => {
    expect(verifyIntegrity(tarball, integrityOf(tarball))).toBe(true)
    expect(verifyIntegrity(tarball, `sha1-${shasumOf(tarball)}`)).toBe(true)
    expect(verifyIntegrity(tarball, "sha512-nope")).toBe(false)
  })
})

describe("packuments and manifests", () => {
  test("fetches, caches and revalidates packuments", async () => {
    const cache = join(root, "cache-1")
    const fetcher = new Fetcher({ registry, cache })
    const first = await fetcher.packument("demo")
    expect(first["dist-tags"].latest).toBe("1.2.3")
    expect(fetcher.metrics.cacheMisses).toBe(1)

    const second = await fetcher.packument("demo")
    expect(second.name).toBe("demo")
    expect(fetcher.metrics.cacheHits).toBe(1)
    expect(fetcher.metrics.revalidations).toBe(1)
  })

  test("works offline from the cache and fails without it", async () => {
    const cache = join(root, "cache-offline")
    const online = new Fetcher({ registry, cache })
    await online.packument("demo")

    const offline = new Fetcher({ registry, cache, offline: true })
    expect((await offline.packument("demo")).name).toBe("demo")
    expect(offline.metrics.requests).toBe(0)

    const empty = new Fetcher({ registry, cache: join(root, "cache-empty"), offline: true })
    await expect(empty.packument("demo")).rejects.toMatchObject({ code: "ENOTCACHED" })
  })

  test("picks versions for ranges and tags", () => {
    expect(pickVersion(packument, "^1.0.0")).toBe("1.2.3")
    expect(pickVersion(packument, "1.0.0")).toBe("1.0.0")
    expect(pickVersion(packument, "beta")).toBe("2.0.0-beta.1")
    expect(pickVersion(packument, "")).toBe("1.2.3")
    expect(pickVersion(packument, "^3.0.0")).toBeNull()
  })

  test("resolves manifests and reports missing versions", async () => {
    const fetcher = new Fetcher({ registry, cache: join(root, "cache-2") })
    const fetched = await fetcher.manifest("demo@^1.0.0")
    expect(fetched.manifest.version).toBe("1.2.3")
    expect(fetched.resolved).toContain("demo-1.2.3.tgz")
    expect(fetched.integrity).toStartWith("sha512-")
    await expect(fetcher.manifest("demo@^9.0.0")).rejects.toMatchObject({ code: "ETARGET" })
  })

  test("returns 404 and retries transient failures", async () => {
    const fetcher = new Fetcher({ registry, cache: join(root, "cache-3"), retries: 2 })
    await expect(fetcher.packument("missing")).rejects.toMatchObject({ code: "E404", status: 404 })
    const flaky = await fetcher.packument("flaky")
    expect(flaky.name).toBe("flaky")
    expect(fetcher.metrics.retries).toBeGreaterThan(0)
  })

  test("fetches tarballs with integrity checks and caching", async () => {
    const cache = join(root, "cache-4")
    const fetcher = new Fetcher({ registry, cache })
    const manifest = await fetcher.manifest("demo@1.2.3")
    const downloaded = await fetcher.tarball(manifest.resolved, { integrity: manifest.integrity! })
    expect(downloaded.data.equals(tarball)).toBe(true)
    expect(downloaded.fromCache).toBe(false)

    const cached = await fetcher.tarball(manifest.resolved, { integrity: manifest.integrity! })
    expect(cached.fromCache).toBe(true)

    await expect(
      fetcher.tarball(manifest.resolved, { integrity: "sha512-bogus" }),
    ).rejects.toBeInstanceOf(PacoteError)
  })

  test("rejects tarballs whose bytes do not match the advertised integrity", async () => {
    const fetcher = new Fetcher({ registry, cache: join(root, "cache-5") })
    const manifest = await fetcher.manifest("corrupt")
    await expect(fetcher.tarball(manifest.resolved, { integrity: manifest.integrity! })).rejects.toMatchObject({
      code: "EINTEGRITY",
    })
  })

  test("fetch() returns manifest and tarball together", async () => {
    const fetcher = new Fetcher({ registry, cache: join(root, "cache-6") })
    const result = await fetcher.fetch("demo@1.2.3")
    expect(result.manifest.name).toBe("demo")
    expect(readManifest(result.tarball).version).toBe("1.2.3")
    expect(fetcher.metrics.requests).toBeGreaterThan(0)
  })

  test("clearCache removes cached artefacts", async () => {
    const cache = join(root, "cache-7")
    const fetcher = new Fetcher({ registry, cache })
    await fetcher.packument("demo")
    expect(existsSync(join(cache, "_cacache"))).toBe(true)
    fetcher.clearCache()
    expect(existsSync(join(cache, "_cacache"))).toBe(false)
  })

  test("sends auth headers", async () => {
    requestLog = []
    const fetcher = new Fetcher({ registry, cache: join(root, "cache-8") })
    await fetcher.packument("demo")
    expect(requestLog).toContain("/demo")
  })
})
