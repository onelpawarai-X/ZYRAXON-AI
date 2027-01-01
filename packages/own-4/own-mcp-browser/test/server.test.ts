// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createBrowserServer, MemoryTransport, McpServer, type BrowserMcpServer, type JsonRpcResponse } from "../src/index.ts"
import { startApp } from "./app.ts"

const artifactsDir = mkdtempSync(join(tmpdir(), "zyraxon-mcp-artifacts-"))
const app = startApp()
let bundle: BrowserMcpServer
let transport: MemoryTransport

async function call(method: string, params: Record<string, unknown> = {}, id = Math.floor(Math.random() * 100_000)): Promise<JsonRpcResponse> {
  const response = await bundle.server.handle(JSON.stringify({ jsonrpc: "2.0", id, method, params }))
  if (!response) throw new Error("no response")
  return response
}

async function tool(name: string, args: Record<string, unknown> = {}) {
  const response = await call("tools/call", { name, arguments: args })
  if (!("result" in response)) throw new Error(`tool call failed: ${JSON.stringify(response)}`)
  return response.result as { content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>; isError?: boolean; structuredContent?: unknown }
}

function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  return result.content.map((block) => block.text ?? "").join("\n")
}

beforeAll(() => {
  bundle = createBrowserServer({ controllerOptions: { headless: true, artifactsDir, viewport: { width: 1024, height: 768 } } })
  transport = new MemoryTransport()
  bundle.server.connect(transport)
})
afterAll(async () => {
  await bundle.close()
  app.stop()
  rmSync(artifactsDir, { recursive: true, force: true })
})

describe("mcp protocol", () => {
  test("initializes, negotiates the protocol version and advertises tools", async () => {
    const response = await call("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "test-client" } })
    expect("result" in response).toBe(true)
    const result = (response as { result: Record<string, unknown> }).result
    expect(result.protocolVersion).toBe("2025-06-18")
    expect(result.serverInfo).toMatchObject({ name: "zyraxon-browser", version: "1.0.0" })
    expect(result.capabilities).toMatchObject({ tools: { listChanged: false } })
    expect(bundle.server.state.clientInfo).toEqual({ name: "test-client" })

    const listed = await call("tools/list")
    const tools = (listed as { result: { tools: Array<{ name: string; inputSchema: Record<string, unknown>; annotations: Record<string, unknown> }> } }).result.tools
    expect(tools.length).toBeGreaterThanOrEqual(25)
    const navigate = tools.find((tool) => tool.name === "browser_navigate")!
    expect(navigate.inputSchema.required).toEqual(["url"])
    expect(navigate.annotations.readOnlyHint).toBe(false)
    expect(tools.find((tool) => tool.name === "browser_snapshot")!.annotations.readOnlyHint).toBe(true)
  })

  test("handles ping, unknown methods and malformed frames", async () => {
    expect(await call("ping")).toMatchObject({ result: {} })
    const unknown = await call("does/not/exist")
    expect(unknown).toMatchObject({ error: { code: -32601 } })
    const malformed = await bundle.server.handle("{not json")
    expect(malformed).toMatchObject({ error: { code: -32700 } })
    const wrongVersion = await bundle.server.handle(JSON.stringify({ jsonrpc: "1.0", id: 5, method: "ping" }))
    expect(wrongVersion).toMatchObject({ error: { code: -32600 } })
  })

  test("validates tool arguments and rejects unknown tools", async () => {
    const invalid = await tool("browser_navigate", {})
    expect(invalid.isError).toBe(true)
    expect(textOf(invalid)).toContain("arguments.url is required")
    const unknown = await tool("browser_teleport")
    expect(unknown.isError).toBe(true)
    expect(textOf(unknown)).toContain("unknown tool")
    const badEnum = await tool("browser_navigate", { url: "https://x.test", waitUntil: "eventually" })
    expect(badEnum.isError).toBe(true)
    expect(textOf(badEnum)).toContain("must be one of")
  })

  test("read-only mode removes mutating tools from the surface", async () => {
    const readOnly = createBrowserServer({ controllerOptions: { readOnly: true }, serverOptions: { readOnly: true } })
    const listed = await readOnly.server.handle(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }))
    const names = (listed as { result: { tools: Array<{ name: string }> } }).result.tools.map((entry) => entry.name)
    expect(names).toContain("browser_snapshot")
    expect(names).not.toContain("browser_click")
    const blocked = await readOnly.server.handle(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "browser_click", arguments: { selector: "#go" } } }))
    expect((blocked as { result: { isError: boolean } }).result.isError).toBe(true)
    await readOnly.close()
  })

  test("honours an explicit tool allow list", async () => {
    const limited = new McpServer({ allowedTools: ["browser_snapshot", "browser_navigate"] })
    limited.registerTools(bundle.server.tools())
    const listed = await limited.handle(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }))
    const names = (listed as { result: { tools: Array<{ name: string }> } }).result.tools.map((entry) => entry.name).sort()
    expect(names).toEqual(["browser_navigate", "browser_snapshot"])
    await limited.close()
  })

  test("cancels a running tool through notifications/cancelled", async () => {
    const server = new McpServer()
    let aborted = false
    server.registerTool({
      name: "slow",
      title: "Slow",
      description: "test",
      inputSchema: { type: "object", properties: {} },
      handler: async (_args, context) => {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 5_000)
          context.signal.addEventListener("abort", () => {
            aborted = true
            clearTimeout(timer)
            resolve()
          })
        })
        return { content: [{ type: "text", text: "done" }] }
      },
    })
    const pending = server.handle(JSON.stringify({ jsonrpc: "2.0", id: 77, method: "tools/call", params: { name: "slow", arguments: {} } }))
    await Bun.sleep(20)
    await server.handle(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 77 } }))
    const response = await pending
    expect(aborted).toBe(true)
    expect(response).toMatchObject({ id: 77 })
    expect(server.snapshot().metrics.counters["mcp.cancelled"]).toBe(1)
    await server.close()
  })
})

describe("browser tools over MCP", () => {
  test("navigates, snapshots and interacts by ref", async () => {
    const navigation = await tool("browser_navigate", { url: app.url })
    expect(navigation.isError).toBeUndefined()
    expect(textOf(navigation)).toContain("MCP Fixture")

    const snapshot = await tool("browser_snapshot")
    const refs = (snapshot.structuredContent as { refs: string[] }).refs
    expect(refs.length).toBeGreaterThan(2)
    const text = textOf(snapshot)
    expect(text).toContain("button \"Search\"")

    const searchRef = refs.find((ref) => text.includes(`[ref=${ref}]`))!
    expect(searchRef).toBeDefined()

    const fill = await tool("browser_type", { selector: "label=Search", text: "zyraxon" })
    expect(fill.isError).toBeUndefined()
    const click = await tool("browser_click", { selector: "role=button[name=Search]" })
    expect(click.isError).toBeUndefined()
    const output = await tool("browser_evaluate", { function: "() => document.querySelector('#out').textContent" })
    expect((output.structuredContent as { result: string }).result).toBe("results:zyraxon")
  }, 120_000)

  test("fills a form and selects options", async () => {
    const result = await tool("browser_fill_form", {
      fields: [
        { name: "query", selector: "#q", value: "second run" },
        { name: "sort", selector: "#sort", type: "combobox", value: "date" },
        { name: "flag", selector: "#flag", type: "checkbox", value: "true" },
      ],
    })
    expect(result.isError).toBeUndefined()
    expect((result.structuredContent as { filled: unknown[] }).filled).toHaveLength(3)
    const state = await tool("browser_evaluate", { function: "() => ({ q: document.querySelector('#q').value, sort: document.querySelector('#sort').value, flag: document.querySelector('#flag').checked })" })
    expect((state.structuredContent as { result: Record<string, unknown> }).result).toEqual({ q: "second run", sort: "date", flag: true })
  }, 120_000)

  test("captures screenshots as artifacts and reports metrics", async () => {
    const shot = await tool("browser_take_screenshot", { fullPage: true })
    const imageBlock = shot.content.find((block) => block.type === "image")!
    expect(imageBlock.mimeType).toBe("image/png")
    expect(Buffer.from(imageBlock.data!, "base64").subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
    expect((shot.structuredContent as { artifact: string }).artifact).toMatch(/\.png$/)

    const metrics = await tool("browser_metrics")
    const snapshot = metrics.structuredContent as { metrics: { counters: Record<string, number>; histograms: Record<string, unknown> }; artifacts: { entries: unknown[] } }
    expect(Object.entries(snapshot.metrics.counters).some(([key, value]) => key.startsWith("mcp.tool.ok") && value > 0)).toBe(true)
    expect(Object.keys(snapshot.metrics.histograms).some((key) => key.startsWith("mcp.tool.ms"))).toBe(true)
    expect(snapshot.artifacts.entries.length).toBeGreaterThan(0)
  }, 120_000)

  test("captures console output and network requests", async () => {
    await tool("browser_evaluate", { function: "() => fetch('/api/items').then((response) => response.json())" })
    await Bun.sleep(200)
    const console = await tool("browser_console_messages")
    expect(textOf(console)).toContain("mcp-fixture-ready")

    const requests = await tool("browser_network_requests")
    const list = (requests.structuredContent as { requests: Array<{ url: string; status: number }> }).requests
    const api = list.find((entry) => entry.url.includes("/api/items"))
    expect(api?.status).toBe(200)
    const detail = await tool("browser_network_request", { index: list.indexOf(api!) })
    expect((detail.structuredContent as { body: string }).body).toContain('"items"')
  }, 120_000)

  test("manages tabs, resizes and waits for text", async () => {
    const created = await tool("browser_tabs", { action: "new" })
    expect((created.structuredContent as { tabs: unknown[] }).tabs.length).toBe(2)
    await tool("browser_navigate", { url: `${app.url}/second` })
    const listed = await tool("browser_tabs", { action: "list" })
    const tabs = (listed.structuredContent as { tabs: Array<{ url: string; active: boolean }> }).tabs
    expect(tabs.some((tab) => tab.url.endsWith("/second") && tab.active)).toBe(true)

    await tool("browser_tabs", { action: "select", index: 0 })
    await tool("browser_resize", { width: 800, height: 600 })
    const viewport = await tool("browser_evaluate", { function: "() => ({ w: innerWidth, h: innerHeight })" })
    expect((viewport.structuredContent as { result: { w: number } }).result.w).toBe(800)
    await tool("browser_wait_for", { text: "MCP Fixture" })
    const closed = await tool("browser_tabs", { action: "close", index: 1 })
    expect((closed.structuredContent as { tabs: unknown[] }).tabs.length).toBe(1)
  }, 120_000)

  test("records traces and handles dialogs", async () => {
    await tool("browser_trace", { action: "start", name: "mcp" })
    await tool("browser_click", { selector: "role=button[name=Delete]" })
    const traced = await tool("browser_trace", { action: "stop" })
    expect((traced.structuredContent as { events: number }).events).toBeGreaterThan(0)
    expect((traced.structuredContent as { artifact: string }).artifact).toBe("mcp.json")

    const dialogs = await tool("browser_console_messages")
    expect(dialogs.isError).toBeUndefined()
    await tool("browser_handle_dialog", { accept: false })
    expect(Object.keys(bundle.controller.metrics.snapshot().counters).some((key) => key.startsWith("mcp.dialog"))).toBe(true)
  }, 120_000)
})
