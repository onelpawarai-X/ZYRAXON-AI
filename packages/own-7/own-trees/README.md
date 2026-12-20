# @zyraxon-ai/own-trees

Replaces `@pierre/trees`. File tree model: build from paths, status rollups, selection, breadcrumbs and virtualisable rows.

## Features

- **Model** — `buildFileTree`/`FileTree` from `FileInput` paths with `FileNode`/`FileNodeType`, implicit parent creation, sorted children (directories first) and stable IDs.
- **Status** — `FileStatus` per node with `statusCounts` rollups so directories show aggregated added/modified/deleted counts.
- **Selection** — `FileTree.select`/`SelectOptions` supporting single, multi and range selection plus `breadcrumbs` for the current path.
- **Rows** — flattened, expansion-aware rows for virtualised rendering with depth and parent chain; `groupByTopLevel` for multi-root trees.
- **A11y-ready** — row metadata (`aria-expanded`, level, position in set) can be derived directly from the model.

## API

| Area        | Exports                                           |
| ----------- | ------------------------------------------------- |
| Build       | `buildFileTree`, `FileInput`, `FileTreeOptions`   |
| Nodes       | `FileNode`, `FileNodeType`, `FileStatus`          |
| Selection   | `FileTree.select`, `SelectOptions`, `breadcrumbs` |
| Aggregation | `statusCounts`, `groupByTopLevel`                 |

## Usage

```ts
import { buildFileTree } from "@zyraxon-ai/own-trees"

const tree = buildFileTree([
  { path: "src/index.ts", status: "modified" },
  { path: "src/util/math.ts", status: "added" },
  { path: "README.md" },
])
tree.select("src/index.ts")
console.log(tree.rows(), tree.breadcrumbs(), tree.statusCounts())
```

## Design notes

- Tree building is O(n log n) in path count and allocates one node per path segment.
- Selection ranges use visible-row ordering, matching keyboard expectations.
- Status rollups are computed once per mutation and cached per subtree.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 11 tests / 54 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
