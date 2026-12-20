# own-otel-sdk-trace-node

> Replaces `@opentelemetry/sdk-trace-node` · `@zyraxon-ai/own-otel-sdk-trace-node` · MIT · zero runtime dependencies

Node/Bun trace provider wiring async context, detected resources, span hooks, global registration and flush-on-exit.

## API

- `NodeTracerProvider` — extends the base provider with `register()`, `unregister()` and `getActiveSpan()`
- `spanHooks` / `addSpanHook()` — instrumentation hooks that cannot break tracing
- `NodeTracerProvider.create()` — async resource detection merged with an explicit resource
- `registerNodeTracerProvider()` — one-call setup returning the provider and a tracer

## Usage

```ts
import { NodeTracerProvider } from '@zyraxon-ai/own-otel-sdk-trace-node'
import { SimpleSpanProcessor } from '@zyraxon-ai/own-otel-sdk-trace'

const provider = new NodeTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)],
  spanHooks: [{ onEnd: (span) => console.log(span.name, span.duration) }],
})
provider.register() // context + global tracer + flush on exit
```

## Notes

- Exit flushing uses `@zyraxon-ai/own-obs-signal-exit`, so `SIGTERM` and `SIGINT` both drain the batch processor.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
