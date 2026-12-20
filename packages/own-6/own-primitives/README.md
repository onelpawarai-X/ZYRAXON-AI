# @zyraxon-ai/own-primitives

Replaces `@kobalte/core`. Accessible component primitives.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Headless state machines with ARIA wiring: dialog, popover, tooltip, menu, tabs, accordion, listbox, combobox.
- Controls: switch, checkbox (including `mixed`), radio group, slider, disclosure, progress, toaster.
- Focus trap, dismissable layer, roving tabindex and typeahead utilities with injectable focus environments.
- Pure placement math (`computePlacement`) with flip support; no DOM required for tests.
- Accessor-based state that composes with `own-reactive` and any renderer.

## Usage

```ts
import { createDialog, createSlider, createToaster } from "@zyraxon-ai/own-primitives"

const dialog = createDialog()
dialog.triggerProps().onClick()  // open
dialog.contentProps()            // role="dialog" aria-modal aria-labelledby ...

const volume = createSlider({ min: 0, max: 100, step: 5, defaultValue: 40 })
volume.thumbProps()              // role="slider" aria-valuenow ...

const toaster = createToaster({ duration: 4000 })
toaster.add({ title: "Saved", variant: "success" })
```

## Internal dependencies

`@zyraxon-ai/own-reactive`, `@zyraxon-ai/own-list`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
