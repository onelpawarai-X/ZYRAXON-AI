/** Command execution with timeouts, environment control and line streaming. */

import { statSync } from "node:fs"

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

export class CommandExecutor {
  constructor(private readonly defaults: Pick<CommandOptions, "env" | "cwd" | "timeoutMs"> = {}) {}

  async exec(command: string, args: string[] = [], options: CommandOptions = {}): Promise<CommandResult> {
    const started = performance.now()
    const timeoutMs = options.timeoutMs ?? this.defaults.timeoutMs
    const proc = Bun.spawn([command, ...args], {
      cwd: options.cwd ?? this.defaults.cwd,
      env: { ...process.env, ...this.defaults.env, ...options.env } as Record<string, string>,
      stdin: options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin),
      stdout: "pipe",
      stderr: "pipe",
      signal: options.signal,
    })

    let timer: ReturnType<typeof setTimeout> | undefined
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => proc.kill("SIGKILL"), timeoutMs)
    }

    try {
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ])
      if (timer) clearTimeout(timer)
      const result: CommandResult = {
        command,
        args,
        exitCode,
        stdout,
        stderr,
        durationMs: performance.now() - started,
      }
      if (exitCode !== 0 && options.throwOnError !== false) {
        const code = timer === undefined ? "COMMAND_FAILED" : "COMMAND_TIMEOUT"
        throw new CommandError(`${command} exited with code ${exitCode}${stderr ? `: ${stderr.trim()}` : ""}`, {
          code: exitCode === 124 || (timeoutMs !== undefined && exitCode === 137) ? "COMMAND_TIMEOUT" : code,
          command: [command, ...args].join(" "),
          exitCode,
          stderr,
        })
      }
      return result
    } catch (error) {
      if (timer) clearTimeout(timer)
      if (error instanceof CommandError) throw error
      throw new CommandError(`failed to run ${command}`, { command: [command, ...args].join(" "), cause: error })
    }
  }

  async run(command: string, options: CommandOptions & { args?: string[] } = {}): Promise<CommandOutput> {
    const result = await this.exec(command, options.args ?? [], { ...options, throwOnError: false })
    return { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr }
  }

  /** Streams stdout line by line while still collecting the full output. */
  async *streamLines(command: string, args: string[] = [], options: CommandOptions = {}): AsyncGenerator<string, CommandResult> {
    const proc = Bun.spawn([command, ...args], {
      cwd: options.cwd ?? this.defaults.cwd,
      env: { ...process.env, ...this.defaults.env, ...options.env } as Record<string, string>,
      stdout: "pipe",
      stderr: "pipe",
      signal: options.signal,
    })
    const decoder = new TextDecoder()
    let buffer = ""
    let stdout = ""
    let stderr = ""
    const stderrPromise = new Response(proc.stderr).text().then((text) => {
      stderr = text
    })
    const reader = proc.stdout.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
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
    await stderrPromise
    const exitCode = await proc.exited
    return { command, args, exitCode, stdout, stderr, durationMs: 0 }
  }

  which(command: string): string | null {
    const path = process.env.PATH ?? ""
    for (const directory of path.split(":")) {
      if (!directory) continue
      const candidate = `${directory}/${command}`
      try {
        const stats = statSync(candidate)
        if (stats.isFile()) return candidate
      } catch {
        continue
      }
    }
    return null
  }
}

export const commandExecutor = new CommandExecutor()
