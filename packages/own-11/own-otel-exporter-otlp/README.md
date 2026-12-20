# own-otel-exporter-otlp

> Replaces `@opentelemetry/exporter-trace-otlp-http` · `@zyraxon-ai/own-otel-exporter-otlp` · MIT · zero runtime dependencies

OTLP/HTTP JSON exporter for traces, logs and metrics with endpoint discovery, retries, `Retry-After`, gzip and partial-success handling.

## API

- `OTLPExporter` — shared transport: timeouts, retry budget, jittered backoff and byte/request metrics
- `createOTLPTraceExporter` / `createOTLPLogExporter` / `createOTLPMetricExporter` — drop-in exporters for the own SDKs
- `encodeTraceRequest` / `encodeLogsRequest` / `encodeMetricsRequest` — pure encoders with base64 ids and nanosecond timestamps
- `resolveEndpoint` / `parseHeaders` / `parseRetryAfter` — `OTEL_EXPORTER_OTLP_*` environment support

## Usage

```ts
import { createOTLPTraceExporter } from '@zyraxon-ai/own-otel-exporter-otlp'

const exporter = createOTLPTraceExporter({
  headers: { 'x-api-key': process.env.COLLECTOR_KEY! },
  compression: 'gzip',
  retry: { maxAttempts: 4, initialDelayMillis: 100 },
})
```

## Notes

- `partialSuccess` responses count rejected items as failures and are never retried; other 4xx errors fail fast.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
