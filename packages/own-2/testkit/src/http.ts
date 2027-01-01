// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Local HTTP server for tests, built on `node:http`.
 *
 * Suites need a real socket to exercise fetch/SSE code paths, and `Bun.serve`
 * is not available when the same suite runs under Node. `node:http` is present
 * in both runtimes, so this is the portable option.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { connect as netConnect } from "node:net"

export interface RecordedRequest {
  method: string
  url: string
  path: string
  headers: Headers
  /** Parsed JSON body when the request has one, otherwise the raw text. */
  body: any
  rawBody: string
}

export interface TestServer {
  url: string
  port: number
  host: string
  requests: RecordedRequest[]
  /** Requests seen so far, optionally filtered by path prefix. */
  seen(prefix?: string): RecordedRequest[]
  close(): Promise<void>
  /** Alias of `close`, matching `Bun.serve`'s `stop()` shape. */
  stop(closeActive?: boolean): Promise<void>
}

export interface TestServerOptions {
  /** Extra path prefix appended to `url` (for example `/v1`). */
  basePath?: string
  /** Hostname to bind; defaults to 127.0.0.1. */
  host?: string
}

export type TestHandler = (request: Request, body: any, recorded: RecordedRequest) => Response | Promise<Response>

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString("utf8")
}

function toHeaders(raw: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [key, value] of Object.entries(raw.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) for (const item of value) headers.append(key, item)
    else headers.set(key, value)
  }
  return headers
}

async function writeResponse(response: Response, raw: ServerResponse): Promise<void> {
  raw.statusCode = response.status
  if (response.statusText) raw.statusMessage = response.statusText
  for (const [key, value] of response.headers) {
    if (key === "set-cookie") continue
    raw.setHeader(key, value)
  }
  const cookies = response.headers.getSetCookie?.() ?? []
  if (cookies.length > 0) raw.setHeader("set-cookie", cookies)
  raw.flushHeaders?.()

  if (!response.body) {
    raw.end()
    return
  }

  const reader = response.body.getReader()
  let closed = false
  raw.on("close", () => {
    closed = true
    void reader.cancel().catch(() => undefined)
  })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done || closed) break
      raw.write(Buffer.from(value))
    }
  } finally {
    if (!closed) raw.end()
  }
}

/** Starts a server that records every request and delegates to `handler`. */
export async function startTestServer(handler: TestHandler, options: TestServerOptions = {}): Promise<TestServer> {
  const host = options.host ?? "127.0.0.1"
  const requests: RecordedRequest[] = []

  const server: Server = createServer((rawRequest, rawResponse) => {
    void (async () => {
      try {
        const rawBody = await readBody(rawRequest)
        const address = server.address()
        const port = typeof address === "object" && address ? address.port : 0
        const target = rawRequest.url ?? "/"
        const absolute = `http://${host}:${port}${target}`
        const recorded: RecordedRequest = {
          method: rawRequest.method ?? "GET",
          // Absolute, matching the `Request.url` a `Bun.serve` handler observes.
          url: absolute,
          path: target.split("?")[0]!,
          headers: toHeaders(rawRequest),
          body: undefined,
          rawBody,
        }
        if (rawBody) {
          try {
            recorded.body = JSON.parse(rawBody)
          } catch {
            recorded.body = rawBody
          }
        }
        requests.push(recorded)

        const request = new Request(absolute, {
          method: recorded.method,
          headers: recorded.headers,
          body: recorded.method === "GET" || recorded.method === "HEAD" || !rawBody ? undefined : rawBody,
        })
        const response = await handler(request, recorded.body, recorded)
        await writeResponse(response, rawResponse)
      } catch (error) {
        if (!rawResponse.headersSent) {
          rawResponse.statusCode = 500
          rawResponse.setHeader("content-type", "application/json")
          rawResponse.end(JSON.stringify({ error: String((error as Error)?.message ?? error) }))
        } else {
          rawResponse.end()
        }
      }
    })()
  })

  server.keepAliveTimeout = 1_000

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, host, () => {
      server.off("error", reject)
      resolve()
    })
  })

  const address = server.address()
  const port = typeof address === "object" && address ? address.port : 0
  const base = `http://${host}:${port}`

  const close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections?.()
      server.close(() => resolve())
    })

  return {
    url: `${base}${options.basePath ?? ""}`,
    port,
    host,
    requests,
    seen: (prefix) => (prefix ? requests.filter((request) => request.path.startsWith(prefix)) : requests.slice()),
    close,
    stop: close,
  }
}

export interface MockApi {
  server: TestServer
  requests: RecordedRequest[]
  baseURL: string
  close(): Promise<void>
}

/**
 * Provider-style fixture: a server recording every request plus the base URL a
 * client should target.
 */
export async function mockApi(handler: TestHandler, options: TestServerOptions = {}): Promise<MockApi> {
  const server = await startTestServer(handler, options)
  return { server, requests: server.requests, baseURL: server.url, close: server.close }
}

/** Server-sent-events response body built from raw lines. */
export function sseResponse(lines: string[], options: { headers?: Record<string, string>; delayMs?: number } = {}): Response {
  const encoder = new TextEncoder()
  const delayMs = options.delayMs ?? 0
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const line of lines) {
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs))
        controller.enqueue(encoder.encode(line.endsWith("\n") ? line : `${line}\n`))
      }
      controller.close()
    },
  })
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache", ...options.headers },
  })
}

/** JSON response helper. */
export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })
}

/**
 * Reserves a free TCP port by binding and immediately releasing it. Useful when
 * a child process must be told which port to listen on.
 */
export async function freePort(host = "127.0.0.1"): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, host, () => resolve())
  })
  const address = server.address()
  const port = typeof address === "object" && address ? address.port : 0
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

/** Waits until something accepts TCP connections on host:port. */
export async function waitForPort(port: number, options: { host?: string; timeoutMs?: number } = {}): Promise<void> {
  const host = options.host ?? "127.0.0.1"
  const deadline = Date.now() + (options.timeoutMs ?? 5_000)
  for (;;) {
    const connected = await new Promise<boolean>((resolve) => {
      const socket = netConnect({ port, host })
      const done = (result: boolean) => {
        socket.destroy()
        resolve(result)
      }
      socket.once("connect", () => done(true))
      socket.once("error", () => done(false))
      socket.setTimeout(500, () => done(false))
    })
    if (connected) return
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${host}:${port}`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}
