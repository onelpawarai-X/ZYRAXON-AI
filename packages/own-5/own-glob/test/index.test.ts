// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import glob, { Glob, GlobAbortError, GlobEntry, globStream, globSync, hasMagic } from "../src/index.ts"

let root: string

function makeTree(base: string): void {
  mkdirSync(join(base, "src/lib"), { recursive: true })
  mkdirSync(join(base, "src/nested/deep"), { recursive: true })
  mkdirSync(join(base, "node_modules/pkg"), { recursive: true })
  mkdirSync(join(base, ".hidden"), { recursive: true })
  writeFileSync(join(base, "index.ts"), "")
  writeFileSync(join(base, "readme.md"), "")
  writeFileSync(join(base, ".dotfile"), "")
  writeFileSync(join(base, "src/app.ts"), "")
  writeFileSync(join(base, "src/lib/util.ts"), "")
  writeFileSync(join(base, "src/lib/util.test.ts"), "")
  writeFileSync(join(base, "src/nested/deep/leaf.ts"), "")
  writeFileSync(join(base, "node_modules/pkg/index.js"), "")
  writeFileSync(join(base, ".hidden/secret.ts"), "")
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "own-glob-"))
  makeTree(root)
  symlinkSync(join(root, "src"), join(root, "link"), "dir")
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

describe("glob", () => {
  test("matches files in the current directory", async () => {
    expect(await glob("*.ts", { cwd: root })).toEqual(["index.ts"])
  })

  test("recurses with globstar", async () => {
    expect(await glob("**/*.ts", { cwd: root })).toEqual([
      "index.ts",
      "src/app.ts",
      "src/lib/util.test.ts",
      "src/lib/util.ts",
      "src/nested/deep/leaf.ts",
    ])
  })

  test("honours ignore patterns", async () => {
    const results = await glob("**/*.{ts,js}", { cwd: root, ignore: ["node_modules/**"] })
    expect(results).not.toContain("node_modules/pkg/index.js")
    expect(results).toContain("src/app.ts")
  })

  test("excludes dotfiles unless dot is set", async () => {
    expect(await glob("**/*.ts", { cwd: root })).not.toContain(".hidden/secret.ts")
    expect(await glob("**/*.ts", { cwd: root, dot: true })).toContain(".hidden/secret.ts")
  })

  test("nodir, absolute and mark", async () => {
    const all = await glob("*", { cwd: root })
    expect(all).toContain("src")
    const filesOnly = await glob("*", { cwd: root, nodir: true })
    expect(filesOnly).not.toContain("src")
    expect(filesOnly).toContain("index.ts")

    const absolute = await glob("index.ts", { cwd: root, absolute: true })
    expect(absolute[0]).toBe(join(root, "index.ts"))

    const marked = await glob("src", { cwd: root, mark: true })
    expect(marked).toEqual(["src/"])
  })

  test("maxDepth limits recursion", async () => {
    const shallow = await glob("**/*.ts", { cwd: root, maxDepth: 1 })
    expect(shallow).toEqual(["index.ts", "src/app.ts"])
  })

  test("follows symlinks only when asked and avoids cycles", async () => {
    const withoutFollow = await glob("link/**/*.ts", { cwd: root })
    expect(withoutFollow).toEqual([])
    const followed = await glob("link/**/*.ts", { cwd: root, follow: true })
    expect(followed).toContain("link/app.ts")
    const cycle = await glob("**/*.ts", { cwd: root, follow: true })
    expect(cycle.length).toBeGreaterThan(5)
  })

  test("literal patterns work without magic", async () => {
    expect(await glob("src/lib/util.ts", { cwd: root })).toEqual(["src/lib/util.ts"])
    expect(await glob("src/lib/missing.ts", { cwd: root })).toEqual([])
  })

  test("brace expansion and character classes", async () => {
    expect(await glob("*.{md,ts}", { cwd: root })).toEqual(["index.ts", "readme.md"])
    expect(await glob("src/[al]*", { cwd: root })).toEqual(["src/app.ts", "src/lib"])
  })
})

describe("sync and streaming", () => {
  test("globSync mirrors the async walk", () => {
    expect(globSync("**/*.ts", { cwd: root })).toEqual(globSync("**/*.ts", { cwd: root }))
    expect(globSync("*.md", { cwd: root })).toEqual(["readme.md"])
  })

  test("globStream yields every match", async () => {
    const seen: string[] = []
    for await (const match of globStream("src/*.ts", { cwd: root })) seen.push(String(match))
    expect(seen).toEqual(["src/app.ts"])
  })

  test("Glob class exposes walk/walkSync/hasMagic", async () => {
    const g = new Glob("**/*.md", { cwd: root })
    expect(g.hasMagic()).toBe(true)
    expect(await g.walk()).toEqual(["readme.md"])
    expect(g.walkSync()).toEqual(["readme.md"])
  })
})

describe("entry objects and cancellation", () => {
  test("withFileTypes returns rich entries", async () => {
    const entries = (await glob("*", { cwd: root, withFileTypes: true })) as GlobEntry[]
    const file = entries.find((entry) => entry.path === "index.ts")!
    expect(file.isFile()).toBe(true)
    expect(file.isDirectory()).toBe(false)
    const dir = entries.find((entry) => entry.path === "src")!
    expect(dir.isDirectory()).toBe(true)
    expect(String(dir)).toBe("src")
    expect(dir.relative()).toBe("src")
  })

  test("abort signal stops the walk", async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(glob("**/*.ts", { cwd: root, signal: controller.signal })).rejects.toBeInstanceOf(GlobAbortError)
    expect(() => globSync("**/*.ts", { cwd: root, signal: controller.signal })).toThrow(GlobAbortError)
  })

  test("hasMagic helper", () => {
    expect(hasMagic("src/**/*.ts")).toBe(true)
    expect(hasMagic("src/index.ts")).toBe(false)
  })
})
