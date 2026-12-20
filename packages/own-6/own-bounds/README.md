# @zyraxon-ai/own-bounds

Replaces `@solid-primitives/bounds`. Element bounds tracking.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Reactive `x/y/width/height/top/right/bottom/left` plus a `Rect` accessor for any element or reactive target.
- Derived `center`, `aspectRatio`, `area` and `intersection` helpers.
- Injected measurement and resize sources, so bounds work in SSR, tests and non-DOM renderers.
- Reads never force a measurement; updates happen on resize events or an explicit `refresh()`.

## Usage

```ts
import { createBounds } from "@zyraxon-ai/own-bounds"

const bounds = createBounds(() => element)
bounds.width()    // reactive
bounds.center()   // { x, y }
bounds.refresh()  // force a measurement
```

## Internal dependencies

`@zyraxon-ai/own-reactive`, `@zyraxon-ai/own-resize-observer`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
