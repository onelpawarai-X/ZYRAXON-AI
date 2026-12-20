# @zyraxon-ai/own-marked-shiki

Replacement for [`marked-shiki`](https://www.npmjs.com/package/marked-shiki).

**Shiki extension for marked.** Highlights fenced code blocks in `@zyraxon-ai/own-marked` with `@zyraxon-ai/own-shiki`.

## Highlights

- `shikiExtension()` installs a `code` renderer; `shikiHighlight()` plugs into marked's `highlight` option.
- Language aliasing via `langs`, with a `plaintext` fallback so unknown languages never throw.
- Adds `language-<lang>` next to `shiki` on the generated `<pre>` (`addLanguageClass: false` to opt out).
- Supports shiki transformers and returns `null` from `shikiHighlight` for unknown languages.

## Usage

```ts
import { Marked } from "@zyraxon-ai/own-marked"
import { createHighlighterSync } from "@zyraxon-ai/own-shiki"
import { shikiExtension } from "@zyraxon-ai/own-marked-shiki"

const highlighter = createHighlighterSync({ langs: ["typescript"] })
const marked = new Marked()
marked.use(shikiExtension({ highlighter, theme: "zyraxon-dark", langs: { tsx: "typescript" } }))
marked.parse("```ts\nconst x = 1\n```")
```

## API

| Export | Purpose |
| --- | --- |
| `shikiExtension(options)` | Marked extension |
| `shikiHighlight(options)` | `highlight(code, lang)` callback |
| `renderCodeBlock(code, lang, options)` | `{ html, lang, highlighted }` |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
