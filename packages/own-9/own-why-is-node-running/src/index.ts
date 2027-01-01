// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Diagnostics for processes that will not exit.
 *
 * Reports the active handles and requests keeping the event loop alive, with
 * best-effort stack attribution (captured when the handle was created, when the
 * runtime exposes one) and grouping by resource type.
 */

export type HandleKind =
  | 'timer'
  | 'socket'
  | 'server'
  | 'pipe'
  | 'child-process'
  | 'signal'
  | 'request'
  | 'fs'
  | 'dns'
  | 'worker'
  | 'unknown'

export interface ResourceReport {
  kind: HandleKind
  /** Type name as reported by the runtime. */
  type: string
  /** Stack captured at creation when available. */
  stack?: string
  /** Extra facts (fd, address, timeout …). */
  details: Record<string, unknown>
  /** Number of resources merged into this report. */
  count: number
}

export interface DiagnoseOptions {
  /** Extra detail such as addresses and fds (default `true`). */
  details?: boolean
  /** Include stacks (default `true`). */
  stacks?: boolean
}

type RuntimeProcess = NodeJS.Process & {
  _getActiveHandles?: () => unknown[]
  _getActiveRequests?: () => unknown[]
  getActiveResourcesInfo?: () => string[]
}

function classify(type: string): HandleKind {
  const name = type.toLowerCase()
  if (name.includes('timeout') || name.includes('timer') || name.includes('immediate')) return 'timer'
  if (name.includes('server')) return 'server'
  if (name.includes('socket') || name.includes('tcp')) return 'socket'
  if (name.includes('pipe')) return 'pipe'
  if (name.includes('process') || name.includes('child')) return 'child-process'
  if (name.includes('signal')) return 'signal'
  if (name.includes('fs') || name.includes('file')) return 'fs'
  if (name.includes('dns') || name.includes('getaddrinfo')) return 'dns'
  if (name.includes('worker')) return 'worker'
  if (name.includes('request')) return 'request'
  return 'unknown'
}

function typeNameOf(resource: unknown): string {
  if (resource === null || resource === undefined) return 'unknown'
  const constructor = (resource as { constructor?: { name?: string } }).constructor
  if (constructor?.name) return constructor.name
  return typeof resource
}

function detailsOf(resource: Record<string, unknown>): Record<string, unknown> {
  const details: Record<string, unknown> = {}
  for (const key of ['_idleTimeout', 'timeout', 'fd', 'localAddress', 'localPort', 'remoteAddress', 'remotePort', 'destroyed', 'listening', 'readable', 'writable', 'pid', 'spawnfile']) {
    if (resource[key] !== undefined) details[key] = resource[key]
  }
  const address = resource.address
  if (typeof address === 'function') {
    try {
      const resolved = (address as () => unknown)()
      if (resolved && typeof resolved === 'object') details.address = resolved
    } catch {
      // address() can throw on closed handles
    }
  }
  return details
}

function stackOf(resource: Record<string, unknown>): string | undefined {
  const stack = resource._createdStack ?? resource.stack ?? (resource._handle as { stack?: string } | undefined)?.stack
  return typeof stack === 'string' ? stack : undefined
}

interface TrackedResource {
  handle: object
  kind: HandleKind
  type: string
  stack?: string
  createdAt: number
}

const registry = new Map<object, TrackedResource>()

/**
 * Register a resource manually. Runtimes that do not expose their handle table
 * (Bun, for instance) rely on this to make the diagnostics meaningful.
 */
export function registerResource(
  handle: object,
  meta: { kind?: HandleKind; type?: string; stack?: string } = {},
): void {
  const type = meta.type ?? typeNameOf(handle)
  registry.set(handle, {
    handle,
    kind: meta.kind ?? classify(type),
    type,
    stack: meta.stack ?? new Error('resource created').stack,
    createdAt: Date.now(),
  })
}

export function unregisterResource(handle: object): void {
  registry.delete(handle)
}

export function trackedResources(): TrackedResource[] {
  return [...registry.values()]
}

export interface InstrumentOptions {
  /** Capture a stack at creation time (default `true`). */
  stacks?: boolean
}

/**
 * Wrap the global timer functions so every pending timer is registered with the
 * stack that created it. Returns a restore function.
 */
export function instrumentTimers(options: InstrumentOptions = {}): () => void {
  const global = globalThis as unknown as Record<string, (...args: unknown[]) => unknown>
  const originalSetTimeout = global.setTimeout!
  const originalSetInterval = global.setInterval!
  const originalClearTimeout = global.clearTimeout!
  const originalClearInterval = global.clearInterval!

  const wrap = (original: (...args: unknown[]) => unknown, kind: 'Timeout' | 'Interval') =>
    function wrapped(this: unknown, ...args: unknown[]): unknown {
      const handle = original.apply(this, args)
      if (handle && typeof handle === 'object') {
        registerResource(handle as object, {
          kind: 'timer',
          type: kind,
          stack: (options.stacks ?? true) ? new Error(`${kind} created`).stack : undefined,
        })
      }
      return handle
    }

  const wrapClear = (original: (...args: unknown[]) => unknown) =>
    function wrapped(this: unknown, ...args: unknown[]): unknown {
      const handle = args[0]
      if (handle && typeof handle === 'object') unregisterResource(handle as object)
      return original.apply(this, args)
    }

  global.setTimeout = wrap(originalSetTimeout, 'Timeout')
  global.setInterval = wrap(originalSetInterval, 'Interval')
  global.clearTimeout = wrapClear(originalClearTimeout)
  global.clearInterval = wrapClear(originalClearInterval)

  return () => {
    global.setTimeout = originalSetTimeout
    global.setInterval = originalSetInterval
    global.clearTimeout = originalClearTimeout
    global.clearInterval = originalClearInterval
    registry.clear()
  }
}

/** Raw active handles reported by the runtime (may be empty on Bun). */
export function activeHandles(): unknown[] {
  const runtime = process as RuntimeProcess
  try {
    return runtime._getActiveHandles?.() ?? []
  } catch {
    return []
  }
}

/** Raw active requests reported by the runtime. */
export function activeRequests(): unknown[] {
  const runtime = process as RuntimeProcess
  try {
    return runtime._getActiveRequests?.() ?? []
  } catch {
    return []
  }
}

/** Resource type names from `process.getActiveResourcesInfo()` when available. */
export function activeResourceTypes(): string[] {
  const runtime = process as RuntimeProcess
  try {
    return runtime.getActiveResourcesInfo?.() ?? []
  } catch {
    return []
  }
}

/** Build a report for every live resource. */
export function diagnose(options: DiagnoseOptions = {}): ResourceReport[] {
  const reports: ResourceReport[] = []
  const push = (resource: unknown, kindHint?: HandleKind): void => {
    if (resource === null || resource === undefined) return
    const record = resource as Record<string, unknown>
    const type = typeNameOf(resource)
    const kind = kindHint ?? classify(type)
    reports.push({
      kind,
      type,
      stack: (options.stacks ?? true) ? stackOf(record) : undefined,
      details: (options.details ?? true) ? detailsOf(record) : {},
      count: 1,
    })
  }

  for (const handle of activeHandles()) push(handle)
  for (const request of activeRequests()) push(request, 'request')
  for (const tracked of registry.values()) {
    reports.push({
      kind: tracked.kind,
      type: tracked.type,
      stack: (options.stacks ?? true) ? tracked.stack : undefined,
      details: (options.details ?? true) ? detailsOf(tracked.handle as Record<string, unknown>) : {},
      count: 1,
    })
  }

  if (reports.length === 0) {
    for (const type of activeResourceTypes()) push({ constructor: { name: type } }, classify(type))
  }
  return reports
}

/** Merge reports by kind + type, keeping the first stack. */
export function groupReports(reports: ResourceReport[]): ResourceReport[] {
  const groups = new Map<string, ResourceReport>()
  for (const report of reports) {
    const key = `${report.kind}:${report.type}`
    const existing = groups.get(key)
    if (existing) {
      existing.count++
      continue
    }
    groups.set(key, { ...report })
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind))
}

export interface LogFunction {
  (message: string): void
}

/** Human-readable summary of live resources. */
export function summarize(reports: ResourceReport[]): string {
  if (reports.length === 0) return 'no active handles or requests'
  const groups = groupReports(reports)
  const total = groups.reduce((sum, report) => sum + report.count, 0)
  const lines = [`${total} active resource${total === 1 ? '' : 's'}:`]
  for (const group of groups) {
    const details = Object.entries(group.details)
      .map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
      .join(' ')
    lines.push(`  ${group.kind} ${group.type} x${group.count}${details ? ` ${details}` : ''}`)
    if (group.stack) {
      const frames = group.stack
        .split('\n')
        .filter((line) => line.trim().startsWith('at '))
        .slice(0, 4)
      for (const frame of frames) lines.push(`    ${frame.trim()}`)
    }
  }
  return lines.join('\n')
}

export interface WhyOptions extends DiagnoseOptions {
  logger?: LogFunction
  /** Report once after this delay; `false` disables the timer. */
  timeout?: number | false
  /** Repeat the report at this interval until the process exits. */
  interval?: number
}

/**
 * Report live resources. With `interval` set the report repeats (useful when the
 * process refuses to exit); otherwise it runs once after `timeout` ms.
 */
export function whyIsNodeRunning(options: WhyOptions = {}): () => void {
  const logger = options.logger ?? ((message: string) => console.error(message))
  const report = () => {
    logger(summarize(diagnose(options)))
  }
  const timers: Array<ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>> = []
  if (options.interval) {
    report()
    timers.push(setInterval(report, options.interval))
  } else if (options.timeout !== false) {
    timers.push(setTimeout(report, options.timeout ?? 1000))
  } else {
    report()
  }
  return () => {
    for (const timer of timers) {
      clearInterval(timer as ReturnType<typeof setInterval>)
      clearTimeout(timer as ReturnType<typeof setTimeout>)
    }
  }
}

/** Count of live resources, optionally filtered by kind. */
export function countResources(kind?: HandleKind): number {
  const reports = diagnose({ details: false, stacks: false })
  return kind ? reports.filter((report) => report.kind === kind).length : reports.length
}
