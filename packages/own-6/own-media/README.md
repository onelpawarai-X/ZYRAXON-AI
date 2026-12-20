# @zyraxon-ai/own-media

Replaces `@solid-primitives/media`. Media query primitives.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `createMediaQuery`, `createBreakpoints`, `createPrefersDark`, `createPrefersReducedMotion`, `createOrientation`.
- Injectable media-query environment for SSR and tests; SSR-safe defaults.
- Typed breakpoint maps that resolve to the active key.
- All accessors are reactive and clean up their listeners with the owner.

## Usage

```ts
import { createBreakpoints, createPrefersDark } from "@zyraxon-ai/own-media"

const breakpoint = createBreakpoints({ sm: "640px", md: "768px", lg: "1024px" })
breakpoint()          // "md"
createPrefersDark()   // boolean accessor
```

## Internal dependencies

`@zyraxon-ai/own-reactive`, `@zyraxon-ai/own-event-listener`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
