// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, test } from "bun:test"
import { expect, sleep } from "../../testkit/src/index.ts"
import { mkdtempSync, rmSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { AcpAgent, AcpClient, AcpErrorCodes, connectInMemory, memoryTransportPair, streamTransport } from "@zyraxon-ai/own-acp"

const dirs: string[] = []
function tempDir() {
  const dir = mkdtempSync(`${tmpdir()}/own-acp-`)
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe("agent/client handshake", () => {
  test("negotiates capabilities and creates sessions", async () => {
    const { client, agent } = await connectInMemory({
      name: "test-agent",
      version: "2.0.0",
      prompt: ({ context }) => context.message("hi"),
    })
    expect(client.agent).toEqual({ name: "test-agent", version: "2.0.0" })
    expect(client.capabilities.promptCapabilities?.image).toBe(true)

    const session = await client.newSession({ cwd: tempDir() })
    expect(session.sessionId).toMatch(/^sess_/)
    expect(agent.session(session.sessionId)?.cwd).toBeDefined()
  })

  test("rejects unsupported protocol versions", async () => {
    const pair = memoryTransportPair()
    const agent = new AcpAgent({ name: "a", version: "1", prompt: () => undefined })
    await agent.connect(pair.agent)
    const client = new AcpClient({ name: "c", version: "1" })
    const connection = await (async () => {
      await client.connect(pair.client)
      return client
    })()
    // A second raw connection checks the version guard directly.
    const raw = memoryTransportPair()
    const rawAgent = new AcpAgent({ name: "a", version: "1", prompt: () => undefined })
    await rawAgent.connect(raw.agent)
    const { AcpConnection } = await import("@zyraxon-ai/own-acp")
    const rawClient = new AcpConnection(raw.client)
    await rawClient.start()
    await expect(
      rawClient.request("initialize", { protocolVersion: 0, clientCapabilities: {}, clientInfo: { name: "c", version: "1" } }),
    ).rejects.toMatchObject({ code: AcpErrorCodes.invalidParams })
    expect(connection.agent?.name).toBe("a")
    await rawClient.close()
  })

  test("streams message, thought and plan updates", async () => {
    const { client } = await connectInMemory({
      name: "streamer",
      version: "1",
      prompt: async ({ context }) => {
        context.thought("thinking")
        context.plan([{ content: "do work", priority: "high", status: "pending" }])
        context.message("hello ")
        context.message("world")
        return "end_turn" as const
      },
    })
    const session = await client.newSession({ cwd: tempDir() })
    expect(await client.ask(session.sessionId, "go")).toBe("end_turn")
    expect(client.messageText(session.sessionId)).toBe("hello world")
    const kinds = client.updates.map((update) => update.update.sessionUpdate)
    expect(kinds).toEqual(["agent_thought_chunk", "plan", "agent_message_chunk", "agent_message_chunk"])
  })

  test("supports tool call updates", async () => {
    const { client } = await connectInMemory({
      name: "tools",
      version: "1",
      prompt: async ({ context }) => {
        context.toolCall({ toolCallId: "t1", title: "Read file", kind: "read", status: "in_progress" })
        context.toolCallUpdate({ toolCallId: "t1", status: "completed", rawOutput: "contents" })
      },
    })
    const session = await client.newSession({ cwd: tempDir() })
    await client.ask(session.sessionId, "read")
    const [first, second] = client.updates.map((update) => update.update)
    expect(first).toMatchObject({ sessionUpdate: "tool_call", toolCallId: "t1", kind: "read" })
    expect(second).toMatchObject({ sessionUpdate: "tool_call_update", status: "completed" })
  })
})

describe("permissions", () => {
  test("grants a selected permission option", async () => {
    const { client } = await connectInMemory(
      {
        name: "perm",
        version: "1",
        prompt: async ({ context }) => {
          const outcome = await context.requestPermission(
            [
              { optionId: "allow", name: "Allow", kind: "allow_once" },
              { optionId: "deny", name: "Deny", kind: "reject_once" },
            ],
            { toolCallId: "t1", title: "Run tests", kind: "execute" },
          )
          context.message(outcome.outcome === "selected" ? `picked:${outcome.optionId}` : "cancelled")
          return "end_turn" as const
        },
      },
      { onPermissionRequest: () => ({ outcome: "selected", optionId: "allow" }) },
    )
    const session = await client.newSession({ cwd: tempDir() })
    await client.ask(session.sessionId, "run")
    expect(client.permissionRequests[0]!.options).toHaveLength(2)
    expect(client.messageText(session.sessionId)).toBe("picked:allow")
  })

  test("cancels when the client declines to answer", async () => {
    const { client } = await connectInMemory({
      name: "perm",
      version: "1",
      prompt: async ({ context }) => {
        const outcome = await context.requestPermission([{ optionId: "allow", name: "Allow", kind: "allow_once" }], {
          toolCallId: "t1",
          title: "Danger",
        })
        context.message(outcome.outcome)
        return "end_turn" as const
      },
    })
    const session = await client.newSession({ cwd: tempDir() })
    await client.ask(session.sessionId, "go")
    expect(client.messageText(session.sessionId)).toBe("cancelled")
  })
})

describe("cancellation", () => {
  test("aborts the prompt turn when the client cancels", async () => {
    let aborted = false
    const { client } = await connectInMemory({
      name: "cancellable",
      version: "1",
      prompt: async ({ context }) => {
        await new Promise<void>((resolve) => {
          context.signal.addEventListener("abort", () => {
            aborted = true
            resolve()
          })
        })
        return context.isCancelled() ? ("cancelled" as const) : ("end_turn" as const)
      },
      onCancel: () => undefined,
    })
    const session = await client.newSession({ cwd: tempDir() })
    const pending = client.ask(session.sessionId, "long task")
    await sleep(10)
    client.cancel(session.sessionId)
    expect(await pending).toBe("cancelled")
    expect(aborted).toBe(true)
  })
})

describe("client capabilities", () => {
  test("reads and writes files through the client", async () => {
    const dir = tempDir()
    const file = `${dir}/note.txt`
    await writeFile(file, "line1\nline2\nline3")
    const { client } = await connectInMemory({
      name: "fs-agent",
      version: "1",
      prompt: async ({ context }) => {
        const whole = await context.readTextFile({ path: file })
        context.message(`read:${whole.content.split("\n").length}`)
        const slice = await context.readTextFile({ path: file, line: 2, limit: 1 })
        context.message(`slice:${slice.content}`)
        await context.writeTextFile({ path: `${dir}/out.txt`, content: "written" })
        return "end_turn" as const
      },
    })
    const session = await client.newSession({ cwd: dir })
    await client.ask(session.sessionId, "files")
    expect(client.messageText(session.sessionId)).toBe("read:3slice:line2")
    expect(await readFile(`${dir}/out.txt`, "utf8")).toBe("written")
  })

  test("rejects fs access when the capability is not advertised", async () => {
    const { client } = await connectInMemory(
      {
        name: "fs-agent",
        version: "1",
        prompt: async ({ context }) => {
          try {
            await context.readTextFile({ path: "/etc/hostname" })
          } catch (error) {
            context.message(`error:${(error as { code: number }).code}`)
          }
          return "end_turn" as const
        },
      },
      { capabilities: {} },
    )
    const session = await client.newSession({ cwd: tempDir() })
    await client.ask(session.sessionId, "read")
    expect(client.messageText(session.sessionId)).toBe(`error:${AcpErrorCodes.methodNotFound}`)
  })

  test("runs terminals through the client", async () => {
    const { client } = await connectInMemory({
      name: "term-agent",
      version: "1",
      prompt: async ({ context }) => {
        const terminal = await context.createTerminal({
          command: process.execPath,
          args: ["-e", "console.log('terminal-output')"],
        })
        const exit = await context.waitForTerminalExit(terminal.terminalId)
        const output = await context.terminalOutput(terminal.terminalId)
        context.message(`${output.output.trim()}:${exit.exitCode}`)
        await context.releaseTerminal(terminal.terminalId)
        return "end_turn" as const
      },
    })
    const session = await client.newSession({ cwd: tempDir() })
    await client.ask(session.sessionId, "run")
    expect(client.messageText(session.sessionId)).toBe("terminal-output:0")
  })
})

describe("transports", () => {
  test("streams NDJSON over arbitrary duplex streams", async () => {
    const encoded = new TextEncoder()
    let agentIn: ((chunk: Uint8Array) => void) | undefined
    const agentReadable = new ReadableStream<Uint8Array>({
      start(controller) {
        agentIn = (chunk) => controller.enqueue(chunk)
      },
    })
    const clientOut: string[] = []
    const agentOut: string[] = []

    const agent = new AcpAgent({ name: "stream-agent", version: "1", prompt: ({ context }) => context.message("pong") })
    await agent.connect(
      streamTransport({
        readable: agentReadable,
        writable: { write: (chunk) => agentOut.push(chunk) },
      }),
    )

    const clientSide = new ReadableStream<Uint8Array>({
      start(controller) {
        // Feed the client with whatever the agent writes.
        const interval = setInterval(() => {
          if (agentOut.length === 0) return
          controller.enqueue(encoded.encode(agentOut.shift()!))
        }, 1)
        setTimeout(() => clearInterval(interval), 2_000).unref?.()
      },
    })
    const client = new AcpClient({ name: "stream-client", version: "1" })
    await client.connect(
      streamTransport({
        readable: clientSide,
        writable: {
          write: (chunk) => {
            clientOut.push(chunk)
            agentIn?.(encoded.encode(chunk))
          },
        },
      }),
    )
    const session = await client.newSession({ cwd: tempDir() })
    expect(await client.ask(session.sessionId, "ping")).toBe("end_turn")
    expect(client.messageText(session.sessionId)).toBe("pong")
  })
})
