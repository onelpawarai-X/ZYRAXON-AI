// Copyright (c) 2026 onelpawarai. All rights reserved.

import { spawn, execFile, type ChildProcess } from "node:child_process"
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { networkInterfaces } from "node:os"
import { join } from "node:path"
import { ipcMain } from "electron"
import { getStore } from "./store"

/**
 * Remote access: this computer's whole app, opened from any browser.
 *
 * The app's own server stays on loopback with its own private password. This file
 * puts a small front door in front of it: a listener that asks for the username and
 * password the person chose in Settings, then passes the request through. Nothing
 * about the real server changes, so turning access on or off, changing the password
 * or moving the port takes effect at once, with no restart.
 *
 * "Internet link" needs no domain: it starts a free Cloudflare quick tunnel to the
 * front door and reports the address it was given.
 */

const KEY = "remoteAccess"
const DEFAULT_PORT = 4747
const COOKIE = "zy_remote"

type Stored = { enabled: boolean; port: number; username: string; password: string; tunnel: boolean }

export type TunnelState = { status: "off" | "starting" | "on" | "error"; url: string; message: string }

export type RemoteAccessState = {
  enabled: boolean
  port: number
  username: string
  password: string
  addresses: string[]
  listening: boolean
  error: string
  tunnel: boolean
  tunnelState: TunnelState
}

type Internal = { url: string; password: string }

function readStored(): Stored {
  const raw = (getStore().get(KEY) ?? {}) as Partial<Stored>
  const port = Number.isInteger(raw.port) && raw.port! > 1023 && raw.port! < 65536 ? raw.port! : DEFAULT_PORT
  return {
    enabled: raw.enabled === true,
    port,
    username: typeof raw.username === "string" && raw.username ? raw.username : "zyraxon",
    password: typeof raw.password === "string" && raw.password.length >= 4 ? raw.password : randomBytes(9).toString("base64url"),
    tunnel: raw.tunnel === true,
  }
}

function lanAddresses() {
  const out: string[] = []
  for (const list of Object.values(networkInterfaces()))
    for (const item of list ?? []) if (item.family === "IPv4" && !item.internal) out.push(item.address)
  return out
}

function same(a: string, b: string) {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function registerRemoteAccessIpc(input: { internal: Internal; userDataPath: string }) {
  const secret = randomBytes(32)
  let config = readStored()
  let listener: http.Server | undefined
  let listening = false
  let error = ""
  let tunnelProcess: ChildProcess | undefined
  let tunnelState: TunnelState = { status: "off", url: "", message: "" }

  const cookieFor = () => createHmac("sha256", secret).update(`${config.username}:${config.password}`).digest("hex")

  const credentialsOf = (request: http.IncomingMessage) => {
    const url = new URL(request.url ?? "/", "http://localhost")
    const token = url.searchParams.get("auth_token")
    const header = /^Basic\s+(.+)$/i.exec(request.headers.authorization ?? "")?.[1]
    const encoded = token ?? header
    if (encoded) {
      const decoded = Buffer.from(encoded, "base64").toString("utf8")
      const split = decoded.indexOf(":")
      if (split !== -1) return { user: decoded.slice(0, split), pass: decoded.slice(split + 1), viaQuery: !!token }
    }
    return undefined
  }

  const authorized = (request: http.IncomingMessage) => {
    const given = credentialsOf(request)
    if (given && same(given.user, config.username) && same(given.pass, config.password)) return { ok: true, viaQuery: given.viaQuery }
    const cookie = /(?:^|;\s*)zy_remote=([a-f0-9]+)/.exec(request.headers.cookie ?? "")?.[1]
    if (cookie && same(cookie, cookieFor())) return { ok: true, viaQuery: false }
    return { ok: false, viaQuery: false }
  }

  const internalAuth = `Basic ${Buffer.from(`zyraxon:${input.internal.password}`).toString("base64")}`
  const target = new URL(input.internal.url)

  /** The request as the real server should see it: its own credentials, its own origin. */
  const forwardPath = (rawUrl: string) => {
    const url = new URL(rawUrl, "http://localhost")
    url.searchParams.delete("auth_token")
    return url.pathname + url.search
  }
  const forwardHeaders = (request: http.IncomingMessage) => {
    const headers = { ...request.headers } as http.OutgoingHttpHeaders
    headers.host = target.host
    headers.authorization = internalAuth
    if (headers.origin) headers.origin = target.origin
    return headers
  }

  const deny = (response: http.ServerResponse) => {
    response.writeHead(401, { "WWW-Authenticate": 'Basic realm="ZYRAXON"', "Content-Type": "text/plain" })
    response.end("Sign in with the username and password set in ZYRAXON → Settings → Servers.")
  }

  const startListener = () =>
    new Promise<void>((resolve) => {
      const server = http.createServer((request, response) => {
        const verdict = authorized(request)
        if (!verdict.ok) return deny(response)
        // A link carries the password in its query. Take the cookie, then send the
        // browser to the same page without the token, so the address bar shows a
        // plain address and every later request rides on the cookie.
        if (verdict.viaQuery) {
          const url = new URL(request.url ?? "/", "http://localhost")
          url.searchParams.delete("auth_token")
          response.writeHead(302, {
            location: (url.pathname + url.search) || "/",
            "set-cookie": `${COOKIE}=${cookieFor()}; Path=/; HttpOnly; SameSite=Lax`,
          })
          response.end()
          return
        }
        const upstream = http.request(
          { host: target.hostname, port: target.port, method: request.method, path: forwardPath(request.url ?? "/"), headers: forwardHeaders(request) },
          (answer) => {
            const headers = { ...answer.headers } as http.OutgoingHttpHeaders
            if (verdict.viaQuery) {
              const cookie = `${COOKIE}=${cookieFor()}; Path=/; HttpOnly; SameSite=Lax`
              const existing = headers["set-cookie"]
              headers["set-cookie"] = Array.isArray(existing) ? [...existing, cookie] : existing ? [String(existing), cookie] : [cookie]
            }
            response.writeHead(answer.statusCode ?? 502, headers)
            answer.pipe(response)
          },
        )
        upstream.on("error", () => {
          if (!response.headersSent) response.writeHead(502)
          response.end()
        })
        request.pipe(upstream)
      })
      server.on("upgrade", (request, socket, head) => {
        if (!authorized(request).ok) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm="ZYRAXON"\r\n\r\n')
          return socket.destroy()
        }
        const upstream = net.connect(Number(target.port), target.hostname, () => {
          const headers = forwardHeaders(request)
          const lines = [`${request.method} ${forwardPath(request.url ?? "/")} HTTP/1.1`]
          for (const [name, value] of Object.entries(headers))
            for (const item of Array.isArray(value) ? value : [value]) if (item !== undefined) lines.push(`${name}: ${item}`)
          upstream.write(lines.join("\r\n") + "\r\n\r\n")
          if (head.length) upstream.write(head)
          socket.pipe(upstream)
          upstream.pipe(socket)
        })
        upstream.on("error", () => socket.destroy())
        socket.on("error", () => upstream.destroy())
      })
      server.once("error", (cause: NodeJS.ErrnoException) => {
        error = cause.code === "EADDRINUSE" ? `Port ${config.port} is already in use.` : String(cause.message)
        listening = false
        resolve()
      })
      server.listen(config.port, "0.0.0.0", () => {
        listener = server
        listening = true
        error = ""
        resolve()
      })
    })

  const stopListener = () =>
    new Promise<void>((resolve) => {
      if (!listener) return resolve()
      const current = listener
      listener = undefined
      listening = false
      current.closeAllConnections?.()
      current.close(() => resolve())
    })

  // ── Internet link without a domain: a Cloudflare quick tunnel ─────────────
  const binaryName = process.platform === "win32" ? "cloudflared.exe" : "cloudflared"
  const downloadUrl = () => {
    const arch = process.arch === "arm64" && process.platform !== "win32" ? "arm64" : "amd64"
    const base = "https://github.com/cloudflare/cloudflared/releases/latest/download"
    if (process.platform === "win32") return { url: `${base}/cloudflared-windows-amd64.exe`, archive: false }
    if (process.platform === "darwin") return { url: `${base}/cloudflared-darwin-${arch}.tgz`, archive: true }
    return { url: `${base}/cloudflared-linux-${arch}`, archive: false }
  }

  const findBinary = async () => {
    const own = join(input.userDataPath, "tools", binaryName)
    if (existsSync(own)) return own
    const found = await new Promise<string>((resolve) =>
      execFile(process.platform === "win32" ? "where" : "which", ["cloudflared"], (failed, out) =>
        resolve(failed ? "" : out.split(/\r?\n/)[0].trim()),
      ),
    )
    if (found) return found
    tunnelState = { status: "starting", url: "", message: "Downloading the tunnel helper…" }
    const source = downloadUrl()
    const response = await fetch(source.url)
    if (!response.ok) throw new Error(`The tunnel helper could not be downloaded (${response.status}).`)
    const bytes = Buffer.from(await response.arrayBuffer())
    mkdirSync(join(input.userDataPath, "tools"), { recursive: true })
    if (source.archive) {
      const archive = join(input.userDataPath, "tools", "cloudflared.tgz")
      writeFileSync(archive, bytes)
      await new Promise<void>((resolve, reject) =>
        execFile("tar", ["-xzf", archive, "-C", join(input.userDataPath, "tools")], (failed) => (failed ? reject(failed) : resolve())),
      )
    } else {
      writeFileSync(own, bytes)
    }
    if (process.platform !== "win32") chmodSync(own, 0o755)
    return own
  }

  const stopTunnel = () => {
    const current = tunnelProcess
    tunnelProcess = undefined
    current?.kill()
    tunnelState = { status: "off", url: "", message: "" }
  }

  const startTunnel = async () => {
    stopTunnel()
    tunnelState = { status: "starting", url: "", message: "Opening the tunnel…" }
    try {
      const binary = await findBinary()
      const child = spawn(binary, ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${config.port}`], { windowsHide: true })
      tunnelProcess = child
      const watch = (chunk: Buffer) => {
        const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(chunk.toString())
        if (match && tunnelProcess === child) tunnelState = { status: "on", url: match[0], message: "" }
      }
      child.stdout?.on("data", watch)
      child.stderr?.on("data", watch)
      child.on("exit", () => {
        if (tunnelProcess === child) {
          tunnelProcess = undefined
          if (tunnelState.status !== "off") tunnelState = { status: "error", url: "", message: "The tunnel closed." }
        }
      })
      child.on("error", (cause) => {
        tunnelState = { status: "error", url: "", message: String(cause.message) }
      })
    } catch (cause) {
      tunnelState = { status: "error", url: "", message: cause instanceof Error ? cause.message : String(cause) }
    }
  }

  const apply = async (previous?: Stored) => {
    const portChanged = previous && previous.port !== config.port
    if (!config.enabled || portChanged) await stopListener()
    if (config.enabled && !listener) await startListener()
    const wantTunnel = config.enabled && config.tunnel && listening
    if (!wantTunnel) stopTunnel()
    else if (tunnelState.status === "off" || tunnelState.status === "error" || portChanged) void startTunnel()
  }

  const state = (): RemoteAccessState => ({
    ...config,
    addresses: lanAddresses(),
    listening,
    error,
    tunnelState,
  })

  getStore().set(KEY, config)
  void apply()

  ipcMain.handle("remote-access:get", () => state())
  ipcMain.handle(
    "remote-access:set",
    async (_event, patch: { enabled?: boolean; port?: number; username?: string; password?: string; tunnel?: boolean }) => {
      const previous = config
      const next: Stored = { ...config }
      if (typeof patch.enabled === "boolean") next.enabled = patch.enabled
      if (typeof patch.tunnel === "boolean") next.tunnel = patch.tunnel
      if (Number.isInteger(patch.port) && patch.port! > 1023 && patch.port! < 65536) next.port = patch.port!
      if (typeof patch.username === "string" && patch.username.trim()) next.username = patch.username.trim()
      if (typeof patch.password === "string" && patch.password.length >= 4) next.password = patch.password
      config = next
      getStore().set(KEY, config)
      await apply(previous)
      return state()
    },
  )

  // A new password ends every link that was handed out, and a fresh tunnel ends the
  // old address. That is the thing to press when a link has travelled too far, when
  // the tunnel came back on a different address, or when a device is stuck on a
  // stale cookie.
  ipcMain.handle("remote-access:reset", async () => {
    config = { ...config, password: randomBytes(9).toString("base64url") }
    getStore().set(KEY, config)
    stopTunnel()
    await stopListener()
    await apply(config)
    return state()
  })
}
