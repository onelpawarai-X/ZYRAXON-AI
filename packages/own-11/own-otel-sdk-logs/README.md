# own-otel-sdk-logs

> Replaces `@opentelemetry/sdk-logs` · `@zyraxon-ai/own-otel-sdk-logs` · MIT · zero runtime dependencies

Logs SDK with provider, simple/batch processors, severity filtering, deterministic sampling, recursive redaction and exporters.

## API

- `LoggerProvider` — scope-aware loggers, processor fan-out and provider metrics
- `BatchLogRecordProcessor` — timer + size flush, queue limits, export timeout and failure counters
- `severityFilterProcessor` / `samplingLogProcessor` / `filteringProcessor` — composable downstream filters with kept/dropped counters
- `redactingLogProcessor` — masks keys and bearer/API-token patterns in bodies, attributes and exceptions

## Usage

```ts
import { LoggerProvider, BatchLogRecordProcessor, redactingLogProcessor, severityFilterProcessor } from '@zyraxon-ai/own-otel-sdk-logs'
import { createOTLPLogExporter } from '@zyraxon-ai/own-otel-exporter-otlp'
import { SeverityNumber } from '@zyraxon-ai/own-otel-api-logs'

const batch = new BatchLogRecordProcessor(createOTLPLogExporter({ url }))
const provider = new LoggerProvider({
  resource,
  processors: [redactingLogProcessor({ keys: ['password', 'token'] }), severityFilterProcessor(SeverityNumber.INFO, batch)],
})
provider.getLogger('checkout').error(new Error('declined'), { route: '/pay' })
```

## Notes

- Redaction runs before filtering, so dropped records cannot leak secrets through debug hooks.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
