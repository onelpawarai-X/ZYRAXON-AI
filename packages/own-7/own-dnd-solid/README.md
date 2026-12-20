# @zyraxon-ai/own-dnd-solid

Replaces `@dnd-kit/solid`. Solid integration: reactive DnD context, draggable/droppable handles, drag overlay state and sortable lists.

## Features

- **Context** — `createDndContext`/`DndContext` wires the core engine to Solid's reactive graph with automatic cleanup.
- **Handles** — `DraggableHandle`/`DroppableHandle` expose reactive accessors (`isDragging`, `transform`, `isOver`) and stable ref callbacks.
- **Overlay** — `dragOverlayState` tracks the floating preview (source rect, pointer offset, drop animation) so overlays render outside the list.
- **Sortable** — `SortableListHandle`/`reorderOnDrop` connect sortable strategies to reactive stores and commit order on drop.
- **Testing** — the `DndContextOptions` surface is framework-agnostic so behaviour is testable without a renderer.

## API

| Area    | Exports                                                    |
| ------- | ---------------------------------------------------------- |
| Context | `createDndContext`, `DndContext`, `DndContextOptions`      |
| Handles | `DraggableHandle`, `DroppableHandle`, `SortableListHandle` |
| Overlay | `dragOverlayState`, `DragOverlayState`                     |
| Sorting | `reorderOnDrop`                                            |

## Usage

```ts
import { createDndContext, reorderOnDrop } from "@zyraxon-ai/own-dnd-solid"

const dnd = createDndContext({ collision: "closestCenter" })
const handle = dnd.draggable("card-1", { data: { column: "todo" } })
const list = dnd.sortableList({
  items: () => cards(),
  onReorder: (from, to) => setCards(reorderOnDrop(cards(), from, to)),
})
```

## Design notes

- Signals-based: only components reading a handle's accessor re-render.
- Contexts dispose sensors and listeners automatically on owner cleanup.
- Drag overlay state is decoupled from the source list, so lists can virtualise.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 5 tests / 22 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
