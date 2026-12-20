# @zyraxon-ai/own-shiki-stream

Replacement for [`@shikijs/stream`](https://www.npmjs.com/package/@shikijs/stream).

**Streaming highlighter.** Streaming syntax highlighting for LLM output: finished lines stay stable, only the trailing unstable line is retokenized.

## Highlights

- `StreamHighlighter` splits input into **stable** lines and an **unstable** tail, so a UI re-renders the tail without flicker.
- `highlightStream(iterable, options)` yields updates for async and sync iterables; `highlightChunked` is the batch form.
- Only the unstable line is retokenized per chunk; cached token arrays are copied so grammar caches are never mutated.
- `toHtml()` marks unstable lines with `line-unstable`; `toFinalHtml()` renders everything as stable.
- `StreamMetrics` are isolated from the underlying highlighter metrics.

## Usage

```ts
import { createHighlighterSync } from "@zyraxon-ai/own-shiki"
import { createStreamHighlighter, highlightStream } from "@zyraxon-ai/own-shiki-stream"

const highlighter = createHighlighterSync({ langs: ["typescript"] })
const stream = createStreamHighlighter({ highlighter, lang: "ts", theme: "zyraxon-dark" })

stream.write("const a = 1\n")
const update = stream.write("const b = 2")
update.stableLines  // finished lines
update.unstableLine // the line still being typed
```

## API

| Export | Purpose |
| --- | --- |
| `StreamHighlighter` / `createStreamHighlighter` | Incremental streaming highlighter |
| `highlightStream(source, options)` | Async/sync iterable to updates |
| `highlightChunked(source, options)` | Batch chunk processing |
| `StreamMetrics` | writes, retokenized lines, characters |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
