/** Process/terminal management with output capture and exit tracking. */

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
  proc: ReturnType<typeof Bun.spawn>
  stdout: string
  stderr: string
  truncated: boolean
  exitCode: number | null
  startedAt: number
}

const MAX_BUFFER = 1024 * 1024

export class NodeTerminal {
  private readonly processes = new Map<string, ManagedProcess>()
  private counter = 0

  constructor(private readonly maxBuffer = MAX_BUFFER) {}

  create(options: TerminalProcessOptions): { id: string; pid: number } {
    const id = `proc-${++this.counter}`
    const proc = Bun.spawn([options.command, ...(options.args ?? [])], {
      cwd: options.cwd,
      env: { ...process.env, ...options.env } as Record<string, string>,
      stdout: "pipe",
      stderr: "pipe",
      stdin: "pipe",
    })
    const managed: ManagedProcess = {
      id,
      proc,
      stdout: "",
      stderr: "",
      truncated: false,
      exitCode: null,
      startedAt: Date.now(),
    }
    this.processes.set(id, managed)

    const consume = async (stream: ReadableStream<Uint8Array>, key: "stdout" | "stderr") => {
      const reader = stream.getReader()
      const decoder = new TextDecoder()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const text = decoder.decode(value, { stream: true })
        if (managed[key].length + text.length > this.maxBuffer) {
          managed[key] = (managed[key] + text).slice(-this.maxBuffer)
          managed.truncated = true
        } else {
          managed[key] += text
        }
      }
    }

    void consume(proc.stdout as ReadableStream<Uint8Array>, "stdout")
    void consume(proc.stderr as ReadableStream<Uint8Array>, "stderr")
    void proc.exited.then((code) => {
      managed.exitCode = code
    })

    if (options.timeoutMs !== undefined) {
      setTimeout(() => {
        if (managed.exitCode === null) proc.kill("SIGKILL")
      }, options.timeoutMs)
    }
    return { id, pid: proc.pid }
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
      running: managed.exitCode === null,
      truncated: managed.truncated,
    }
  }

  async waitForExit(id: string, timeoutMs?: number): Promise<TerminalOutput> {
    const managed = this.get(id)
    if (timeoutMs === undefined) await managed.proc.exited
    else
      await Promise.race([
        managed.proc.exited,
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new TerminalError(`process ${id} did not exit in ${timeoutMs}ms`, { code: "PROCESS_TIMEOUT", processId: id })),
            timeoutMs,
          ),
        ),
      ])
    // Flush buffered stream chunks before reporting.
    await Bun.sleep(0)
    return this.output(id)
  }

  write(id: string, data: string): void {
    const managed = this.get(id)
    const stdin = managed.proc.stdin
    if (!stdin || typeof stdin === "number") throw new TerminalError(`process ${id} has no stdin`, { code: "NO_STDIN", processId: id })
    stdin.write(data)
    stdin.flush()
  }

  kill(id: string, signal: NodeJS.Signals = "SIGTERM"): void {
    const managed = this.get(id)
    if (managed.exitCode === null) managed.proc.kill(signal)
  }

  resize(id: string, _columns: number, _rows: number): void {
    // Bun.spawn has no pty; size hints are recorded for API compatibility.
    this.get(id)
  }

  remove(id: string): void {
    const managed = this.get(id)
    if (managed.exitCode === null) managed.proc.kill("SIGKILL")
    this.processes.delete(id)
  }

  list(): Array<{ id: string; pid: number; running: boolean; startedAt: number }> {
    return [...this.processes.values()].map((managed) => ({
      id: managed.id,
      pid: managed.proc.pid,
      running: managed.exitCode === null,
      startedAt: managed.startedAt,
    }))
  }

  killAll(): void {
    for (const managed of this.processes.values()) {
      if (managed.exitCode === null) managed.proc.kill("SIGKILL")
    }
  }
}

export const nodeTerminal = new NodeTerminal()
