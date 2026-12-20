# @zyraxon-ai/own-dnd-helpers

Replaces `@dnd-kit/helpers`. Collection and tree helpers for sortable lists, kanban containers and hierarchical drag-and-drop.

## Features

- **Array moves** — `arrayMove`, `moveItem`, `insertAt`, `removeAt`, `replaceAt`, `swap`, `clampIndex` with immutable results and bounds clamping.
- **Containers** — `flattenContainers`, `findContainerOf`, `moveBetweenContainers`, `moveWithinContainer` for multi-column boards.
- **Trees** — `TreeNode` model with `insertNode`, `removeNode`, `updateNode`, `moveNode`, `moveNodeRelative`, `moveInHierarchy`, `findNode`, `findPath`, `isDescendant`, `treeDepth`, `countNodes`, `walkTree`, `filterTree`, `flattenTree`, `toRows`, collapse-aware `visibleRows`.
- **Ordering** — `applySortableMove` computes the next ordering for a sortable list given active/over targets and placement.
- **Invariants** — cycle prevention, parent/child index consistency and stable IDs throughout.

## API

| Area       | Exports                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| Arrays     | `arrayMove`, `moveItem`, `insertAt`, `removeAt`, `replaceAt`, `swap`, `clampIndex`            |
| Containers | `flattenContainers`, `findContainerOf`, `moveBetweenContainers`, `moveWithinContainer`        |
| Trees      | `TreeNode`, `insertNode`, `removeNode`, `moveNode`, `moveInHierarchy`, `findNode`, `findPath` |
| Traversal  | `walkTree`, `flattenTree`, `filterTree`, `visibleRows`, `toRows`, `treeDepth`                 |
| Sorting    | `applySortableMove`, `DropPosition`, `ContainerLocation`                                      |

## Usage

```ts
import { arrayMove, moveInHierarchy, visibleRows } from "@zyraxon-ai/own-dnd-helpers"

const reordered = arrayMove(["a", "b", "c"], 0, 2) // ["b", "c", "a"]
const moved = moveInHierarchy(tree, "child", "root", 0) // reparent without cycles
const rows = visibleRows(tree, new Set(["root"])) // flattened, collapse-aware
```

## Design notes

- All helpers are immutable and never mutate their inputs.
- Tree moves reject cycles by checking ancestry before detaching nodes.
- `visibleRows` collapses subtrees in one pass for O(n) rendering.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 13 tests / 55 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
