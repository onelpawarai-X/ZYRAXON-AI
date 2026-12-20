# @zyraxon-ai/own-resize-observer

Replaces `@solid-primitives/resize-observer`. Resize observers.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `createResizeObserver`, `createElementSize` and `createWindowSize` with content-box, border-box and DPR support.
- Window size exposes a callable accessor plus `width`, `height` and `available` fields.
- Injectable observer implementation (SSR, tests, workers) with automatic disconnect on dispose.
- Optional debounce/throttle hooks compose with `own-scheduled`.

## Usage

```ts
import { createElementSize, createWindowSize } from "@zyraxon-ai/own-resize-observer"

const size = createElementSize(() => element)
size.width(); size.height()

const viewport = createWindowSize()
viewport(); viewport.available
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
