# @zyraxon-ai/own-scheduled

Replaces `@solid-primitives/scheduled`. Debounce, throttle and scheduling.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `debounce` (with `.cancel`/`.flush`), `throttle` (leading/trailing), `scheduleIdle`, `scheduleMicrotask`.
- `debouncedPromise` resolves with the latest invocation result.
- Reactive `createDebounced`/`createThrottled` accessors that cancel on owner disposal.
- Deterministic timer injection for tests.

## Usage

```ts
import { debounce, throttle } from "@zyraxon-ai/own-scheduled"

const save = debounce((value: string) => persist(value), 250)
save("a"); save("ab") // only "ab" persists
save.cancel()

const onScroll = throttle(() => measure(), 100)
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
