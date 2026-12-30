// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, test } from "bun:test"
import { expect, sleep, startTestServer } from "../../testkit/src/index.ts"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import {
  CommandError,
  CommandExecutor,
  FileSystem,
  FileSystemError,
  HttpClient,
  HttpClientError,
  basename,
  dirname,
  extname,
  join,
  makeNodePlatform,
  normalize,
  parse,
  relative,
  resolve,
} from "@zyraxon-ai/own-platform-node-shared"

const dirs: string[] = []
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "own-platform-"))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe("path", () => {
  test("normalises, joins and resolves", () => {
    expect(normalize("/a//b/./c/../d")).toBe("/a/b/d")
    expect(normalize("a/../../b")).toBe("../b")
    expect(normalize("")).toBe(".")
    expect(join("/a", "b", "", "c")).toBe("/a/b/c")
    expect(resolve("a", "/b", "c")).toBe("/b/c")
    expect(relative("/a/b/c", "/a/d")).toBe("../../d")
    expect(relative("/a/b", "/a/b")).toBe(".")
  })

  test("parses names, extensions and directories", () => {
    expect(basename("/a/b/c.tar.gz")).toBe("c.tar.gz")
    expect(basename("/a/b/c.tar.gz", ".gz")).toBe("c.tar")
    expect(dirname("/a/b/c")).toBe("/a/b")
    expect(dirname("c")).toBe(".")
    expect(extname("/a/.hidden")).toBe("")
    expect(extname("/a/file.txt")).toBe(".txt")
    expect(parse("/a/b/file.txt")).toEqual({ root: "/", dir: "/a/b", base: "file.txt", ext: ".txt", name: "file" })
  })
})

describe("filesystem", () => {
  test("writes, reads, lists and removes files", async () => {
    const fs = new FileSystem()
    const dir = tempDir()
    await fs.mkdir(join(dir, "nested"))
    await fs.writeFile(join(dir, "nested", "a.txt"), "hello")
    await fs.writeJson(join(dir, "nested", "data.json"), { ok: true })
    expect(await fs.readFileString(join(dir, "nested", "a.txt"))).toBe("hello")
    expect(await fs.readJson<{ ok: boolean }>(join(dir, "nested", "data.json"))).toEqual({ ok: true })
    expect(await fs.exists(join(dir, "nested", "a.txt"))).toBe(true)
    expect(await fs.exists(join(dir, "missing"))).toBe(false)

    const info = await fs.stat(join(dir, "nested", "a.txt"))
    expect(info.isFile).toBe(true)
    expect(info.size).toBe(5)

    expect(await fs.readdir(join(dir, "nested"))).toEqual(["a.txt", "data.json"])
    expect((await fs.readDirectoryRecursive(dir)).length).toBe(2)

    await fs.copy(join(dir, "nested"), join(dir, "copy"))
    expect(await fs.readFileString(join(dir, "copy", "a.txt"))).toBe("hello")
    await fs.remove(join(dir, "copy"))
    expect(await fs.exists(join(dir, "copy"))).toBe(false)
  })

  test("throws typed errors for missing files and bad JSON", async () => {
    const fs = new FileSystem()
    const dir = tempDir()
    await fs.writeFile(join(dir, "bad.json"), "{not json")
    await expect(fs.readFile(join(dir, "nope"))).rejects.toThrow(FileSystemError)
    await expect(fs.readFile(join(dir, "nope"))).rejects.toMatchObject({ code: "ENOENT" })
    await expect(fs.readJson(join(dir, "bad.json"))).rejects.toMatchObject({ code: "EINVALID_JSON" })
  })

  test("watches directories for changes", async () => {
    const fs = new FileSystem()
    const dir = tempDir()
    const events: string[] = []
    const stop = fs.watch(dir, (event) => events.push(event.path))
    await fs.writeFile(join(dir, "watched.txt"), "x")
    const deadline = Date.now() + 2_000
    while (events.length === 0 && Date.now() < deadline) await sleep(20)
    stop()
    expect(events.some((path) => path.endsWith("watched.txt"))).toBe(true)
  })
})

describe("command executor", () => {
  test("captures stdout, stderr and exit codes", async () => {
    const executor = new CommandExecutor()
    const ok = await executor.exec(process.execPath, ["-e", "console.log('hi')"])
    expect(ok.exitCode).toBe(0)
    expect(ok.stdout.trim()).toBe("hi")

    const failing = await executor.exec(process.execPath, ["-e", "console.error('boom'); process.exit(3)"], {
      throwOnError: false,
    })
    expect(failing.exitCode).toBe(3)
    expect(failing.stderr).toContain("boom")

    await expect(executor.exec(process.execPath, ["-e", "process.exit(2)"])).rejects.toThrow(CommandError)
  })

  test("passes env, cwd and stdin", async () => {
    const executor = new CommandExecutor()
    // macOS answers /var/... for its temp directory but the child reports the
    // resolved /private/var/... it actually runs in, so compare real paths.
    const dir = realpathSync(tempDir())
    const result = await executor.exec(
      process.execPath,
      ["-e", "process.stdout.write(process.env.OWN_TEST + ':' + process.cwd())"],
      { env: { OWN_TEST: "value" }, cwd: dir },
    )
    expect(result.stdout).toBe(`value:${dir}`)
  })

  test("times out long running commands", async () => {
    const executor = new CommandExecutor()
    await expect(
      executor.exec(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { timeoutMs: 100 }),
    ).rejects.toMatchObject({ code: "COMMAND_TIMEOUT" })
  })

  test("streams stdout lines and reports the final result", async () => {
    const executor = new CommandExecutor()
    const lines: string[] = []
    const generator = executor.streamLines(process.execPath, ["-e", "for (let i = 0; i < 3; i++) console.log('line' + i)"])
    let next = await generator.next()
    while (!next.done) {
      lines.push(next.value)
      next = await generator.next()
    }
    expect(lines).toEqual(["line0", "line1", "line2"])
    expect(next.value.exitCode).toBe(0)
  })

  test("locates binaries on PATH", async () => {
    const executor = new CommandExecutor()
    expect(executor.which("definitely-not-a-real-binary-xyz")).toBeNull()

    const dir = tempDir()
    await new FileSystem().writeFile(join(dir, "own-tool"), "#!/bin/sh\nexit 0\n")
    const originalPath = process.env.PATH
    process.env.PATH = `${dir}:${originalPath ?? ""}`
    try {
      expect(executor.which("own-tool")).toBe(join(dir, "own-tool"))
    } finally {
      process.env.PATH = originalPath
    }
  })
})

describe("http client", () => {
  test("performs JSON requests with query parameters", async () => {
    const server = await startTestServer((request) => {
        const url = new URL(request.url)
        if (url.pathname === "/json") {
          return Response.json({ q: url.searchParams.get("q"), header: request.headers.get("x-test") })
        }
        if (url.pathname === "/echo") {
          return request.json().then((body) => Response.json({ body, method: request.method }))
        }
        return new Response("missing", { status: 404 })
    })
    const client = new HttpClient({ baseUrl: server.url, headers: { "x-test": "1" } })
    try {
      expect(await client.json<Record<string, unknown>>("/json", { query: { q: "hello" } })).toEqual({ q: "hello", header: "1" })
      expect(await client.json<Record<string, unknown>>("/echo", { body: { a: 1 } })).toEqual({ body: { a: 1 }, method: "POST" })
      await expect(client.json("/missing")).rejects.toThrow(HttpClientError)
    } finally {
      await server.close()
    }
  })

  test("retries retryable statuses and honours retry-after", async () => {
    let attempts = 0
    const client = new HttpClient({
      baseUrl: "https://example.test",
      retry: { maxAttempts: 3, baseDelayMs: 1 },
      fetch: (async () => {
        attempts++
        if (attempts === 1) return new Response("busy", { status: 429, headers: { "retry-after": "0" } })
        return Response.json({ ok: true })
      }) as unknown as typeof fetch,
    })
    expect(await client.json<Record<string, unknown>>("/x")).toEqual({ ok: true })
    expect(attempts).toBe(2)
  })

  test("fails after exhausting retries", async () => {
    let attempts = 0
    const client = new HttpClient({
      baseUrl: "https://example.test",
      retry: { maxAttempts: 2, baseDelayMs: 1 },
      fetch: (async () => {
        attempts++
        return new Response("nope", { status: 503 })
      }) as unknown as typeof fetch,
    })
    await expect(client.json("/x")).rejects.toMatchObject({ status: 503 })
    expect(attempts).toBe(2)
  })

  test("streams server-sent events", async () => {
    const server = await startTestServer(() => {
      const stream = new ReadableStream({
        start(controller) {
          const encoder = new TextEncoder()
          controller.enqueue(encoder.encode("data: one\n\n"))
          controller.enqueue(encoder.encode("data: two\n\n"))
          controller.close()
        },
      })
      return new Response(stream, { headers: { "content-type": "text/event-stream" } })
    })
    const client = new HttpClient({ baseUrl: server.url })
    try {
      const events: string[] = []
      for await (const data of client.sse("/events")) events.push(data)
      expect(events).toEqual(["one", "two"])
    } finally {
      await server.close()
    }
  })

  test("streams newline delimited JSON", async () => {
    const server = await startTestServer(() => {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"n":1}\n{"n":2}\n'))
          controller.close()
        },
      })
      return new Response(stream)
    })
    const client = new HttpClient({ baseUrl: server.url })
    try {
      const values: number[] = []
      for await (const value of client.ndjson<{ n: number }>("/ndjson")) values.push(value.n)
      expect(values).toEqual([1, 2])
    } finally {
      await server.close()
    }
  })

  test("rejects invalid JSON payloads", async () => {
    const client = new HttpClient({
      baseUrl: "https://example.test",
      fetch: (async () => new Response("{oops")) as unknown as typeof fetch,
    })
    await expect(client.json("/x")).rejects.toMatchObject({ code: "HTTP_INVALID_JSON" })
  })
})

describe("platform", () => {
  test("bundles the services", () => {
    const platform = makeNodePlatform()
    expect(platform.fs).toBeInstanceOf(FileSystem)
    expect(platform.http).toBeInstanceOf(HttpClient)
    expect(platform.command).toBeInstanceOf(CommandExecutor)
    expect(platform.cwd).toBe(process.cwd())
  })
})
