# own-otel-sdk-metrics

> Replaces `@opentelemetry/sdk-metrics` · `@zyraxon-ai/own-otel-sdk-metrics` · MIT · zero runtime dependencies

Metrics SDK with counters, up/down counters, histograms and observable instruments, cumulative/delta temporality, cardinality limits and periodic readers.

## API

- `MeterProvider` — meters, readers, collection and provider metrics
- `Instrument` — series keyed by attributes with overflow aggregation past `maxSeriesPerInstrument`
- `AggregationTemporality` — cumulative and delta collection with previous-batch subtraction
- `PeriodicExportingMetricReader` — interval, export timeout, failure counters and shutdown flush

## Usage

```ts
import { MeterProvider, PeriodicExportingMetricReader } from '@zyraxon-ai/own-otel-sdk-metrics'
import { createOTLPMetricExporter } from '@zyraxon-ai/own-otel-exporter-otlp'

const provider = new MeterProvider({
  resource,
  readers: [new PeriodicExportingMetricReader(createOTLPMetricExporter({ url }), { intervalMillis: 15_000 })],
})
const requests = provider.getMeter('checkout').createCounter('http.requests')
requests.add(1, { route: '/pay', status: '200' })
```

## Notes

- Observable callbacks run once per collection; series that stop being observed are dropped instead of reported stale.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
