# @zyraxon-ai/own-otel

Replaces `@effect/opentelemetry`. OpenTelemetry-compatible tracing and metrics with OTLP/HTTP JSON
export, W3C context propagation and an Effect bridge.

## Features

- `Tracer`/`Span` — attributes, events, exception recording, status, async-context nesting.
- Samplers — `alwaysOnSampler`, `alwaysOffSampler`, `ratioSampler`, `parentBasedSampler`.
- Propagation — `formatTraceparent`, `parseTraceparent`, `extractTraceContext`, `injectTraceContext`.
- Processors/exporters — `SimpleSpanProcessor`, `BatchSpanProcessor` (queue limits, flush timeout), `InMemoryExporter`, `OtlpHttpTraceExporter`.
- Metrics — `MetricRegistry` (counters, gauges, histograms), `toOtlpMetricPayload`, `OtlpHttpMetricExporter`.
- Effect bridge — `effectTracerFromOtel`, `withOtelSpan`, `traced`.

## Usage

```ts
import { BatchSpanProcessor, OtlpHttpTraceExporter, Tracer } from "@zyraxon-ai/own-otel"

const tracer = new Tracer({
  serviceName: "zyraxon-api",
  processor: new BatchSpanProcessor(
    new OtlpHttpTraceExporter({ url: "http://collector:4318", headers: { "x-api-key": "…" } }),
    { maxBatchSize: 256, scheduledDelayMs: 500 },
  ),
  samplingRatio: 0.25,
})

await tracer.withSpan("handle-request", async (span) => {
  span.setAttribute("http.method", "GET")
  span.addEvent("cache-miss")
})
```

## API

| Export | Purpose |
|---|---|
| `Tracer`, `Span`, `SpanData`, `SpanProcessor` | Tracing core |
| `alwaysOnSampler`, `alwaysOffSampler`, `ratioSampler`, `parentBasedSampler` | Sampling |
| `formatTraceparent`, `parseTraceparent`, `extractTraceContext`, `injectTraceContext` | W3C propagation |
| `SimpleSpanProcessor`, `BatchSpanProcessor`, `InMemoryExporter`, `OtlpHttpTraceExporter`, `toOtlpTracePayload` | Span export |
| `MetricRegistry`, `OtlpHttpMetricExporter`, `toOtlpMetricPayload` | Metrics |
| `effectTracerFromOtel`, `withOtelSpan`, `traced` | `@zyraxon-ai/own-effect` bridge |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Payloads are verified against real local OTLP endpoints, and the Effect bridge is exercised with real effects.
