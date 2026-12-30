// Copyright (c) 2026 onelpawarai. All rights reserved.

import { spawn, execFile, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { networkInterfaces } from "node:os"
import { join } from "node:path"
import { ipcMain } from "electron"
import { createRemoteGate } from "./remote-gate"
import { getStore } from "./store"

/**
 * Remote access: this computer's whole app, opened from any browser.
 *
 * The app's own server stays on loopback with its own private password. This file
 * puts a front door in front of it (`remote-gate.ts`), asks for the username and
 * password the person chose in Settings, then passes the request through. Turning
 * access on or off, changing the password or moving the port takes effect at once,
 * with no restart.
 *
 * "Internet link" needs no domain: it starts a free Cloudflare quick tunnel to the
 * front door and reports the address it was given.
 */

const KEY = "remoteAccess"
const DEFAULT_PORT = 4747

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

export function registerRemoteAccessIpc(input: { internal: Internal; userDataPath: string }) {
  let config = readStored()
  let tunnelProcess: ChildProcess | undefined
  let tunnelState: TunnelState = { status: "off", url: "", message: "" }

  const gate = createRemoteGate({
    targetUrl: input.internal.url,
    targetPassword: input.internal.password,
    port: config.port,
    credentials: { username: config.username, password: config.password },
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
    const portChanged = previous !== undefined && previous.port !== config.port
    gate.update({ credentials: { username: config.username, password: config.password }, port: config.port })
    // A different port means a different socket; the old one has to go first.
    if (portChanged) await gate.stop()
    if (!config.enabled) await gate.stop()
    else if (!gate.state().listening) await gate.start()

    const wantTunnel = config.enabled && config.tunnel && gate.state().listening
    if (!wantTunnel) stopTunnel()
    else if (tunnelState.status === "off" || tunnelState.status === "error" || portChanged) void startTunnel()
  }

  const state = (): RemoteAccessState => ({
    ...config,
    addresses: lanAddresses(),
    listening: gate.state().listening,
    error: gate.state().error,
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
    gate.update({ credentials: { username: config.username, password: config.password } })
    await apply(config)
    return state()
  })
}
