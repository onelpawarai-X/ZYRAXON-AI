# @zyraxon-ai/own-event-listener

Replaces `@solid-primitives/event-listener`. Reactive event listeners.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `createEventListener` with reactive target/type, capture/passive/once options and automatic cleanup.
- `createEventListenerMap`, `createEventListenerOnce` and `createEventSignal` helpers.
- `createGlobalListener` for window/document with SSR guards; `EventTargetLike` accepts any emitter.
- Owner-aware teardown: listeners detach when the reactive owner is disposed.

## Usage

```ts
import { createEventSignal } from "@zyraxon-ai/own-event-listener"

const [onKey, lastKey] = createEventSignal<KeyboardEvent>(window, "keydown")
onKey(() => console.log(lastKey()?.key))
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
