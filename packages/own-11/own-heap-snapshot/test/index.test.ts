// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  analyzeSnapshotFile,
  captureHeapSnapshot,
  diffSnapshots,
  formatLeakReport,
  formatReport,
  HeapGraph,
  HeapSnapshotError,
  HeapSnapshotMonitor,
  parseHeapSnapshot,
  snapshotFileSize,
  type RawHeapSnapshot,
} from '../src/index.ts'

const NODE_FIELDS = ['type', 'name', 'id', 'self_size', 'edge_count', 'trace_node_id', 'detachedness']
const EDGE_FIELDS = ['type', 'name_or_index', 'to_node']
const NODE_TYPES = [['hidden', 'array', 'string', 'object', 'code', 'closure', 'regexp', 'number', 'native', 'synthetic']]
const EDGE_TYPES = [['context', 'element', 'property', 'internal', 'hidden', 'shortcut', 'weak']]

interface NodeSpec {
  type: number
  name: string
  id: number
  selfSize: number
  edges: Array<{ type: number; name: string; to: number }>
}

/** Build a real V8-format snapshot from a compact description. */
function buildSnapshot(specs: NodeSpec[]): RawHeapSnapshot {
  const strings: string[] = []
  const stringIndex = (value: string) => {
    const existing = strings.indexOf(value)
    if (existing >= 0) return existing
    strings.push(value)
    return strings.length - 1
  }
  const nodes: number[] = []
  const edges: number[] = []
  specs.forEach((spec, index) => {
    nodes.push(spec.type, stringIndex(spec.name), spec.id, spec.selfSize, spec.edges.length, 0, 0)
    for (const edge of spec.edges) {
      edges.push(edge.type, stringIndex(edge.name), index * NODE_FIELDS.length)
      // fix up target below once all nodes exist
      edges[edges.length - 1] = edge.to * NODE_FIELDS.length
    }
  })
  return {
    snapshot: {
      meta: { node_fields: NODE_FIELDS, node_types: NODE_TYPES, edge_fields: EDGE_FIELDS, edge_types: EDGE_TYPES },
      node_count: specs.length,
      edge_count: edges.length / EDGE_FIELDS.length,
    },
    nodes,
    edges,
    strings,
  }
}

/**
 * root(0) -> A(1) -> B(2)
 * root(0) -> C(3)
 * C(3) -> A(1)
 */
function graphSpec(): NodeSpec[] {
  return [
    { type: 9, name: '(root)', id: 1, selfSize: 0, edges: [
      { type: 3, name: 'A', to: 1 },
      { type: 3, name: 'C', to: 3 },
    ] },
    { type: 3, name: 'A', id: 2, selfSize: 100, edges: [{ type: 3, name: 'b', to: 2 }] },
    { type: 3, name: 'B', id: 3, selfSize: 50, edges: [] },
    { type: 3, name: 'C', id: 4, selfSize: 10, edges: [{ type: 3, name: 'a', to: 1 }] },
  ]
}

describe('parseHeapSnapshot', () => {
  test('parses nodes, edges and stats', () => {
    const graph = parseHeapSnapshot(buildSnapshot(graphSpec()))
    expect(graph.stats()).toEqual({ nodes: 4, edges: 4, totalSize: 160, rootSize: 0 })
    expect(graph.nodeName(1)).toBe('A')
    expect(graph.nodeType(1)).toBe('object')
    expect(graph.nodeSelfSize(1)).toBe(100)
    expect(graph.nodeId(1)).toBe(2)
    expect(graph.nodeIndexById(4)).toBe(3)
    expect(graph.nodeIndexById(99)).toBe(-1)
    expect(graph.edgesOf(0)).toEqual([
      { edge: 0, type: 'internal', name: 'A', target: 1 },
      { edge: 1, type: 'internal', name: 'C', target: 3 },
    ])
  })

  test('rejects invalid snapshots', () => {
    expect(() => parseHeapSnapshot('{"nope":true}')).toThrow(HeapSnapshotError)
    expect(() => parseHeapSnapshot('not json')).toThrow(HeapSnapshotError)
    const broken = buildSnapshot(graphSpec())
    broken.snapshot.meta.node_fields = ['type', 'id']
    expect(() => new HeapGraph(broken)).toThrow('name')
    const short = buildSnapshot(graphSpec())
    short.nodes = short.nodes.slice(0, 5)
    expect(() => new HeapGraph(short)).toThrow('shorter than node_count')
  })
})

describe('analysis', () => {
  const graph = parseHeapSnapshot(buildSnapshot(graphSpec()))

  test('aggregates by constructor and finds largest objects', () => {
    const aggregates = graph.aggregates()
    expect(aggregates[0]).toEqual({ name: 'A', type: 'object', count: 1, selfSize: 100 })
    expect(aggregates.map((entry) => entry.name)).toContain('(root)')
    const largest = graph.largestObjects(2)
    expect(largest.map((entry) => entry.name)).toEqual(['A', 'B'])
    expect(largest[0]!.selfSize).toBe(100)
  })

  test('finds direct retainers', () => {
    expect(graph.retainersOf(3).map((entry) => entry.name)).toEqual(['A'])
    expect(graph.retainersOf(3)[0]).toMatchObject({ edgeType: 'internal', edgeName: 'b' })
    expect(graph.retainersOf(2).map((entry) => entry.name).sort()).toEqual(['(root)', 'C'])
    expect(graph.retainersOf(999)).toEqual([])
    expect(graph.retainersOf(3, 0)).toEqual([])
  })

  test('estimates retained size by cutting outgoing edges', () => {
    // A keeps B alive: 100 + 50.
    expect(graph.retainedSize(2)).toBe(150)
    // C is only referenced from the root, so it retains just itself.
    expect(graph.retainedSize(4)).toBe(10)
    // B has no children.
    expect(graph.retainedSize(3)).toBe(50)
    expect(graph.retainedSize(999)).toBe(0)
  })

  test('formats reports', () => {
    const report = graph.report(3)
    expect(report.stats.nodes).toBe(4)
    expect(report.aggregates.length).toBe(3)
    const text = formatReport(report)
    expect(text).toContain('Heap: 4 nodes, 4 edges')
    expect(text).toContain('Largest constructors:')
    expect(text).toContain('Largest objects:')
  })
})

describe('diffSnapshots', () => {
  test('reports growth and shrinkage per constructor', () => {
    const before = parseHeapSnapshot(buildSnapshot(graphSpec()))
    const grown = graphSpec()
    grown.push(
      { type: 3, name: 'Leaky', id: 5, selfSize: 4096, edges: [] },
      { type: 3, name: 'Leaky', id: 6, selfSize: 4096, edges: [] },
    )
    grown[2]!.selfSize = 0
    const after = parseHeapSnapshot(buildSnapshot(grown))
    const report = diffSnapshots(before, after, { minSizeDelta: 1024 })
    expect(report.nodeCountDelta).toBe(2)
    expect(report.totalSizeDelta).toBe(8142)
    const leaky = report.candidates.find((candidate) => candidate.name === 'Leaky')!
    expect(leaky).toMatchObject({ countDelta: 2, sizeDelta: 8192 })
    const sensitive = diffSnapshots(before, after, { minSizeDelta: 10 })
    const shrunk = sensitive.candidates.find((candidate) => candidate.name === 'B')
    expect(shrunk?.sizeDelta).toBe(-50)
    expect(formatLeakReport(report)).toContain('Leaky')
  })

  test('ignores small deltas', () => {
    const before = parseHeapSnapshot(buildSnapshot(graphSpec()))
    const report = diffSnapshots(before, before, { minSizeDelta: 1 })
    expect(report.candidates).toEqual([])
    expect(report.totalSizeDelta).toBe(0)
  })
})

describe('capture', () => {
  let dir = ''

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  test('writes snapshots through the injected writer', async () => {
    dir = mkdtempSync(join(tmpdir(), 'heap-test-'))
    const written: Array<{ path: string; data: string }> = []
    const result = await captureHeapSnapshot({
      dir,
      prefix: 'custom',
      now: () => 1234,
      generate: () => JSON.stringify(buildSnapshot(graphSpec())),
      write: (path, data) => void written.push({ path, data }),
      analyze: true,
    })
    expect(result.path).toBe(join(dir, 'custom-1234.heapsnapshot'))
    expect(written).toHaveLength(1)
    expect(result.bytes).toBeGreaterThan(0)
    expect(result.analysis?.stats().nodes).toBe(4)
  })

  test('captures and analyses a real snapshot on Bun', async () => {
    if (typeof (globalThis as { Bun?: { generateHeapSnapshot?: unknown } }).Bun?.generateHeapSnapshot !== 'function') {
      return
    }
    dir = mkdtempSync(join(tmpdir(), 'heap-real-'))
    const result = await captureHeapSnapshot({ dir, prefix: 'real' })
    expect(existsSync(result.path)).toBe(true)
    expect(snapshotFileSize(result.path)).toBeGreaterThan(1000)
    const graph = analyzeSnapshotFile(result.path)
    expect(graph.stats().nodes).toBeGreaterThan(10)
    expect(graph.aggregates().length).toBeGreaterThan(0)
    expect(graph.retainedSize(graph.nodeId(0))).toBeGreaterThan(0)
  })

  test('reports a typed error when no generator exists', async () => {
    const original = (globalThis as { Bun?: { generateHeapSnapshot?: unknown } }).Bun
    if (original) (original as { generateHeapSnapshot?: unknown }).generateHeapSnapshot = undefined
    try {
      await expect(captureHeapSnapshot({ dir: mkdtempSync(join(tmpdir(), 'heap-none-')) })).rejects.toThrow(
        HeapSnapshotError,
      )
    } finally {
      if (original) (original as { generateHeapSnapshot?: unknown }).generateHeapSnapshot = (original as { generateHeapSnapshot?: unknown }).generateHeapSnapshot
    }
  })
})

describe('monitor', () => {
  test('captures only above threshold and outside cooldown', async () => {
    const captures: string[] = []
    const dir = mkdtempSync(join(tmpdir(), 'heap-monitor-'))
    let now = 0
    let heapUsed = 10
    const monitor = new HeapSnapshotMonitor({
      dir,
      thresholdBytes: 100,
      cooldownMillis: 50,
      now: () => now,
      memoryUsage: () => ({ heapUsed }),
      generate: () => JSON.stringify(buildSnapshot(graphSpec())),
      write: (path) => void captures.push(path),
      listDir: () => [],
    })
    expect(await monitor.check()).toBeNull()
    expect(monitor.metrics.skipped).toBe(1)
    heapUsed = 200
    const first = await monitor.check()
    expect(first).not.toBeNull()
    expect(monitor.metrics.captures).toBe(1)
    expect(monitor.metrics.lastCaptureAt).toBe(0)
    now = 10
    expect(await monitor.check()).toBeNull()
    expect(monitor.metrics.skipped).toBe(2)
    now = 60
    expect(await monitor.check()).not.toBeNull()
    expect(monitor.metrics.captures).toBe(2)
    expect(monitor.metrics.lastHeapUsed).toBe(200)
    rmSync(dir, { recursive: true, force: true })
  })

  test('rotates old snapshots and reports failures', async () => {
    const removed: string[] = []
    const errors: string[] = []
    const dir = mkdtempSync(join(tmpdir(), 'heap-rotate-'))
    let heapUsed = 1000
    const monitor = new HeapSnapshotMonitor({
      dir,
      prefix: 'heap',
      maxSnapshots: 2,
      thresholdBytes: 1,
      now: () => 1,
      memoryUsage: () => ({ heapUsed }),
      generate: () => JSON.stringify(buildSnapshot(graphSpec())),
      write: () => {},
      listDir: () => ['heap-1.heapsnapshot', 'heap-2.heapsnapshot', 'heap-3.heapsnapshot', 'other.txt'],
      removeFile: (path) => void removed.push(path),
    })
    await monitor.check()
    expect(removed).toEqual([join(dir, 'heap-1.heapsnapshot')])
    expect(monitor.metrics.rotated).toBe(1)
    rmSync(dir, { recursive: true, force: true })

    const failing = new HeapSnapshotMonitor({
      thresholdBytes: 1,
      memoryUsage: () => ({ heapUsed }),
      generate: () => {
        throw new Error('generator exploded')
      },
      onError: (error) => void errors.push(error.message),
    })
    expect(await failing.check()).toBeNull()
    expect(failing.metrics.failures).toBe(1)
    expect(errors).toEqual(['generator exploded'])
  })

  test('start and stop control the interval', () => {
    const monitor = new HeapSnapshotMonitor({ intervalMillis: 10, memoryUsage: () => ({ heapUsed: 0 }) })
    expect(monitor.running).toBe(false)
    monitor.start()
    expect(monitor.running).toBe(true)
    monitor.start()
    monitor.stop()
    expect(monitor.running).toBe(false)
  })

  test('snapshotFileSize returns 0 for missing files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'heap-size-'))
    const path = join(dir, 'a.heapsnapshot')
    writeFileSync(path, 'hello')
    expect(snapshotFileSize(path)).toBe(5)
    expect(snapshotFileSize(join(dir, 'missing'))).toBe(0)
    rmSync(dir, { recursive: true, force: true })
  })
})
