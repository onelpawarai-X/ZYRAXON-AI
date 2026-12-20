# @zyraxon-ai/own-sortable

Replaces `@thisbeyond/solid-dnd`. Sortable engine with pluggable layout strategies and collision detection for lists, grids and boards.

## Features

- **Engine** — `createSortableEngine`/`SortableEngine` with `SortablePhase`, `SortableSnapshot`, axis locking (`SortableAxis`) and `SortableEndResult`.
- **Strategies** — `verticalListSortingStrategy`, `horizontalListSortingStrategy`, `gridSortingStrategy` and custom `LayoutStrategy` functions receiving measured rects and an axis override.
- **Collision** — `closestCenterStrategy`, `closestCornersStrategy`, `rectIntersectionStrategy` and `resolveStrategy` (name or function).
- **Styles** — `sortableStyle` produces per-item transform/transition/z-index for active and displaced items, honouring axis overrides.
- **Animation** — displaced items animate to their slots while the active item follows the pointer; transitions are disabled for the dragged item.

## API

| Area       | Exports                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| Engine     | `createSortableEngine`, `SortableEngine`, `SortableSnapshot`, `SortableEndResult`                       |
| Strategies | `verticalListSortingStrategy`, `horizontalListSortingStrategy`, `gridSortingStrategy`, `LayoutStrategy` |
| Collision  | `closestCenterStrategy`, `closestCornersStrategy`, `rectIntersectionStrategy`, `resolveStrategy`        |
| Styles     | `sortableStyle`, `SortableAxis`                                                                         |

## Usage

```ts
import { createSortableEngine, verticalListSortingStrategy, sortableStyle } from "@zyraxon-ai/own-sortable"

const engine = createSortableEngine({ strategy: verticalListSortingStrategy })
engine.update({ items: rects, activeId: "a", overId: "c" })
for (const [id, rect] of Object.entries(rects)) {
  element(id).style.transform = sortableStyle({ id, rect, snapshot: engine.snapshot }).transform
}
```

## Design notes

- Strategy functions receive a requested axis override, so grids can lock movement per drag.
- Transforms are computed from measured rects, not indices, so variable heights work.
- Drop results are pure data — persistence is the caller's responsibility.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 14 tests / 41 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
