# @zyraxon-ai/own-diffs

Replaces `@pierre/diffs`. Diffing toolkit: Myers sequence diff, word/char diffs, unified patches and split/unified views.

## Features

- **Sequence diff** — `diffSequences`/`longestCommonSubsequence` (Myers), `diffLines`, `diffChars`, `diffWords`, `tokenizeWords`, `wordDiff`/`WordSegment` for intra-line highlighting.
- **Statistics** — `diffStats`, `similarity`, `diffEntries`, `groupDiff`, `collapseContext` for summarising large changes.
- **Unified patches** — `createPatch`, `formatPatch`, `parsePatch`, `applyPatches`/`applyFilePatch`, `reversePatch`, `patchStats`/`PatchSummary`, `hunkLabel` and the `FilePatch`/`Hunk`/`HunkLine` model.
- **Views** — `toUnifiedLines`/`UnifiedLine` and `toSplitRows`/`SplitRow`/`SplitCell` produce renderer-ready rows for side-by-side and inline UIs, including context collapsing.
- **Robustness** — handles CRLF, missing trailing newlines, empty files and very large inputs (bounded memory via prefix/suffix trimming).

## API

| Area    | Exports                                                                                  |
| ------- | ---------------------------------------------------------------------------------------- |
| Diff    | `diffSequences`, `diffLines`, `diffWords`, `diffChars`, `wordDiff`, `similarity`         |
| Patch   | `createPatch`, `formatPatch`, `parsePatch`, `applyPatches`, `reversePatch`, `patchStats` |
| Model   | `FilePatch`, `Hunk`, `HunkLine`, `DiffEntry`, `DiffOperation`                            |
| Views   | `toUnifiedLines`, `toSplitRows`, `collapseContext`, `groupDiff`                          |
| Helpers | `diffStats`, `hunkLabel`, `summarizePatch`, `longestCommonSubsequence`                   |

## Usage

```ts
import { createPatch, applyPatches, toSplitRows } from "@zyraxon-ai/own-diffs"

const patch = createPatch("file.ts", before, after, { context: 3 })
const restored = applyPatches(patch, [{ path: "file.ts", content: after }]) // reverse apply
const rows = toSplitRows(patch.files[0]!.hunks) // side-by-side UI
```

## Design notes

- Prefix/suffix trimming keeps memory linear for large, mostly-unchanged files.
- Patch application validates every hunk before mutating, so failures are atomic.
- Split/unified rows carry line numbers and change kinds for zero-cost rendering.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 15 tests / 57 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
