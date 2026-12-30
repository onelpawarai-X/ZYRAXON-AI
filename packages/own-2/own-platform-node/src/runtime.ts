// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Node runtime: signal-aware lifecycle, graceful shutdown and exit codes. */

export type Signal = "SIGINT" | "SIGTERM" | "SIGHUP" | "SIGQUIT"

export interface NodeRuntimeOptions {
  signals?: Signal[]
  /** Milliseconds to wait for shutdown handlers before forcing exit. */
  shutdownTimeoutMs?: number
  exit?: (code: number) => void
  log?: (level: "info" | "warn" | "error", message: string, detail?: unknown) => void
}

export interface ShutdownContext {
  signal: Signal | "manual"
  code: number
}

export class NodeRuntime {
  readonly signals: Signal[]
  private readonly shutdownTimeoutMs: number
  private readonly exit: (code: number) => void
  private readonly log: NonNullable<NodeRuntimeOptions["log"]>
  private readonly handlers = new Set<(context: ShutdownContext) => Promise<void> | void>()
  private readonly installed = new Map<Signal, () => void>()
  private shuttingDown = false
  private exitCode = 0

  constructor(options: NodeRuntimeOptions = {}) {
    this.signals = options.signals ?? ["SIGINT", "SIGTERM"]
    this.shutdownTimeoutMs = options.shutdownTimeoutMs ?? 10_000
    this.exit = options.exit ?? ((code) => process.exit(code))
    this.log = options.log ?? ((level, message, detail) => console[level === "info" ? "log" : level](message, detail ?? ""))
  }

  get isShuttingDown(): boolean {
    return this.shuttingDown
  }

  onShutdown(handler: (context: ShutdownContext) => Promise<void> | void): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  install(): this {
    for (const signal of this.signals) {
      if (this.installed.has(signal)) continue
      const listener = () => {
        this.log("info", `received ${signal}, shutting down`)
        void this.shutdown(signal, 0)
      }
      process.on(signal, listener)
      this.installed.set(signal, listener)
    }
    return this
  }

  uninstall(): void {
    for (const [signal, listener] of this.installed) process.off(signal, listener)
    this.installed.clear()
  }

  async shutdown(signal: ShutdownContext["signal"], code = 0): Promise<void> {
    if (this.shuttingDown) return
    this.shuttingDown = true
    this.exitCode = code
    const timeout = setTimeout(() => {
      this.log("error", "shutdown timed out, forcing exit")
      this.finish(code === 0 ? 1 : code)
    }, this.shutdownTimeoutMs)
    try {
      for (const handler of [...this.handlers].reverse()) {
        await handler({ signal, code })
      }
    } catch (error) {
      this.log("error", "shutdown handler failed", error)
      this.exitCode = 1
    } finally {
      clearTimeout(timeout)
      this.finish(this.exitCode)
    }
  }

  private finish(code: number): void {
    this.uninstall()
    this.exit(code)
  }

  /** Runs a program with lifecycle management, mapping failures to exit code 1. */
  async runMain<A>(program: () => Promise<A> | A): Promise<A | undefined> {
    this.install()
    try {
      return await program()
    } catch (error) {
      this.log("error", "fatal error", error)
      this.exitCode = 1
      return undefined
    } finally {
      if (!this.shuttingDown) await this.shutdown("manual", this.exitCode)
    }
  }

  /** Keeps the process alive until a shutdown signal arrives. */
  keepAlive(): Promise<ShutdownContext> {
    this.install()
    return new Promise<ShutdownContext>((resolve) => {
      this.onShutdown((context) => resolve(context))
    })
  }
}

export function makeNodeRuntime(options: NodeRuntimeOptions = {}): NodeRuntime {
  return new NodeRuntime(options)
}
