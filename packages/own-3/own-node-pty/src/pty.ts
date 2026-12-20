// Copyright (c) 2026 onelpawarai. All rights reserved.

import { spawn as spawnProcess, type ChildProcess } from "node:child_process"
import { existsSync } from "node:fs"
import { DbError } from "@zyraxon-ai/own-db"

export interface PtyOptions {
  name?: string
  cols?: number
  rows?: number
  cwd?: string
  env?: Record<string, string | undefined>
  encoding?: "utf8" | null
  /** Force the pipe fallback even when a pty allocator is available. */
  forcePipe?: boolean
  /** Use `winpty` on Windows when present. */
  useConpty?: boolean
}

export interface Disposable {
  dispose(): void
}

export interface ExitEvent {
  exitCode: number
  signal?: number | string
}

export interface IPty {
  readonly pid: number
  readonly process: string
  readonly cols: number
  readonly rows: number
  readonly backend: "pty" | "pipe"
  onData(listener: (data: string) => void): Disposable
  onExit(listener: (event: ExitEvent) => void): Disposable
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(signal?: string): void
  pause(): void
  resume(): void
  clear(): void
}

const isWindows = process.platform === "win32"

/** Locates a pty allocator for the current platform. */
export function detectPtySupport(): { available: boolean; command?: string; backend: "pty" | "pipe" } {
  if (isWindows) {
    const winpty = ["winpty.exe", "C:/Program Files/Git/usr/bin/winpty.exe"].find((candidate) => candidate.includes("/") ? existsSync(candidate) : true)
    return winpty ? { available: true, command: winpty, backend: "pty" } : { available: false, backend: "pipe" }
  }
  for (const candidate of ["/usr/bin/script", "/bin/script", "/usr/local/bin/script"]) {
    if (existsSync(candidate)) return { available: true, command: candidate, backend: "pty" }
  }
  return { available: false, backend: "pipe" }
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function buildCommand(file: string, args: readonly string[]): string {
  return [file, ...args].map(shellQuote).join(" ")
}

class PtyProcess implements IPty {
  cols: number
  rows: number
  readonly backend: "pty" | "pipe"
  private readonly dataListeners = new Set<(data: string) => void>()
  private readonly exitListeners = new Set<(event: ExitEvent) => void>()
  private exited = false
  private paused = false

  constructor(
    private readonly child: ChildProcess,
    readonly process: string,
    backend: "pty" | "pipe",
    cols: number,
    rows: number,
  ) {
    this.backend = backend
    this.cols = cols
    this.rows = rows
    child.stdout?.setEncoding("utf8")
    child.stderr?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => this.emitData(chunk))
    child.stderr?.on("data", (chunk: string) => this.emitData(chunk))
    child.on("exit", (code, signal) => {
      this.exited = true
      for (const listener of this.exitListeners) listener({ exitCode: code ?? 0, signal: signal ?? undefined })
    })
    child.on("error", (error) => {
      if (!this.exited) this.emitData(`\r\n[pty error] ${error.message}\r\n`)
    })
  }

  get pid(): number {
    return this.child.pid ?? -1
  }

  private emitData(data: string): void {
    if (this.paused) return
    for (const listener of this.dataListeners) listener(data)
  }

  onData(listener: (data: string) => void): Disposable {
    this.dataListeners.add(listener)
    return { dispose: () => this.dataListeners.delete(listener) }
  }

  onExit(listener: (event: ExitEvent) => void): Disposable {
    this.exitListeners.add(listener)
    return { dispose: () => this.exitListeners.delete(listener) }
  }

  write(data: string): void {
    if (this.exited) return
    this.child.stdin?.write(data)
  }

  resize(cols: number, rows: number): void {
    this.cols = Math.max(1, Math.floor(cols))
    this.rows = Math.max(1, Math.floor(rows))
    if (this.exited) return
    if (this.backend === "pty" && !isWindows) {
      // `stty` inside the allocated pty applies the new window size and raises SIGWINCH.
      this.child.stdin?.write(`stty rows ${this.rows} cols ${this.cols}\n`)
      try {
        if (this.child.pid) process.kill(-this.child.pid, "SIGWINCH")
      } catch {
        this.child.kill("SIGWINCH")
      }
      return
    }
    this.child.kill("SIGWINCH")
  }

  kill(signal = "SIGTERM"): void {
    if (this.exited) return
    if (isWindows) {
      this.child.kill()
      return
    }
    try {
      if (this.backend === "pty" && this.child.pid) {
        process.kill(-this.child.pid, signal as NodeJS.Signals)
        return
      }
    } catch {
      void 0
    }
    this.child.kill(signal as NodeJS.Signals)
  }

  pause(): void {
    this.paused = true
    this.child.stdout?.pause()
    this.child.stderr?.pause()
  }

  resume(): void {
    this.paused = false
    this.child.stdout?.resume()
    this.child.stderr?.resume()
  }

  clear(): void {
    for (const listener of this.dataListeners) listener("\x1b[2J\x1b[H")
  }
}

/** Spawns a command attached to a pseudo-terminal (or pipes when unavailable). */
export function spawn(file: string, args: readonly string[] = [], options: PtyOptions = {}): IPty {
  const cols = options.cols ?? 80
  const rows = options.rows ?? 24
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries({ ...process.env, ...options.env })) if (value !== undefined) env[key] = value
  env.TERM = env.TERM ?? "xterm-256color"
  env.COLUMNS = String(cols)
  env.LINES = String(rows)
  const support = options.forcePipe ? { available: false, backend: "pipe" as const } : detectPtySupport()
  const cwd = options.cwd ?? process.cwd()
  try {
    if (support.available && support.backend === "pty") {
      const command = buildCommand(file, args)
      if (isWindows) {
        const child = spawnProcess(support.command ?? "winpty.exe", [file, ...args], { cwd, env, windowsHide: true })
        return new PtyProcess(child, file, "pty", cols, rows)
      }
      const child = spawnProcess(support.command ?? "/usr/bin/script", ["-qefc", command, "/dev/null"], { cwd, env, stdio: ["pipe", "pipe", "pipe"], detached: true })
      return new PtyProcess(child, file, "pty", cols, rows)
    }
    const child = spawnProcess(file, [...args], { cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    return new PtyProcess(child, file, "pipe", cols, rows)
  } catch (error) {
    throw DbError.from(error, { code: "PTY_SPAWN", category: "internal", driver: "node-pty" })
  }
}
