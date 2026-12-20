# @zyraxon-ai/own-diff

Replacement for [`diff`](https://www.npmjs.com/package/diff).

**Text diff.** Text diffing with Myers edit scripts, tokenizers and unified patch output.

## Highlights

- `diffChars`, `diffWords`, `diffWordsWithSpace`, `diffLines`, `diffSentences`, `diffArrays`, `diffJson`.
- `computeEditScript()` exposes the raw Myers edit script; `tokenize*` helpers are reusable.
- `structuredPatch` / `createPatch` produce unified hunks with context; `applyPatch` applies them.
- Metrics for comparisons, edit distance and time.

## Usage

```ts
import { diffWords, structuredPatch, applyPatch } from "@zyraxon-ai/own-diff"

diffWords("the quick fox", "the slow fox")
const patch = structuredPatch("a.txt", "a.txt", "one\ntwo", "one\nthree")
applyPatch("one\ntwo", patch)
```

## API

| Export | Purpose |
| --- | --- |
| `diffChars/Words/Lines/Sentences/Arrays/Json` | Diffs |
| `computeEditScript` | Myers edit script |
| `structuredPatch`, `createPatch`, `applyPatch` | Unified patches |
| `tokenize*` | Tokenizers |
| `DiffMetrics` | Instrumentation |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
