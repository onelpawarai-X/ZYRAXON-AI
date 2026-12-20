# @zyraxon-ai/own-reactive

Replaces `solid-js`. Fine-grained reactive runtime.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Signals, memos, effects, `createComputed`, `createRoot`, `runWithOwner`, `onCleanup`, `catchError`.
- Two-phase invalidation (Dirty/Check) with version tracking, so memos recompute only when their inputs really changed.
- Explicit batching (`batch`) plus automatic microtask flushing; writes outside a batch flush synchronously.
- Owner tree with deterministic disposal, `createContext`/`provideContext`/`useContext`, `createSelector`, `createDeferred`, `createAsync`.
- Deep proxy stores with `produce`, `reconcile`, `unwrap`, array mutators and key normalisation.
- `createResource` with source tracking, `refetch`, `mutate` and `AbortSignal` propagation.
- `observable()` adapter, array reconciliation helpers and runtime metrics (`reactiveMetrics`, `reactiveEvents`).

## Usage

```ts
import { createRoot, createSignal, createMemo, createEffect, batch } from "@zyraxon-ai/own-reactive"

const dispose = createRoot((dispose) => {
  const [count, setCount] = createSignal(0)
  const doubled = createMemo(() => count() * 2)
  createEffect(() => console.log(count(), doubled()))

  batch(() => {
    setCount(1)
    setCount(2) // one effect run
  })
  return dispose
})
dispose() // effects stop, dependencies released
```

## Internal dependencies

_none_

## Notes

The runtime is DOM-free: the same graph powers SSR and Bun tests. Metrics live in `src/metrics.ts`.

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
