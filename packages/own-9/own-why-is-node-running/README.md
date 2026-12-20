# @zyraxon-ai/own-why-is-node-running

> Own-stack replacement for `why-is-node-running` · zero runtime dependencies · MIT

Diagnostics for processes that refuse to exit.

## Highlights
- `diagnose()` reports live handles and requests (timers, sockets, servers, pipes, child processes) with details (`fd`, address, `_idleTimeout`) and creation stacks when the runtime exposes them.
- **Runtimes that hide handles** (Bun): `instrumentTimers()` wraps `setTimeout`/`setInterval` to record creation stacks, and `registerResource()` lets servers and sockets register themselves.
- `groupReports()` merges duplicates, `summarize()` renders a compact report, `countResources(kind)` counts by kind.
- `whyIsNodeRunning({ timeout | interval, logger })` schedules reports and returns a cancel function.

## Usage
```ts
import { whyIsNodeRunning } from '@zyraxon-ai/own-why-is-node-running'

whyIsNodeRunning({ timeout: 2000 }) // prints what is keeping the loop alive
```

## Testing

```bash
cd packages/own-9/own-why-is-node-running
bun test
tsc --noEmit -p tsconfig.json
```
