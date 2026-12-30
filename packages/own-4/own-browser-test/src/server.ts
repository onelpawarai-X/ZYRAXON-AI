// Copyright (c) 2026 onelpawarai. All rights reserved.

import { existsSync, readFileSync, statSync } from "node:fs"
import { extname, join, normalize, resolve } from "node:path"

export interface FixtureRoute {
  status?: number
  headers?: Record<string, string>
  body?: string | Uint8Array
  json?: unknown
  /** Delay before responding, in milliseconds. */
  delayMs?: number
  /** Redirect target (sets status 302 by default). */
  redirect?: string
  /** Simulate a connection failure. */
  abort?: boolean
}

export interface FixtureRequest {
  method: string
  path: string
  query: Record<string, string>
  headers: Record<string, string>
  body?: string
  at: number
}

export interface FixtureServerOptions {
  /** Directory served for unmatched paths (optional). */
  root?: string
  routes?: Record<string, FixtureRoute>
  port?: number
  hostname?: string
  /** Default content type for route bodies. */
  contentType?: string
}

export interface FixtureServer {
  url: string
  port: number
  requests: FixtureRequest[]
  route(path: string, route: FixtureRoute): void
  reset(): void
  close(): Promise<void>
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
}

export function mimeType(path: string): string {
  return MIME[extname(path).toLowerCase()] ?? "application/octet-stream"
}

/** Starts a deterministic HTTP fixture server for browser tests. */
export function startFixtureServer(options: FixtureServerOptions = {}): FixtureServer {
  const routes = new Map(Object.entries(options.routes ?? {}))
  const requests: FixtureRequest[] = []
  const root = options.root ? resolve(options.root) : undefined
  const contentType = options.contentType ?? "text/html; charset=utf-8"

  const server = Bun.serve({
    port: options.port ?? 0,
    hostname: options.hostname ?? "127.0.0.1",
    async fetch(request) {
      const url = new URL(request.url)
      const query: Record<string, string> = {}
      for (const [key, value] of url.searchParams) query[key] = value
      const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.text()
      requests.push({ method: request.method, path: url.pathname, query, headers: Object.fromEntries(request.headers), body, at: Date.now() })

      const route = routes.get(url.pathname)
      if (route) {
        if (route.abort) return new Response("connection aborted", { status: 500 })
        if (route.delayMs) await Bun.sleep(route.delayMs)
        if (route.redirect) return new Response(null, { status: route.status ?? 302, headers: { location: route.redirect, ...route.headers } })
        const headers: Record<string, string> = { "cache-control": "no-store", ...route.headers }
        if (route.json !== undefined) {
          headers["content-type"] = "application/json; charset=utf-8"
          return new Response(JSON.stringify(route.json), { status: route.status ?? 200, headers })
        }
        if (route.body !== undefined) {
          if (!headers["content-type"]) headers["content-type"] = contentType
          return new Response(route.body, { status: route.status ?? 200, headers })
        }
        return new Response("", { status: route.status ?? 204, headers })
      }

      // Browsers always probe /favicon.ico; answer it quietly so tests are deterministic.
      if (url.pathname === "/favicon.ico") return new Response(null, { status: 204 })

      if (root) {
        const relative = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "")
        let file = join(root, relative)
        if (!file.startsWith(root)) return new Response("forbidden", { status: 403 })
        if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html")
        if (existsSync(file)) {
          return new Response(readFileSync(file), { headers: { "content-type": mimeType(file), "cache-control": "no-store" } })
        }
      }
      return new Response("not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } })
    },
  })

  const port = server.port ?? options.port ?? 0
  return {
    url: `http://${options.hostname ?? "127.0.0.1"}:${port}`,
    port,
    requests,
    route(path, route) {
      routes.set(path, route)
    },
    reset() {
      requests.length = 0
    },
    async close() {
      await server.stop(true)
    },
  }
}
