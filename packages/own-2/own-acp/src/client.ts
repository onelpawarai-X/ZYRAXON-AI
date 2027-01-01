// Copyright (c) 2027 onelpawarai. All rights reserved.

/** ACP client: session lifecycle, update handling, fs and terminal capabilities. */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"
import { AcpConnection, AcpError, AcpErrorCodes, type AcpTransport } from "./rpc.ts"
import {
  ACP_PROTOCOL_VERSION,
  type CancelNotification,
  type ClientCapabilities,
  type ContentBlock,
  type CreateTerminalParams,
  type InitializeResult,
  type LoadSessionParams,
  type NewSessionParams,
  type NewSessionResult,
  type PermissionOutcome,
  type PromptResult,
  type ReadTextFileParams,
  type ReadTextFileResult,
  type RequestPermissionParams,
  type SessionNotification,
  type StopReason,
  type TerminalOutputResult,
  type WriteTextFileParams,
} from "./protocol.ts"

export interface TerminalRecord {
  id: string
  proc: ChildProcessWithoutNullStreams
  output: string
  truncated: boolean
  exitCode: number | null
  /** Resolves once the child exits; `exitCode` stays null for signal deaths. */
  exited: Promise<number | null>
  hasExited: boolean
  limit: number
}

export interface AcpClientOptions {
  name: string
  version: string
  capabilities?: ClientCapabilities
  /** Handler for streaming updates; defaults to collecting them. */
  onUpdate?: (notification: SessionNotification) => void
  /** Auto-answers permission requests. Defaults to cancelling. */
  onPermissionRequest?: (params: RequestPermissionParams) => PermissionOutcome | Promise<PermissionOutcome>
  defaultTimeoutMs?: number
}

export class AcpClient {
  private connection: AcpConnection | undefined
  private agentInfo: InitializeResult["agentInfo"] | undefined
  private agentCapabilities: InitializeResult["agentCapabilities"] = {}
  private readonly terminals = new Map<string, TerminalRecord>()
  private terminalCounter = 0
  readonly updates: SessionNotification[] = []
  readonly permissionRequests: RequestPermissionParams[] = []

  constructor(private readonly options: AcpClientOptions) {}

  get agent(): InitializeResult["agentInfo"] | undefined {
    return this.agentInfo
  }

  get capabilities(): InitializeResult["agentCapabilities"] {
    return this.agentCapabilities
  }

  private clientCapabilities(): ClientCapabilities {
    return this.options.capabilities ?? { fs: { readTextFile: true, writeTextFile: true }, terminal: true }
  }

  async connect(transport: AcpTransport): Promise<InitializeResult> {
    const connection = new AcpConnection(transport, this.options.defaultTimeoutMs ?? 120_000)
    this.connection = connection
    this.register(connection)
    await connection.start()
    const result = await connection.request<InitializeResult>("initialize", {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientCapabilities: this.clientCapabilities(),
      clientInfo: { name: this.options.name, version: this.options.version },
    })
    this.agentInfo = result.agentInfo
    this.agentCapabilities = result.agentCapabilities
    return result
  }

  private register(connection: AcpConnection): void {
    connection.on("session/update", (params) => {
      const notification = params as SessionNotification
      this.updates.push(notification)
      this.options.onUpdate?.(notification)
    })

    connection.handle("session/request_permission", async (params) => {
      const input = params as RequestPermissionParams
      this.permissionRequests.push(input)
      const outcome = this.options.onPermissionRequest
        ? await this.options.onPermissionRequest(input)
        : ({ outcome: "cancelled" } as PermissionOutcome)
      return { outcome }
    })

    connection.handle("fs/read_text_file", async (params) => {
      const input = params as ReadTextFileParams
      const text = await readFile(input.path, "utf8")
      if (input.line === undefined && input.limit === undefined) return { content: text } satisfies ReadTextFileResult
      const lines = text.split("\n")
      const start = Math.max(0, (input.line ?? 1) - 1)
      const end = input.limit === undefined ? lines.length : start + input.limit
      return { content: lines.slice(start, end).join("\n") } satisfies ReadTextFileResult
    })

    connection.handle("fs/write_text_file", async (params) => {
      const input = params as WriteTextFileParams
      await writeFile(input.path, input.content)
      return null
    })

    connection.handle("terminal/create", (params) => {
      const input = params as CreateTerminalParams
      const id = `term-${++this.terminalCounter}`
      const proc = spawn(input.command, input.args ?? [], {
        cwd: input.cwd,
        env: {
          ...process.env,
          ...Object.fromEntries((input.env ?? []).map((entry) => [entry.name, entry.value])),
        } as NodeJS.ProcessEnv,
        stdio: ["pipe", "pipe", "pipe"],
      }) as ChildProcessWithoutNullStreams
      proc.stdin.on("error", () => undefined)

      const record: TerminalRecord = {
        id,
        proc,
        output: "",
        truncated: false,
        exitCode: null,
        exited: Promise.resolve(null),
        hasExited: false,
        limit: input.outputByteLimit ?? 64 * 1024,
      }
      record.exited = new Promise<number | null>((resolve) => {
        proc.once("close", (code) => {
          record.exitCode = code
          record.hasExited = true
          resolve(code)
        })
      })
      this.terminals.set(id, record)

      const collect = async (stream: NodeJS.ReadableStream) => {
        stream.setEncoding("utf8")
        for await (const chunk of stream as AsyncIterable<string>) {
          record.output += chunk
          if (record.output.length > record.limit) {
            record.output = record.output.slice(-record.limit)
            record.truncated = true
          }
        }
      }
      void collect(proc.stdout)
      void collect(proc.stderr)
      return { terminalId: id } satisfies { terminalId: string }
    })

    connection.handle("terminal/output", (params) => {
      const record = this.terminal(params as { terminalId: string })
      return {
        output: record.output,
        truncated: record.truncated,
        ...(record.exitCode === null ? {} : { exitStatus: { exitCode: record.exitCode } }),
      } satisfies TerminalOutputResult
    })

    connection.handle("terminal/wait_for_exit", async (params) => {
      const record = this.terminal(params as { terminalId: string })
      const exitCode = await record.exited
      return { exitCode }
    })

    connection.handle("terminal/kill", (params) => {
      const record = this.terminal(params as { terminalId: string })
      if (!record.hasExited) record.proc.kill("SIGTERM")
      return null
    })

    connection.handle("terminal/release", (params) => {
      const record = this.terminal(params as { terminalId: string })
      if (!record.hasExited) record.proc.kill("SIGKILL")
      this.terminals.delete(record.id)
      return null
    })
  }

  private terminal(params: { terminalId: string }): TerminalRecord {
    const record = this.terminals.get(params.terminalId)
    if (!record) throw new AcpError(AcpErrorCodes.invalidParams, `unknown terminal "${params.terminalId}"`)
    return record
  }

  private requireConnection(): AcpConnection {
    if (!this.connection) throw new AcpError(AcpErrorCodes.internalError, "client is not connected")
    return this.connection
  }

  newSession(params: NewSessionParams): Promise<NewSessionResult> {
    return this.requireConnection().request<NewSessionResult>("session/new", params)
  }

  loadSession(params: LoadSessionParams): Promise<NewSessionResult> {
    return this.requireConnection().request<NewSessionResult>("session/load", params)
  }

  prompt(sessionId: string, prompt: ContentBlock[], options: { timeoutMs?: number } = {}): Promise<PromptResult> {
    return this.requireConnection().request<PromptResult>("session/prompt", { sessionId, prompt }, options.timeoutMs)
  }

  /** Convenience: sends a text prompt and resolves with the stop reason. */
  async ask(sessionId: string, text: string, options: { timeoutMs?: number } = {}): Promise<StopReason> {
    const result = await this.prompt(sessionId, [{ type: "text", text }], options)
    return result.stopReason
  }

  cancel(sessionId: string): void {
    this.requireConnection().notify("session/cancel", { sessionId } satisfies CancelNotification)
  }

  /** Concatenated agent message text from received updates. */
  messageText(sessionId?: string): string {
    return this.updates
      .filter((notification) => (sessionId ? notification.sessionId === sessionId : true))
      .filter((notification) => notification.update.sessionUpdate === "agent_message_chunk")
      .map((notification) => {
        const content = (notification.update as { content: ContentBlock }).content
        return content.type === "text" ? content.text : ""
      })
      .join("")
  }

  async close(): Promise<void> {
    for (const record of this.terminals.values()) {
      if (!record.hasExited) record.proc.kill("SIGKILL")
    }
    this.terminals.clear()
    await this.connection?.close()
    this.connection = undefined
  }
}
