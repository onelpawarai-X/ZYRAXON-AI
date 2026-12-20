# own-effect-otel

> Replaces `@effect/opentelemetry` · `@zyraxon-ai/own-effect-otel` · MIT · zero runtime dependencies

Effect-shaped telemetry without the Effect dependency: service layers, span/effect wrappers, timing and counting bridges, and service instrumentation.

## API

- `createTelemetry({ serviceName })` — tracer + meter + logger bundle with a single `shutdown()`
- `withSpan` / `withSpanSync` / `spanEffect` / `runEffect` — span scope with status and exception handling
- `timed` / `counted` — histogram and counter bridges with cached instruments and outcome attributes
- `instrumentService` — proxy that wraps async and sync methods with spans and metrics

## Usage

```ts
import { createTelemetry, withSpan, timed, instrumentService } from '@zyraxon-ai/own-effect-otel'

const telemetry = createTelemetry({ serviceName: 'checkout', spanExporter })
const repo = instrumentService(new PaymentsRepo(), { tracer: telemetry.tracer, prefix: 'Payments' })

await withSpan('checkout', async () => {
  await timed('repo.charge', () => repo.charge(order), { meter: telemetry.meter })
})
```

## Notes

- `telemetryLayer()` installs the default telemetry used when no tracer/meter is passed explicitly.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
