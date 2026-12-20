# @zyraxon-ai/own-list

Replaces `solid-list`. Headless list controller.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Roving focus with wrapping, disabled skipping, Home/End/PageUp/PageDown and orientation awareness.
- Single/multiple/none selection with toggle, additive, select-all and Escape-to-clear semantics.
- Typeahead search with buffer timeout; ARIA listbox/option props with `aria-activedescendant`.
- Virtual windowing (`virtualWindow`) with overscan for large lists.

## Usage

```ts
import { createList } from "@zyraxon-ai/own-list"

const list = createList({
  items: () => items,
  getKey: (item) => item.id,
  getLabel: (item) => item.label,
  selectionMode: "multiple",
})

list.handleKeyDown(event)
list.getItemProps(item.id) // role, tabIndex, aria-selected ...
list.virtualWindow({ itemHeight: 32, viewportHeight: 320, scrollOffset: 0 })
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
