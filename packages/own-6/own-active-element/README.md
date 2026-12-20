# @zyraxon-ai/own-active-element

Replaces `@solid-primitives/active-element`. Focus and active-element tracking.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `createActiveElement` with an injectable implementation (document, fake document, custom focus manager).
- `createFocusWithin` (accepts a reactive active-element accessor) and `createFocusHistory` with a limit.
- `focusElement`, `blurElement`, `focusFirst` and `isEditableElement` helpers with graceful fallbacks.
- Focus events are captured and cleaned up with the owner.

## Usage

```ts
import { createActiveElement, createFocusWithin } from "@zyraxon-ai/own-active-element"

const active = createActiveElement()
const within = createFocusWithin(() => dialogElement, { activeElement: active })
within() // true while focus is inside the dialog
```

## Internal dependencies

`@zyraxon-ai/own-reactive`, `@zyraxon-ai/own-event-listener`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
