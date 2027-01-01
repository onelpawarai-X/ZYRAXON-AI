// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  QueryObserver,
  type MutationOptions,
  type MutationResult,
  type QueryClient,
  type QueryKey,
  type QueryOptions,
  type QueryResult,
} from "./core.ts"
import { createAtom, type Atom } from "./notify.ts"

export interface QueryResource<TData, TKey extends QueryKey = QueryKey> {
  /** Current result; adapters can read it directly or subscribe through `result`. */
  readonly result: QueryResult<TData>
  readonly atom: Atom<QueryResult<TData>>
  refetch(): Promise<TData>
  dispose(): void
  /** Wires the observer to a component lifecycle; returns the teardown. */
  connect(): () => void
  updateOptions(options: QueryOptions<TData, TKey>): void
}

/**
 * Creates a query resource that can back a Solid `createQuery`, a React hook, or
 * plain event handlers. No framework import is required.
 */
export function createQuery<TData = unknown, TKey extends QueryKey = QueryKey>(
  client: QueryClient,
  options: QueryOptions<TData, TKey>,
): QueryResource<TData, TKey> {
  const observer = new QueryObserver<TData, TKey>(client, options)
  const atom = createAtom<QueryResult<TData>>(observer.getCurrentResult())
  let unsubscribe: (() => void) | null = null

  const connect = (): (() => void) => {
    if (unsubscribe) return unsubscribe
    unsubscribe = observer.subscribe((result) => atom.set(result))
    return () => {
      unsubscribe?.()
      unsubscribe = null
    }
  }

  return {
    get result() {
      return atom.get()
    },
    atom,
    refetch: () => observer.refetch(),
    updateOptions: (next) => observer.updateOptions(next),
    connect,
    dispose() {
      unsubscribe?.()
      unsubscribe = null
      observer.destroy()
    },
  }
}

export interface MutationResource<TData, TVariables> {
  readonly result: MutationResult<TData, TVariables>
  readonly atom: Atom<MutationResult<TData, TVariables>>
  mutate(variables: TVariables): Promise<TData>
  connect(): () => void
  reset(): void
}

/** Mutation counterpart of `createQuery`. */
export function createMutation<TData = unknown, TVariables = void, TError = unknown>(
  client: QueryClient,
  options: MutationOptions<TData, TVariables, TError>,
): MutationResource<TData, TVariables> {
  const observer = client.mutation(options)
  const atom = createAtom<MutationResult<TData, TVariables>>(observer.getResult())
  let unsubscribe: (() => void) | null = null

  const connect = (): (() => void) => {
    if (unsubscribe) return unsubscribe
    unsubscribe = observer.subscribe((result) => atom.set(result))
    return () => {
      unsubscribe?.()
      unsubscribe = null
    }
  }

  return {
    get result() {
      return atom.get()
    },
    atom,
    mutate: (variables) => observer.mutate(variables),
    connect,
    reset: () => observer.reset(),
  }
}

export interface QueryClientProvider {
  readonly client: QueryClient
  useQuery<TData = unknown, TKey extends QueryKey = QueryKey>(
    options: QueryOptions<TData, TKey>,
  ): QueryResource<TData, TKey>
  useMutation<TData = unknown, TVariables = void, TError = unknown>(
    options: MutationOptions<TData, TVariables, TError>,
  ): MutationResource<TData, TVariables>
}

/** Small factory so adapters can share one client without a framework context. */
export function createQueryClientProvider(client: QueryClient): QueryClientProvider {
  return {
    client,
    useQuery: (options) => createQuery(client, options),
    useMutation: (options) => createMutation(client, options),
  }
}
