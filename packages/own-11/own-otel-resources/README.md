# own-otel-resources

> Replaces `@opentelemetry/resources` · `@zyraxon-ai/own-otel-resources` · MIT · zero runtime dependencies

Immutable resources describing the telemetry producer, with env/process/host/OS/SDK detectors, timeouts and merge semantics.

## API

- `Resource` — `fromAttributes`, `merge`, `equals`, `getAttributes` — last writer wins
- `parseResourceAttributes(value)` — `OTEL_RESOURCE_ATTRIBUTES` parsing with percent decoding and scalar coercion
- `detectResources({ detectors, timeoutMillis, onError })` — concurrent detection with per-detector deadlines
- `defaultResource(env)` — service + telemetry SDK identity every provider starts from

## Usage

```ts
import { Resource, defaultResource, serviceDetector } from '@zyraxon-ai/own-otel-resources'

const resource = defaultResource().merge(
  Resource.fromAttributes({ 'deployment.environment': 'production' }),
)
const service = serviceDetector({ OTEL_SERVICE_NAME: 'checkout' }).detect()
```

## Notes

- Detectors are injectable, so assertions never depend on the machine running the tests.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
