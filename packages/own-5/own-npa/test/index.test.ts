// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import npa, { NpaError, escapeName, resolve, unescapeName } from "../src/index.ts"
import type { AliasResult, GitResult } from "../src/index.ts"

let root: string

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "own-npa-"))
  mkdirSync(join(root, "local-pkg"))
  writeFileSync(join(root, "tarball.tgz"), "")
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

describe("registry specs", () => {
  test("bare names resolve to any version", () => {
    const result = npa("lodash", root)
    expect(result).toMatchObject({ type: "range", name: "lodash", rawSpec: "", fetchSpec: "*", saveSpec: "*" })
    expect(result.registry).toBe(true)
  })

  test("versions, ranges and tags", () => {
    expect(npa("lodash@4.17.21", root)).toMatchObject({ type: "version", fetchSpec: "4.17.21" })
    expect(npa("lodash@^4.17.0", root)).toMatchObject({ type: "range", fetchSpec: "^4.17.0" })
    expect(npa("lodash@~4.17", root)).toMatchObject({ type: "range" })
    expect(npa("lodash@latest", root)).toMatchObject({ type: "tag", fetchSpec: "latest" })
    expect(npa("lodash@next", root)).toMatchObject({ type: "tag", fetchSpec: "next" })
    expect(npa("lodash@*", root)).toMatchObject({ type: "range", fetchSpec: "*" })
  })

  test("scoped packages", () => {
    const result = npa("@scope/pkg@~1.2.0", root)
    expect(result).toMatchObject({ name: "@scope/pkg", escapedName: "@scope%2fpkg", type: "range" })
    expect(npa("@scope/pkg", root)).toMatchObject({ name: "@scope/pkg", type: "range", fetchSpec: "*" })
    expect(escapeName("@a/b")).toBe("@a%2fb")
    expect(unescapeName("@a%2fb")).toBe("@a/b")
  })

  test("resolve() accepts a separate name", () => {
    expect(resolve("pkg", "^1.0.0", root)).toMatchObject({ name: "pkg", raw: "pkg@^1.0.0", type: "range" })
  })
})

describe("git specs", () => {
  test("hosted shorthands", () => {
    const github = npa("github:user/repo#main", root) as GitResult
    expect(github.type).toBe("git")
    expect(github.gitCommittish).toBe("main")
    expect(github.gitRemote).toBe("git+ssh://git@github.com/user/repo.git")
    expect(github.hosted).toMatchObject({ type: "github", user: "user", project: "repo", committish: "main" })
    expect(github.hosted?.tarball).toBe("https://github.com/user/repo/archive/main.tar.gz")

    expect((npa("gitlab:group/project", root) as GitResult).hosted?.type).toBe("gitlab")
    expect((npa("bitbucket:team/repo", root) as GitResult).hosted?.type).toBe("bitbucket")
    expect((npa("gist:user/abc123", root) as GitResult).hosted?.type).toBe("gist")
  })

  test("shorthand user/repo defaults to GitHub", () => {
    const result = npa("user/repo", root) as GitResult
    expect(result.type).toBe("git")
    expect(result.gitRemote).toBe("git+ssh://git@github.com/user/repo.git")
    expect(result.hosted?.type).toBe("github")
  })

  test("git protocols and committish", () => {
    const ssh = npa("git+ssh://git@github.com/u/r.git#v1.0.0", root) as GitResult
    expect(ssh.type).toBe("git")
    expect(ssh.gitRemote).toBe("git+ssh://git@github.com/u/r.git")
    expect(ssh.gitCommittish).toBe("v1.0.0")
    expect(ssh.fetchSpec).toBe("git+ssh://git@github.com/u/r.git#v1.0.0")

    const range = npa("git://example.com/repo.git#v1.0.0..v2.0.0", root) as GitResult
    expect(range.gitRange).toBe("v1.0.0..v2.0.0")
    expect(range.hosted).toBeNull()
  })
})

describe("remote, file and alias specs", () => {
  test("tarball URLs", () => {
    expect(npa("https://example.com/pkg-1.0.0.tgz", root)).toMatchObject({
      type: "remote",
      fetchSpec: "https://example.com/pkg-1.0.0.tgz",
    })
    expect(npa("http://example.com/pkg.tar.gz", root)).toMatchObject({ type: "remote" })
  })

  test("files and directories", () => {
    const dir = npa("./local-pkg", root)
    expect(dir).toMatchObject({ type: "directory", fetchSpec: join(root, "local-pkg"), saveSpec: "file:./local-pkg" })
    const file = npa("file:./tarball.tgz", root)
    expect(file).toMatchObject({ type: "file", fetchSpec: join(root, "tarball.tgz") })
    expect(npa(`file:${join(root, "tarball.tgz")}`, root)).toMatchObject({ type: "file" })
  })

  test("npm aliases", () => {
    const alias = npa("alias-pkg@npm:real-pkg@^2.0.0", root) as AliasResult
    expect(alias.type).toBe("alias")
    expect(alias.name).toBe("alias-pkg")
    expect(alias.subSpec).toMatchObject({ name: "real-pkg", type: "range", fetchSpec: "^2.0.0" })
    expect(alias.fetchSpec).toBe("^2.0.0")
    expect(npa("npm:real-pkg@1.0.0", root)).toMatchObject({ type: "alias" })
  })

  test("workspace specs", () => {
    expect(npa("pkg@workspace:*", root)).toMatchObject({
      type: "workspace",
      name: "pkg",
      workspaceSpec: "*",
      fetchSpec: "*",
    })
  })
})

describe("errors", () => {
  test("rejects empty and non-string specs", () => {
    expect(() => npa("")).toThrow(NpaError)
    expect(() => npa("   ")).toThrow(NpaError)
    expect(() => npa(undefined as unknown as string)).toThrow(NpaError)
    expect(() => resolve("pkg", undefined as unknown as string)).toThrow(NpaError)
  })

  test("rejects nested aliases", () => {
    expect(() => npa("a@npm:b@npm:c@1")).toThrow(NpaError)
  })
})
