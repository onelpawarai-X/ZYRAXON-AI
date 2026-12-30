// Copyright (c) 2026 onelpawarai. All rights reserved.

/** ACP agent: sessions, streaming updates, permission prompts and client capabilities. */

import { AcpConnection, AcpError, AcpErrorCodes, type AcpTransport } from "./rpc.ts"
import {
  ACP_PROTOCOL_VERSION,
  type AgentCapabilities,
  type CancelNotification,
  type ClientCapabilities,
  type ContentBlock,
  type CreateTerminalParams,
  type CreateTerminalResult,
  type Implementation,
  type InitializeParams,
  type InitializeResult,
  type LoadSessionParams,
  type NewSessionParams,
  type NewSessionResult,
  type PermissionOption,
  type PermissionOutcome,
  type PromptParams,
  type PromptResult,
  type ReadTextFileParams,
  type ReadTextFileResult,
  type RequestPermissionParams,
  type SessionNotification,
  type StopReason,
  type ToolCallStatusUpdate,
  type ToolCallUpdate,
  type TerminalOutputResult,
  type WriteTextFileParams,
} from "./protocol.ts"

export interface SessionContext {
  sessionId: string
  cwd: string
  signal: AbortSignal
  /** Streams an update to the client. */
  update(update: SessionNotification["update"]): void
  message(text: string): void
  thought(text: string): void
  toolCall(update: Omit<ToolCallUpdate, "sessionUpdate">): void
  toolCallUpdate(update: Omit<ToolCallStatusUpdate, "sessionUpdate">): void
  plan(entries: Array<{ content: string; priority: "high" | "medium" | "low"; status: "pending" | "in_progress" | "completed" }>): void
  requestPermission(options: PermissionOption[], toolCall: RequestPermissionParams["toolCall"]): Promise<PermissionOutcome>
  readTextFile(params: Omit<ReadTextFileParams, "sessionId">): Promise<ReadTextFileResult>
  writeTextFile(params: Omit<WriteTextFileParams, "sessionId">): Promise<void>
  createTerminal(params: Omit<CreateTerminalParams, "sessionId">): Promise<CreateTerminalResult>
  terminalOutput(terminalId: string): Promise<TerminalOutputResult>
  waitForTerminalExit(terminalId: string): Promise<{ exitCode: number; signal?: string | null }>
  killTerminal(terminalId: string): Promise<void>
  releaseTerminal(terminalId: string): Promise<void>
  isCancelled(): boolean
}

export interface AcpAgentOptions {
  name: string
  version: string
  title?: string
  capabilities?: AgentCapabilities
  defaultTimeoutMs?: number
  /** Handles a prompt turn. Return a stop reason (defaults to "end_turn"). */
  prompt: (params: { sessionId: string; prompt: ContentBlock[]; context: SessionContext }) => Promise<StopReason | void> | StopReason | void
  onNewSession?: (params: NewSessionParams) => NewSessionResult | Promise<NewSessionResult>
  onLoadSession?: (params: LoadSessionParams) => NewSessionResult | Promise<NewSessionResult>
  onCancel?: (sessionId: string) => void
}

interface SessionState {
  id: string
  cwd: string
  controller: AbortController
  busy: boolean
}

export class AcpAgent {
  private connection: AcpConnection | undefined
  private clientCapabilities: ClientCapabilities = {}
  private readonly sessions = new Map<string, SessionState>()
  private counter = 0

  constructor(private readonly options: AcpAgentOptions) {}

  get info(): Implementation {
    return this.options.title
      ? { name: this.options.name, version: this.options.version, title: this.options.title }
      : { name: this.options.name, version: this.options.version }
  }

  get capabilities(): AgentCapabilities {
    return this.options.capabilities ?? { loadSession: Boolean(this.options.onLoadSession), promptCapabilities: { image: true, embeddedContext: true } }
  }

  get clientSupportsFs(): boolean {
    return Boolean(this.clientCapabilities.fs)
  }

  get clientSupportsTerminal(): boolean {
    return Boolean(this.clientCapabilities.terminal)
  }

  session(sessionId: string): SessionState | undefined {
    return this.sessions.get(sessionId)
  }

  async connect(transport: AcpTransport): Promise<AcpConnection> {
    const connection = new AcpConnection(transport, this.options.defaultTimeoutMs ?? 120_000)
    this.connection = connection
    this.register(connection)
    await connection.start()
    return connection
  }

  private requireConnection(): AcpConnection {
    if (!this.connection) throw new AcpError(AcpErrorCodes.internalError, "agent is not connected")
    return this.connection
  }

  private register(connection: AcpConnection): void {
    connection.handle("initialize", (params) => {
      const input = (params ?? {}) as InitializeParams
      if (typeof input.protocolVersion !== "number") {
        throw new AcpError(AcpErrorCodes.invalidParams, "protocolVersion is required")
      }
      if (input.protocolVersion < 1) {
        throw new AcpError(AcpErrorCodes.invalidParams, `unsupported protocol version ${input.protocolVersion}`)
      }
      this.clientCapabilities = input.clientCapabilities ?? {}
      const result: InitializeResult = {
        protocolVersion: ACP_PROTOCOL_VERSION,
        agentCapabilities: this.capabilities,
        agentInfo: this.info,
      }
      return result
    })

    connection.handle("session/new", async (params) => {
      const input = (params ?? {}) as NewSessionParams
      if (!input.cwd) throw new AcpError(AcpErrorCodes.invalidParams, "cwd is required")
      if (this.options.onNewSession) return this.options.onNewSession(input)
      return this.createSession(input.cwd)
    })

    connection.handle("session/load", async (params) => {
      if (!this.options.onLoadSession) throw new AcpError(AcpErrorCodes.methodNotFound, "session loading is not supported")
      const input = (params ?? {}) as LoadSessionParams
      if (!input.sessionId) throw new AcpError(AcpErrorCodes.invalidParams, "sessionId is required")
      const result = await this.options.onLoadSession(input)
      this.sessions.set(result.sessionId, {
        id: result.sessionId,
        cwd: input.cwd,
        controller: new AbortController(),
        busy: false,
      })
      return result
    })

    connection.handle("session/prompt", async (params) => {
      const input = (params ?? {}) as PromptParams
      const session = this.sessions.get(input.sessionId)
      if (!session) throw new AcpError(AcpErrorCodes.invalidParams, `unknown session "${input.sessionId}"`)
      if (session.busy) throw new AcpError(AcpErrorCodes.invalidParams, "session already has an active prompt")
      session.busy = true
      session.controller = new AbortController()
      const context = this.makeContext(session)
      try {
        const reason = await this.options.prompt({ sessionId: session.id, prompt: input.prompt ?? [], context })
        const result: PromptResult = { stopReason: session.controller.signal.aborted ? "cancelled" : (reason ?? "end_turn") }
        return result
      } finally {
        session.busy = false
      }
    })

    connection.on("session/cancel", (params) => {
      const input = params as CancelNotification
      const session = this.sessions.get(input?.sessionId)
      if (!session) return
      session.controller.abort()
      this.options.onCancel?.(session.id)
    })
  }

  createSession(cwd: string): NewSessionResult {
    const sessionId = `sess_${++this.counter}_${crypto.randomUUID().slice(0, 8)}`
    this.sessions.set(sessionId, { id: sessionId, cwd, controller: new AbortController(), busy: false })
    return { sessionId }
  }

  private makeContext(session: SessionState): SessionContext {
    const connection = this.requireConnection()
    const clientCapabilities = this.clientCapabilities
    const send = (update: SessionNotification["update"]): void => {
      connection.notify("session/update", { sessionId: session.id, update } satisfies SessionNotification)
    }
    return {
      sessionId: session.id,
      cwd: session.cwd,
      signal: session.controller.signal,
      update: send,
      message: (text) => send({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } }),
      thought: (text) => send({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text } }),
      toolCall: (update) => send({ sessionUpdate: "tool_call", ...update }),
      toolCallUpdate: (update) => send({ sessionUpdate: "tool_call_update", ...update }),
      plan: (entries) => send({ sessionUpdate: "plan", entries }),
      async requestPermission(options, toolCall) {
        const result = await connection.request<{ outcome: PermissionOutcome }>(
          "session/request_permission",
          { sessionId: session.id, toolCall, options } satisfies RequestPermissionParams,
        )
        return result.outcome
      },
      readTextFile(params) {
        if (!clientCapabilities.fs?.readTextFile) {
          return Promise.reject(new AcpError(AcpErrorCodes.methodNotFound, "client does not support fs/read_text_file"))
        }
        return connection.request<ReadTextFileResult>("fs/read_text_file", { sessionId: session.id, ...params })
      },
      async writeTextFile(params) {
        if (!clientCapabilities.fs?.writeTextFile) {
          throw new AcpError(AcpErrorCodes.methodNotFound, "client does not support fs/write_text_file")
        }
        await connection.request("fs/write_text_file", { sessionId: session.id, ...params })
      },
      createTerminal(params) {
        if (!clientCapabilities.terminal) {
          return Promise.reject(new AcpError(AcpErrorCodes.methodNotFound, "client does not support terminal"))
        }
        return connection.request<CreateTerminalResult>("terminal/create", { sessionId: session.id, ...params })
      },
      terminalOutput(terminalId) {
        return connection.request<TerminalOutputResult>("terminal/output", { sessionId: session.id, terminalId })
      },
      waitForTerminalExit(terminalId) {
        return connection.request<{ exitCode: number; signal?: string | null }>("terminal/wait_for_exit", {
          sessionId: session.id,
          terminalId,
        })
      },
      async killTerminal(terminalId) {
        await connection.request("terminal/kill", { sessionId: session.id, terminalId })
      },
      async releaseTerminal(terminalId) {
        await connection.request("terminal/release", { sessionId: session.id, terminalId })
      },
      isCancelled: () => session.controller.signal.aborted,
    }
  }

  async close(): Promise<void> {
    for (const session of this.sessions.values()) session.controller.abort()
    await this.connection?.close()
    this.connection = undefined
  }
}
