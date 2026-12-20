# own-otel-context

> Replaces `@opentelemetry/context-async-hooks` · `@zyraxon-ai/own-otel-context` · MIT · zero runtime dependencies

AsyncLocalStorage-backed context manager so spans and baggage survive `await` boundaries, plus a synchronous manager for tests.

## API

- `AsyncLocalStorageContextManager` — `active()`, `with()`, `bind()`, `enable()`, `disable()`
- `register()` / `unregister()` — install or remove the global manager used by `@zyraxon-ai/own-otel-api`
- `createContextManager()` — manager with a configurable storage factory

## Usage

```ts
import { register } from '@zyraxon-ai/own-otel-context'
import { context, setSpan, trace } from '@zyraxon-ai/own-otel-api'

register()
const span = trace.getTracer('app').startSpan('job')
await context.with(setSpan(context.active(), span), async () => {
  await work() // `context.active()` still holds the span
})
span.end()
```

## Notes

- `bind()` preserves `this` and arguments, so callbacks handed to third-party libraries keep their span.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
