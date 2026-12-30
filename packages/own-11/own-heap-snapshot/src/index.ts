// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Heap snapshot capture and analysis.
 *
 * Captures V8-format snapshots (`Bun.generateHeapSnapshot('v8')`, `v8.writeHeapSnapshot`
 * or an injected generator), parses the graph, aggregates by constructor, finds
 * retainers, estimates retained size by cutting the target's outgoing edges and
 * diffing two snapshots to surface leaks. A monitor adds thresholds, cooldowns
 * and file rotation.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface RawHeapSnapshot {
  snapshot: {
    meta: {
      node_fields: string[]
      node_types: string[][]
      edge_fields: string[]
      edge_types: string[][]
    }
    node_count: number
    edge_count: number
  }
  nodes: number[]
  edges: number[]
  strings: string[]
}

export interface ConstructorAggregate {
  name: string
  type: string
  count: number
  selfSize: number
}

export interface HeapStats {
  nodes: number
  edges: number
  totalSize: number
  rootSize: number
}

export interface RetainerInfo {
  id: number
  name: string
  type: string
  selfSize: number
  edgeType: string
  edgeName: string
}

export interface HeapReport {
  stats: HeapStats
  aggregates: ConstructorAggregate[]
  largest: Array<{ id: number; name: string; type: string; selfSize: number }>
}

export class HeapSnapshotError extends Error {
  override readonly name = 'HeapSnapshotError'
}

function fieldIndex(fields: string[], name: string): number {
  const index = fields.indexOf(name)
  if (index < 0) throw new HeapSnapshotError(`heap snapshot is missing the "${name}" field`)
  return index
}

/** Parsed, indexed view over a V8 heap snapshot. */
export class HeapGraph {
  readonly nodeCount: number
  readonly edgeCount: number
  readonly nodeFieldCount: number
  readonly edgeFieldCount: number
  readonly nodeTypes: string[]
  readonly edgeTypes: string[]
  private readonly nodes: number[]
  private readonly edges: number[]
  private readonly strings: string[]
  private readonly offsets: Int32Array
  private readonly typeIndex: number
  private readonly nameIndex: number
  private readonly idIndex: number
  private readonly selfSizeIndex: number
  private readonly edgeCountIndex: number
  private readonly edgeTypeIndex: number
  private readonly edgeNameIndex: number
  private readonly edgeToIndex: number
  private reverseIndex: Map<number, Array<{ from: number; edgeType: string; edgeName: string }>> | null = null

  constructor(raw: RawHeapSnapshot) {
    if (!raw?.snapshot?.meta?.node_fields || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
      throw new HeapSnapshotError('not a V8 heap snapshot')
    }
    this.nodeFieldCount = raw.snapshot.meta.node_fields.length
    this.edgeFieldCount = raw.snapshot.meta.edge_fields.length
    this.nodeCount = raw.snapshot.node_count
    this.edgeCount = raw.snapshot.edge_count
    this.nodes = raw.nodes
    this.edges = raw.edges
    this.strings = raw.strings ?? []
    this.nodeTypes = raw.snapshot.meta.node_types?.[0] ?? []
    this.edgeTypes = raw.snapshot.meta.edge_types?.[0] ?? []

    this.typeIndex = fieldIndex(raw.snapshot.meta.node_fields, 'type')
    this.nameIndex = fieldIndex(raw.snapshot.meta.node_fields, 'name')
    this.idIndex = fieldIndex(raw.snapshot.meta.node_fields, 'id')
    this.selfSizeIndex = fieldIndex(raw.snapshot.meta.node_fields, 'self_size')
    this.edgeCountIndex = fieldIndex(raw.snapshot.meta.node_fields, 'edge_count')
    this.edgeTypeIndex = fieldIndex(raw.snapshot.meta.edge_fields, 'type')
    this.edgeNameIndex = fieldIndex(raw.snapshot.meta.edge_fields, 'name_or_index')
    this.edgeToIndex = fieldIndex(raw.snapshot.meta.edge_fields, 'to_node')

    if (this.nodes.length < this.nodeCount * this.nodeFieldCount) {
      throw new HeapSnapshotError('node array is shorter than node_count')
    }
    this.offsets = new Int32Array(this.nodeCount + 1)
    let offset = 0
    for (let node = 0; node < this.nodeCount; node++) {
      this.offsets[node] = offset
      offset += this.nodeValue(node, this.edgeCountIndex)
    }
    this.offsets[this.nodeCount] = offset
  }

  private nodeValue(node: number, field: number): number {
    return this.nodes[node * this.nodeFieldCount + field] ?? 0
  }

  private edgeValue(edge: number, field: number): number {
    return this.edges[edge * this.edgeFieldCount + field] ?? 0
  }

  nodeType(node: number): string {
    return this.nodeTypes[this.nodeValue(node, this.typeIndex)] ?? 'unknown'
  }

  nodeName(node: number): string {
    return this.strings[this.nodeValue(node, this.nameIndex)] ?? ''
  }

  nodeId(node: number): number {
    return this.nodeValue(node, this.idIndex)
  }

  nodeSelfSize(node: number): number {
    return this.nodeValue(node, this.selfSizeIndex)
  }

  nodeEdgeCount(node: number): number {
    return this.nodeValue(node, this.edgeCountIndex)
  }

  edgeType(edge: number): string {
    return this.edgeTypes[this.edgeValue(edge, this.edgeTypeIndex)] ?? 'unknown'
  }

  edgeName(edge: number): string {
    const type = this.edgeType(edge)
    const raw = this.edgeValue(edge, this.edgeNameIndex)
    if (type === 'element' || type === 'hidden') return String(raw)
    return this.strings[raw] ?? String(raw)
  }

  /** Target node index for an edge (`to_node` is a byte offset into `nodes`). */
  edgeTarget(edge: number): number {
    return Math.floor(this.edgeValue(edge, this.edgeToIndex) / this.nodeFieldCount)
  }

  nodeIndexById(id: number): number {
    for (let node = 0; node < this.nodeCount; node++) {
      if (this.nodeId(node) === id) return node
    }
    return -1
  }

  edgesOf(node: number): Array<{ edge: number; type: string; name: string; target: number }> {
    const start = this.offsets[node] ?? 0
    const count = this.nodeEdgeCount(node)
    const output: Array<{ edge: number; type: string; name: string; target: number }> = []
    for (let index = start; index < start + count; index++) {
      output.push({
        edge: index,
        type: this.edgeType(index),
        name: this.edgeName(index),
        target: this.edgeTarget(index),
      })
    }
    return output
  }

  private ensureReverseIndex(): Map<number, Array<{ from: number; edgeType: string; edgeName: string }>> {
    if (this.reverseIndex) return this.reverseIndex
    const index = new Map<number, Array<{ from: number; edgeType: string; edgeName: string }>>()
    for (let node = 0; node < this.nodeCount; node++) {
      for (const edge of this.edgesOf(node)) {
        const list = index.get(edge.target) ?? []
        list.push({ from: node, edgeType: edge.type, edgeName: edge.name })
        index.set(edge.target, list)
      }
    }
    this.reverseIndex = index
    return index
  }

  stats(): HeapStats {
    let totalSize = 0
    for (let node = 0; node < this.nodeCount; node++) totalSize += this.nodeSelfSize(node)
    return {
      nodes: this.nodeCount,
      edges: this.edgeCount,
      totalSize,
      rootSize: this.nodeCount > 0 ? this.nodeSelfSize(0) : 0,
    }
  }

  aggregates(): ConstructorAggregate[] {
    const map = new Map<string, ConstructorAggregate>()
    for (let node = 0; node < this.nodeCount; node++) {
      const type = this.nodeType(node)
      const name = this.nodeName(node) || '<anonymous>'
      const key = `${type}:${name}`
      const entry = map.get(key)
      if (entry) {
        entry.count++
        entry.selfSize += this.nodeSelfSize(node)
      } else {
        map.set(key, { name, type, count: 1, selfSize: this.nodeSelfSize(node) })
      }
    }
    return [...map.values()].sort((a, b) => b.selfSize - a.selfSize)
  }

  largestObjects(limit = 10): Array<{ id: number; name: string; type: string; selfSize: number }> {
    const objects: Array<{ id: number; name: string; type: string; selfSize: number }> = []
    for (let node = 0; node < this.nodeCount; node++) {
      objects.push({
        id: this.nodeId(node),
        name: this.nodeName(node),
        type: this.nodeType(node),
        selfSize: this.nodeSelfSize(node),
      })
    }
    return objects.sort((a, b) => b.selfSize - a.selfSize).slice(0, limit)
  }

  /** Who points at this node (direct retainers). */
  retainersOf(id: number, limit = 20): RetainerInfo[] {
    const node = this.nodeIndexById(id)
    if (node < 0) return []
    const index = this.ensureReverseIndex()
    return (index.get(node) ?? []).slice(0, limit).map((entry) => ({
      id: this.nodeId(entry.from),
      name: this.nodeName(entry.from),
      type: this.nodeType(entry.from),
      selfSize: this.nodeSelfSize(entry.from),
      edgeType: entry.edgeType,
      edgeName: entry.edgeName,
    }))
  }

  /**
   * Retained size estimate: the node plus everything reachable from it that is
   * not reachable from the root without passing through it.
   */
  retainedSize(id: number, options: { maxVisited?: number } = {}): number {
    const target = this.nodeIndexById(id)
    if (target < 0) return 0
    const maxVisited = options.maxVisited ?? 200_000
    const reachableFromTarget = new Set<number>()
    const queue: number[] = [target]
    while (queue.length > 0 && reachableFromTarget.size < maxVisited) {
      const node = queue.shift()!
      if (reachableFromTarget.has(node)) continue
      reachableFromTarget.add(node)
      for (const edge of this.edgesOf(node)) queue.push(edge.target)
    }
    // Nodes still reachable from the root when the target is removed entirely.
    const stillReachable = new Set<number>()
    const rootQueue: number[] = [0]
    while (rootQueue.length > 0) {
      const node = rootQueue.shift()!
      if (stillReachable.has(node) || node === target) continue
      stillReachable.add(node)
      for (const edge of this.edgesOf(node)) rootQueue.push(edge.target)
    }
    let size = 0
    for (const node of reachableFromTarget) {
      if (!stillReachable.has(node)) size += this.nodeSelfSize(node)
    }
    return size
  }

  report(limit = 15): HeapReport {
    return { stats: this.stats(), aggregates: this.aggregates().slice(0, limit), largest: this.largestObjects(limit) }
  }
}

export function parseHeapSnapshot(json: string | RawHeapSnapshot): HeapGraph {
  if (typeof json !== 'string') return new HeapGraph(json)
  try {
    return new HeapGraph(JSON.parse(json) as RawHeapSnapshot)
  } catch (error) {
    if (error instanceof HeapSnapshotError) throw error
    throw new HeapSnapshotError(`invalid heap snapshot JSON: ${(error as Error).message}`)
  }
}

export interface LeakCandidate {
  name: string
  type: string
  countDelta: number
  sizeDelta: number
}

export interface LeakReport {
  totalSizeDelta: number
  nodeCountDelta: number
  candidates: LeakCandidate[]
}

/** Compare constructor aggregates between two snapshots. */
export function diffSnapshots(
  before: HeapGraph,
  after: HeapGraph,
  options: { minSizeDelta?: number; limit?: number } = {},
): LeakReport {
  const minSizeDelta = options.minSizeDelta ?? 1024
  const limit = options.limit ?? 20
  const previous = new Map(before.aggregates().map((entry) => [`${entry.type}:${entry.name}`, entry]))
  const candidates: LeakCandidate[] = []
  for (const entry of after.aggregates()) {
    const key = `${entry.type}:${entry.name}`
    const old = previous.get(key)
    const sizeDelta = entry.selfSize - (old?.selfSize ?? 0)
    const countDelta = entry.count - (old?.count ?? 0)
    if (sizeDelta >= minSizeDelta && countDelta > 0) {
      candidates.push({ name: entry.name, type: entry.type, countDelta, sizeDelta })
    } else if (sizeDelta <= -minSizeDelta) {
      candidates.push({ name: entry.name, type: entry.type, countDelta, sizeDelta })
    }
    previous.delete(key)
  }
  for (const [key, old] of previous) {
    const sizeDelta = -old.selfSize
    if (sizeDelta <= -minSizeDelta) {
      candidates.push({ name: old.name, type: old.type, countDelta: -old.count, sizeDelta })
    }
  }
  const beforeStats = before.stats()
  const afterStats = after.stats()
  return {
    totalSizeDelta: afterStats.totalSize - beforeStats.totalSize,
    nodeCountDelta: afterStats.nodes - beforeStats.nodes,
    candidates: candidates.sort((a, b) => b.sizeDelta - a.sizeDelta).slice(0, limit),
  }
}

export function formatReport(report: HeapReport): string {
  const lines = [
    `Heap: ${report.stats.nodes} nodes, ${report.stats.edges} edges, ${(report.stats.totalSize / 1024 / 1024).toFixed(2)} MiB`,
    'Largest constructors:',
    ...report.aggregates.map(
      (entry) => `  ${entry.name} (${entry.type}) x${entry.count} = ${(entry.selfSize / 1024).toFixed(1)} KiB`,
    ),
    'Largest objects:',
    ...report.largest.map(
      (entry) => `  #${entry.id} ${entry.name} (${entry.type}) = ${(entry.selfSize / 1024).toFixed(1)} KiB`,
    ),
  ]
  return lines.join('\n')
}

export function formatLeakReport(report: LeakReport): string {
  const lines = [
    `Heap delta: ${report.nodeCountDelta >= 0 ? '+' : ''}${report.nodeCountDelta} nodes, ${
      report.totalSizeDelta >= 0 ? '+' : ''
    }${(report.totalSizeDelta / 1024).toFixed(1)} KiB`,
  ]
  for (const candidate of report.candidates) {
    lines.push(
      `  ${candidate.name} (${candidate.type}) ${candidate.countDelta >= 0 ? '+' : ''}${candidate.countDelta} instances, ${
        candidate.sizeDelta >= 0 ? '+' : ''
      }${(candidate.sizeDelta / 1024).toFixed(1)} KiB`,
    )
  }
  return lines.join('\n')
}

/* ------------------------------------------------------------------ capture */

export interface CaptureOptions {
  dir?: string
  prefix?: string
  /** Snapshot format (default `v8`). */
  format?: 'v8'
  /** Injected generator, returning the snapshot JSON. */
  generate?: () => string | Promise<string>
  /** Injected file writer. */
  write?: (path: string, data: string) => void
  now?: () => number
  /** Analyse the captured snapshot before returning. */
  analyze?: boolean
}

export interface CaptureResult {
  path: string
  bytes: number
  capturedAt: number
  analysis?: HeapGraph
}

function defaultGenerate(): string {
  const bun = (globalThis as { Bun?: { generateHeapSnapshot?: (format?: string) => string | object } }).Bun
  if (bun?.generateHeapSnapshot) {
    const snapshot = bun.generateHeapSnapshot('v8')
    return typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot)
  }
  throw new HeapSnapshotError('no heap snapshot generator available on this runtime')
}

/** Capture a snapshot and write it to `dir`. */
export async function captureHeapSnapshot(options: CaptureOptions = {}): Promise<CaptureResult> {
  const now = options.now ?? Date.now
  const dir = options.dir ?? 'heap-snapshots'
  const prefix = options.prefix ?? 'heap'
  const capturedAt = now()
  const data = await (options.generate ?? defaultGenerate)()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const path = join(dir, `${prefix}-${capturedAt}.heapsnapshot`)
  const write = options.write ?? ((target: string, contents: string) => writeFileSync(target, contents))
  write(path, data)
  const bytes = new TextEncoder().encode(data).byteLength
  const result: CaptureResult = { path, bytes, capturedAt }
  if (options.analyze) result.analysis = parseHeapSnapshot(data)
  return result
}

/** Read and analyse a snapshot file. */
export function analyzeSnapshotFile(path: string): HeapGraph {
  return parseHeapSnapshot(readFileSync(path, 'utf8'))
}

/* ------------------------------------------------------------------ monitor */

export interface MonitorOptions extends CaptureOptions {
  /** Capture when `heapUsed` exceeds this many bytes (default 512 MiB). */
  thresholdBytes?: number
  /** Minimum time between captures (default 60s). */
  cooldownMillis?: number
  /** Number of snapshots kept on disk (default 5). */
  maxSnapshots?: number
  /** Check interval (default 30s). */
  intervalMillis?: number
  memoryUsage?: () => { heapUsed: number }
  listDir?: (dir: string) => string[]
  removeFile?: (path: string) => void
  onCapture?: (result: CaptureResult) => void
  onError?: (error: Error) => void
}

export interface MonitorMetrics {
  checks: number
  captures: number
  skipped: number
  failures: number
  rotated: number
  lastHeapUsed: number
  lastCaptureAt: number | null
}

/** Periodic threshold-based capture with rotation. */
export class HeapSnapshotMonitor {
  readonly metrics: MonitorMetrics = {
    checks: 0,
    captures: 0,
    skipped: 0,
    failures: 0,
    rotated: 0,
    lastHeapUsed: 0,
    lastCaptureAt: null,
  }
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly options: MonitorOptions

  constructor(options: MonitorOptions = {}) {
    this.options = options
  }

  get running(): boolean {
    return this.timer !== null
  }

  start(): this {
    if (this.timer) return this
    const interval = this.options.intervalMillis ?? 30_000
    this.timer = setInterval(() => void this.check(), interval)
    this.timer.unref?.()
    return this
  }

  stop(): this {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    return this
  }

  /** Capture when over threshold and outside the cooldown window. */
  async check(): Promise<CaptureResult | null> {
    this.metrics.checks++
    const now = this.options.now ?? Date.now
    const usage = (this.options.memoryUsage ?? (() => process.memoryUsage()))()
    this.metrics.lastHeapUsed = usage.heapUsed
    const threshold = this.options.thresholdBytes ?? 512 * 1024 * 1024
    if (usage.heapUsed < threshold) {
      this.metrics.skipped++
      return null
    }
    const cooldown = this.options.cooldownMillis ?? 60_000
    if (this.metrics.lastCaptureAt !== null && now() - this.metrics.lastCaptureAt < cooldown) {
      this.metrics.skipped++
      return null
    }
    try {
      const result = await captureHeapSnapshot(this.options)
      this.metrics.captures++
      this.metrics.lastCaptureAt = result.capturedAt
      this.rotate()
      this.options.onCapture?.(result)
      return result
    } catch (error) {
      this.metrics.failures++
      this.options.onError?.(error as Error)
      return null
    }
  }

  private rotate(): void {
    const dir = this.options.dir ?? 'heap-snapshots'
    const prefix = this.options.prefix ?? 'heap'
    const max = this.options.maxSnapshots ?? 5
    const list = this.options.listDir ?? ((path: string) => (existsSync(path) ? readdirSync(path) : []))
    const remove = this.options.removeFile ?? ((path: string) => rmSync(path, { force: true }))
    const files = list(dir)
      .filter((file) => file.startsWith(`${prefix}-`) && file.endsWith('.heapsnapshot'))
      .sort()
    while (files.length > max) {
      const oldest = files.shift()!
      try {
        remove(join(dir, oldest))
        this.metrics.rotated++
      } catch {
        // rotation failures must not break capture
      }
    }
  }
}

export function snapshotFileSize(path: string): number {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}
