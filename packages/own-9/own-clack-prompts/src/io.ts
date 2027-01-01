// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * IO layer for prompts.
 *
 * Prompts never touch `process.stdin` directly: they consume `PromptKey` events
 * from a `PromptIO`. The stdio implementation enables raw mode and parses escape
 * sequences with the shared input parser; the memory implementation replays a
 * scripted key list, which is what the tests use.
 */
import { parseInput, type KeyEvent } from '@zyraxon-ai/own-opentui-core'

export interface PromptKey {
  name: string
  ctrl: boolean
  shift: boolean
  meta: boolean
  /** Printable input when `name` is a single character. */
  input?: string
}

export interface PromptIO {
  write(text: string): void
  /** Resolve with the next key press. */
  readKey(): Promise<PromptKey>
  /** Release resources (raw mode, listeners). */
  close(): void
  /** Whether output is a terminal (affects colour and animation). */
  readonly interactive: boolean
}

export function toPromptKey(event: KeyEvent): PromptKey {
  const printable = event.name.length === 1 ? event.name : undefined
  return {
    name: event.name,
    ctrl: event.ctrl,
    shift: event.shift,
    meta: event.meta,
    input: printable ?? (event.name === 'space' ? ' ' : undefined),
  }
}

/** Scripted IO used by tests and by non-interactive automation. */
export class MemoryIO implements PromptIO {
  readonly output: string[] = []
  private queue: PromptKey[]
  readonly interactive = false

  constructor(keys: Array<PromptKey | string> = []) {
    this.queue = keys.map((key) => (typeof key === 'string' ? this.parseKey(key) : key))
  }

  private parseKey(input: string): PromptKey {
    const { events } = parseInput(input)
    const event = events[0]
    if (!event || event.type !== 'key') return { name: input, ctrl: false, shift: false, meta: false, input }
    return toPromptKey(event)
  }

  write(text: string): void {
    this.output.push(text)
  }

  async readKey(): Promise<PromptKey> {
    const next = this.queue.shift()
    if (!next) throw new Error('MemoryIO: no more keys queued')
    return next
  }

  /** Keys still queued. */
  get remaining(): number {
    return this.queue.length
  }

  push(keys: Array<PromptKey | string>): void {
    this.queue.push(...keys.map((key) => (typeof key === 'string' ? this.parseKey(key) : key)))
  }

  get text(): string {
    return this.output.join('')
  }

  close(): void {}
}

/** Terminal IO backed by raw stdin. */
export class StdioIO implements PromptIO {
  readonly interactive = true
  private pending: PromptKey[] = []
  private waiters: Array<(key: PromptKey) => void> = []
  private buffer = ''
  private readonly stdin: NodeJS.ReadStream
  private readonly stdout: { write(chunk: string): unknown }
  private readonly onData: (chunk: Buffer | string) => void
  private closed = false

  constructor(
    stdin: NodeJS.ReadStream = process.stdin,
    stdout: { write(chunk: string): unknown } = process.stdout,
  ) {
    this.stdin = stdin
    this.stdout = stdout
    this.onData = (chunk) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      const { events, rest } = parseInput(this.buffer + text, { mouse: false })
      this.buffer = rest
      for (const event of events) {
        if (event.type !== 'key') continue
        this.push(toPromptKey(event))
      }
    }
    this.stdin.setRawMode?.(true)
    this.stdin.resume?.()
    this.stdin.on('data', this.onData)
  }

  private push(key: PromptKey): void {
    const waiter = this.waiters.shift()
    if (waiter) waiter(key)
    else this.pending.push(key)
  }

  write(text: string): void {
    this.stdout.write(text)
  }

  async readKey(): Promise<PromptKey> {
    if (this.closed) throw new Error('StdioIO: closed')
    const queued = this.pending.shift()
    if (queued) return queued
    return new Promise<PromptKey>((resolve) => this.waiters.push(resolve))
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.stdin.off?.('data', this.onData)
    this.stdin.setRawMode?.(false)
    this.stdin.pause?.()
  }
}

/** Cancel sentinel used by all prompt results. */
export const cancelSymbol = Symbol.for('zyraxon.prompt.cancel')

export type PromptResult<T> = T | typeof cancelSymbol

export function isCancel(value: unknown): value is typeof cancelSymbol {
  return value === cancelSymbol
}
