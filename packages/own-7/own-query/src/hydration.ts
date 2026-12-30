// Copyright (c) 2026 onelpawarai. All rights reserved.

import { hashQueryKey, type QueryClient, type QueryState } from "./core.ts"

export interface DehydratedQuery {
  queryKey: readonly unknown[]
  queryHash: string
  state: QueryState
}

export interface DehydratedMutation {
  variables: unknown
  status: "pending" | "error" | "success" | "idle"
  data?: unknown
}

export interface DehydratedState {
  queries: DehydratedQuery[]
  mutations: DehydratedMutation[]
  timestamp: number
}

export interface DehydrateOptions {
  shouldDehydrateQuery?: (query: { queryKey: readonly unknown[]; state: QueryState }) => boolean
  shouldDehydrateMutation?: (mutation: DehydratedMutation) => boolean
}

/** Serialises the cache into a plain JSON-safe structure for SSR or persistence. */
export function dehydrate(client: QueryClient, options: DehydrateOptions = {}): DehydratedState {
  const queries: DehydratedQuery[] = []
  for (const query of client.getQueryCache().getAll()) {
    const state = query.getState()
    if (state.data === undefined) continue
    const entry = { queryKey: query.queryKey, state }
    if (options.shouldDehydrateQuery && !options.shouldDehydrateQuery(entry)) continue
    queries.push({ queryKey: [...query.queryKey], queryHash: query.queryHash, state })
  }
  const mutations: DehydratedMutation[] = []
  for (const mutation of client.getMutationCache().getAll()) {
    const state = mutation.getState()
    const entry: DehydratedMutation = {
      variables: state.variables,
      status: state.status,
      data: state.data,
    }
    if (options.shouldDehydrateMutation && !options.shouldDehydrateMutation(entry)) continue
    mutations.push(entry)
  }
  return { queries, mutations, timestamp: Date.now() }
}

export interface HydrateOptions {
  /** Replaces existing cache entries instead of skipping them. */
  overwrite?: boolean
  /** Marks hydrated entries as fresh for this many ms (defaults to 30s). */
  staleTime?: number
}

/** Restores a dehydrated cache. Queries without observers are lazily re-fetched. */
export function hydrate(client: QueryClient, state: DehydratedState, options: HydrateOptions = {}): void {
  const staleTime = options.staleTime ?? 30_000
  for (const entry of state.queries) {
    const hash = entry.queryHash || hashQueryKey(entry.queryKey)
    const existing = client.getQueryCache().get(hash)
    if (existing && !options.overwrite) continue
    const query = client.getQueryCache().build(client, {
      queryKey: entry.queryKey,
      queryFn: async () => {
        throw new Error(`Hydrated query ${hash} has no queryFn`)
      },
      staleTime,
    })
    query.setData(entry.state.data as never)
    if (entry.state.isInvalidated) query.invalidate()
  }
}

/** JSON round-trip helper that keeps dates and errors out of the payload. */
export function serializeDehydratedState(state: DehydratedState): string {
  return JSON.stringify(state, (_key, value) => {
    if (value instanceof Date) return value.toISOString()
    if (value instanceof Error) return { name: value.name, message: value.message }
    return value
  })
}

export function parseDehydratedState(input: string): DehydratedState {
  const parsed = JSON.parse(input) as DehydratedState
  if (!Array.isArray(parsed.queries) || !Array.isArray(parsed.mutations)) {
    throw new Error("Invalid dehydrated state")
  }
  return parsed
}
