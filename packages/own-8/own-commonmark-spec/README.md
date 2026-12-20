# @zyraxon-ai/own-commonmark-spec

Replacement for [`commonmark-spec`](https://www.npmjs.com/package/commonmark-spec).

**CommonMark spec corpus.** Curated CommonMark 0.31.2 example corpus with a runner, so parser changes are verified against real spec expectations.

## Highlights

- 70 examples covering thematic breaks, headings, code, HTML blocks, paragraphs, block quotes, lists, escapes, entities, code spans, emphasis, links, images, autolinks, raw HTML, breaks and GFM extensions.
- `runSpec(renderer)` returns `{ total, passed, failed, skipped, passRate }`; `checkExample` reports expected vs actual.
- `skipSections` / `skipIds` support strict-CommonMark renderers; `formatReport` prints a summary.
- `@zyraxon-ai/own-commonmark` passes 70/70.

## Usage

```ts
import { toHtml } from "@zyraxon-ai/own-commonmark"
import { runSpec, formatReport } from "@zyraxon-ai/own-commonmark-spec"

console.log(formatReport(runSpec(toHtml))) // "CommonMark 0.31.2: 70/70 passed (100%)"
```

## API

| Export | Purpose |
| --- | --- |
| `specExamples`, `specSections`, `specVersion` | Corpus data |
| `runSpec(renderer, options)` | Run the corpus |
| `checkExample`, `getExample`, `filterExamples` | Single example helpers |
| `formatReport(report)` | Human-readable report |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
