# @zyraxon-ai/own-timer

Replaces `@solid-primitives/timer`. Reactive timers.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `createTimer`, `createInterval`, `createTimeout`, `createCountdown` and `createStopwatch` accessors.
- Injectable timer scheduler so tests run deterministically without wall-clock waits.
- Owner-aware cleanup; countdown starts immediately and reports remaining/total/progress.
- Pause, resume and reset APIs on stopwatch and countdown.

## Usage

```ts
import { createInterval, createCountdown } from "@zyraxon-ai/own-timer"

const tick = createInterval(1000)
tick() // increments every second

const countdown = createCountdown(3)
countdown.remaining() // 3, 2, 1, 0
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
