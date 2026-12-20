# own-otel-sdk-trace

> Replaces `@opentelemetry/sdk-trace-base` · `@zyraxon-ai/own-otel-sdk-trace` · MIT · zero runtime dependencies

Trace SDK: recording spans with enforced limits, samplers, simple/batch processors, exporters and provider metrics.

## API

- `BasicTracerProvider` — sampler, processors, resource, id generator, clock and span limits, plus counters
- Samplers — `AlwaysOn`, `AlwaysOff`, `TraceIdRatioBased`, `ParentBased`, `RateLimiting`, `Composite`, `predicateSampler`
- `SimpleSpanProcessor` / `BatchSpanProcessor` — batch queue, timer, export timeout, overflow drops and metrics
- `InMemorySpanExporter` / `ConsoleSpanExporter` — assertion-friendly and human-readable exporters

## Usage

```ts
import { BasicTracerProvider, BatchSpanProcessor } from '@zyraxon-ai/own-otel-sdk-trace'
import { createOTLPTraceExporter } from '@zyraxon-ai/own-otel-exporter-otlp'
import { defaultResource } from '@zyraxon-ai/own-otel-resources'

const provider = new BasicTracerProvider({
  resource: defaultResource(),
  spanProcessors: [new BatchSpanProcessor(createOTLPTraceExporter({ url: 'http://collector:4318/v1/traces' }))],
})
const tracer = provider.getTracer('checkout', '1.0.0')
```

## Notes

- Attribute, event and link limits are enforced on write with dropped counters, and `end()` is idempotent.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
