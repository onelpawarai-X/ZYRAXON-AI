// Copyright (c) 2026 onelpawarai. All rights reserved.

import { BatchNotifier, createHostClock, type Clock, type TimerHandle } from "@zyraxon-ai/own-motion-utils"

export type QueryKey = readonly unknown[]
export type QueryStatus = "pending" | "error" | "success"
export type FetchStatus = "idle" | "fetching" | "paused"

export interface QueryContext<TKey extends QueryKey = QueryKey> {
  queryKey: TKey
  signal: AbortSignal
  meta: Record<string, unknown> | undefined
  client: QueryClient
}

export type QueryFunction<TData, TKey extends QueryKey = QueryKey> = (context: QueryContext<TKey>) => Promise<TData>

export type RetryValue = boolean | number | ((failureCount: number, error: unknown) => boolean)

export interface QueryOptions<TData = unknown, TKey extends QueryKey = QueryKey> {
  queryKey: TKey
  queryFn?: QueryFunction<TData, TKey>
  enabled?: boolean
  staleTime?: number
  gcTime?: number
  retry?: RetryValue
  retryDelay?: (attemptIndex: number, error: unknown) => number
  retryDelayMax?: number
  refetchOnMount?: boolean | "always"
  refetchOnWindowFocus?: boolean | "always"
  refetchInterval?: number | false
  initialData?: TData | (() => TData)
  initialDataUpdatedAt?: number
  placeholderData?: TData | ((previous: TData | undefined) => TData | undefined)
  select?: (data: TData) => unknown
  structuralSharing?: boolean
  meta?: Record<string, unknown>
  /** Comparator for query keys; defaults to a stable structural hash. */
  keyHash?: (key: TKey) => string
}

export interface QueryState<TData = unknown> {
  status: QueryStatus
  fetchStatus: FetchStatus
  data: TData | undefined
  error: unknown
  dataUpdatedAt: number
  errorUpdatedAt: number
  failureCount: number
  isInvalidated: boolean
  fetchCount: number
}

export interface QueryResult<TData = unknown> extends QueryState<TData> {
  isStale: boolean
  isLoading: boolean
  isFetching: boolean
  isPending: boolean
  isSuccess: boolean
  isError: boolean
  isRefetching: boolean
  isPlaceholderData: boolean
  failureReason: unknown
}

export const DEFAULT_STALE_TIME = 0
export const DEFAULT_GC_TIME = 5 * 60 * 1000
const RETRY_DELAY_BASE = 1000
const RETRY_DELAY_MAX = 30_000

/** Stable string hash for query keys; object key order never changes the result. */
export function hashQueryKey(key: QueryKey): string {
  return JSON.stringify(key, (_key, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const sorted: Record<string, unknown> = {}
      for (const key of Object.keys(value as Record<string, unknown>).sort())
        sorted[key] = (value as Record<string, unknown>)[key]
      return sorted
    }
    return value
  })
}

export function queryKeyMatches(filterKey: QueryKey | undefined, key: QueryKey): boolean {
  if (!filterKey) return true
  if (filterKey.length > key.length) return false
  for (let i = 0; i < filterKey.length; i++) {
    if (hashQueryKey([filterKey[i]]) !== hashQueryKey([key[i]])) return false
  }
  return true
}

export function resolveRetryValue(retry: RetryValue | undefined, failureCount: number, error: unknown): boolean {
  if (retry === undefined) return failureCount < 3
  if (typeof retry === "boolean") return retry && failureCount < 3
  if (typeof retry === "number") return failureCount < retry
  return retry(failureCount, error)
}

export function defaultRetryDelay(attemptIndex: number, _error?: unknown, max = RETRY_DELAY_MAX): number {
  const exponential = Math.min(RETRY_DELAY_BASE * 2 ** (attemptIndex - 1), max)
  return Math.floor(exponential / 2 + Math.random() * (exponential / 2))
}

/** Preserves referential equality for unchanged subtrees after a refetch. */
export function replaceEqualDeep<T>(previous: T, next: T): T {
  if (previous === next) return next
  if (previous === undefined || next === undefined) return next
  if (Array.isArray(previous) && Array.isArray(next) && previous.length === next.length) {
    let changed = false
    const merged = next.map((item, index) => {
      const result = replaceEqualDeep(previous[index], item)
      if (result !== previous[index]) changed = true
      return result
    })
    return (changed ? merged : previous) as T
  }
  if (isPlainObject(previous) && isPlainObject(next)) {
    const prevObject = previous as Record<string, unknown>
    const nextObject = next as Record<string, unknown>
    const prevKeys = Object.keys(prevObject)
    const nextKeys = Object.keys(nextObject)
    if (prevKeys.length !== nextKeys.length) return next
    let changed = false
    const merged: Record<string, unknown> = {}
    for (const key of nextKeys) {
      merged[key] = replaceEqualDeep(prevObject[key], nextObject[key])
      if (merged[key] !== prevObject[key]) changed = true
    }
    return (changed ? merged : previous) as T
  }
  return next
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
}

export interface QueryClientConfig {
  defaultOptions?: Partial<QueryOptions>
  clock?: Clock
  notifyManager?: BatchNotifier
  isOnline?: () => boolean
}

export class Query<TData = unknown, TKey extends QueryKey = QueryKey> {
  readonly queryKey: TKey
  readonly queryHash: string
  private options: QueryOptions<TData, TKey>
  private state: QueryState<TData>
  private observers = new Set<QueryObserver<TData, TKey>>()
  private promise: Promise<TData> | null = null
  private abortController: AbortController | null = null
  private gcTimer: TimerHandle | null = null
  private refetchTimer: TimerHandle | null = null
  private readonly client: QueryClient
  private readonly clock: Clock
  private readonly notify: BatchNotifier
  private destroyed = false

  constructor(client: QueryClient, options: QueryOptions<TData, TKey>) {
    this.client = client
    this.clock = client.clock
    this.notify = client.notifyManager
    this.options = options
    this.queryKey = options.queryKey
    this.queryHash = (options.keyHash ?? hashQueryKey)(options.queryKey)
    const initial = resolveInitialData(options) as TData | undefined
    this.state = {
      status: initial !== undefined ? "success" : "pending",
      fetchStatus: "idle",
      data: initial,
      error: null,
      dataUpdatedAt: initial !== undefined ? (options.initialDataUpdatedAt ?? this.clock.now()) : 0,
      errorUpdatedAt: 0,
      failureCount: 0,
      isInvalidated: false,
      fetchCount: 0,
    }
  }

  getState(): QueryState<TData> {
    return this.state
  }

  getOptions(): QueryOptions<TData, TKey> {
    return this.options
  }

  setOptions(options: QueryOptions<TData, TKey>): void {
    this.options = { ...this.options, ...options }
  }

  get observerCount(): number {
    return this.observers.size
  }

  addObserver(observer: QueryObserver<any, any>): void {
    this.observers.add(observer)
    this.clearGcTimer()
  }

  removeObserver(observer: QueryObserver<any, any>): void {
    this.observers.delete(observer)
    if (this.observers.size === 0) this.scheduleGc()
  }

  private scheduleGc(): void {
    this.clearGcTimer()
    const gcTime = this.options.gcTime ?? DEFAULT_GC_TIME
    if (!Number.isFinite(gcTime) || gcTime === Infinity) return
    this.gcTimer = this.clock.setTimeout(() => {
      this.gcTimer = null
      if (this.observers.size === 0) this.destroy()
    }, gcTime)
  }

  private clearGcTimer(): void {
    if (this.gcTimer) this.clock.clearTimeout(this.gcTimer)
    this.gcTimer = null
  }

  isStale(): boolean {
    if (this.state.isInvalidated) return true
    if (this.state.data === undefined) return true
    const staleTime = this.options.staleTime ?? DEFAULT_STALE_TIME
    if (staleTime === Infinity) return false
    return this.clock.now() - this.state.dataUpdatedAt >= staleTime
  }

  private setState(patch: Partial<QueryState<TData>>): void {
    this.state = { ...this.state, ...patch }
    this.notifyObservers()
  }

  notifyObservers(): void {
    for (const observer of [...this.observers]) observer.onQueryUpdate()
  }

  private resolveSelected(data: TData | undefined): unknown {
    if (data === undefined) return undefined
    return this.options.select ? this.options.select(data) : data
  }

  /** Runs the query function with retries, de-duplicating concurrent calls. */
  fetch(): Promise<TData> {
    if (this.promise) return this.promise
    const queryFn = this.options.queryFn
    if (!queryFn) return Promise.reject(new Error(`Missing queryFn for queryKey ${this.queryHash}`))
    if (this.client.isOnline && !this.client.isOnline()) {
      this.setState({ fetchStatus: "paused" })
      return Promise.reject(new Error("Query is paused: offline"))
    }
    const controller = new AbortController()
    this.abortController = controller
    this.setState({ fetchStatus: "fetching", fetchCount: this.state.fetchCount + 1 })

    const run = async (): Promise<TData> => {
      let failureCount = this.state.failureCount
      try {
        for (;;) {
          try {
            const data = await queryFn({
              queryKey: this.options.queryKey,
              signal: controller.signal,
              meta: this.options.meta,
              client: this.client,
            })
            if (controller.signal.aborted) throw new Error("Query aborted")
            const previous = this.state.data
            const next = this.options.structuralSharing === false ? data : replaceEqualDeep(previous as TData, data)
            this.setState({
              status: "success",
              data: next,
              error: null,
              errorUpdatedAt: 0,
              dataUpdatedAt: this.clock.now(),
              failureCount: 0,
              isInvalidated: false,
              fetchStatus: "idle",
            })
            this.resolveSelected(next)
            return next
          } catch (error) {
            if (controller.signal.aborted) {
              this.setState({ fetchStatus: "idle" })
              throw error
            }
            failureCount += 1
            const shouldRetry = resolveRetryValue(this.options.retry, failureCount, error)
            if (!shouldRetry) {
              this.setState({
                status: "error",
                error,
                errorUpdatedAt: this.clock.now(),
                failureCount,
                fetchStatus: "idle",
              })
              throw error
            }
            const delay = (this.options.retryDelay ?? defaultRetryDelay)(failureCount, error)
            this.setState({ failureCount, fetchStatus: "fetching" })
            await this.wait(delay, controller.signal)
          }
        }
      } finally {
        this.promise = null
        if (this.abortController === controller) this.abortController = null
      }
    }

    this.promise = run()
    return this.promise
  }

  private wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error("Query aborted"))
        return
      }
      const handle = this.clock.setTimeout(() => {
        signal.removeEventListener?.("abort", onAbort)
        resolve()
      }, ms)
      const onAbort = (): void => {
        this.clock.clearTimeout(handle)
        reject(new Error("Query aborted"))
      }
      signal.addEventListener?.("abort", onAbort, { once: true })
    })
  }

  cancel(): void {
    this.abortController?.abort()
    this.abortController = null
    this.promise = null
    this.setState({ fetchStatus: "idle" })
  }

  invalidate(): void {
    this.setState({ isInvalidated: true })
  }

  setData(updater: TData | ((previous: TData | undefined) => TData | undefined)): TData | undefined {
    const next =
      typeof updater === "function"
        ? (updater as (previous: TData | undefined) => TData | undefined)(this.state.data)
        : updater
    this.setState({
      data: next,
      status: next === undefined ? "pending" : "success",
      dataUpdatedAt: this.clock.now(),
      isInvalidated: false,
    })
    return next
  }

  reset(): void {
    const initial = resolveInitialData(this.options) as TData | undefined
    this.setState({
      status: initial !== undefined ? "success" : "pending",
      data: initial,
      error: null,
      errorUpdatedAt: 0,
      dataUpdatedAt: initial !== undefined ? this.clock.now() : 0,
      failureCount: 0,
      isInvalidated: false,
      fetchStatus: "idle",
    })
  }

  startRefetchInterval(): void {
    this.stopRefetchInterval()
    const interval = this.options.refetchInterval
    if (!interval || !this.observers.size) return
    this.refetchTimer = this.clock.setTimeout(() => {
      this.refetchTimer = null
      if (this.observers.size > 0) void this.fetch().catch(() => undefined)
      this.startRefetchInterval()
    }, interval)
  }

  stopRefetchInterval(): void {
    if (this.refetchTimer) this.clock.clearTimeout(this.refetchTimer)
    this.refetchTimer = null
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.cancel()
    this.clearGcTimer()
    this.stopRefetchInterval()
    this.observers.clear()
    this.client.getQueryCache().remove(this)
  }

  get isDestroyed(): boolean {
    return this.destroyed
  }

  createResult(): QueryResult<TData> {
    const state = this.state
    const selected = this.resolveSelected(state.data as TData)
    return {
      ...state,
      data: selected as TData,
      isStale: this.isStale(),
      isLoading: state.status === "pending" && state.fetchStatus === "fetching",
      isFetching: state.fetchStatus === "fetching",
      isPending: state.status === "pending",
      isSuccess: state.status === "success",
      isError: state.status === "error",
      isRefetching: state.fetchStatus === "fetching" && state.status !== "pending",
      isPlaceholderData: false,
      failureReason: state.error,
    }
  }
}

function resolveInitialData(options: { initialData?: unknown }): unknown {
  if (options.initialData === undefined) return undefined
  return typeof options.initialData === "function" ? (options.initialData as () => unknown)() : options.initialData
}

export interface QueryFilters {
  queryKey?: QueryKey
  predicate?: (query: Query) => boolean
  type?: "all" | "active" | "inactive"
  stale?: boolean
}

export class QueryCache {
  private queries = new Map<string, Query<any, any>>()

  build<TData, TKey extends QueryKey>(client: QueryClient, options: QueryOptions<TData, TKey>): Query<TData, TKey> {
    const hash = (options.keyHash ?? hashQueryKey)(options.queryKey)
    const existing = this.queries.get(hash) as Query<TData, TKey> | undefined
    if (existing) {
      existing.setOptions(options)
      return existing
    }
    const query = new Query<TData, TKey>(client, options)
    this.queries.set(hash, query)
    return query
  }

  get(hash: string): Query<any, any> | undefined {
    return this.queries.get(hash)
  }

  getAll(): Query<any, any>[] {
    return [...this.queries.values()]
  }

  find(filters: QueryFilters = {}): Query<any, any>[] {
    return this.getAll().filter((query) => {
      if (filters.queryKey && !queryKeyMatches(filters.queryKey, query.queryKey)) return false
      if (filters.predicate && !filters.predicate(query)) return false
      if (filters.type === "active" && query.observerCount === 0) return false
      if (filters.type === "inactive" && query.observerCount > 0) return false
      if (filters.stale !== undefined && query.isStale() !== filters.stale) return false
      return true
    })
  }

  remove(query: Query<any, any>): void {
    const hash = query.queryHash
    if (this.queries.get(hash) === query) this.queries.delete(hash)
  }

  clear(): void {
    for (const query of this.getAll()) query.destroy()
    this.queries.clear()
  }

  get size(): number {
    return this.queries.size
  }
}

export type QueryListener<TData> = (result: QueryResult<TData>) => void

export class QueryObserver<TData = unknown, TKey extends QueryKey = QueryKey> {
  private query: Query<TData, TKey>
  private options: QueryOptions<TData, TKey>
  private listeners = new Set<QueryListener<TData>>()
  private currentResult: QueryResult<TData> | null = null
  private readonly client: QueryClient

  constructor(client: QueryClient, options: QueryOptions<TData, TKey>) {
    this.client = client
    this.options = options
    this.query = client.getQueryCache().build(client, options) as Query<TData, TKey>
  }

  getQuery(): Query<TData, TKey> {
    return this.query
  }

  getOptions(): QueryOptions<TData, TKey> {
    return this.options
  }

  updateOptions(options: QueryOptions<TData, TKey>): void {
    const previousHash = this.query.queryHash
    this.options = { ...this.options, ...options }
    const nextHash = (options.keyHash ?? hashQueryKey)(options.queryKey)
    if (nextHash !== previousHash) {
      this.query.removeObserver(this)
      this.query = this.client.getQueryCache().build(this.client, this.options) as Query<TData, TKey>
      this.currentResult = null
      this.query.addObserver(this)
      if (this.shouldFetchOnMount()) void this.query.fetch().catch(() => undefined)
      this.notify()
      return
    }
    this.query.setOptions(this.options)
    this.notify()
  }

  subscribe(listener: QueryListener<TData>): () => void {
    this.listeners.add(listener)
    this.query.addObserver(this)
    if (this.shouldFetchOnMount()) void this.query.fetch().catch(() => undefined)
    this.query.startRefetchInterval()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) {
        this.query.removeObserver(this)
        this.query.stopRefetchInterval()
      }
    }
  }

  private shouldFetchOnMount(): boolean {
    if (this.options.enabled === false) return false
    const refetchOnMount = this.options.refetchOnMount ?? true
    if (refetchOnMount === false) return false
    if (refetchOnMount === "always") return true
    return this.query.isStale()
  }

  onQueryUpdate(): void {
    this.notify()
  }

  getCurrentResult(): QueryResult<TData> {
    const next = this.query.createResult()
    const placeholder = this.resolvePlaceholder(next)
    if (this.currentResult && this.options.structuralSharing !== false) {
      this.currentResult = replaceEqualDeep(this.currentResult, placeholder) as QueryResult<TData>
    } else {
      this.currentResult = placeholder
    }
    return this.currentResult
  }

  private resolvePlaceholder(result: QueryResult<TData>): QueryResult<TData> {
    if (result.data !== undefined || this.options.placeholderData === undefined) return result
    const placeholder =
      typeof this.options.placeholderData === "function"
        ? (this.options.placeholderData as (previous: TData | undefined) => TData | undefined)(undefined)
        : this.options.placeholderData
    if (placeholder === undefined) return result
    return {
      ...result,
      data: placeholder,
      isPlaceholderData: true,
      status: "success",
      isSuccess: true,
      isPending: false,
    }
  }

  private notify(): void {
    if (this.listeners.size === 0) return
    const result = this.getCurrentResult()
    this.client.notifyManager.batch(() => {
      for (const listener of [...this.listeners]) listener(result)
    })
  }

  refetch(): Promise<TData> {
    this.query.invalidate()
    return this.query.fetch()
  }

  fetch(): Promise<TData> {
    return this.query.fetch()
  }

  cancel(): void {
    this.query.cancel()
  }

  destroy(): void {
    this.listeners.clear()
    this.query.removeObserver(this)
  }
}

export interface MutationOptions<TData = unknown, TVariables = void, TError = unknown> {
  mutationFn: (variables: TVariables) => Promise<TData>
  onMutate?: (variables: TVariables) => Promise<unknown> | unknown
  onSuccess?: (data: TData, variables: TVariables, context: unknown) => Promise<unknown> | unknown
  onError?: (error: TError, variables: TVariables, context: unknown) => Promise<unknown> | unknown
  onSettled?: (
    data: TData | undefined,
    error: TError | null,
    variables: TVariables,
    context: unknown,
  ) => Promise<unknown> | unknown
  retry?: RetryValue
  retryDelay?: (attemptIndex: number, error: unknown) => number
  meta?: Record<string, unknown>
  scope?: { id: string }
}

export interface MutationState<TData = unknown, TVariables = unknown> {
  status: "idle" | "pending" | "error" | "success"
  data: TData | undefined
  error: unknown
  variables: TVariables | undefined
  submittedAt: number
  failureCount: number
  isPaused: boolean
}

export interface MutationResult<TData = unknown, TVariables = unknown> extends MutationState<TData, TVariables> {
  isLoading: boolean
  isPending: boolean
  isSuccess: boolean
  isError: boolean
  isIdle: boolean
}

export class Mutation<TData = unknown, TVariables = void, TError = unknown> {
  readonly options: MutationOptions<TData, TVariables, TError>
  private state: MutationState<TData, TVariables>
  private observers = new Set<(result: MutationResult<TData, TVariables>) => void>()
  private readonly clock: Clock
  private readonly notify: BatchNotifier

  constructor(options: MutationOptions<TData, TVariables, TError>, clock: Clock, notify: BatchNotifier) {
    this.options = options
    this.clock = clock
    this.notify = notify
    this.state = {
      status: "idle",
      data: undefined,
      error: null,
      variables: undefined,
      submittedAt: 0,
      failureCount: 0,
      isPaused: false,
    }
  }

  getState(): MutationState<TData, TVariables> {
    return this.state
  }

  private setState(patch: Partial<MutationState<TData, TVariables>>): void {
    this.state = { ...this.state, ...patch }
    this.emit()
  }

  private emit(): void {
    const result = this.createResult()
    this.notify.batch(() => {
      for (const observer of [...this.observers]) observer(result)
    })
  }

  createResult(): MutationResult<TData, TVariables> {
    const state = this.state
    return {
      ...state,
      isLoading: state.status === "pending",
      isPending: state.status === "pending",
      isSuccess: state.status === "success",
      isError: state.status === "error",
      isIdle: state.status === "idle",
    }
  }

  subscribe(listener: (result: MutationResult<TData, TVariables>) => void): () => void {
    this.observers.add(listener)
    return () => this.observers.delete(listener)
  }

  reset(): void {
    this.setState({
      status: "idle",
      data: undefined,
      error: null,
      variables: undefined,
      failureCount: 0,
      isPaused: false,
    })
  }

  async execute(variables: TVariables): Promise<TData> {
    this.setState({
      status: "pending",
      variables,
      error: null,
      submittedAt: this.clock.now(),
      failureCount: 0,
      isPaused: false,
    })
    let context: unknown
    try {
      context = await this.options.onMutate?.(variables)
    } catch (error) {
      this.setState({ status: "error", error, variables })
      throw error
    }
    let failureCount = 0
    for (;;) {
      try {
        const data = await this.options.mutationFn(variables)
        await this.options.onSuccess?.(data, variables, context)
        this.setState({ status: "success", data, error: null, failureCount: 0 })
        await this.options.onSettled?.(data, null, variables, context)
        return data
      } catch (error) {
        failureCount += 1
        if (!resolveRetryValue(this.options.retry, failureCount, error)) {
          await this.options.onError?.(error as TError, variables, context)
          this.setState({ status: "error", error, failureCount })
          await this.options.onSettled?.(undefined, error as TError, variables, context)
          throw error
        }
        const delay = (this.options.retryDelay ?? defaultRetryDelay)(failureCount, error)
        this.setState({ failureCount })
        await new Promise<void>((resolve) => this.clock.setTimeout(resolve, delay))
      }
    }
  }
}

export class MutationCache {
  private mutations = new Set<Mutation<any, any, any>>()

  build<TData, TVariables, TError>(
    options: MutationOptions<TData, TVariables, TError>,
    clock: Clock,
    notify: BatchNotifier,
  ): Mutation<TData, TVariables, TError> {
    const mutation = new Mutation(options, clock, notify)
    this.mutations.add(mutation as Mutation<any, any, any>)
    return mutation
  }

  getAll(): Mutation<any, any, any>[] {
    return [...this.mutations]
  }

  clear(): void {
    this.mutations.clear()
  }

  get size(): number {
    return this.mutations.size
  }
}

export class MutationObserver<TData = unknown, TVariables = void, TError = unknown> {
  private mutation: Mutation<TData, TVariables, TError>
  private listeners = new Set<(result: MutationResult<TData, TVariables>) => void>()
  private options: MutationOptions<TData, TVariables, TError>
  private readonly client: QueryClient

  constructor(client: QueryClient, options: MutationOptions<TData, TVariables, TError>) {
    this.client = client
    this.options = options
    this.mutation = client.getMutationCache().build(options, client.clock, client.notifyManager)
  }

  getResult(): MutationResult<TData, TVariables> {
    return this.mutation.createResult()
  }

  subscribe(listener: (result: MutationResult<TData, TVariables>) => void): () => void {
    this.listeners.add(listener)
    return this.mutation.subscribe((result) => {
      if (this.listeners.has(listener)) listener(result)
    })
  }

  mutate(variables: TVariables): Promise<TData> {
    return this.mutation.execute(variables)
  }

  reset(): void {
    this.mutation.reset()
  }
}

export class QueryClient {
  readonly clock: Clock
  readonly notifyManager: BatchNotifier
  readonly isOnline: () => boolean
  private queryCache = new QueryCache()
  private mutationCache = new MutationCache()
  private defaultOptions: Partial<QueryOptions>

  constructor(config: QueryClientConfig = {}) {
    this.clock = config.clock ?? createHostClock()
    this.notifyManager = config.notifyManager ?? new BatchNotifier()
    this.defaultOptions = config.defaultOptions ?? {}
    this.isOnline = config.isOnline ?? (() => true)
  }

  getQueryCache(): QueryCache {
    return this.queryCache
  }

  getMutationCache(): MutationCache {
    return this.mutationCache
  }

  setDefaultOptions(options: Partial<QueryOptions>): void {
    this.defaultOptions = { ...this.defaultOptions, ...options }
  }

  getDefaultOptions(): Partial<QueryOptions> {
    return this.defaultOptions
  }

  query<TData = unknown, TKey extends QueryKey = QueryKey>(
    options: QueryOptions<TData, TKey>,
  ): QueryObserver<TData, TKey> {
    return new QueryObserver(this, { ...(this.defaultOptions as unknown as QueryOptions<TData, TKey>), ...options })
  }

  fetchQuery<TData = unknown, TKey extends QueryKey = QueryKey>(options: QueryOptions<TData, TKey>): Promise<TData> {
    const observer = this.query(options)
    return observer.fetch().finally(() => observer.destroy())
  }

  prefetchQuery<TData = unknown, TKey extends QueryKey = QueryKey>(options: QueryOptions<TData, TKey>): Promise<void> {
    return this.fetchQuery(options)
      .then(() => undefined)
      .catch(() => undefined)
  }

  ensureQueryData<TData = unknown, TKey extends QueryKey = QueryKey>(
    options: QueryOptions<TData, TKey>,
  ): Promise<TData> {
    const observer = this.query(options)
    const result = observer.getCurrentResult()
    if (result.data !== undefined && !result.isStale) return Promise.resolve(result.data)
    return this.fetchQuery(options)
  }

  getQueryData<TData = unknown>(key: QueryKey): TData | undefined {
    return this.queryCache.get(hashQueryKey(key))?.getState().data as TData | undefined
  }

  setQueryData<TData>(
    key: QueryKey,
    updater: TData | ((previous: TData | undefined) => TData | undefined),
  ): TData | undefined {
    const query = this.queryCache.get(hashQueryKey(key))
    if (!query) return undefined
    return query.setData(updater as never) as TData | undefined
  }

  invalidateQueries(filters: QueryFilters = {}, options: { refetch?: boolean } = {}): Promise<void> {
    const queries = this.queryCache.find(filters)
    for (const query of queries) query.invalidate()
    if (options.refetch === false) return Promise.resolve()
    return Promise.all(
      queries.filter((query) => query.observerCount > 0).map((query) => query.fetch().catch(() => undefined)),
    ).then(() => undefined)
  }

  refetchQueries(filters: QueryFilters = {}): Promise<void> {
    const queries = this.queryCache.find(filters)
    return Promise.all(queries.map((query) => query.fetch().catch(() => undefined))).then(() => undefined)
  }

  cancelQueries(filters: QueryFilters = {}): void {
    for (const query of this.queryCache.find(filters)) query.cancel()
  }

  removeQueries(filters: QueryFilters = {}): void {
    for (const query of this.queryCache.find(filters)) query.destroy()
  }

  resetQueries(filters: QueryFilters = {}): void {
    for (const query of this.queryCache.find(filters)) query.reset()
  }

  isFetching(filters: QueryFilters = {}): number {
    return this.queryCache.find(filters).filter((query) => query.getState().fetchStatus === "fetching").length
  }

  isMutating(): number {
    return this.mutationCache.getAll().filter((mutation) => mutation.getState().status === "pending").length
  }

  mutation<TData = unknown, TVariables = void, TError = unknown>(
    options: MutationOptions<TData, TVariables, TError>,
  ): MutationObserver<TData, TVariables, TError> {
    return new MutationObserver(this, options)
  }

  clear(): void {
    this.queryCache.clear()
    this.mutationCache.clear()
  }
}

export function createQueryClient(config?: QueryClientConfig): QueryClient {
  return new QueryClient(config)
}
