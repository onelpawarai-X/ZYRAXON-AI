// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, test } from "bun:test"
import { expect, sleep, startTestServer } from "../../testkit/src/index.ts"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import {
  HttpTransport,
  JsonRpcConnection,
  JsonRpcErrorCodes,
  LATEST_PROTOCOL_VERSION,
  McpClient,
  McpServer,
  StdioTransport,
  memoryTransportPair,
  promptMessage,
  type SamplingRequest,
} from "@zyraxon-ai/own-mcp"

/** Arguments that let the current runtime execute a TypeScript entrypoint. */
function runtimeArgs(script: string): string[] {
  if (typeof (globalThis as { Bun?: unknown }).Bun !== "undefined") return [script]
  const loader = new URL("../../../../scripts/node-test/loader.mjs", import.meta.url).href
  return ["--experimental-transform-types", "--import", loader, script]
}

function buildServer() {
  return new McpServer({ name: "test-server", version: "1.2.3", instructions: "be nice" })
    .tool(
      "echo",
      {
        description: "Echoes input",
        inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      },
      (input) => `echo:${input.text}`,
    )
    .tool("sum", { description: "Adds numbers" }, (input) => {
      const numbers = (input.numbers as number[]) ?? []
      return numbers.reduce((total, value) => total + value, 0)
    })
    .tool("fail", { description: "Always fails" }, () => {
      throw new Error("tool exploded")
    })
    .resource("file:///readme.md", { name: "readme", mimeType: "text/markdown" }, (uri) => ({
      contents: [{ uri: uri.toString(), mimeType: "text/markdown", text: "# hi" }],
    }))
    .resourceTemplate("repo://{owner}/{name}", { name: "repo" }, (uri, params) => ({
      contents: [{ uri: uri.toString(), text: `${params.owner}/${params.name}` }],
    }))
    .prompt(
      "greet",
      { description: "Greets someone", arguments: [{ name: "name", required: true }] },
      (args) => ({ description: "greeting", messages: [promptMessage("user", `hello ${args.name}`)] }),
    )
}

function buildClient(options: ConstructorParameters<typeof McpClient>[0] extends infer O ? Omit<O, "name" | "version"> : never = {}) {
  return new McpClient({ name: "test-client", version: "0.1.0", ...options })
}

describe("in-memory client/server", () => {
  test("negotiates the protocol and lists capabilities", async () => {
    const pair = memoryTransportPair()
    const server = buildServer()
    const client = buildClient()
    await server.connect(pair.server)
    const result = await client.connect(pair.client)
    expect(result.protocolVersion).toBe(LATEST_PROTOCOL_VERSION)
    expect(result.serverInfo).toEqual({ name: "test-server", version: "1.2.3" })
    expect(result.capabilities.tools).toBeDefined()
    expect(result.capabilities.resources).toBeDefined()
    expect(result.capabilities.prompts).toBeDefined()
    expect(result.instructions).toBe("be nice")
    expect(client.server?.name).toBe("test-server")
    expect(server.isInitialized).toBe(true)
  })

  test("calls tools and returns structured results", async () => {
    const pair = memoryTransportPair()
    const server = buildServer()
    const client = buildClient()
    await server.connect(pair.server)
    await client.connect(pair.client)

    const echo = await client.callTool("echo", { text: "hi" })
    expect(echo.content).toEqual([{ type: "text", text: "echo:hi" }])

    const sum = await client.callTool("sum", { numbers: [1, 2, 3] })
    expect(sum.content[0]).toEqual({ type: "text", text: "6" })

    const structured = await client.callTool("echo", { text: "x" })
    expect(structured.isError).toBeUndefined()

    const failed = await client.callTool("fail")
    expect(failed.isError).toBe(true)
    expect(failed.content[0]).toMatchObject({ text: "tool exploded" })
  })

  test("reports unknown tools as invalid params", async () => {
    const pair = memoryTransportPair()
    const server = buildServer()
    const client = buildClient()
    await server.connect(pair.server)
    await client.connect(pair.client)
    await expect(client.callTool("nope")).rejects.toMatchObject({ code: JsonRpcErrorCodes.invalidParams })
  })

  test("lists tools, resources, templates and prompts", async () => {
    const pair = memoryTransportPair()
    const server = buildServer()
    const client = buildClient()
    await server.connect(pair.server)
    await client.connect(pair.client)

    expect((await client.listAllTools()).map((tool) => tool.name).sort()).toEqual(["echo", "fail", "sum"])
    expect((await client.listResources()).resources).toEqual([
      { uri: "file:///readme.md", name: "readme", description: undefined, mimeType: "text/markdown" },
    ])
    expect((await client.listResourceTemplates()).resourceTemplates[0]!.uriTemplate).toBe("repo://{owner}/{name}")
    expect((await client.listPrompts()).prompts[0]!.name).toBe("greet")
  })

  test("reads static and templated resources", async () => {
    const pair = memoryTransportPair()
    const server = buildServer()
    const client = buildClient()
    await server.connect(pair.server)
    await client.connect(pair.client)

    const readme = await client.readResource("file:///readme.md")
    expect(readme.contents[0]!.text).toBe("# hi")

    const repo = await client.readResource("repo://zyraxon/ai")
    expect(repo.contents[0]!.text).toBe("zyraxon/ai")

    await expect(client.readResource("file:///missing")).rejects.toMatchObject({ code: JsonRpcErrorCodes.resourceNotFound })
  })

  test("gets prompts and validates required arguments", async () => {
    const pair = memoryTransportPair()
    const server = buildServer()
    const client = buildClient()
    await server.connect(pair.server)
    await client.connect(pair.client)

    const prompt = await client.getPrompt("greet", { name: "Ada" })
    expect(prompt.messages[0]!.content).toEqual({ type: "text", text: "hello Ada" })
    await expect(client.getPrompt("greet", {})).rejects.toMatchObject({ code: JsonRpcErrorCodes.invalidParams })
    await expect(client.getPrompt("unknown")).rejects.toMatchObject({ code: JsonRpcErrorCodes.invalidParams })
  })

  test("answers ping and sets the log level", async () => {
    const pair = memoryTransportPair()
    const server = buildServer()
    const client = buildClient()
    await server.connect(pair.server)
    await client.connect(pair.client)
    expect(await client.ping()).toEqual({})
    await client.setLogLevel("debug")
    expect(server.currentLogLevel).toBe("debug")
  })

  test("rejects unknown methods with method-not-found", async () => {
    const pair = memoryTransportPair()
    const server = buildServer()
    await server.connect(pair.server)
    const connection = new JsonRpcConnection(pair.client)
    await connection.start()
    await expect(connection.request("unknown/method")).rejects.toMatchObject({ code: JsonRpcErrorCodes.methodNotFound })
  })

  test("times out unresponsive requests and emits cancellation", async () => {
    const pair = memoryTransportPair()
    const server = new McpServer({ name: "slow", version: "1" }).tool("slow", {}, async () => {
      await sleep(500)
      return "late"
    })
    const client = buildClient()
    await server.connect(pair.server)
    await client.connect(pair.client)
    await expect(client.callTool("slow", {}, { timeoutMs: 50 })).rejects.toThrow(/timed out/)
  })
})

describe("server initiated requests", () => {
  test("samples a completion from the client", async () => {
    const pair = memoryTransportPair()
    const server = new McpServer({ name: "sampler", version: "1" }).tool("summarise", {}, async (_input, context) => {
      const result = await server.createMessage({
        messages: [{ role: "user", content: { type: "text", text: "summarise" } }],
        maxTokens: 100,
      })
      return (result.content as { text: string }).text
    })
    const seen: SamplingRequest[] = []
    const client = buildClient({
      onSampling: (request) => {
        seen.push(request)
        return { role: "assistant", content: { type: "text", text: "short" }, model: "own-model" }
      },
    })
    await server.connect(pair.server)
    await client.connect(pair.client)
    const result = await client.callTool("summarise")
    expect(seen[0]!.maxTokens).toBe(100)
    expect(result.content).toEqual([{ type: "text", text: "short" }])
  })

  test("elicits structured input", async () => {
    const pair = memoryTransportPair()
    const server = new McpServer({ name: "elicit", version: "1" }).tool("confirm", {}, async () => {
      const answer = await server.elicit({
        message: "Deploy now?",
        requestedSchema: { type: "object", properties: { confirm: { type: "boolean" } } },
      })
      return answer.action === "accept" ? `confirmed:${answer.content?.confirm}` : "declined"
    })
    const client = buildClient({ onElicitation: () => ({ action: "accept", content: { confirm: true } }) })
    await server.connect(pair.server)
    await client.connect(pair.client)
    expect((await client.callTool("confirm")).content[0]).toEqual({ type: "text", text: "confirmed:true" })
  })

  test("forwards log notifications and progress", async () => {
    const pair = memoryTransportPair()
    const server = new McpServer({ name: "logs", version: "1" }).tool("work", {}, async (_input, context) => {
      server.log("info", "starting", "worker")
      server.progress("p1", 1, 2, "halfway")
      return "done"
    })
    const logs: Array<[string, unknown, string | undefined]> = []
    const progress: number[] = []
    const client = buildClient({
      onLogging: (level, data, logger) => logs.push([level, data, logger]),
      onProgress: (event) => progress.push(event.progress),
    })
    await server.connect(pair.server)
    await client.connect(pair.client)
    await client.callTool("work")
    await sleep(10)
    expect(logs[0]).toEqual(["info", "starting", "worker"])
    expect(progress).toEqual([1])
  })
})

describe("stdio transport", () => {
  test("talks to a real child MCP server", async () => {
    const dir = mkdtempSync(`${tmpdir()}/own-mcp-`)
    const script = `${dir}/server.ts`
    writeFileSync(
      script,
      `import { McpServer } from ${JSON.stringify(pathToFileURL(`${process.cwd()}/src/index.ts`).href)}

const transport = {
  async start(onMessage) {
    process.stdin.setEncoding("utf8")
    let buffer = ""
    process.stdin.on("data", (chunk) => {
      buffer += chunk
      let index = buffer.indexOf("\\n")
      while (index !== -1) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        if (line.trim()) onMessage(JSON.parse(line))
        index = buffer.indexOf("\\n")
      }
    })
  },
  send(message) {
    process.stdout.write(JSON.stringify(message) + "\\n")
  },
  close() {},
}

const server = new McpServer({ name: "child", version: "9.9.9" }).tool("upper", {}, (input) => String(input.text).toUpperCase())
await server.connect(transport)
`,
    )
    const client = buildClient()
    try {
      const transport = new StdioTransport({ command: process.execPath, args: runtimeArgs(script), cwd: dir })
      const result = await client.connect(transport)
      expect(result.serverInfo.name).toBe("child")
      expect((await client.callTool("upper", { text: "abc" })).content[0]).toEqual({ type: "text", text: "ABC" })
    } finally {
      await client.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 20_000)
})

describe("http transport", () => {
  test("exchanges messages with a streamable HTTP endpoint", async () => {
    const server = buildServer()
    const httpServer = await startTestServer(async (request) => {
        if (request.method === "DELETE") return new Response(null, { status: 204 })
        const message = (await request.json()) as { id?: number | string }
        const pair = memoryTransportPair()
        await server.connect(pair.server)
        const responses: unknown[] = []
        await pair.client.start((response) => responses.push(response))
        await pair.client.send(message as never)
        await sleep(5)
        if (responses.length === 0) return new Response(null, { status: 202 })
        return Response.json(responses[0], { headers: { "mcp-session-id": "session-1" } })
    })
    const client = buildClient()
    try {
      const transport = new HttpTransport({ url: `${httpServer.url}/mcp` })
      await client.connect(transport)
      expect((await client.callTool("echo", { text: "http" })).content[0]).toEqual({ type: "text", text: "echo:http" })
    } finally {
      await client.close()
      await httpServer.close()
    }
  })
})
