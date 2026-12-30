// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Command execution with timeouts, environment control and line streaming.
 *
 * Built on `node:child_process` so the executor behaves identically on Node and
 * Bun; `Bun.spawn` is not available in every runtime this package supports.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { statSync } from "node:fs"
import { delimiter } from "node:path"

export class CommandError extends Error {
  readonly code: string
  readonly command: string
  readonly exitCode: number | null
  readonly stderr: string
  constructor(
    message: string,
    options: { code?: string; command: string; exitCode?: number | null; stderr?: string; cause?: unknown },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "CommandError"
    this.code = options.code ?? "COMMAND_ERROR"
    this.command = options.command
    this.exitCode = options.exitCode ?? null
    this.stderr = options.stderr ?? ""
  }
}

export interface CommandOptions {
  cwd?: string
  env?: Record<string, string | undefined>
  stdin?: string
  timeoutMs?: number
  signal?: AbortSignal
  /** When false the non-zero exit code is returned instead of thrown. */
  throwOnError?: boolean
  shell?: boolean
}

export interface CommandResult {
  command: string
  args: string[]
  exitCode: number
  stdout: string
  stderr: string
  durationMs: number
}

export interface CommandOutput {
  exitCode: number
  stdout: string
  stderr: string
}

interface SpawnOutcome {
  exitCode: number
  stdout: string
  stderr: string
  timedOut: boolean
}

function spawnCommand(
  command: string,
  args: string[],
  options: CommandOptions & { env: Record<string, string | undefined> },
): ChildProcessWithoutNullStreams {
  return spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env } as NodeJS.ProcessEnv,
    stdio: ["pipe", "pipe", "pipe"],
    shell: options.shell ?? false,
  }) as ChildProcessWithoutNullStreams
}

/** Runs the child to completion, collecting output and honouring timeouts/aborts. */
function collect(
  child: ChildProcessWithoutNullStreams,
  options: { stdin?: string; timeoutMs?: number; signal?: AbortSignal },
): Promise<SpawnOutcome> {
  return new Promise<SpawnOutcome>((resolve, reject) => {
    let stdout = ""
    let stderr = ""
    let timedOut = false
    let settled = false

    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => (stdout += chunk))
    child.stderr.on("data", (chunk: string) => (stderr += chunk))
    child.stdin.on("error", () => undefined)

    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener("abort", onAbort)
      fn()
    }
    const onAbort = () => child.kill("SIGKILL")

    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true
            child.kill("SIGKILL")
          }, options.timeoutMs)

    if (options.signal) {
      if (options.signal.aborted) onAbort()
      else options.signal.addEventListener("abort", onAbort, { once: true })
    }

    child.once("error", (error) => finish(() => reject(error)))
    child.once("close", (code) =>
      finish(() => resolve({ exitCode: code ?? (timedOut ? 137 : 1), stdout, stderr, timedOut })),
    )

    if (options.stdin === undefined) child.stdin.end()
    else child.stdin.end(options.stdin)
  })
}

export class CommandExecutor {
  constructor(private readonly defaults: Pick<CommandOptions, "env" | "cwd" | "timeoutMs"> = {}) {}

  async exec(command: string, args: string[] = [], options: CommandOptions = {}): Promise<CommandResult> {
    const started = performance.now()
    const timeoutMs = options.timeoutMs ?? this.defaults.timeoutMs
    const label = [command, ...args].join(" ")

    let outcome: SpawnOutcome
    try {
      const child = spawnCommand(command, args, {
        ...options,
        cwd: options.cwd ?? this.defaults.cwd,
        env: { ...this.defaults.env, ...options.env },
      })
      outcome = await collect(child, { stdin: options.stdin, timeoutMs, signal: options.signal })
    } catch (error) {
      throw new CommandError(`failed to run ${label}`, { command: label, cause: error })
    }

    const result: CommandResult = {
      command,
      args,
      exitCode: outcome.exitCode,
      stdout: outcome.stdout,
      stderr: outcome.stderr,
      durationMs: performance.now() - started,
    }
    if (outcome.exitCode !== 0 && options.throwOnError !== false) {
      throw new CommandError(`${command} exited with code ${outcome.exitCode}${outcome.stderr ? `: ${outcome.stderr.trim()}` : ""}`, {
        code: outcome.timedOut || outcome.exitCode === 124 || outcome.exitCode === 137 ? "COMMAND_TIMEOUT" : "COMMAND_FAILED",
        command: label,
        exitCode: outcome.exitCode,
        stderr: outcome.stderr,
      })
    }
    return result
  }

  async run(command: string, options: CommandOptions & { args?: string[] } = {}): Promise<CommandOutput> {
    const result = await this.exec(command, options.args ?? [], { ...options, throwOnError: false })
    return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr }
  }

  /** Streams stdout line by line while still collecting the full output. */
  async *streamLines(command: string, args: string[] = [], options: CommandOptions = {}): AsyncGenerator<string, CommandResult> {
    const started = performance.now()
    const timeoutMs = options.timeoutMs ?? this.defaults.timeoutMs
    const child = spawnCommand(command, args, {
      ...options,
      cwd: options.cwd ?? this.defaults.cwd,
      env: { ...this.defaults.env, ...options.env },
    })

    const stderrPromise = new Promise<string>((resolve) => {
      let stderr = ""
      child.stderr.setEncoding("utf8")
      child.stderr.on("data", (chunk: string) => (stderr += chunk))
      child.stderr.once("close", () => resolve(stderr))
    })
    const exitPromise = new Promise<number>((resolve, reject) => {
      child.once("error", reject)
      child.once("close", (code) => resolve(code ?? 1))
    })

    let timer: ReturnType<typeof setTimeout> | undefined
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs)
    }

    child.stdin.on("error", () => undefined)
    if (options.stdin === undefined) child.stdin.end()
    else child.stdin.end(options.stdin)

    let stdout = ""
    let buffer = ""
    child.stdout.setEncoding("utf8")
    for await (const chunk of child.stdout as AsyncIterable<string>) {
      buffer += chunk
      let index = buffer.indexOf("\n")
      while (index !== -1) {
        const line = buffer.slice(0, index)
        stdout += `${line}\n`
        yield line
        buffer = buffer.slice(index + 1)
        index = buffer.indexOf("\n")
      }
    }
    if (buffer.length > 0) {
      stdout += buffer
      yield buffer
    }

    const [exitCode, stderr] = await Promise.all([exitPromise, stderrPromise])
    if (timer) clearTimeout(timer)
    return { command, args, exitCode, stdout, stderr, durationMs: performance.now() - started }
  }

  which(command: string): string | null {
    const path = process.env.PATH ?? ""
    for (const directory of path.split(delimiter)) {
      if (!directory) continue
      const candidate = `${directory}/${command}`
      try {
        if (statSync(candidate).isFile()) return candidate
      } catch {
        continue
      }
    }
    return null
  }
}

export const commandExecutor = new CommandExecutor()
