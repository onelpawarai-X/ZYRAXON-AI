# @zyraxon-ai/own-scroll

Replaces `@solid-primitives/scroll`. Scroll position and direction.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `createScrollPosition` exposes `x/y`, `progressX/progressY`, `direction`, boundary flags and a `scrolling` flag.
- Works with any scroll target (window by default, elements, reactive targets) with an SSR-safe zero state.
- `scrollTo()` uses the target API and falls back to direct property assignment.
- Derived helpers: `createScrollDirection`, `createScrollProgress`, `createScrollBottom`.

## Usage

```ts
import { createScrollPosition } from "@zyraxon-ai/own-scroll"

const scroll = createScrollPosition()
scroll.progressY()   // 0..1
scroll.direction()   // "down" | "up" | null
scroll.atBottom()
```

## Internal dependencies

`@zyraxon-ai/own-reactive`, `@zyraxon-ai/own-event-listener`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
