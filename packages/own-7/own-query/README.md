# @zyraxon-ai/own-query

Replaces `@tanstack/solid-query`. Async state runtime: query cache, observers, mutations, infinite queries, atoms and SSR hydration.

## Features

- **Query cache** — `QueryCache` with deterministic `hashQueryKey`, structural sharing (`replaceEqualDeep`), stale/gc timers, `QueryFilters`, refetch-on-focus/reconnect and `QueryState` (`fetchStatus`, `status`, `error`, `dataUpdatedAt`).
- **Observers** — `QueryObserver` with `select` memoisation, `placeholderData`, `keepPreviousData`, `notifyOnChangeProps` and deduplicated notifications through `ObservableBatchNotifier` (with `NotifyStats`).
- **Query client** — `QueryClient` (`fetchQuery`, `prefetchQuery`, `invalidateQueries`, `setQueryData`, `getQueryData`, `removeQueries`, `refetchQueries`, `cancelQueries`), `QueryClientProvider`/`QueryContext`, `defaultRetryDelay`/`resolveRetryValue` exponential backoff.
- **Mutations** — `createMutation` with optimistic updates, rollback, `MutationCache`, `MutationResource` scoping and lifecycle callbacks.
- **Infinite queries** — `createInfiniteQuery`, `InfiniteData`/`InfinitePageInfo`, `getNextPageParam`/`getPreviousPageParam`, `trimPages` and per-direction refetch.
- **Atoms** — `createAtom`, `deriveAtom` and `AtomOptions` with dependency tracking for selector-style derived state.
- **SSR hydration** — `dehydrate`, `hydrate`, `DehydratedState`/`DehydratedQuery`/`DehydratedMutation`, `serializeDehydratedState`, `parseDehydratedState`, staleness-aware `HydrateOptions`.
- **Environment** — `OnlineManager`/`FocusManager` over injectable `NetworkPort`/`DocumentPort`/`EventPort`; no globals required.

## API

| Area        | Exports                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------- |
| Cache       | `QueryCache`, `Query`, `QueryState`, `hashQueryKey`, `queryKeyMatches`, `replaceEqualDeep`          |
| Observers   | `QueryObserver`, `QueryResult`, `ObservableBatchNotifier`, `NotifyStats`                            |
| Client      | `QueryClient`, `createQueryClient`, `QueryClientProvider`, `defaultRetryDelay`, `resolveRetryValue` |
| Mutations   | `createMutation`, `Mutation`, `MutationCache`, `MutationResource`                                   |
| Infinite    | `createInfiniteQuery`, `InfiniteData`, `getPageInfo`, `trimPages`, `createInfiniteQueryFn`          |
| Atoms       | `createAtom`, `deriveAtom`, `Atom`, `AtomOptions`                                                   |
| Hydration   | `dehydrate`, `hydrate`, `serializeDehydratedState`, `parseDehydratedState`                          |
| Environment | `OnlineManager`, `FocusManager`, `NetworkPort`, `DocumentPort`                                      |

## Usage

```ts
import { createQueryClient, createQuery } from "@zyraxon-ai/own-query"

const client = createQueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 2 } } })
const todos = createQuery(client, { queryKey: ["todos"], queryFn: () => fetch("/api/todos").then((r) => r.json()) })
const unsubscribe = todos.subscribe((result) => {
  if (result.status === "success") render(result.data)
})
await todos.refetch()
unsubscribe()
```

## Design notes

- Zero framework coupling: works with Solid signals, React hooks or plain callbacks.
- Structural sharing keeps referential identity stable across refetches.
- Dehydration is JSON-safe and round-trips `dataUpdatedAt` for correct staleness after hydration.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 27 tests / 83 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
