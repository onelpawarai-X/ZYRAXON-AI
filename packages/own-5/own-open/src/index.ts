// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Opens URLs, files and applications with the platform handler: `open` on
 * macOS, `xdg-open`/`gio` on Linux, `start` on Windows and `wslview`/`cmd` on WSL.
 */

import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { homedir } from "node:os"

export type OpenPlatform = "darwin" | "win32" | "linux" | "wsl" | "android" | "freebsd" | "openbsd" | "sunos" | "aix" | "unknown"

export interface OpenApp {
  name: string
  arguments?: string[]
}

export interface OpenOptions {
  /** Wait for the handler to exit and resolve with its exit code. */
  wait?: boolean
  /** Do not focus the opened window (macOS). */
  background?: boolean
  /** Force a new instance of the handler (macOS). */
  newInstance?: boolean
  /** Open with a specific application. */
  app?: string | OpenApp
  /** Treat a non-zero handler exit code as success. */
  allowNonzeroExitCode?: boolean
}

export interface OpenCommand {
  command: string
  args: string[]
  options?: { windowsVerbatimArguments?: boolean; detached?: boolean }
}

export class OpenError extends Error {
  readonly code: string

  constructor(message: string, code = "EOPEN") {
    super(message)
    this.name = "OpenError"
    this.code = code
  }
}

/** Detects the runtime platform, including WSL. */
export function detectPlatform(): OpenPlatform {
  if (process.platform === "win32") return "win32"
  if (process.platform === "darwin") return "darwin"
  if (isWsl()) return "wsl"
  const known: OpenPlatform[] = ["linux", "android", "freebsd", "openbsd", "sunos", "aix"]
  return (known.find((candidate) => candidate === process.platform) ?? "unknown") as OpenPlatform
}

/** Detects WSL by inspecting `/proc/version`. */
export function isWsl(): boolean {
  if (process.platform !== "linux") return false
  try {
    return /microsoft/i.test(readFileSync("/proc/version", "utf8"))
  } catch {
    return false
  }
}

function quoteForCmd(value: string): string {
  return `"${value.replace(/"/g, '""')}"`
}

function appName(app: string | OpenApp): string {
  return typeof app === "string" ? app : app.name
}

function appArgs(app: string | OpenApp): string[] {
  return typeof app === "string" ? [] : (app.arguments ?? [])
}

/** Builds the platform command for a target without executing it. */
export function buildOpenCommand(
  target: string,
  options: OpenOptions = {},
  platform: OpenPlatform = detectPlatform(),
): OpenCommand {
  if (typeof target !== "string" || target.trim() === "") throw new TypeError("target must be a non-empty string")

  switch (platform) {
    case "darwin": {
      const args: string[] = []
      if (options.app) args.push("-a", appName(options.app), ...appArgs(options.app))
      if (options.newInstance) args.push("-n")
      if (options.background) args.push("-g")
      if (options.wait) args.push("-W")
      args.push(target)
      return { command: "open", args }
    }
    case "win32": {
      const parts = [`start ""`]
      if (options.app) parts.push(quoteForCmd(appName(options.app)), ...appArgs(options.app).map(quoteForCmd))
      parts.push(quoteForCmd(target))
      return {
        command: process.env.COMSPEC ?? "cmd.exe",
        args: ["/d", "/s", "/c", parts.join(" ")],
        options: { windowsVerbatimArguments: true },
      }
    }
    case "wsl": {
      const command = existsSync("/usr/bin/wslview") || existsSync("/usr/local/bin/wslview") ? "wslview" : "cmd.exe"
      if (command === "wslview") return { command, args: [target] }
      return {
        command,
        args: ["/d", "/s", "/c", `start "" ${quoteForCmd(target)}`],
        options: { windowsVerbatimArguments: true },
      }
    }
    default: {
      if (options.app) {
        return { command: "gtk-launch", args: [appName(options.app), ...appArgs(options.app)] }
      }
      const command = existsSync("/usr/bin/xdg-open") || existsSync("/usr/local/bin/xdg-open") ? "xdg-open" : "gio"
      return command === "gio" ? { command, args: ["open", target] } : { command, args: [target] }
    }
  }
}

function run(command: OpenCommand, options: OpenOptions): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.command, command.args, {
      stdio: options.wait ? "inherit" : "ignore",
      detached: !options.wait,
      windowsVerbatimArguments: command.options?.windowsVerbatimArguments,
    })
    child.once("error", (error) => reject(error))
    if (options.wait) {
      child.once("close", (code) => {
        if (code !== 0 && !options.allowNonzeroExitCode) {
          reject(new OpenError(`handler exited with code ${code}`, "EEXIT"))
          return
        }
        resolve(child)
      })
      return
    }
    child.unref()
    resolve(child)
  })
}

/** Opens a URL or file with the default handler (or `options.app`). */
export function open(target: string, options: OpenOptions = {}): Promise<ChildProcess> {
  return run(buildOpenCommand(target, options), options)
}

/** Opens an application by name. */
export function openApp(name: string, options: OpenOptions = {}): Promise<ChildProcess> {
  const platform = detectPlatform()
  if (platform === "darwin") {
    return run({ command: "open", args: ["-a", name, ...(options.wait ? ["-W"] : [])] }, options)
  }
  if (platform === "win32" || platform === "wsl") {
    return run(
      {
        command: platform === "wsl" && existsSync("/usr/bin/wslview") ? "wslview" : (process.env.COMSPEC ?? "cmd.exe"),
        args: ["/d", "/s", "/c", `start "" ${quoteForCmd(name)}`],
        options: { windowsVerbatimArguments: true },
      },
      options,
    )
  }
  return run({ command: "gtk-launch", args: [name] }, options)
}

export interface AppInfo {
  name: string
  path: string
}

/** Lists installed applications (macOS bundles or Linux `.desktop` entries). */
export function getApps(dirs?: string[]): AppInfo[] {
  const platform = detectPlatform()
  const apps: AppInfo[] = []

  if (platform === "darwin") {
    const roots = dirs ?? ["/Applications", "/System/Applications", join(homedir(), "Applications")]
    for (const root of roots) {
      let entries: string[] = []
      try {
        entries = readdirSync(root)
      } catch {
        continue
      }
      for (const entry of entries) {
        if (entry.endsWith(".app")) apps.push({ name: basename(entry, ".app"), path: join(root, entry) })
      }
    }
    return apps
  }

  const roots = dirs ?? [
    "/usr/share/applications",
    "/usr/local/share/applications",
    join(homedir(), ".local/share/applications"),
  ]
  for (const root of roots) {
    let entries: string[] = []
    try {
      entries = readdirSync(root)
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.endsWith(".desktop")) continue
      const path = join(root, entry)
      try {
        const content = readFileSync(path, "utf8")
        const name = /^Name=(.+)$/m.exec(content)?.[1]?.trim()
        if (name) apps.push({ name, path })
      } catch {
        continue
      }
    }
  }
  return apps
}

export interface OpenApi {
  (target: string, options?: OpenOptions): Promise<ChildProcess>
  open: typeof open
  openApp: typeof openApp
  apps: typeof getApps
  detectPlatform: typeof detectPlatform
  isWsl: typeof isWsl
  buildOpenCommand: typeof buildOpenCommand
  OpenError: typeof OpenError
}

const openFn = open as OpenApi
openFn.open = open
openFn.openApp = openApp
openFn.apps = getApps
openFn.detectPlatform = detectPlatform
openFn.isWsl = isWsl
openFn.buildOpenCommand = buildOpenCommand
openFn.OpenError = OpenError

export default openFn
