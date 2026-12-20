# @zyraxon-ai/own-effect

Replaces `effect`. A practical Effect-style runtime: typed effects, fibers, scopes, layers, streams,
queues, refs, deferreds, semaphores, schemas, schedules, metrics and tracing.

## Features

- `Effect` — `succeed`, `fail`, `die`, `sync`, `tryPromise`, `suspend`, `gen`, `all`, `allSuccesses`, `forEach`, `race`, `retry`, `repeat`, `timeout`, `tapCause`, `provide`, `provideService`, `scoped`, `acquireRelease`.
- `Fiber` — `fork`, `join`, `interrupt`, `await`; structured finalizer stack unwinding.
- `Context`/`Layer` — typed services (`Tag`), `makeContext`, `mergeContexts`, `Layer`, `LayerBuilder`, `ManagedRuntime`.
- `Stream` — `Stream.from`, `map`, `filter`, `flatMap`, `take`, `merge`, `runCollect`, backpressure-aware.
- Concurrency — `Queue` (bounded/unbounded), `PubSub`, `Deferred`, `Ref`, `Semaphore`, `Cache`.
- `Schema` — runtime validation with `SchemaIssue` diagnostics and coercion.
- `Schedule` — exponential/linear/spaced schedules with jitter, plus `retryWithSchedule`.
- Observability — `MetricsRegistry` (counters/gauges/histograms), `Tracer`/`Span`, `Logger`, `TestClock`.

## Usage

```ts
import { Effect, Layer, Ref, Stream, gen, service } from "@zyraxon-ai/own-effect"

class Counter extends service<Ref.Ref<number>>()("Counter") {}

const program = gen(function* () {
  const counter = yield* Effect.service(Counter)
  yield* Ref.update(counter, (n) => n + 1)
  const value = yield* Ref.get(counter)
  return `count=${value}`
})

const CounterLive = Layer.effect(Counter, Ref.make(0))

const result = await Effect.runPromise(Effect.provide(program, CounterLive))
```

## API

| Area | Exports |
|---|---|
| Core | `Effect`, `makeEffect`, `succeed`, `fail`, `die`, `sync`, `tryPromise`, `suspend`, `gen`, `exit` |
| Fibers | `Fiber`, `fork`, `join`, `interrupt`, `Scope`, `acquireRelease`, `acquireUseRelease` |
| Services | `Context`, `Tag`, `Layer`, `LayerBuilder`, `ManagedRuntime`, `service`, `serviceOption`, `provide`, `provideService` |
| Concurrency | `Queue`, `PubSub`, `Deferred`, `Ref`, `Semaphore`, `Cache` |
| Streaming | `Stream`, `streamOf`, `Chunk` |
| Validation | `Schema`, `SchemaError`, `SchemaIssue` |
| Scheduling | `Schedule`, `retry`, `retryWithSchedule`, `repeatWithSchedule` |
| Observability | `MetricsRegistry`, `Metric`, `Tracer`, `Span`, `Logger`, `TestClock` |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

27 tests cover fiber interruption, finalizer ordering, layer composition, queue backpressure, schema failures and schedules.
