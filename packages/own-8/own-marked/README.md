# @zyraxon-ai/own-marked

Replacement for [`marked`](https://www.npmjs.com/package/marked).

**Markdown parser.** Markdown lexer, renderer and streaming parser with GFM support and a marked-compatible extension API.

## Highlights

- Blocks: ATX/setext headings, fenced and indented code, blockquotes (nested, lazy continuation), ordered/unordered/nested lists with tight/loose tracking, task lists, GFM tables, HTML blocks, link reference definitions, thematic breaks.
- Inlines: emphasis, strong, triple emphasis, strikethrough, code spans, inline/reference links, images, autolinks, bare GFM URLs, raw HTML, hard/soft breaks, backslash escapes.
- Extensions: `{ name, level: "block" | "inline", start, tokenizer, renderer }` or `{ extensions, renderer }`, registered with `use()`.
- `MarkdownStream` emits stable HTML for completed blocks plus a re-parsed tail; fence-aware boundary detection.
- `MarkdownMetrics` counts blocks, inlines, links, stream writes and parse time; `walkTokens` for tooling.

## Usage

```ts
import { Marked, parse, parseInline, MarkdownStream } from "@zyraxon-ai/own-marked"

parse("# Hello")        // "<h1 id=\"hello\">Hello</h1>\n"
parseInline("**bold**") // "<strong>bold</strong>"

const marked = new Marked({ gfm: true, breaks: true })
marked.use({
  name: "highlight",
  level: "inline",
  start: (src) => src.indexOf("=="),
  tokenizer: (src) => {
    const match = /^==([^=]+)==/.exec(src)
    return match ? { type: "highlight", raw: match[0], text: match[1] } : undefined
  },
  renderer: (token) => `<mark>${token.text}</mark>`,
})

const stream = new MarkdownStream(marked)
stream.write("# Title\n\nfirst paragraph\n\n")
```

## API

| Export | Purpose |
| --- | --- |
| `Marked` | `parse`, `parseAsync`, `parseInline`, `lexer`, `parser`, `use`, `walkTokens` |
| `parse` / `parseInline` / `use` | Module-level singleton helpers |
| `Lexer`, `Renderer` | Tokenize / render independently |
| `MarkdownStream` | Incremental rendering with stable boundaries |
| `MarkdownMetrics`, `defaultOptions` | Instrumentation and defaults |
| `escapeHtml`, `slugify`, `smartypants` | Utilities |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
