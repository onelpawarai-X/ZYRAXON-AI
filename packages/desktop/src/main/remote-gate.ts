// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import http from "node:http"
import net from "node:net"

/**
 * The front door that a remote browser comes through.
 *
 * The app's own server keeps its private password and stays on loopback. This gate
 * sits in front of it: it asks for the username and password chosen in Settings,
 * then passes the request through with the server's own credentials. Everything it
 * needs to talk to the server lives in this object, so a new password, a new port
 * or a new target takes effect on the next request instead of on the next restart.
 *
 * It is a separate module because it is the part that has to be tested against a
 * real socket: the tunnel only decides which address the browser dials.
 */

export type GateCredentials = { username: string; password: string }

export type GateOptions = {
  targetUrl: string
  /** The app's own server password; the gate signs in to it on every request. */
  targetPassword: string
  port: number
  credentials: GateCredentials
}

export type GateState = { listening: boolean; error: string }

const COOKIE = "zy_remote"
const HOP_BY_HOP = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]

function same(left: string, right: string) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

function base64(value: string) {
  return Buffer.from(value, "base64").toString("utf8")
}

/** A token carries `username:password` the way a browser sends Basic auth. */
function credentialsOfToken(token: string) {
  const decoded = base64(token)
  const split = decoded.indexOf(":")
  if (split === -1) return undefined
  return { username: decoded.slice(0, split), password: decoded.slice(split + 1) }
}

export function createRemoteGate(options: GateOptions) {
  let target = new URL(options.targetUrl)
  let credentials = { ...options.credentials }
  let port = options.port
  let secret = randomBytes(32)
  let listener: http.Server | undefined
  let listening = false
  let error = ""
  // An upgraded socket leaves the server's own tracking, so `close` alone would
  // wait for a browser that has no reason to disconnect. Both halves are kept so
  // stopping access really drops the connection instead of leaving it half open.
  const upgraded = new Set<net.Socket>()

  const cookieValue = () => createHmac("sha256", secret).update(`${credentials.username}:${credentials.password}`).digest("hex")
  const internalAuth = () => `Basic ${Buffer.from(`zyraxon:${options.targetPassword}`).toString("base64")}`

  const verdictOf = (request: http.IncomingMessage) => {
    const url = new URL(request.url ?? "/", "http://gate.invalid")
    const token = url.searchParams.get("auth_token")
    const header = /^Basic\s+(.+)$/i.exec(request.headers.authorization ?? "")?.[1]
    const given = credentialsOfToken(token ?? header ?? "")
    if (given && same(given.username, credentials.username) && same(given.password, credentials.password))
      return { ok: true, viaQuery: !!token }
    const cookie = new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]+)`).exec(request.headers.cookie ?? "")?.[1]
    if (cookie && same(cookie, cookieValue())) return { ok: true, viaQuery: false }
    return { ok: false, viaQuery: false }
  }

  /** What the server should see: its own credentials, its own origin, its own host. */
  // A proxy in front of us names the browser's address; without one it is the Host
  // header. Either way it is one value, never the array a repeated header makes.
  const requestHost = (request: http.IncomingMessage) => {
    const forwarded = request.headers["x-forwarded-host"]
    return (Array.isArray(forwarded) ? forwarded[0] : forwarded) ?? request.headers.host ?? `127.0.0.1:${port}`
  }

  const forwardHeaders = (request: http.IncomingMessage, host: string, upgrade = false) => {
    const headers = { ...request.headers } as http.OutgoingHttpHeaders
    for (const name of HOP_BY_HOP) delete headers[name]
    // An upgrade is the one case where these two are the point of the request.
    if (upgrade) {
      headers.connection = "Upgrade"
      headers.upgrade = request.headers.upgrade
    }
    headers.host = target.host
    headers.authorization = internalAuth()
    if (headers.origin) headers.origin = target.origin
    // A tunnel terminates TLS, so the browser's page is https even though this hop
    // is not. Without these the app builds http:// links that a remote browser
    // refuses to open.
    headers["x-forwarded-proto"] = "https"
    headers["x-forwarded-host"] = host
    headers["x-forwarded-for"] = request.socket.remoteAddress ?? ""
    return headers
  }

  /** A redirect back to the server's own address would send a browser to its own machine. */
  const rewriteLocation = (value: string | undefined, host: string) => {
    if (!value) return value
    const url = new URL(value, `http://${host}`)
    if (url.hostname !== target.hostname && url.host !== target.host) return value
    return `//${host}${url.pathname}${url.search}`
  }

  const deny = (response: http.ServerResponse) => {
    response.writeHead(401, { "WWW-Authenticate": 'Basic realm="ZYRAXON"', "Content-Type": "text/plain; charset=utf-8" })
    response.end("Sign in with the username and password set in ZYRAXON → Settings → Server.")
  }

  const forward = (request: http.IncomingMessage, response: http.ServerResponse, viaQuery: boolean, host: string) => {
    const upstream = http.request(
      {
        host: target.hostname,
        port: target.port,
        method: request.method,
        path: forwardedPath(request.url ?? "/"),
        headers: forwardHeaders(request, host),
      },
      (answer) => {
        const headers = { ...answer.headers } as http.OutgoingHttpHeaders
        for (const name of HOP_BY_HOP) delete headers[name]
        if (typeof headers.location === "string") headers.location = rewriteLocation(headers.location, host)
        if (viaQuery) {
          const cookie = `${COOKIE}=${cookieValue()}; Path=/; HttpOnly; SameSite=Lax`
          const existing = headers["set-cookie"]
          headers["set-cookie"] = Array.isArray(existing) ? [...existing, cookie] : existing ? [String(existing), cookie] : [cookie]
        }
        response.writeHead(answer.statusCode ?? 502, headers)
        answer.pipe(response)
      },
    )
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" })
      response.end("The ZYRAXON server on this computer did not answer.")
    })
    request.pipe(upstream)
  }

  const forwardedPath = (rawUrl: string) => {
    const url = new URL(rawUrl, "http://gate.invalid")
    url.searchParams.delete("auth_token")
    return url.pathname + url.search
  }

  const handler = (request: http.IncomingMessage, response: http.ServerResponse) => {
    const host = requestHost(request)
    const verdict = verdictOf(request)
    if (!verdict.ok) return deny(response)
    // A link carries the password in its query. Take the cookie, then send the
    // browser to the same page without the token, so the address bar shows a plain
    // address and every later request rides on the cookie.
    if (verdict.viaQuery) {
      const url = new URL(request.url ?? "/", "http://gate.invalid")
      url.searchParams.delete("auth_token")
      response.writeHead(302, {
        location: (url.pathname + url.search) || "/",
        "set-cookie": `${COOKIE}=${cookieValue()}; Path=/; HttpOnly; SameSite=Lax`,
      })
      response.end()
      return
    }
    forward(request, response, verdict.viaQuery, host)
  }

  const upgrade = (request: http.IncomingMessage, socket: net.Socket, head: Buffer) => {
    const host = requestHost(request)
    if (!verdictOf(request).ok) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="ZYRAXON"\r\n\r\n')
      return socket.destroy()
    }
    upgraded.add(socket)
    const upstream = net.connect(Number(target.port), target.hostname, () => {
      const headers = forwardHeaders(request, host, true)
      const lines = [`${request.method} ${forwardedPath(request.url ?? "/")} HTTP/1.1`]
      for (const [name, value] of Object.entries(headers))
        for (const item of Array.isArray(value) ? value : [value]) if (item !== undefined) lines.push(`${name}: ${item}`)
      upstream.write(lines.join("\r\n") + "\r\n\r\n")
      if (head.length) upstream.write(head)
      socket.pipe(upstream)
      upstream.pipe(socket)
    })
    upgraded.add(upstream)
    const close = () => {
      upgraded.delete(socket)
      upgraded.delete(upstream)
      socket.destroy()
      upstream.destroy()
    }
    socket.on("close", close)
    upstream.on("close", close)
    upstream.on("error", close)
    socket.on("error", close)
  }

  const start = () =>
    new Promise<void>((resolve) => {
      const server = http.createServer(handler)
      server.on("upgrade", upgrade)
      server.once("error", (cause: NodeJS.ErrnoException) => {
        error = cause.code === "EADDRINUSE" ? `Port ${port} is already in use.` : String(cause.message)
        listening = false
        resolve()
      })
      server.listen(port, "0.0.0.0", () => {
        listener = server
        listening = true
        error = ""
        resolve()
      })
    })

  const stop = () =>
    new Promise<void>((resolve) => {
      if (!listener) return resolve()
      const current = listener
      listener = undefined
      listening = false
      for (const socket of upgraded) socket.destroy()
      upgraded.clear()
      current.closeAllConnections?.()
      current.close(() => resolve())
    })

  return {
    state: (): GateState => ({ listening, error }),
    /** Takes effect on the next request. A changed port needs `stop()` then `start()`. */
    update: (next: { credentials?: GateCredentials; port?: number; targetUrl?: string }) => {
      if (next.credentials) {
        credentials = { ...next.credentials }
        // A new password ends every link that was handed out.
        secret = randomBytes(32)
      }
      if (next.targetUrl) target = new URL(next.targetUrl)
      if (next.port !== undefined) port = next.port
    },
    start,
    stop,
    /** The address a person can open, with the token that signs them in once. */
    link: (base: string) =>
      `${base.replace(/\/+$/, "")}/?auth_token=${encodeURIComponent(
        Buffer.from(`${credentials.username}:${credentials.password}`).toString("base64"),
      )}`,
  }
}

export type RemoteGate = ReturnType<typeof createRemoteGate>
