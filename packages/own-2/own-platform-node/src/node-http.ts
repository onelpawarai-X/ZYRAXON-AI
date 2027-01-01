// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Web `Request`/`Response` bridge over `node:http`.
 *
 * The server is implemented on `node:http` rather than `Bun.serve` so that the
 * same code runs on Node and Bun. Node's raw request is converted into a web
 * `Request`, and the handler's `Response` is written back with streaming support
 * (needed for SSE).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"

export interface ServeOptions {
  port?: number
  hostname?: string
  fetch: (request: Request) => Promise<Response>
  onError?: (error: unknown) => Response
}

export interface ServedServer {
  readonly port: number
  readonly hostname: string
  readonly url: string
  stop(closeActive?: boolean): Promise<void>
}

async function readBody(request: IncomingMessage): Promise<Buffer | undefined> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  if (chunks.length === 0) return undefined
  return Buffer.concat(chunks)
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
  let aborted = false
  raw.on("close", () => {
    if (raw.writableEnded) return
    aborted = true
    void reader.cancel().catch(() => undefined)
  })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done || aborted) break
      raw.write(Buffer.from(value))
    }
  } finally {
    if (!aborted) raw.end()
  }
}

/** Starts an HTTP server and resolves once the socket is bound. */
export async function serve(options: ServeOptions): Promise<ServedServer> {
  const hostname = options.hostname ?? "127.0.0.1"
  let server: Server
  server = createServer((rawRequest, rawResponse) => {
    void (async () => {
      try {
        const body = await readBody(rawRequest)
        const address = server.address()
        const port = typeof address === "object" && address ? address.port : 0
        const method = (rawRequest.method ?? "GET").toUpperCase()
        const target = rawRequest.url ?? "/"
        const request = new Request(`http://${hostname}:${port}${target}`, {
          method,
          headers: toHeaders(rawRequest),
          body: method === "GET" || method === "HEAD" || !body ? undefined : new Uint8Array(body),
        })
        const response = await options.fetch(request)
        await writeResponse(response, rawResponse)
      } catch (error) {
        const fallback = options.onError?.(error) ?? new Response(null, { status: 500 })
        if (!rawResponse.headersSent) {
          await writeResponse(fallback, rawResponse)
        } else if (!rawResponse.writableEnded) {
          rawResponse.end()
        }
      }
    })()
  })

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(options.port ?? 0, hostname, () => {
      server.off("error", reject)
      resolve()
    })
  })

  const address = server.address()
  const port = typeof address === "object" && address ? address.port : 0
  let stopped: Promise<void> | undefined
  return {
    port,
    hostname,
    url: `http://${hostname}:${port}`,
    stop(closeActive = true) {
      stopped ??= new Promise<void>((resolve) => {
        if (closeActive) server.closeAllConnections?.()
        server.close(() => resolve())
      })
      return stopped
    },
  }
}
