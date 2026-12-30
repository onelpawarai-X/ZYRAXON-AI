// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Why is the process still running?
 *
 * Captures the active handles/requests (Node) and async resources, classifies
 * them, keeps the stack that created each resource and renders a grouped
 * report. Every process-level accessor is injectable so the analysis can run
 * against captured snapshots or on runtimes without `async_hooks` (Bun).
 */
import { createHook } from 'node:async_hooks'

export interface ResourceInfo {
  asyncId: number
  type: string
  triggerAsyncId: number
  stack: string | null
  createdAt: number
}

export interface HandleInfo {
  kind: 'timer' | 'socket' | 'server' | 'child-process' | 'stdio' | 'other'
  type: string
  detail: Record<string, unknown>
}

export interface Snapshot {
  timestamp: number
  pid: number
  uptime: number
  memory: { rss: number; heapUsed: number; heapTotal: number; external: number }
  handles: HandleInfo[]
  requests: HandleInfo[]
  resources: ResourceInfo[]
  counts: Record<string, number>
  supported: { handles: boolean; resources: boolean }
}

export interface HandleSource {
  getActiveHandles(): unknown[]
  getActiveRequests(): unknown[]
}

export interface HookLike {
  enable(): void
  disable(): void
}

export type HookFactory = (callbacks: {
  init(asyncId: number, type: string, triggerAsyncId: number): void
  destroy(asyncId: number): void
  promiseResolve(asyncId: number): void
}) => HookLike

export interface TrackerOptions {
  captureStacks?: boolean
  stackTraceLimit?: number
  filter?: (type: string) => boolean
  /** Maximum tracked resources before the oldest are evicted (default `10000`). */
  maxEntries?: number
  hookFactory?: HookFactory
  now?: () => number
}

export interface TrackerMetrics {
  tracked: number
  destroyed: number
  evicted: number
  starts: number
}

const IGNORED_BY_DEFAULT = new Set(['PROMISE', 'TickObject', 'Microtask'])

export class ResourceTracker {
  private readonly options: TrackerOptions
  private readonly resources = new Map<number, ResourceInfo>()
  private hook: HookLike | null = null
  readonly metrics: TrackerMetrics = { tracked: 0, destroyed: 0, evicted: 0, starts: 0 }

  constructor(options: TrackerOptions = {}) {
    this.options = options
  }

  get active(): boolean {
    return this.hook !== null
  }

  start(): this {
    if (this.hook) return this
    const factory: HookFactory = this.options.hookFactory ?? ((callbacks) => createHook(callbacks) as HookLike)
    const now = this.options.now ?? Date.now
    const maxEntries = this.options.maxEntries ?? 10_000
    const filter = this.options.filter ?? ((type: string) => !IGNORED_BY_DEFAULT.has(type))

    this.hook = factory({
      init: (asyncId, type, triggerAsyncId) => {
        if (!filter(type)) return
        if (this.resources.size >= maxEntries) {
          const oldest = this.resources.keys().next().value
          if (oldest !== undefined) {
            this.resources.delete(oldest)
            this.metrics.evicted++
          }
        }
        this.resources.set(asyncId, {
          asyncId,
          type,
          triggerAsyncId,
          stack: this.options.captureStacks === false ? null : captureStack(this.options.stackTraceLimit ?? 10),
          createdAt: now(),
        })
        this.metrics.tracked++
      },
      destroy: (asyncId) => {
        if (this.resources.delete(asyncId)) this.metrics.destroyed++
      },
      promiseResolve: () => {},
    })
    this.hook.enable()
    this.metrics.starts++
    return this
  }

  stop(): this {
    if (!this.hook) return this
    this.hook.disable()
    this.hook = null
    return this
  }

  clear(): void {
    this.resources.clear()
  }

  /** Tracked resources, newest last. */
  snapshot(): ResourceInfo[] {
    return [...this.resources.values()]
  }
}

function captureStack(limit: number): string | null {
  const previous = Error.stackTraceLimit
  try {
    Error.stackTraceLimit = limit
    const stack = new Error().stack
    if (!stack) return null
    return stack
      .split('\n')
      .slice(3)
      .map((line) => line.trim())
      .join('\n')
  } catch {
    return null
  } finally {
    Error.stackTraceLimit = previous
  }
}

/* ------------------------------------------------------------ classification */

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

/** Classify an active handle/request into a report-friendly shape. */
export function describeHandle(handle: unknown): HandleInfo {
  if (handle === null || handle === undefined) return { kind: 'other', type: 'unknown', detail: {} }
  const record = asRecord(handle)
  const constructorName = (handle as object)?.constructor?.name ?? 'Object'

  if (typeof record._idleTimeout === 'number') {
    return {
      kind: 'timer',
      type: record._repeat ? 'interval' : 'timeout',
      detail: {
        timeout: record._idleTimeout,
        repeat: Boolean(record._repeat),
        ref: typeof record.hasRef === 'function' ? (record.hasRef as () => boolean)() : true,
        callback: (record._onTimeout as { name?: string } | undefined)?.name ?? null,
      },
    }
  }

  if (typeof record.address === 'function' && ('_connectionKey' in record || 'listening' in record)) {
    let address: unknown = null
    try {
      address = (record.address as () => unknown)()
    } catch {
      address = null
    }
    return {
      kind: 'server',
      type: constructorName,
      detail: { address, listening: record.listening ?? null, connections: record._connections ?? null },
    }
  }

  if ('remoteAddress' in record || 'localAddress' in record || /Socket|Pipe|TLS/.test(constructorName)) {
    return {
      kind: 'socket',
      type: constructorName,
      detail: {
        local: `${record.localAddress ?? '-'}:${record.localPort ?? '-'}`,
        remote: `${record.remoteAddress ?? '-'}:${record.remotePort ?? '-'}`,
        destroyed: record.destroyed ?? null,
        readable: record.readable ?? null,
        writable: record.writable ?? null,
      },
    }
  }

  if ('spawnfile' in record || ('pid' in record && 'spawnargs' in record)) {
    return {
      kind: 'child-process',
      type: constructorName,
      detail: { pid: record.pid ?? null, file: record.spawnfile ?? null, killed: record.killed ?? null },
    }
  }

  if (typeof record.fd === 'number' && record.fd >= 0 && record.fd <= 2) {
    return { kind: 'stdio', type: constructorName, detail: { fd: record.fd } }
  }

  if (typeof record.fd === 'number') {
    return { kind: 'other', type: constructorName, detail: { fd: record.fd } }
  }

  return { kind: 'other', type: constructorName, detail: {} }
}

/* ----------------------------------------------------------------- capture */

export interface CaptureOptions {
  tracker?: ResourceTracker
  handleSource?: HandleSource
  now?: () => number
  memory?: () => Snapshot['memory']
}

const defaultMemory = (): Snapshot['memory'] => {
  const usage = process.memoryUsage()
  return { rss: usage.rss, heapUsed: usage.heapUsed, heapTotal: usage.heapTotal, external: usage.external }
}

function readHandles(source: HandleSource, method: 'getActiveHandles' | 'getActiveRequests'): unknown[] {
  try {
    return source[method]() ?? []
  } catch {
    return []
  }
}

export function capture(options: CaptureOptions = {}): Snapshot {
  const now = options.now ?? Date.now
  const source: HandleSource =
    options.handleSource ??
    ({
      getActiveHandles: () => (process as unknown as HandleSource).getActiveHandles?.() ?? [],
      getActiveRequests: () => (process as unknown as HandleSource).getActiveRequests?.() ?? [],
    } as HandleSource)

  const rawHandles = readHandles(source, 'getActiveHandles')
  const rawRequests = readHandles(source, 'getActiveRequests')
  const handles = rawHandles.map(describeHandle)
  const requests = rawRequests.map(describeHandle)
  const resources = options.tracker?.snapshot() ?? []
  const counts: Record<string, number> = {}
  for (const item of [...handles, ...requests]) counts[item.kind] = (counts[item.kind] ?? 0) + 1
  for (const resource of resources) counts[resource.type] = (counts[resource.type] ?? 0) + 1

  return {
    timestamp: now(),
    pid: process.pid,
    uptime: process.uptime(),
    memory: (options.memory ?? defaultMemory)(),
    handles,
    requests,
    resources,
    counts,
    supported: { handles: rawHandles.length > 0, resources: resources.length > 0 },
  }
}

/* ---------------------------------------------------------------- reporting */

export interface ReportOptions {
  /** Include creation stacks for async resources (default `true`). */
  stacks?: boolean
  /** Maximum stacks per resource type (default `3`). */
  maxStacks?: number
  /** Maximum resources listed (default `20`). */
  maxResources?: number
}

function formatBytes(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index++
  }
  const digits = value >= 10 || Number.isInteger(value) ? 0 : 1
  return `${value.toFixed(digits)}${units[index]}`
}

function describeDetail(detail: Record<string, unknown>): string {
  const entries = Object.entries(detail).filter(([, value]) => value !== null && value !== undefined && value !== false)
  if (entries.length === 0) return ''
  return ` ${entries.map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join(' ')}`
}

/** Render a snapshot as a human-readable report. */
export function formatReport(snapshot: Snapshot, options: ReportOptions = {}): string {
  const lines: string[] = []
  const uptime = snapshot.uptime.toFixed(2)
  lines.push(`Process ${snapshot.pid} has been running for ${uptime}s`)
  lines.push(
    `Memory: rss=${formatBytes(snapshot.memory.rss)} heap=${formatBytes(snapshot.memory.heapUsed)}/${formatBytes(
      snapshot.memory.heapTotal,
    )} external=${formatBytes(snapshot.memory.external)}`,
  )

  if (snapshot.handles.length === 0 && snapshot.requests.length === 0) {
    lines.push('No active handles or requests were reported by the runtime.')
  } else {
    lines.push(`Active handles (${snapshot.handles.length}):`)
    snapshot.handles.forEach((handle, index) => {
      lines.push(`  ${index + 1}. ${handle.kind} (${handle.type})${describeDetail(handle.detail)}`)
    })
    if (snapshot.requests.length > 0) {
      lines.push(`Active requests (${snapshot.requests.length}):`)
      snapshot.requests.forEach((request, index) => {
        lines.push(`  ${index + 1}. ${request.kind} (${request.type})${describeDetail(request.detail)}`)
      })
    }
  }

  if (snapshot.resources.length > 0) {
    const byType = new Map<string, ResourceInfo[]>()
    for (const resource of snapshot.resources) {
      const list = byType.get(resource.type) ?? []
      list.push(resource)
      byType.set(resource.type, list)
    }
    lines.push(`Async resources (${snapshot.resources.length}):`)
    const sorted = [...byType.entries()].sort((a, b) => b[1].length - a[1].length)
    const maxResources = options.maxResources ?? 20
    let printed = 0
    for (const [type, list] of sorted) {
      if (printed >= maxResources) break
      lines.push(`  ${type} x${list.length}`)
      printed++
      if (options.stacks !== false) {
        const maxStacks = options.maxStacks ?? 3
        for (const resource of list.slice(0, maxStacks)) {
          const stack = resource.stack?.split('\n')[0]
          if (stack) lines.push(`    created at ${stack}`)
        }
      }
    }
  }

  if (Object.keys(snapshot.counts).length > 0) {
    const summary = Object.entries(snapshot.counts)
      .sort((a, b) => b[1] - a[1])
      .map(([kind, count]) => `${kind}=${count}`)
      .join(', ')
    lines.push(`Counts: ${summary}`)
  }

  return lines.join('\n')
}

export interface WhyOptions extends ReportOptions, CaptureOptions {
  stream?: { write(chunk: string): unknown }
}

/** Capture and print the report; returns the text that was written. */
export function whyIsNodeRunning(options: WhyOptions = {}): string {
  const report = formatReport(capture(options), options)
  const stream = options.stream ?? { write: (chunk: string) => process.stderr.write(chunk) }
  stream.write(`${report}\n`)
  return report
}

export const log = whyIsNodeRunning

export interface SnapshotDiff {
  handlesAdded: HandleInfo[]
  handlesRemoved: HandleInfo[]
  resourcesAdded: ResourceInfo[]
  countsDelta: Record<string, number>
}

function handleKey(handle: HandleInfo): string {
  return `${handle.kind}:${handle.type}`
}

/** Compare two snapshots (e.g. before and after an idle period). */
export function diff(before: Snapshot, after: Snapshot): SnapshotDiff {
  const countBefore = new Map<string, number>()
  for (const handle of before.handles) countBefore.set(handleKey(handle), (countBefore.get(handleKey(handle)) ?? 0) + 1)
  const countAfter = new Map<string, number>()
  for (const handle of after.handles) countAfter.set(handleKey(handle), (countAfter.get(handleKey(handle)) ?? 0) + 1)

  const handlesAdded: HandleInfo[] = []
  const handlesRemoved: HandleInfo[] = []
  for (const handle of after.handles) {
    const key = handleKey(handle)
    const remaining = countBefore.get(key) ?? 0
    if (remaining > 0) countBefore.set(key, remaining - 1)
    else handlesAdded.push(handle)
  }
  for (const handle of before.handles) {
    const key = handleKey(handle)
    const remaining = countAfter.get(key) ?? 0
    if (remaining > 0) countAfter.set(key, remaining - 1)
    else handlesRemoved.push(handle)
  }

  const beforeIds = new Set(before.resources.map((resource) => resource.asyncId))
  const resourcesAdded = after.resources.filter((resource) => !beforeIds.has(resource.asyncId))

  const countsDelta: Record<string, number> = {}
  const kinds = new Set([...Object.keys(before.counts), ...Object.keys(after.counts)])
  for (const kind of kinds) {
    const delta = (after.counts[kind] ?? 0) - (before.counts[kind] ?? 0)
    if (delta !== 0) countsDelta[kind] = delta
  }

  return { handlesAdded, handlesRemoved, resourcesAdded, countsDelta }
}
