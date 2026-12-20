# @zyraxon-ai/own-remend

Replacement for [`remend`](https://www.npmjs.com/package/remend).

**Streaming Markdown completion.** Completes partially streamed Markdown so every intermediate frame renders correctly.

## Highlights

- Closes open bold/italic/strikethrough, inline code runs (matching backtick length), fenced code blocks, links, images and math.
- Fence-aware: delimiters inside code blocks are left untouched.
- Flanking-aware emphasis detection: `2 * 3 = 6` is not treated as italic.
- `linkMode: "protocol"` opens `](https://`; `"text-only"` closes the label. Every feature can be disabled.
- `RemendStream` re-completes the buffer per chunk and reports metrics.

## Usage

```ts
import { remend, RemendStream } from "@zyraxon-ai/own-remend"

remend("this is **bold")      // "this is **bold**"
remend("```ts\nconst x = 1")   // "```ts\nconst x = 1\n```"
remend("see [docs")           // "see [docs](https://"

const stream = new RemendStream({ linkMode: "text-only" })
stream.write("A **cl")        // "A **cl**"
```

## API

| Export | Purpose |
| --- | --- |
| `remend(text, options)` | Complete open constructs |
| `RemendStream` / `createRemendStream` | Incremental completion |
| `RemendMetrics` | writes, completions, characters |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
