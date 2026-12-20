// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError } from "@zyraxon-ai/own-db"
import { spawn, type IPty, type PtyOptions } from "./pty.ts"

export interface SessionOptions extends PtyOptions {
  /** Maximum characters retained in the scrollback buffer. */
  scrollback?: number
}

/** A pty plus scrollback buffer, exit state and output matching helpers. */
export class PtySession {
  readonly pty: IPty
  private buffer = ""
  private readonly scrollback: number
  private exited = false
  private exitCode: number | undefined
  private readonly exitWaiters: ((code: number) => void)[] = []

  constructor(
    file: string,
    args: readonly string[] = [],
    options: SessionOptions = {},
  ) {
    this.scrollback = options.scrollback ?? 64 * 1024
    this.pty = spawn(file, args, options)
    this.pty.onData((data) => {
      this.buffer += data
      if (this.buffer.length > this.scrollback) this.buffer = this.buffer.slice(-this.scrollback)
    })
    this.pty.onExit((event) => {
      this.exited = true
      this.exitCode = event.exitCode
      for (const waiter of this.exitWaiters.splice(0)) waiter(event.exitCode)
    })
  }

  get pid(): number {
    return this.pty.pid
  }

  get isRunning(): boolean {
    return !this.exited
  }

  output(): string {
    return this.buffer
  }

  /** Last `count` lines of output. */
  lines(count = 20): string[] {
    return this.buffer.split(/\r?\n/).slice(-count)
  }

  write(data: string): void {
    this.pty.write(data)
  }

  resize(cols: number, rows: number): void {
    this.pty.resize(cols, rows)
  }

  kill(signal?: string): void {
    this.pty.kill(signal)
  }

  clearBuffer(): void {
    this.buffer = ""
  }

  /** Resolves with the matched output, or rejects after `timeoutMs`. */
  async waitFor(pattern: RegExp | string, timeoutMs = 5_000): Promise<string> {
    const regex = typeof pattern === "string" ? new RegExp(pattern) : pattern
    const started = Date.now()
    let scanned = 0
    for (;;) {
      const match = regex.exec(this.buffer.slice(scanned))
      if (match) return match[0]
      if (this.exited && Date.now() - started > 100) throw new DbError({ code: "PTY_EXITED", category: "internal", message: `process exited before matching ${regex}`, details: { output: this.buffer.slice(-2_000) } })
      if (Date.now() - started > timeoutMs) throw new DbError({ code: "PTY_TIMEOUT", category: "timeout", message: `timed out waiting for ${regex}`, details: { output: this.buffer.slice(-2_000) } })
      scanned = Math.max(0, this.buffer.length - 4_096)
      await new Promise((resolve) => setTimeout(resolve, 15))
    }
  }

  /** Resolves with the exit code once the process terminates. */
  waitForExit(timeoutMs = 10_000): Promise<number> {
    if (this.exited) return Promise.resolve(this.exitCode ?? 0)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new DbError({ code: "PTY_EXIT_TIMEOUT", category: "timeout", message: "process did not exit" })), timeoutMs)
      timer.unref?.()
      this.exitWaiters.push((code) => {
        clearTimeout(timer)
        resolve(code)
      })
    })
  }
}

export function openSession(file: string, args: readonly string[] = [], options: SessionOptions = {}): PtySession {
  return new PtySession(file, args, options)
}
