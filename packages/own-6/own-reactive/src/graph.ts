// Copyright (c) 2026 onelpawarai. All rights reserved.

import { emit, metrics } from './metrics.ts'

export type Accessor<T> = () => T
export type Setter<T> = (value: T | ((prev: T) => T)) => T
export type Equals<T> = false | ((a: T, b: T) => boolean)

export const Clean = 0
export const Check = 1
export const Dirty = 2
export const Disposed = 3
export type NodeState = typeof Clean | typeof Check | typeof Dirty | typeof Disposed

export interface RuntimeConfig {
  /** When true, effect-like computations are never executed (SSR pass). */
  ssr: boolean
  /** Guard against runaway update loops. */
  maxIterations: number
  /** Prefix for `createUniqueId`. */
  idPrefix: string
}

export const config: RuntimeConfig = { ssr: false, maxIterations: 10_000, idPrefix: 'z' }

export function configureReactive(patch: Partial<RuntimeConfig>): void {
  Object.assign(config, patch)
}

/** True while the runtime is configured for a server render pass. */
export function isSsr(): boolean {
  return config.ssr
}

let nodeIds = 0
let uniqueIds = 0

export function nextNodeId(): number {
  return ++nodeIds
}

/** Monotonic, SSR-deterministic id generator. Reset it between render passes. */
export function nextUniqueId(): string {
  return `${config.idPrefix}${++uniqueIds}`
}

export function resetUniqueIds(): void {
  uniqueIds = 0
}

export interface Owner {
  kind: 'root' | 'computation'
  nodeKind?: ComputationKind
  id: number
  name?: string | undefined
  owner: Owner | null
  owned: Owner[] | null
  cleanups: (() => void)[] | null
  context: Map<unknown, unknown> | null
  errorHandler: ((error: unknown) => void) | null
  disposed: boolean
}

export type ComputationKind = 'memo' | 'computed' | 'effect' | 'render'

export interface ComputationNode extends Owner {
  kind: 'computation'
  nodeKind: ComputationKind
  fn: (prev: any) => any
  value: any
  state: NodeState
  sources: DepNode[]
  depVersions: number[]
  observers: ComputationNode[]
  pure: boolean
  equals: Equals<any>
  version: number
  queued: boolean
  initialized: boolean
  hasError: boolean
  error: unknown
}

export interface SignalNode<T = unknown> {
  kind: 'signal'
  id: number
  name?: string | undefined
  value: T
  equals: Equals<T>
  observers: ComputationNode[]
  version: number
}

export type DepNode = SignalNode<any> | ComputationNode

let currentListener: ComputationNode | null = null
let currentOwner: Owner | null = null
let batchDepth = 0
let queue: ComputationNode[] = []
let queueHead = 0
let flushing = false
let pendingInitial: ComputationNode[] = []
let initialScheduled = false
const errorQueue: unknown[] = []

export function getListener(): ComputationNode | null {
  return currentListener
}

export function setListener(node: ComputationNode | null): ComputationNode | null {
  const prev = currentListener
  currentListener = node
  return prev
}

export function getOwner(): Owner | null {
  return currentOwner
}

export function setOwner(owner: Owner | null): Owner | null {
  const prev = currentOwner
  currentOwner = owner
  return prev
}

function makeOwner(kind: 'root' | 'computation', name?: string): Owner {
  return {
    kind,
    id: nextNodeId(),
    name,
    owner: currentOwner,
    owned: null,
    cleanups: null,
    context: null,
    errorHandler: null,
    disposed: false,
  }
}

function attach(owner: Owner | null, child: Owner): void {
  if (!owner || owner.disposed) return
  if (owner.owned === null) owner.owned = [child]
  else owner.owned.push(child)
}

export function onCleanup(fn: () => void): void {
  const owner = currentOwner
  if (!owner) {
    throw new Error('[own-reactive] onCleanup called outside of a reactive root or computation')
  }
  if (owner.cleanups === null) owner.cleanups = [fn]
  else owner.cleanups.push(fn)
}

function runCleanups(owner: Owner): void {
  const cleanups = owner.cleanups
  if (!cleanups) return
  owner.cleanups = null
  for (let i = cleanups.length - 1; i >= 0; i--) {
    try {
      cleanups[i]!()
    } catch (error) {
      reportError(owner, error)
    }
  }
}

function disposeOwner(owner: Owner): void {
  if (owner.disposed) return
  owner.disposed = true
  metrics.disposals++
  emit({ type: 'dispose', id: owner.id, kind: owner.kind, name: owner.name })
  const owned = owner.owned
  if (owned) {
    owner.owned = null
    for (let i = 0; i < owned.length; i++) disposeOwner(owned[i]!)
  }
  runCleanups(owner)
  if (owner.kind === 'computation') {
    const node = owner as ComputationNode
    unlink(node)
    node.state = Disposed
    node.observers.length = 0
    node.fn = null as any
  }
}

function reportError(owner: Owner | null, error: unknown): void {
  metrics.errors++
  emit({ type: 'error', id: owner ? owner.id : 0, error })
  let cursor: Owner | null = owner
  while (cursor) {
    if (cursor.errorHandler) {
      cursor.errorHandler(error)
      return
    }
    cursor = cursor.owner
  }
  if (flushing || batchDepth > 0) errorQueue.push(error)
  else throw error
}

/** Root scope. `dispose` tears down every computation and cleanup created inside. */
export function createRoot<T>(fn: (dispose: () => void) => T, options?: { detached?: boolean; name?: string }): T {
  const owner = makeOwner('root', options?.name)
  if (!options?.detached) attach(currentOwner, owner)
  const prev = currentOwner
  currentOwner = owner
  const dispose = () => disposeOwner(owner)
  try {
    return fn(dispose)
  } finally {
    currentOwner = prev
  }
}

export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  const prev = currentOwner
  currentOwner = owner
  try {
    return fn()
  } finally {
    currentOwner = prev
  }
}

export function untrack<T>(fn: () => T): T {
  const prev = currentListener
  currentListener = null
  try {
    return fn()
  } finally {
    currentListener = prev
  }
}

export function createSignal<T>(
  value: T,
  options?: { equals?: Equals<T>; name?: string },
): [Accessor<T>, Setter<T>] {
  const node: SignalNode<T> = {
    kind: 'signal',
    id: nextNodeId(),
    name: options?.name,
    value,
    equals: options?.equals === undefined ? (a, b) => a === b : options.equals,
    observers: [],
    version: 0,
  }
  metrics.signals++
  emit({ type: 'create', id: node.id, kind: 'signal', name: node.name })
  const read: Accessor<T> = () => {
    track(node)
    return node.value
  }
  const write: Setter<T> = (next) => {
    const resolved = typeof next === 'function' ? (next as (prev: T) => T)(node.value) : next
    writeSignal(node, resolved)
    return resolved
  }
  ;(read as any).node = node
  ;(write as any).node = node
  return [read, write]
}

export function writeSignal<T>(node: SignalNode<T>, value: T): boolean {
  const equals = node.equals
  if (equals !== false && equals(node.value, value)) return false
  node.value = value
  node.version++
  metrics.updates++
  emit({ type: 'update', id: node.id, kind: 'signal', name: node.name, value })
  const observers = node.observers
  for (let i = 0; i < observers.length; i++) markStale(observers[i]!, true)
  // A write outside of a batch owns its flush, exactly like Solid's runUpdates.
  if (batchDepth === 0 && !flushing && queue.length > queueHead) flush()
  return true
}

/** Track + read a signal node directly (used by the store implementation). */
export function readSignal<T>(node: SignalNode<T>): T {
  track(node)
  return node.value
}

/** Track a node without reading its value. */
export function trackDep(dep: DepNode): void {
  track(dep)
}

function track(dep: DepNode): void {
  const listener = currentListener
  if (!listener || listener.state === Disposed) return
  link(listener, dep)
}

function link(node: ComputationNode, dep: DepNode): void {
  node.sources.push(dep)
  node.depVersions.push(dep.version)
  dep.observers.push(node)
}

function unlink(node: ComputationNode): void {
  const sources = node.sources
  for (let i = 0; i < sources.length; i++) {
    const observers = sources[i]!.observers
    const index = observers.indexOf(node)
    if (index >= 0) observers.splice(index, 1)
  }
  node.sources.length = 0
  node.depVersions.length = 0
}

/**
 * `direct` means the change arrived straight from a signal write, so the value is
 * known to have changed. Indirect changes only require a CHECK, which resolves
 * through version comparison and can stop an effect from running at all.
 */
function markStale(node: ComputationNode, direct: boolean): void {
  const state = node.state
  if (state === Disposed || state === Dirty) return
  if (state === Check && !direct) return
  node.state = direct ? Dirty : Check
  metrics.dirtyMarks++
  if (!node.pure) enqueue(node)
  const observers = node.observers
  for (let i = 0; i < observers.length; i++) markStale(observers[i]!, false)
}

function enqueue(node: ComputationNode): void {
  if (node.queued) return
  node.queued = true
  queue.push(node)
  if (queue.length > metrics.maxQueue) metrics.maxQueue = queue.length
}

/**
 * Batch every write in `fn` into a single flush. Re-entrant and safe to nest.
 * Writes performed while a flush is running are folded into that flush.
 */
export function batch<T>(fn: () => T): T {
  if (batchDepth > 0 || flushing) return fn()
  batchDepth = 1
  metrics.batches++
  try {
    return fn()
  } finally {
    batchDepth = 0
    if (queue.length > queueHead) flush()
  }
}

export const runUpdates = batch

function flush(): void {
  if (flushing) return
  flushing = true
  metrics.flushes++
  const started = performance.now()
  let processed = 0
  let iterations = 0
  try {
    while (queueHead < queue.length) {
      const node = queue[queueHead++]!
      node.queued = false
      processed++
      if (node.state === Disposed) continue
      updateComputation(node)
      if (errorQueue.length) break
      if (++iterations > config.maxIterations) {
        throw new Error(
          `[own-reactive] update loop exceeded ${config.maxIterations} iterations — check for a write inside an effect`,
        )
      }
    }
  } finally {
    queue = []
    queueHead = 0
    flushing = false
    const elapsed = performance.now() - started
    metrics.flushTimeMs += elapsed
    metrics.lastFlushSize = processed
    emit({ type: 'flush', id: 0, size: processed })
  }
  if (errorQueue.length) {
    const error = errorQueue.shift()
    throw error
  }
}

/** Resolve CHECK chains: a computation only re-runs when an upstream value actually changed. */
function lookUpstream(node: ComputationNode): void {
  node.state = Clean
  const sources = node.sources
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i]!
    if (source.kind === 'signal') {
      if (source.version !== node.depVersions[i]) {
        node.state = Dirty
        return
      }
      continue
    }
    if (source.state === Disposed) {
      node.state = Dirty
      return
    }
    if (source.state === Dirty || source.state === Check) updateComputation(source)
    // Compare versions even when the upstream node is already CLEAN: it may have
    // been recomputed by an earlier read in this flush.
    if (stateOf(source) !== Clean || source.version !== node.depVersions[i]) {
      node.state = Dirty
      return
    }
  }
}

/** Indirection so TypeScript does not narrow the state across a mutation. */
function stateOf(node: ComputationNode): NodeState {
  return node.state
}

export function updateComputation(node: ComputationNode): void {
  if (node.state === Check) lookUpstream(node)
  if (node.state !== Dirty) return
  runComputation(node)
}

function runComputation(node: ComputationNode): void {
  const prevListener = currentListener
  const prevOwner = currentOwner
  // Detach old dependencies and dispose children created by the previous run.
  unlink(node)
  const owned = node.owned
  if (owned) {
    node.owned = null
    for (let i = 0; i < owned.length; i++) disposeOwner(owned[i]!)
  }
  runCleanups(node)
  node.state = Clean
  currentListener = node
  currentOwner = node
  metrics.runs++
  const started = performance.now()
  emit({ type: 'run', id: node.id, kind: node.nodeKind, name: node.name })
  let next: unknown
  let failed = false
  try {
    next = node.fn(node.value)
  } catch (error) {
    failed = true
    node.hasError = true
    node.error = error
    reportError(node, error)
  } finally {
    const elapsed = performance.now() - started
    if (elapsed > metrics.maxRunTimeMs) metrics.maxRunTimeMs = elapsed
    currentListener = prevListener
    currentOwner = prevOwner
  }
  if (failed) return
  node.hasError = false
  node.error = undefined
  const equals = node.equals
  const changed = !node.initialized || (equals === false ? true : !equals(node.value, next))
  node.initialized = true
  if (!changed) return
  node.value = next
  node.version++
  metrics.updates++
  const observers = node.observers
  for (let i = 0; i < observers.length; i++) markStale(observers[i]!, false)
}

export function readComputation<T>(node: ComputationNode): T {
  if (node.state === Dirty || node.state === Check) updateComputation(node)
  if (currentListener) track(node)
  return node.value as T
}

export function createComputation<T>(
  fn: (prev: T | undefined) => T,
  value: T | undefined,
  nodeKind: ComputationKind,
  options?: { equals?: Equals<T>; name?: string; defer?: boolean; ssr?: boolean },
): ComputationNode {
  const node: ComputationNode = {
    kind: 'computation',
    nodeKind,
    id: nextNodeId(),
    name: options?.name,
    owner: currentOwner,
    owned: null,
    cleanups: null,
    context: null,
    errorHandler: null,
    disposed: false,
    fn: fn as (prev: any) => any,
    value,
    // A fresh computation must run at least once, so it starts DIRTY.
    state: Dirty,
    sources: [],
    depVersions: [],
    observers: [],
    // Only memos are lazy+cached; `computed` nodes are eager propagation nodes.
    pure: nodeKind === 'memo',
    equals: options?.equals === undefined ? (a, b) => a === b : options.equals,
    version: 0,
    queued: false,
    initialized: value !== undefined,
    hasError: false,
    error: undefined,
  }
  metrics.computations++
  if (node.pure) metrics.memos++
  else metrics.effects++
  attach(currentOwner, node)
  emit({ type: 'create', id: node.id, kind: nodeKind, name: node.name })
  const isEffect = nodeKind === 'effect' || nodeKind === 'render'
  const suppressed = isEffect && config.ssr && !options?.ssr
  if (!suppressed) {
    if (options?.defer && isEffect) scheduleInitial(node)
    else batch(() => updateComputation(node))
  }
  return node
}

/** Queue an effect's first run on the microtask queue (coalesces with other writes). */
export function scheduleInitial(node: ComputationNode): void {
  pendingInitial.push(node)
  if (initialScheduled) return
  initialScheduled = true
  queueMicrotask(flushPendingInitial)
}

export function flushPendingInitial(): void {
  initialScheduled = false
  if (!pendingInitial.length) return
  const pending = pendingInitial
  pendingInitial = []
  batch(() => {
    for (let i = 0; i < pending.length; i++) {
      const node = pending[i]!
      if (node.state === Disposed) continue
      updateComputation(node)
    }
  })
}

export function disposeComputation(node: ComputationNode): void {
  disposeOwner(node)
}

export function ownerDisposed(owner: Owner | null): boolean {
  return !owner || owner.disposed
}

/** Read a dependency version without re-running anything (used by devtools/tests). */
export function inspectNode(node: DepNode): { id: number; version: number; observers: number } {
  return { id: node.id, version: node.version, observers: node.observers.length }
}
