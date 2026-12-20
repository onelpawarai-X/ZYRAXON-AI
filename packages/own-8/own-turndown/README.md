# @zyraxon-ai/own-turndown

Replacement for [`turndown`](https://www.npmjs.com/package/turndown).

**HTML to Markdown.** HTML to Markdown conversion with a rule engine and GFM output.

## Highlights

- Built-in HTML parser (no DOM) with entity decoding.
- Rules for headings (ATX/setext), paragraphs, breaks, emphasis, strong, code, code blocks, blockquotes, nested lists, links, images, GFM tables and task items.
- `TurndownService` with `addRule`, `keep`, `remove`, `use` and bullet/emphasis/code-block style options.
- `escapeMarkdown` and `cleanup` for safe, tidy output; `TurndownMetrics` for instrumentation.

## Usage

```ts
import { turndown, TurndownService } from "@zyraxon-ai/own-turndown"

turndown("<h1>Hi</h1><p><strong>bold</strong></p>") // "# Hi\n\n**bold**"

const service = new TurndownService({ bulletListMarker: "-" })
service.addRule("mark", {
  filter: ["mark"],
  replacement: (content) => `==${content}==`,
})
service.turndown("<p><mark>hi</mark></p>")
```

## API

| Export | Purpose |
| --- | --- |
| `turndown(html, options)` | One-shot conversion |
| `TurndownService` | Rules, keep/remove filters, options |
| `defaultRules`, `escapeMarkdown`, `cleanup` | Building blocks |
| `TurndownMetrics` | Instrumentation |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
