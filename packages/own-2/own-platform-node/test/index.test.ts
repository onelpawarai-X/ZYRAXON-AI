// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, test } from "bun:test"
import { expect } from "../../testkit/src/index.ts"
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { HttpError, HttpServer, NodeRuntime, NodeTerminal, makeHttpServer, makeNodeRuntime } from "@zyraxon-ai/own-platform-node"

const dirs: string[] = []
function tempDir() {
  const dir = mkdtempSync(`${tmpdir()}/own-platform-node-`)
  dirs.push(dir)
  return dir
}

/** Arguments that let the current runtime execute a TypeScript entrypoint. */
function runtimeArgs(script: string): string[] {
  if (typeof (globalThis as { Bun?: unknown }).Bun !== "undefined") return [script]
  const loader = new URL("../../../../scripts/node-test/loader.mjs", import.meta.url).href
  return ["--experimental-transform-types", "--import", loader, script]
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe("runtime", () => {
  test("runs handlers in reverse order and reports the exit code", async () => {
    const order: string[] = []
    let exitCode: number | undefined
    const runtime = new NodeRuntime({ signals: [], exit: (code) => {
      exitCode = code
    } })
    runtime.onShutdown(() => {
      order.push("first")
    })
    runtime.onShutdown(() => {
      order.push("second")
    })
    await runtime.shutdown("manual", 0)
    expect(order).toEqual(["second", "first"])
    expect(exitCode).toBe(0)
    expect(runtime.isShuttingDown).toBe(true)
  })

  test("maps program failures to exit code 1", async () => {
    let exitCode: number | undefined
    const runtime = new NodeRuntime({ signals: [], exit: (code) => {
      exitCode = code
    }, log: () => {} })
    const result = await runtime.runMain(() => {
      throw new Error("boom")
    })
    expect(result).toBeUndefined()
    expect(exitCode).toBe(1)
  })

  test("returns program results and shuts down afterwards", async () => {
    const calls: string[] = []
    const runtime = makeNodeRuntime({ signals: [], exit: () => {
      calls.push("exit")
    }, log: () => {} })
    runtime.onShutdown(() => {
      calls.push("shutdown")
    })
    expect(await runtime.runMain(() => 42)).toBe(42)
    expect(calls).toEqual(["shutdown", "exit"])
  })

  test("installs and removes process signal listeners", () => {
    const runtime = new NodeRuntime({ signals: ["SIGHUP"], exit: () => {}, log: () => {} })
    const before = process.listenerCount("SIGHUP")
    runtime.install()
    expect(process.listenerCount("SIGHUP")).toBe(before + 1)
    runtime.uninstall()
    expect(process.listenerCount("SIGHUP")).toBe(before)
  })

  test("handles a real SIGTERM in a child process", async () => {
    const dir = tempDir()
    const script = `${dir}/app.ts`
    writeFileSync(
      script,
      `import { NodeRuntime } from ${JSON.stringify(pathToFileURL(`${process.cwd()}/src/index.ts`).href)}
const runtime = new NodeRuntime({ signals: ["SIGTERM"], shutdownTimeoutMs: 1000 })
runtime.onShutdown(() => { console.log("graceful") })
runtime.install()
console.log("ready")
setInterval(() => {}, 1000)
await runtime.keepAlive()
`,
    )
    const child = spawn(process.execPath, runtimeArgs(script), { cwd: dir, stdio: ["ignore", "pipe", "pipe"] })
    const decoder = new TextDecoder()
    let buffer = ""
    let ready!: () => void
    const sawReady = new Promise<void>((resolve) => (ready = resolve))
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += decoder.decode(chunk, { stream: true })
      if (buffer.includes("ready")) ready()
    })
    await Promise.race([sawReady, new Promise((_, reject) => setTimeout(() => reject(new Error("child never became ready")), 10_000))])
    child.kill("SIGTERM")
    const exitCode = await new Promise<number | null>((resolve) => child.once("close", resolve))
    expect(buffer).toContain("graceful")
    expect(exitCode).toBe(0)
  }, 20_000)
})

describe("http server", () => {
  test("routes requests with params, query and JSON bodies", async () => {
    const server = makeHttpServer()
    const calls: string[] = []
    server.use(async (request, next) => {
      calls.push(request.path)
      const response = await next()
      return new Response(response.body, { status: response.status, headers: { ...Object.fromEntries(response.headers), "x-trace": "1" } })
    })
    server.get("/health", () => Response.json({ ok: true }))
    server.get("/users/:id", (request) => Response.json({ id: request.params.id, q: request.query.q ?? null }))
    server.post("/users", async (request) => {
      const body = (await request.body()) as { name: string }
      return Response.json({ created: body.name }, { status: 201 })
    })
    server.get("/boom", () => {
      throw new HttpError(418, "teapot", "TEAPOT")
    })

    const { url } = await server.listen()
    try {
      const health = await fetch(`${url}/health`)
      expect(health.headers.get("x-trace")).toBe("1")
      expect(await health.json()).toEqual({ ok: true })

      expect(await (await fetch(`${url}/users/42?q=hi`)).json()).toEqual({ id: "42", q: "hi" })
      const created = await fetch(`${url}/users`, { method: "POST", body: JSON.stringify({ name: "Ada" }) })
      expect(created.status).toBe(201)
      expect(await created.json()).toEqual({ created: "Ada" })

      const missing = await fetch(`${url}/nope`)
      expect(missing.status).toBe(404)
      expect(await missing.json()).toEqual({ error: { code: "NOT_FOUND", message: "no route for GET /nope" } })

      const teapot = await fetch(`${url}/boom`)
      expect(teapot.status).toBe(418)
      expect(calls).toEqual(["/health", "/users/42", "/users", "/nope", "/boom"])
    } finally {
      await server.stop(true)
    }
  })

  test("maps unexpected errors to 500 responses", async () => {
    const server = new HttpServer()
    server.get("/fail", () => {
      throw new Error("unexpected")
    })
    const { url } = await server.listen()
    try {
      const response = await fetch(`${url}/fail`)
      expect(response.status).toBe(500)
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe("INTERNAL")
    } finally {
      await server.stop(true)
    }
  })

  test("stops accepting connections", async () => {
    const server = new HttpServer()
    server.get("/", () => new Response("ok"))
    const { url } = await server.listen()
    expect(await (await fetch(url)).text()).toBe("ok")
    await server.stop(true)
    await expect(fetch(url)).rejects.toThrow()
  })
})

describe("terminal", () => {
  test("captures stdout, stderr and exit codes", async () => {
    const terminal = new NodeTerminal()
    const { id, pid } = terminal.create({
      command: process.execPath,
      args: ["-e", "console.log('out'); console.error('err'); process.exit(4)"],
    })
    expect(pid).toBeGreaterThan(0)
    const output = await terminal.waitForExit(id)
    expect(output.exitCode).toBe(4)
    expect(output.stdout).toContain("out")
    expect(output.stderr).toContain("err")
    expect(output.running).toBe(false)
    expect(terminal.list()).toHaveLength(1)
  })

  test("writes to stdin and kills long running processes", async () => {
    const terminal = new NodeTerminal()
    const echo = terminal.create({
      command: process.execPath,
      args: ["-e", "process.stdin.on('data', (d) => { process.stdout.write('got:' + d.toString().trim()); process.exit(0) })"],
    })
    terminal.write(echo.id, "hello\n")
    const output = await terminal.waitForExit(echo.id, 5_000)
    expect(output.stdout).toContain("got:hello")

    const sleeper = terminal.create({ command: process.execPath, args: ["-e", "setTimeout(() => {}, 10000)"] })
    expect(terminal.output(sleeper.id).running).toBe(true)
    terminal.kill(sleeper.id, "SIGKILL")
    const exited = await terminal.waitForExit(sleeper.id, 5_000)
    expect(exited.running).toBe(false)

    terminal.killAll()
    terminal.remove(sleeper.id)
    expect(terminal.list().some((entry) => entry.id === sleeper.id)).toBe(false)
  })

  test("enforces process timeouts and truncates large output", async () => {
    const terminal = new NodeTerminal(64)
    const timed = terminal.create({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 10000)"],
      timeoutMs: 50,
    })
    const exited = await terminal.waitForExit(timed.id, 5_000)
    expect(exited.running).toBe(false)

    const noisy = terminal.create({ command: process.execPath, args: ["-e", "console.log('x'.repeat(500))"] })
    const noisyOutput = await terminal.waitForExit(noisy.id)
    expect(noisyOutput.truncated).toBe(true)
    expect(noisyOutput.stdout.length).toBeLessThanOrEqual(64)
  })

  test("rejects unknown process ids", () => {
    const terminal = new NodeTerminal()
    expect(() => terminal.output("proc-999")).toThrow()
    expect(() => terminal.kill("proc-999")).toThrow()
  })
})
