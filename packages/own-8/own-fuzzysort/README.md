# @zyraxon-ai/own-fuzzysort

Replacement for [`fuzzysort`](https://www.npmjs.com/package/fuzzysort).

**Fuzzy search.** Fuzzy search with precomputed targets, scored matches and highlight ranges.

## Highlights

- `prepare()` precomputes lowercase text and character indexes; scoring rewards consecutive matches, word boundaries and prefixes.
- `highlight()` returns matched ranges for rendering; `FuzzyIndex` searches many queries over one index.
- `goLazy()` streams results without materialising the full list; `editDistance()` gives typo tolerance with an early-exit budget.
- Metrics for searches, candidates and scoring time.

## Usage

```ts
import { prepare, go, highlight, FuzzyIndex } from "@zyraxon-ai/own-fuzzysort"

const targets = ["src/index.ts", "src/lib/utils.ts"].map((path) => prepare(path))
go("idx", targets, { limit: 10 })

const index = new FuzzyIndex(["alpha", "beta"])
index.search("bt")

highlight("index", "src/index.ts") // { score, positions: [...] }
```

## API

| Export | Purpose |
| --- | --- |
| `prepare` / `single` / `go` / `goLazy` | Search entry points |
| `FuzzyIndex` | Reusable index |
| `highlight`, `match`, `editDistance` | Scoring helpers |
| `FuzzyMetrics` | Instrumentation |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
