/** Transports: in-memory duplex, stdio (child process) and HTTP (streamable POST). */

import type { JsonRpcMessage, Transport } from "./jsonrpc.ts"

class LineDecoder {
  private buffer = ""
  private readonly decoder = new TextDecoder()

  push(chunk: Uint8Array): string[] {
    this.buffer += this.decoder.decode(chunk, { stream: true })
    const lines: string[] = []
    let index = this.buffer.indexOf("\n")
    while (index !== -1) {
      const line = this.buffer.slice(0, index).trim()
      if (line) lines.push(line)
      this.buffer = this.buffer.slice(index + 1)
      index = this.buffer.indexOf("\n")
    }
    return lines
  }

  flush(): string[] {
    const line = this.buffer.trim()
    this.buffer = ""
    return line ? [line] : []
  }
}

/** In-memory transport pair for embedding a client and server in one process. */
export function memoryTransportPair(): { client: Transport; server: Transport } {
  let clientListener: ((message: JsonRpcMessage) => void) | undefined
  let serverListener: ((message: JsonRpcMessage) => void) | undefined
  let clientClosed = false
  let serverClosed = false

  const make = (side: "client" | "server"): Transport => ({
    async start(onMessage) {
      if (side === "client") clientListener = onMessage
      else serverListener = onMessage
    },
    async send(message) {
      const target = side === "client" ? serverListener : clientListener
      const closed = side === "client" ? serverClosed : clientClosed
      if (closed) throw new Error("transport closed")
      // Structured clone keeps both peers from mutating shared objects.
      const copy = JSON.parse(JSON.stringify(message)) as JsonRpcMessage
      queueMicrotask(() => target?.(copy))
    },
    async close() {
      if (side === "client") clientClosed = true
      else serverClosed = true
    },
  })

  return { client: make("client"), server: make("server") }
}

export interface StdioTransportOptions {
  command: string
  args?: string[]
  cwd?: string
  env?: Record<string, string | undefined>
  /** Writes to an existing process instead of spawning one. */
  stdin?: { write(chunk: string | Uint8Array): unknown; flush?(): void }
  stdout?: ReadableStream<Uint8Array>
}

export class StdioTransport implements Transport {
  private proc: ReturnType<typeof Bun.spawn> | undefined
  private readonly decoder = new LineDecoder()
  private closed = false

  constructor(private readonly options: StdioTransportOptions) {}

  async start(onMessage: (message: JsonRpcMessage) => void, onClose?: (error?: Error) => void): Promise<void> {
    const stdout =
      this.options.stdout ??
      (() => {
        this.proc = Bun.spawn([this.options.command, ...(this.options.args ?? [])], {
          cwd: this.options.cwd,
          env: { ...process.env, ...this.options.env } as Record<string, string>,
          stdin: "pipe",
          stdout: "pipe",
          stderr: "inherit",
        })
        return this.proc.stdout as ReadableStream<Uint8Array>
      })()

    void (async () => {
      const reader = stdout.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        for (const line of this.decoder.push(value)) {
          try {
            onMessage(JSON.parse(line) as JsonRpcMessage)
          } catch {
            // Ignore non-JSON lines such as child process logging.
          }
        }
      }
      for (const line of this.decoder.flush()) {
        try {
          onMessage(JSON.parse(line) as JsonRpcMessage)
        } catch {
          // ignore
        }
      }
      if (this.proc) await this.proc.exited
      onClose?.()
    })()
  }

  async send(message: JsonRpcMessage): Promise<void> {
    if (this.closed) throw new Error("transport closed")
    const stdin = this.options.stdin ?? this.proc?.stdin
    if (!stdin || typeof stdin === "number") throw new Error("stdio transport has no stdin")
    stdin.write(`${JSON.stringify(message)}\n`)
    stdin.flush?.()
  }

  async close(): Promise<void> {
    this.closed = true
    if (this.proc) {
      this.proc.kill()
      await this.proc.exited
    }
  }
}

export interface HttpTransportOptions {
  url: string
  headers?: Record<string, string>
  fetch?: typeof fetch
  /** Session id returned by the server during initialize. */
  sessionId?: string
}

/** Streamable HTTP transport: one POST per message, JSON or SSE responses. */
export class HttpTransport implements Transport {
  private onMessage?: (message: JsonRpcMessage) => void
  private sessionId?: string
  private readonly fetchImpl: typeof fetch

  constructor(private readonly options: HttpTransportOptions) {
    this.fetchImpl = options.fetch ?? fetch
    this.sessionId = options.sessionId
  }

  async start(onMessage: (message: JsonRpcMessage) => void): Promise<void> {
    this.onMessage = onMessage
  }

  async send(message: JsonRpcMessage): Promise<void> {
    const response = await this.fetchImpl(this.options.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(this.sessionId ? { "mcp-session-id": this.sessionId } : {}),
        ...this.options.headers,
      },
      body: JSON.stringify(message),
    })
    const session = response.headers.get("mcp-session-id")
    if (session) this.sessionId = session

    if (response.status === 202 || response.status === 204) return
    if (!response.ok) throw new Error(`HTTP transport error ${response.status}`)

    const contentType = response.headers.get("content-type") ?? ""
    if (contentType.includes("text/event-stream")) {
      if (!response.body) return
      const reader = response.body.getReader()
      const decoder = new LineDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        for (const line of decoder.push(value)) {
          if (!line.startsWith("data:")) continue
          const data = line.slice(5).trim()
          if (data) this.onMessage?.(JSON.parse(data) as JsonRpcMessage)
        }
      }
      return
    }

    const text = await response.text()
    if (!text.trim()) return
    this.onMessage?.(JSON.parse(text) as JsonRpcMessage)
  }

  async close(): Promise<void> {
    if (!this.sessionId) return
    await this.fetchImpl(this.options.url, {
      method: "DELETE",
      headers: { "mcp-session-id": this.sessionId, ...this.options.headers },
    }).catch(() => undefined)
    this.sessionId = undefined
  }
}
