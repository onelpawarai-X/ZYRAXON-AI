// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Portable child-process spawning: shebang handling on POSIX, `PATHEXT` and
 * `cmd.exe` shim quoting on Windows, and clearer ENOENT diagnostics.
 */

import {
  spawn as nodeSpawn,
  spawnSync as nodeSpawnSync,
  type ChildProcess,
  type SpawnOptions,
  type SpawnSyncOptions,
  type SpawnSyncReturns,
} from "node:child_process"
import { accessSync, constants, readFileSync, statSync } from "node:fs"
import { extname } from "node:path"
import which from "@zyraxon-ai/own-which"

export interface Shebang {
  command: string
  args: string[]
}

export interface ResolvedCommand {
  command: string
  args: string[]
  options: SpawnOptions
}

const MAX_SHEBANG_BYTES = 150

/** Parses a `#!` line into an interpreter command and arguments. */
export function parseShebang(content: string): Shebang | null {
  if (!content.startsWith("#!")) return null
  const line = content.split(/\r?\n/, 1)[0]!.slice(2).trim()
  if (!line) return null
  const parts = line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []
  if (!parts.length) return null
  const [command, ...rest] = parts
  let args = rest.map((part) => part.replace(/^(['"])(.*)\1$/, "$2"))
  if (/(^|[\\/])env$/.test(command!) && args[0] === "-S") args = args.slice(1)
  return { command: command!, args }
}

/** Reads the shebang of an executable file, if any. */
export function getShebang(file: string): Shebang | null {
  try {
    const content = readFileSync(file)
    return parseShebang(content.subarray(0, Math.min(MAX_SHEBANG_BYTES, content.length)).toString("utf8"))
  } catch {
    return null
  }
}

/** Escapes a single argument for `cmd.exe` (quotes plus caret-escaped metacharacters). */
export function escapeArgument(argument: string, doubleEscapeMetaChars = false): string {
  let value = `${argument}`
  value = value.replace(/(\\*)"/g, '$1$1\\"')
  value = value.replace(/(\\*)$/, "$1$1")
  value = `"${value}"`
  value = value.replace(/[&|<>^]/g, "^$&")
  if (doubleEscapeMetaChars) value = value.replace(/[&|<>^]/g, "^$&")
  return value
}

/** Escapes the command portion of a `cmd.exe` invocation. */
export function escapeCommand(command: string): string {
  return command.replace(/[&|<>^]/g, "^$&")
}

function isWindows(): boolean {
  return process.platform === "win32"
}

function envFor(options: SpawnOptions): NodeJS.ProcessEnv {
  return { ...process.env, ...(options.env ?? {}) }
}

function resolvePosix(command: string, args: string[], options: SpawnOptions): ResolvedCommand {
  const env = envFor(options)
  let resolved = command
  if (!command.includes("/")) {
    resolved = which.sync(command, { path: env.PATH, nothrow: true }) ?? command
  }
  const shebang = getShebang(resolved)
  if (shebang) {
    return { command: shebang.command, args: [...shebang.args, resolved, ...args], options }
  }
  return { command: resolved, args, options }
}

function resolveWindows(command: string, args: string[], options: SpawnOptions): ResolvedCommand {
  const env = envFor(options)
  let resolved = command
  if (!/[\\/]/.test(command)) {
    resolved = which.sync(command, { path: env.PATH ?? env.Path, pathExt: env.PATHEXT, nothrow: true }) ?? command
  }
  const extension = extname(resolved).toLowerCase()
  if (extension === ".cmd" || extension === ".bat") {
    const comspec = env.comspec ?? env.ComSpec ?? env.COMSPEC ?? "cmd.exe"
    const commandLine = [escapeCommand(resolved), ...args.map((arg) => escapeArgument(arg))].join(" ")
    return {
      command: comspec,
      args: ["/d", "/s", "/c", `"${commandLine}"`],
      options: { ...options, windowsVerbatimArguments: true },
    }
  }
  return { command: resolved, args, options }
}

/** Resolves the real command, interpreter and arguments for a spawn call. */
export function resolveCommand(command: string, args: string[] = [], options: SpawnOptions = {}): ResolvedCommand {
  return isWindows() ? resolveWindows(command, args, options) : resolvePosix(command, args, options)
}

export const _parse = resolveCommand
export const _resolveCommand = resolveCommand
export const _parseShebang = parseShebang

/** Produces a clearer message for ENOENT/EACCES spawn failures. */
export function verifyENOENT(error: NodeJS.ErrnoException, command: string): NodeJS.ErrnoException {
  if (error.code !== "ENOENT" && error.code !== "EACCES") return error
  try {
    const stats = statSync(command)
    if (stats.isFile()) {
      accessSync(command, constants.X_OK)
    }
  } catch {
    // nothing to add
  }
  return error
}

export const _enoent = verifyENOENT

function attachDiagnostics(child: ChildProcess, command: string): ChildProcess {
  child.on("error", (error: NodeJS.ErrnoException) => {
    verifyENOENT(error, command)
  })
  return child
}

/** Spawns a command with cross-platform resolution. */
export function spawn(command: string, args: string[] = [], options: SpawnOptions = {}): ChildProcess {
  const resolved = resolveCommand(command, args, options)
  return attachDiagnostics(nodeSpawn(resolved.command, resolved.args, resolved.options), resolved.command)
}

/** Synchronously spawns a command with cross-platform resolution. */
export function spawnSync(
  command: string,
  args: string[] = [],
  options: SpawnSyncOptions = {},
): SpawnSyncReturns<Buffer> {
  const resolved = resolveCommand(command, args, options as SpawnOptions)
  return nodeSpawnSync(resolved.command, resolved.args, resolved.options as SpawnSyncOptions) as SpawnSyncReturns<Buffer>
}

export interface CrossSpawn {
  (command: string, args?: string[], options?: SpawnOptions): ChildProcess
  spawn: typeof spawn
  sync: typeof spawnSync
  spawnSync: typeof spawnSync
  parse: typeof resolveCommand
  parseShebang: typeof parseShebang
  getShebang: typeof getShebang
  escape: typeof escapeArgument
  escapeArgument: typeof escapeArgument
  escapeCommand: typeof escapeCommand
  resolveCommand: typeof resolveCommand
}

const crossSpawn = spawn as CrossSpawn
crossSpawn.spawn = spawn
crossSpawn.sync = spawnSync
crossSpawn.spawnSync = spawnSync
crossSpawn.parse = resolveCommand
crossSpawn.parseShebang = parseShebang
crossSpawn.getShebang = getShebang
crossSpawn.escape = escapeArgument
crossSpawn.escapeArgument = escapeArgument
crossSpawn.escapeCommand = escapeCommand
crossSpawn.resolveCommand = resolveCommand

export default crossSpawn
