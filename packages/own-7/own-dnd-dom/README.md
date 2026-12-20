# @zyraxon-ai/own-dnd-dom

Replaces `@dnd-kit/dom`. DOM bindings for the DnD engine: pointer/keyboard bindings, transform composition, sortable contexts and drop animations.

## Features

- **Bindings** — `bindPointerEvents`/`bindKeyboardEvents` return disposers and translate DOM events into engine input via `EventLike`/`EventTargetPort`/`ParentNodePort`.
- **Attributes** — `draggableAttributes`/`droppableAttributes` produce ARIA + `data-*` sets (`aria-roledescription`, `aria-describedby`, `aria-disabled`, `aria-pressed`).
- **Sortable contexts** — `SortableContext` with `verticalListSortingStrategy`, `horizontalListSortingStrategy`, `gridSortingStrategy`, `computeSortableTransforms` and layout animations between slots.
- **Transforms** — `buildTransform` composes translate/scale with unit handling; `sortableTransform` resolves an item's transform for the active snapshot.
- **Drop animation** — `dropAnimation` interpolates the overlay from release position to final slot (duration/easing configurable).
- **Scrolling** — `findScrollableAncestors`, `createElementScrollPort` and `ScrollElementPort` wire auto-scroll to real scroll parents.

## API

| Area       | Exports                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------- |
| Bindings   | `bindPointerEvents`, `bindKeyboardEvents`, `PointerBindingOptions`, `KeyboardBindingOptions` |
| Attributes | `draggableAttributes`, `droppableAttributes`                                                 |
| Sortable   | `SortableContext`, `computeSortableTransforms`, `SortableSnapshot`, `SortableStrategy`       |
| Transforms | `buildTransform`, `sortableTransform`                                                        |
| Animation  | `dropAnimation`, `DropAnimationOptions`                                                      |
| Scroll     | `findScrollableAncestors`, `createElementScrollPort`, `ScrollElementPort`                    |

## Usage

```ts
import { bindPointerEvents, SortableContext, verticalListSortingStrategy } from "@zyraxon-ai/own-dnd-dom"

const context = new SortableContext({ strategy: verticalListSortingStrategy })
const dispose = bindPointerEvents(element, {
  onStart: (event) => engine.start({ activeId: element.id, pointer: { x: event.clientX, y: event.clientY } }),
  onMove: (event) => engine.move({ x: event.clientX, y: event.clientY }),
  onEnd: () => engine.end(),
})
```

## Design notes

- Every binding returns an unsubscribe function; no listener leaks on unmount.
- ARIA attributes include live-region descriptions for keyboard drag sessions.
- Transform strings are memoised per snapshot to avoid per-frame string churn.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 14 tests / 50 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
