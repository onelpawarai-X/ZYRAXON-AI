// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Process/terminal management with output capture and exit tracking. */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"

export class TerminalError extends Error {
  readonly code: string
  readonly processId?: string
  constructor(message: string, options: { code?: string; processId?: string; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "TerminalError"
    this.code = options.code ?? "TERMINAL_ERROR"
    this.processId = options.processId
  }
}

export interface TerminalProcessOptions {
  command: string
  args?: string[]
  cwd?: string
  env?: Record<string, string | undefined>
  timeoutMs?: number
}

export interface TerminalOutput {
  stdout: string
  stderr: string
  exitCode: number | null
  running: boolean
  truncated: boolean
}

interface ManagedProcess {
  id: string
  child: ChildProcessWithoutNullStreams
  stdout: string
  stderr: string
  truncated: boolean
  exitCode: number | null
  /** `exitCode` is null when the child died from a signal, so exit is tracked separately. */
  hasExited: boolean
  startedAt: number
  /** Resolves once stdio is drained and the process exited. */
  exited: Promise<number | null>
}

const MAX_BUFFER = 1024 * 1024

/**
 * Manages child processes with bounded output buffers.
 *
 * `node:child_process` is used directly so the same implementation works on Node
 * and Bun; `Bun.spawn` is not available in every runtime this package targets.
 */
export class NodeTerminal {
  private readonly processes = new Map<string, ManagedProcess>()
  private counter = 0

  constructor(private readonly maxBuffer = MAX_BUFFER) {}

  create(options: TerminalProcessOptions): { id: string; pid: number } {
    const id = `proc-${++this.counter}`
    const child = spawn(options.command, options.args ?? [], {
      cwd: options.cwd,
      env: { ...process.env, ...options.env } as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    }) as ChildProcessWithoutNullStreams

    const managed: ManagedProcess = {
      id,
      child,
      stdout: "",
      stderr: "",
      truncated: false,
      exitCode: null,
      hasExited: false,
      startedAt: Date.now(),
      exited: Promise.resolve(null),
    }
    // "close" fires after both stdio streams are drained, so no extra flush wait
    // is needed before reporting the captured output.
    managed.exited = new Promise<number | null>((resolve) => {
      child.once("close", (code) => {
        managed.exitCode = code
        managed.hasExited = true
        resolve(code)
      })
    })
    this.processes.set(id, managed)

    const append = (key: "stdout" | "stderr", text: string) => {
      if (managed[key].length + text.length > this.maxBuffer) {
        managed[key] = (managed[key] + text).slice(-this.maxBuffer)
        managed.truncated = true
      } else {
        managed[key] += text
      }
    }

    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => append("stdout", chunk))
    child.stderr.on("data", (chunk: string) => append("stderr", chunk))
    // Writing to an exited child raises EPIPE asynchronously; surface it through
    // `write` instead of letting it become an unhandled stream error.
    child.stdin.on("error", () => undefined)

    if (options.timeoutMs !== undefined) {
      const timer = setTimeout(() => {
        if (!managed.hasExited) child.kill("SIGKILL")
      }, options.timeoutMs)
      timer.unref?.()
    }
    return { id, pid: child.pid ?? -1 }
  }

  private get(id: string): ManagedProcess {
    const managed = this.processes.get(id)
    if (!managed) throw new TerminalError(`unknown process ${id}`, { code: "PROCESS_NOT_FOUND", processId: id })
    return managed
  }

  output(id: string): TerminalOutput {
    const managed = this.get(id)
    return {
      stdout: managed.stdout,
      stderr: managed.stderr,
      exitCode: managed.exitCode,
      running: !managed.hasExited,
      truncated: managed.truncated,
    }
  }

  async waitForExit(id: string, timeoutMs?: number): Promise<TerminalOutput> {
    const managed = this.get(id)
    if (timeoutMs === undefined) {
      await managed.exited
      return this.output(id)
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        managed.exited,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new TerminalError(`process ${id} did not exit in ${timeoutMs}ms`, {
                  code: "PROCESS_TIMEOUT",
                  processId: id,
                }),
              ),
            timeoutMs,
          )
        }),
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
    return this.output(id)
  }

  write(id: string, data: string): void {
    const managed = this.get(id)
    if (managed.hasExited) throw new TerminalError(`process ${id} has exited`, { code: "PROCESS_EXITED", processId: id })
    managed.child.stdin.write(data)
  }

  kill(id: string, signal: NodeJS.Signals = "SIGTERM"): void {
    const managed = this.get(id)
    if (!managed.hasExited) managed.child.kill(signal)
  }

  resize(id: string, _columns: number, _rows: number): void {
    // Pipes have no terminal size; the call is kept for API compatibility.
    this.get(id)
  }

  remove(id: string): void {
    const managed = this.get(id)
    if (!managed.hasExited) managed.child.kill("SIGKILL")
    this.processes.delete(id)
  }

  list(): Array<{ id: string; pid: number; running: boolean; startedAt: number }> {
    return [...this.processes.values()].map((managed) => ({
      id: managed.id,
      pid: managed.child.pid ?? -1,
      running: !managed.hasExited,
      startedAt: managed.startedAt,
    }))
  }

  killAll(): void {
    for (const managed of this.processes.values()) {
      if (!managed.hasExited) managed.child.kill("SIGKILL")
    }
  }
}

export const nodeTerminal = new NodeTerminal()
