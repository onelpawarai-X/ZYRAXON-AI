# @zyraxon-ai/own-presence

Replaces `solid-presence`. Presence state machine.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- `hidden -> entering -> entered -> exiting -> hidden` transitions that keep content mounted during exit animations.
- Explicit durations or animation/transition completion via `getAnimationProps()`; `complete()` and `cancelExit()` escape hatches.
- Reduced-motion support through `disabled`, exit callbacks and data attributes (`data-state`, `data-presence`).
- `createPresenceGroup` tracks keyed stacks (toasts, dialogs) and disposes entries after their exit completes.

## Usage

```ts
import { createPresence } from "@zyraxon-ai/own-presence"

const presence = createPresence({ show: () => isOpen(), exitDuration: 200 })
presence.present()  // keep the node mounted
presence.state()    // "exiting"
presence.getAnimationProps()
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
