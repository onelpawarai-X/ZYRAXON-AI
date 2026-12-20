# own-otel-api

> Replaces `@opentelemetry/api` · `@zyraxon-ai/own-otel-api` · MIT · zero runtime dependencies

The OpenTelemetry API surface: context, W3C propagation, baggage, attributes, spans/tracers, meters and logs, with no-op fallbacks.

## API

- `trace` / `context` / `propagation` / `metrics` / `logs` — global facades that stay branch-free until an SDK registers
- `setGlobalTracerProvider(provider)` — install an SDK provider; existing proxy tracers upgrade in place
- `propagation.extract/inject` — W3C `traceparent`/`tracestate`/`baggage` parsing and serialisation
- `sanitizeAttributes` — limits, truncation and invalid-value filtering

## Usage

```ts
import { trace, SpanStatusCode } from '@zyraxon-ai/own-otel-api'

const tracer = trace.getTracer('checkout')
await tracer.startActiveSpan('charge', { attributes: { 'payment.provider': 'stripe' } }, async (span) => {
  try {
    await charge()
    span.setStatus({ code: SpanStatusCode.OK })
  } catch (error) {
    span.recordException(error as Error)
    span.setStatus({ code: SpanStatusCode.ERROR })
    throw error
  } finally {
    span.end()
  }
})
```

## Notes

- `runWithBaggage` and `createContextKey` are exported so sibling packages share one type vocabulary.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
