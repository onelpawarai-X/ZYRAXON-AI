# own-obs-signal-exit

> Replaces `signal-exit` · `@zyraxon-ai/own-obs-signal-exit` · MIT · zero runtime dependencies

Exit and signal hooks with per-signal filters, ordering, async draining, once-only semantics and an injectable emitter.

## API

- `onExit(callback, options)` — register a hook; `signal`, `alwaysLast`, `timeout` and `once` options
- `emitExit(code, signal)` — run all hooks for a simulated exit (tests, embedders)
- `EXIT_SIGNALS` — the signal list handled by default
- `createEmitter()` — isolated registry for tests or libraries

## Usage

```ts
import { onExit, emitExit } from '@zyraxon-ai/own-obs-signal-exit'

const off = onExit(async ({ code, signal }) => {
  await flushTelemetry()
  console.error('exiting', code, signal)
}, { alwaysLast: true })

await emitExit(0, null)
off()
```

## Notes

- Async hooks are drained sequentially with a timeout; synchronous hooks always run before async ones.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
