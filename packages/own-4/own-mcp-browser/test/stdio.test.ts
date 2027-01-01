// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const artifactsDir = mkdtempSync(join(tmpdir(), "zyraxon-mcp-stdio-"))
const cli = join(import.meta.dir, "..", "src", "cli.ts")

afterAll(() => rmSync(artifactsDir, { recursive: true, force: true }))

interface Client {
  request(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>
  notify(method: string, params?: Record<string, unknown>): void
  close(): void
  stderr(): string
}

function startClient(): Client {
  const proc = Bun.spawn(["bun", cli, "--artifacts-dir", artifactsDir], { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
  const reader = proc.stdout.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let nextId = 1
  const pending = new Map<number, (value: Record<string, unknown>) => void>()
  let stderrText = ""
  void (async () => {
    const stderrReader = proc.stderr.getReader()
    for (;;) {
      const { done, value } = await stderrReader.read()
      if (done) break
      stderrText += decoder.decode(value)
    }
  })()
  void (async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      for (;;) {
        const newline = buffer.indexOf("\n")
        if (newline < 0) break
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line === "") continue
        const message = JSON.parse(line) as Record<string, unknown>
        if (typeof message.id === "number") pending.get(message.id)?.(message)
      }
    }
  })()

  return {
    request(method, params) {
      const id = nextId++
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`)
      proc.stdin.flush()
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`stdio request ${method} timed out`)), 30_000)
        pending.set(id, (message) => {
          clearTimeout(timer)
          resolve(message)
        })
      })
    },
    notify(method, params) {
      proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`)
      proc.stdin.flush()
    },
    close() {
      proc.kill()
    },
    stderr: () => stderrText,
  }
}

describe("stdio MCP server", () => {
  test("serves a full session over newline-delimited JSON", async () => {
    const client = startClient()
    try {
      const init = await client.request("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "stdio-test" } })
      expect((init.result as Record<string, unknown>).protocolVersion).toBe("2025-06-18")
      client.notify("notifications/initialized")

      const listed = await client.request("tools/list")
      const tools = (listed.result as { tools: Array<{ name: string }> }).tools
      expect(tools.some((tool) => tool.name === "browser_navigate")).toBe(true)

      const navigate = await client.request("tools/call", {
        name: "browser_navigate",
        arguments: { url: "data:text/html,<title>stdio-page</title><h1>stdio</h1>" },
      })
      const navigateResult = navigate.result as { content: Array<{ text: string }>; isError?: boolean }
      expect(navigateResult.isError).toBeUndefined()
      expect(navigateResult.content[0]!.text).toContain("stdio-page")

      const evaluated = await client.request("tools/call", {
        name: "browser_evaluate",
        arguments: { function: "() => document.title" },
      })
      expect(((evaluated.result as { structuredContent: { result: string } }).structuredContent.result)).toBe("stdio-page")

      const closed = await client.request("tools/call", { name: "browser_close", arguments: {} })
      expect((closed.result as { content: Array<{ text: string }> }).content[0]!.text).toContain("browser closed")
    } finally {
      client.close()
    }
  }, 120_000)
})
