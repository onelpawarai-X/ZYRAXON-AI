# Own Stack — Group 11: Observability (20 packages)

Self-owned replacements for every observability dependency in the ZYRAXON
workspace: OpenTelemetry (API, context, resources, trace/log/metric SDKs, OTLP
export), Sentry (Solid integration, Vite plugin), heap snapshot tooling and the
small diagnostics utilities that observability code leans on.

Each package is `@zyraxon-ai/own-*`, private, MIT, ESM, `exports` pointing at
`./src/index.ts`, and has **zero external runtime dependencies** (Bun/Node
built-ins only). Sibling own packages are used where it removes duplication —
always through workspace path mapping.

- Assignment: [`docs/OWN-STACK-ASSIGNMENTS.md`](../../../docs/OWN-STACK-ASSIGNMENTS.md) → agent `11-observability`
- Roadmap: [`docs/OWN-STACK.md`](../../../docs/OWN-STACK.md)
- Worktree/branch: `own-11-observability`

## Package map

| # | Original | Own package | What it covers |
|---|---|---|---|
| 1 | `@opentelemetry/api` | [`own-otel-api`](./own-otel-api) | Context keys, W3C propagation, baggage, attributes, spans/tracers, meters, logs, proxies |
| 2 | `@opentelemetry/context-async-hooks` | [`own-otel-context`](./own-otel-context) | AsyncLocalStorage context manager, global registration, `bind` |
| 3 | `@opentelemetry/resources` | [`own-otel-resources`](./own-otel-resources) | Immutable resources, env/process/host/OS/SDK detectors, deadlines |
| 4 | `@opentelemetry/sdk-trace-base` | [`own-otel-sdk-trace`](./own-otel-sdk-trace) | Recording spans with limits, samplers, simple/batch processors, exporters |
| 5 | `@opentelemetry/sdk-trace-node` | [`own-otel-sdk-trace-node`](./own-otel-sdk-trace-node) | Node/Bun provider: context, hooks, global registration, flush on exit |
| 6 | `@opentelemetry/api-logs` | [`own-otel-api-logs`](./own-otel-api-logs) | Severity numbers, log records, error mapping, proxy provider |
| 7 | `@opentelemetry/sdk-logs` | [`own-otel-sdk-logs`](./own-otel-sdk-logs) | Log provider, batch/simple processors, filters, sampling, redaction |
| 8 | `@opentelemetry/sdk-metrics` | [`own-otel-sdk-metrics`](./own-otel-sdk-metrics) | Counters, histograms, observable instruments, temporality, cardinality, readers |
| 9 | `@opentelemetry/exporter-trace-otlp-http` | [`own-otel-exporter-otlp`](./own-otel-exporter-otlp) | OTLP/HTTP JSON encoders + transport (retries, gzip, partial success) for all signals |
| 10 | `@effect/opentelemetry` | [`own-effect-otel`](./own-effect-otel) | Effect-shaped layers, span/effect wrappers, `timed`/`counted`, service instrumentation |
| 11 | `@sentry/solid` | [`own-sentry-solid`](./own-sentry-solid) | Error client (DSN, scopes, envelopes, dedupe, rate limits) + Solid error tracker |
| 12 | `@sentry/vite-plugin` | [`own-sentry-vite-plugin`](./own-sentry-vite-plugin) | Release injection, debug IDs, map stripping, upload with retries/manifest |
| 13 | `heap-snapshot-toolkit` | [`own-heap-snapshot`](./own-heap-snapshot) | V8 snapshot capture/parse, aggregates, retainers, retained size, leak diff, monitor |
| 14 | `debug` | [`own-obs-debug`](./own-obs-debug) | Namespaced logging, wildcards, formatters, sampling, redaction, sinks |
| 15 | `ms` | [`own-obs-ms`](./own-obs-ms) | Duration parse/format, clock strings, humanized composition |
| 16 | `signal-exit` | [`own-obs-signal-exit`](./own-obs-signal-exit) | Exit/signal hooks, ordering, async drain, injectable emitter |
| 17 | `progress` | [`own-obs-progress`](./own-obs-progress) | Pure-render progress bars, EMA rate/ETA, multi-bar, throttled stream |
| 18 | `source-map-support` | [`own-obs-source-map-support`](./own-obs-source-map-support) | VLQ decode, map consumers, stack remapping, install hook |
| 19 | `@types/source-map-support` | [`own-obs-source-map-types`](./own-obs-source-map-types) | Map/retriever/options types and runtime guards |
| 20 | `why-is-node-running` | [`own-obs-why-is-node-running`](./own-obs-why-is-node-running) | Handle/request/resource tracking and report formatting |

## What "exceeds the original" means here

Every package goes beyond parity in at least three of these dimensions:

- **Zero-config defaults** — `defaultResource()` detects service/process/host/OS
  identity; `NodeTracerProvider.register()` wires context, global provider and
  flush-on-exit in one call; OTLP endpoints and headers come from the standard
  `OTEL_EXPORTER_OTLP_*` variables; `createTelemetry()` returns a ready
  tracer/meter/logger trio.
- **Sampling** — trace-id ratio, parent-based, token-bucket rate limiting and
  predicate samplers; deterministic log sampling; Sentry event sampling with an
  injectable RNG so it is testable.
- **Batching** — bounded queues, timer *and* size triggers, export timeouts,
  overflow drops, retry budgets with jitter and `Retry-After` support, and
  shutdown flushing — all with counters rather than silent loss.
- **Redaction** — recursive key/pattern masking in debug output, log records and
  Sentry events (bearer tokens and API-key shapes included) before anything
  leaves the process.
- **Typed APIs** — strict TypeScript (`noImplicitOverride`, `strict`), typed
  errors (`HeapSnapshotError`), discriminated results (`TransportResult`),
  generic `this`-aware context binding, and no `any` in public signatures.
- **Metrics about the telemetry itself** — every provider, processor, exporter,
  instrument and client exposes counters (`spansStarted`, `dropped`, `retries`,
  `bytes`, `queueLength`, `duplicates`, …) so the pipeline can be diagnosed
  without a debugger.
- **Testability** — clocks, RNGs, `fetch`, streams, generators, file writers and
  Solid runtimes are injectable; suites exercise real code paths (real HTTP
  servers, real Bun heap snapshots) without mocks or flaky sleeps.

## Layout

```
packages/own-11/
  own-<name>/
    package.json     # name, "replaces", exports ./src/index.ts
    tsconfig.json    # extends @tsconfig/bun, strict, path map to siblings
    src/             # implementation (no stubs)
    test/            # bun tests against real code paths
    README.md        # purpose, API, usage
```

Dependency flow inside the group (all one-directional):

```
own-obs-ms ──▶ own-obs-debug, own-obs-progress
own-obs-signal-exit ──▶ own-otel-sdk-trace-node
own-otel-api ──▶ own-otel-context, own-otel-resources, own-otel-api-logs,
                 own-otel-sdk-trace, own-otel-sdk-logs, own-otel-sdk-metrics,
                 own-otel-exporter-otlp
own-otel-resources ──▶ every SDK/exporter package
own-otel-sdk-trace ──▶ own-otel-sdk-trace-node, own-effect-otel
own-otel-sdk-logs ──▶ own-effect-otel
own-otel-sdk-metrics ──▶ own-effect-otel
```

## Verify

```bash
cd packages/own-11
for d in */; do (cd "$d" && bun test && tsc --noEmit -p tsconfig.json); done
```

Current status: **278 tests passing, 0 failures; 20/20 packages typecheck clean.**

| Package | Tests |
|---|---|
| own-otel-sdk-trace | 23 |
| own-otel-api | 21 |
| own-obs-debug | 21 |
| own-otel-exporter-otlp | 20 |
| own-sentry-solid | 18 |
| own-otel-sdk-logs | 17 |
| own-otel-sdk-metrics | 17 |
| own-obs-source-map-support | 17 |
| own-heap-snapshot | 15 |
| own-obs-ms | 14 |
| own-sentry-vite-plugin | 14 |
| own-obs-why-is-node-running | 14 |
| own-effect-otel | 12 |
| own-obs-progress | 10 |
| own-obs-signal-exit | 10 |
| own-otel-context | 8 |
| own-otel-resources | 8 |
| own-otel-sdk-trace-node | 8 |
| own-otel-api-logs | 7 |
| own-obs-source-map-types | 4 |

## Known gaps / follow-ups

- **OTLP/HTTP JSON only.** The OTLP/gRPC and OTLP/HTTP *protobuf* wire formats
  are not implemented; a collector accepting JSON is required (the default for
  most OTLP/HTTP receivers).
- **No automatic instrumentation packages** (http/fetch/db hooks). Spans must be
  created explicitly or through `own-effect-otel`/`instrumentService`; shipping
  `instrumentation-fetch`-style adapters is a separate group.
- **`own-heap-snapshot` reads V8-format snapshots only.** Bun's native
  (`Bun.generateHeapSnapshot()`) tuple format is converted by asking Bun for
  `"v8"`; other runtime formats would need their own parser.
- **Retained size is an estimate.** It uses reachability from the root with the
  target removed, not a full dominator tree, so shared subgraphs can be
  attributed differently than Chrome DevTools.
- **`own-sentry-solid` does not ship a JSX component layer.** It provides the
  client, the reactive error tracker, boundary handler and wrappers; wiring a
  Solid `<ErrorBoundary>` component belongs to the UI integration pass.
- **`own-sentry-vite-plugin` uploads a JSON manifest**, not Sentry's multipart
  "chunk upload" protocol; the endpoint contract is ours, so it targets the
  ZYRAXON telemetry gateway rather than sentry.io directly.
- **Consumer migration is not part of this group.** Replacing upstream imports in
  `packages/core`, `packages/console`, `packages/desktop` and friends belongs to
  the integration pass.
- **Cross-runtime verification** is Bun-first; Node 22 is exercised only through
  APIs that both runtimes implement (`AsyncLocalStorage`, `fetch`, `node:os`).
