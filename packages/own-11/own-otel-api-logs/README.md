# own-otel-api-logs

> Replaces `@opentelemetry/api-logs` · `@zyraxon-ai/own-otel-api-logs` · MIT · zero runtime dependencies

Logs API: severity numbers/text, structured log records, error-to-record helpers and a proxy provider that upgrades in place.

## API

- `SeverityNumber` — the full OTLP 0–24 range plus `severityTextFor` / `severityNumberFromText` / `severityFromLevel`
- `createLogRecord(input, now?)` — normalises bodies, attributes, trace correlation and observed timestamps
- `logRecordFromError(error)` — maps `Error` to `exception.type/message/stacktrace`
- `logs.getLogger()` — global accessor backed by `ProxyLoggerProvider`

## Usage

```ts
import { logs, createLogRecord, SeverityNumber } from '@zyraxon-ai/own-otel-api-logs'

const logger = logs.getLogger('checkout', '1.0.0')
logger.emit(createLogRecord({
  severityNumber: SeverityNumber.WARN,
  body: 'retrying payment',
  attributes: { attempt: 2 },
  traceId: span.spanContext().traceId,
}))
```

## Notes

- Records emitted before an SDK is installed are dropped by the no-op logger, then routed once a provider is registered.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
