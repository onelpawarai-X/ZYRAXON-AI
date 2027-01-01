// Copyright (c) 2027 onelpawarai. All rights reserved.

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { basename } from "node:path"
import { BrowserError } from "@zyraxon-ai/own-browser-core"

export class RingBuffer {
  readonly maxBytes: number
  #chunks: string[] = []
  #bytes = 0
  #dropped = 0

  constructor(maxBytes = 256 * 1024) {
    this.maxBytes = maxBytes
  }

  push(chunk: string): void {
    this.#chunks.push(chunk)
    this.#bytes += chunk.length
    while (this.#bytes > this.maxBytes && this.#chunks.length > 1) {
      const removed = this.#chunks.shift()!
      this.#bytes -= removed.length
      this.#dropped += removed.length
    }
  }

  get dropped(): number {
    return this.#dropped
  }

  toString(tail?: number): string {
    const value = this.#chunks.join("")
    if (tail !== undefined && tail > 0 && value.length > tail) return value.slice(-tail)
    return value
  }
}

export interface ProcessStartOptions {
  command: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  timeoutMs?: number
  shell?: boolean
  stdin?: boolean
}

export interface ProcessRecord {
  id: string
  command: string
  args: string[]
  pid: number | undefined
  startedAt: number
  exitedAt?: number
  exitCode?: number | null
  signal?: string | null
  status: "running" | "exited" | "failed"
  stdout: RingBuffer
  stderr: RingBuffer
  timedOut: boolean
  child?: ChildProcessWithoutNullStreams
}

export interface ProcessSummary {
  id: string
  command: string
  args: string[]
  pid?: number
  status: ProcessRecord["status"]
  exitCode?: number | null
  uptimeMs: number
  stdoutBytes: number
  stderrBytes: number
}

export interface ProcessServiceOptions {
  cwd?: string
  maxOutputBytes?: number
  defaultTimeoutMs?: number
  allowedExecutables?: string[]
  envAllowlist?: string[]
  denyPatterns?: RegExp[]
  maxProcesses?: number
}

const DEFAULT_DENY = [
  /^\s*rm\s+(-[a-zA-Z]*\s+)*-?[a-zA-Z]*[rf][a-zA-Z]*\s+\/(\s|$)/,
  /\bmkfs(\.\w+)?\b/,
  /\bdd\s+if=/,
  /\b(shutdown|reboot|halt|poweroff)\b/,
  /:\s*\(\s*\)\s*\{/,
  /\bchmod\s+-R\s+777\s+\//,
  /\b(curl|wget)\b[^|]*\|\s*(ba)?sh\b/,
]

/** Supervises child processes with bounded output buffers and a command guard. */
export class ProcessService {
  readonly records = new Map<string, ProcessRecord>()
  readonly options: ProcessServiceOptions
  readonly denied: Array<{ command: string; pattern: string }> = []
  #counter = 0

  constructor(options: ProcessServiceOptions = {}) {
    this.options = options
  }

  #check(command: string, args: string[]): void {
    const line = [command, ...args].join(" ")
    const patterns = [...DEFAULT_DENY, ...(this.options.denyPatterns ?? [])]
    for (const pattern of patterns) {
      if (pattern.test(line)) {
        this.denied.push({ command: line, pattern: String(pattern) })
        throw new BrowserError(`command blocked by policy: ${line}`, { code: "sandbox", retryable: false, details: { pattern: String(pattern) } })
      }
    }
    if (this.options.allowedExecutables && !this.options.allowedExecutables.includes(basename(command))) {
      throw new BrowserError(`executable ${basename(command)} is not in the allow list`, { code: "sandbox", retryable: false })
    }
    if (this.records.size >= (this.options.maxProcesses ?? 32)) {
      const finished = [...this.records.values()].find((record) => record.status !== "running")
      if (finished) this.records.delete(finished.id)
      else throw new BrowserError(`process limit reached (${this.options.maxProcesses ?? 32})`, { code: "action", retryable: false })
    }
  }

  #env(extra?: Record<string, string>): Record<string, string> {
    const base: Record<string, string> = {
      PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
      HOME: process.env.HOME ?? "/tmp",
      LANG: process.env.LANG ?? "C.UTF-8",
    }
    if (this.options.envAllowlist) {
      for (const key of this.options.envAllowlist) {
        const value = process.env[key]
        if (value !== undefined) base[key] = value
      }
    } else {
      Object.assign(base, process.env as Record<string, string>)
    }
    return { ...base, ...extra }
  }

  start(options: ProcessStartOptions): ProcessSummary {
    this.#check(options.command, options.args ?? [])
    this.#counter += 1
    const id = `proc-${this.#counter}`
    const child = spawn(options.command, options.args ?? [], {
      cwd: options.cwd ?? this.options.cwd ?? process.cwd(),
      env: this.#env(options.env),
      shell: options.shell ?? false,
      stdio: ["pipe", "pipe", "pipe"],
    })
    const record: ProcessRecord = {
      id,
      command: options.command,
      args: options.args ?? [],
      pid: child.pid,
      startedAt: Date.now(),
      status: "running",
      stdout: new RingBuffer(this.options.maxOutputBytes ?? 256 * 1024),
      stderr: new RingBuffer(this.options.maxOutputBytes ?? 256 * 1024),
      timedOut: false,
      child,
    }
    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => record.stdout.push(chunk))
    child.stderr.on("data", (chunk: string) => record.stderr.push(chunk))
    child.on("error", (error) => {
      record.stderr.push(`${error.message}\n`)
      record.status = "failed"
      record.exitedAt = Date.now()
    })
    child.on("exit", (code, signal) => {
      record.exitCode = code
      record.signal = signal
      record.exitedAt = Date.now()
      record.status = code === 0 ? "exited" : "failed"
    })
    const timeoutMs = options.timeoutMs ?? this.options.defaultTimeoutMs
    if (timeoutMs && timeoutMs > 0) {
      const timer = setTimeout(() => {
        if (record.status === "running") {
          record.timedOut = true
          child.kill("SIGKILL")
        }
      }, timeoutMs)
      timer.unref?.()
      child.on("exit", () => clearTimeout(timer))
    }
    this.records.set(id, record)
    return this.#summary(record)
  }

  #record(id: string): ProcessRecord {
    const record = this.records.get(id)
    if (!record) throw new BrowserError(`unknown process ${id}`, { code: "action", retryable: false })
    return record
  }

  #summary(record: ProcessRecord): ProcessSummary {
    return {
      id: record.id,
      command: record.command,
      args: record.args,
      pid: record.pid,
      status: record.status,
      exitCode: record.exitCode,
      uptimeMs: (record.exitedAt ?? Date.now()) - record.startedAt,
      stdoutBytes: record.stdout.toString().length,
      stderrBytes: record.stderr.toString().length,
    }
  }

  list(): ProcessSummary[] {
    return [...this.records.values()].map((record) => this.#summary(record))
  }

  output(id: string, options: { stream?: "stdout" | "stderr" | "both"; tail?: number } = {}): { id: string; status: string; stdout?: string; stderr?: string; exitCode?: number | null; dropped: { stdout: number; stderr: number } } {
    const record = this.#record(id)
    const stream = options.stream ?? "both"
    return {
      id,
      status: record.status,
      ...(stream !== "stderr" ? { stdout: record.stdout.toString(options.tail) } : {}),
      ...(stream !== "stdout" ? { stderr: record.stderr.toString(options.tail) } : {}),
      exitCode: record.exitCode,
      dropped: { stdout: record.stdout.dropped, stderr: record.stderr.dropped },
    }
  }

  write(id: string, input: string, options: { newline?: boolean } = {}): void {
    const record = this.#record(id)
    if (record.status !== "running" || !record.child) throw new BrowserError(`process ${id} is not running`, { code: "action", retryable: false })
    record.child.stdin.write(options.newline === false ? input : `${input}\n`)
  }

  kill(id: string, signal: NodeJS.Signals = "SIGTERM"): ProcessSummary {
    const record = this.#record(id)
    if (record.status === "running" && record.child) record.child.kill(signal)
    return this.#summary(record)
  }

  async wait(id: string, timeoutMs = 30_000): Promise<ProcessSummary> {
    const record = this.#record(id)
    if (record.status !== "running") return this.#summary(record)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new BrowserError(`process ${id} did not exit within ${timeoutMs}ms`, { code: "timeout" })), timeoutMs)
      record.child!.once("exit", () => {
        clearTimeout(timer)
        resolve()
      })
    })
    return this.#summary(record)
  }

  closeAll(): void {
    for (const record of this.records.values()) {
      if (record.status === "running" && record.child) record.child.kill("SIGKILL")
    }
    this.records.clear()
  }
}
