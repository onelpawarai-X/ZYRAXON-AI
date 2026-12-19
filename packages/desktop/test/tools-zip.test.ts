// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import { extractZip, writeZip } from "../src/main/tools/zip"

const root = await mkdtemp(path.join(tmpdir(), "zyraxon-zip-"))

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

test("a round trip preserves bytes, the executable bit and empty files", async () => {
  const source = path.join(root, "source")
  await mkdir(path.join(source, "browsers", "chromium"), { recursive: true })

  const script = path.join(source, "run.sh")
  await writeFile(script, "#!/bin/sh\necho hello\n")
  await chmod(script, 0o755)

  const data = path.join(source, "browsers", "chromium", "chrome")
  await writeFile(data, Buffer.from([0, 1, 2, 3, 250, 251, 252, 253]))
  await chmod(data, 0o755)

  const text = path.join(source, "package.json")
  await writeFile(text, JSON.stringify({ name: "pack" }))

  const empty = path.join(source, "empty.txt")
  await writeFile(empty, "")

  const archive = path.join(root, "pack.zip")
  await writeZip(archive, [
    { name: "run.sh", file: script },
    { name: "browsers/chromium/chrome", file: data },
    { name: "package.json", file: text },
    { name: "empty.txt", file: empty },
  ])

  const target = path.join(root, "target")
  await extractZip(archive, target)

  expect(await readFile(path.join(target, "run.sh"), "utf8")).toBe("#!/bin/sh\necho hello\n")
  expect([...(await readFile(path.join(target, "browsers", "chromium", "chrome")))]).toEqual([
    0, 1, 2, 3, 250, 251, 252, 253,
  ])
  expect(JSON.parse(await readFile(path.join(target, "package.json"), "utf8"))).toEqual({ name: "pack" })
  expect((await stat(path.join(target, "empty.txt"))).size).toBe(0)

  expect((await stat(path.join(target, "run.sh"))).mode & 0o777).toBe(0o755)
  expect((await stat(path.join(target, "browsers", "chromium", "chrome"))).mode & 0o777).toBe(0o755)
  expect((await stat(path.join(target, "package.json"))).mode & 0o111).toBe(0)
})

test("a corrupted archive is rejected instead of extracting wrong bytes", async () => {
  const source = path.join(root, "corrupt-source")
  await mkdir(source, { recursive: true })
  const file = path.join(source, "payload.txt")
  await writeFile(file, "x".repeat(4096))

  const archive = path.join(root, "corrupt.zip")
  await writeZip(archive, [{ name: "payload.txt", file }])

  const bytes = await readFile(archive)
  const nameAt = bytes.indexOf(Buffer.from("payload.txt", "utf8"))
  const dataAt = nameAt + "payload.txt".length
  bytes[dataAt + 16] ^= 0xff
  await writeFile(archive, bytes)

  await expect(extractZip(archive, path.join(root, "corrupt-target"))).rejects.toThrow()
})
