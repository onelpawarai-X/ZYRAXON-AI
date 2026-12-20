# @zyraxon-ai/own-commonmark

Replacement for [`commonmark`](https://www.npmjs.com/package/commonmark).

**CommonMark parser.** CommonMark parser producing a typed AST, plus a spec-compliant HTML renderer.

## Highlights

- AST nodes with `sourcepos`: `document`, `heading`, `paragraph`, `block_quote`, `list`, `item`, `code_block`, `html_block`, `thematic_break`, `table`, `table_row`, `table_cell`, `text`, `code`, `emph`, `strong`, `strikethrough`, `link`, `image`, `softbreak`, `linebreak`, `html_inline`.
- `walk` with subtree skipping, `findAll`, `textContent`.
- Renderer handles tight/loose lists, ordered starts, code fence info, escaped URLs, image alt text and optional `data-sourcepos`.
- `safe: true` blanks `javascript:`/`vbscript:`/`file:`/`data:` URLs.
- GFM tables, task lists, strikethrough and autolinks (disable with `{ gfm: false }`).

## Usage

```ts
import { parse, render, toHtml, findAll, textContent } from "@zyraxon-ai/own-commonmark"

const ast = parse("# Title\n\n- a\n- b")
toHtml("# Title")       // "<h1>Title</h1>\n"
render(ast)             // AST to HTML
findAll(ast, "heading") // [heading node]
textContent(ast)        // "Titleab"
```

## API

| Export | Purpose |
| --- | --- |
| `parse(markdown, options)` | Document AST |
| `render(ast, options)` | HTML |
| `toHtml(markdown, options)` | Parse + render |
| `walk`, `findAll`, `textContent` | Traversal |
| `commonmark` | Namespace (`parse`, `render`, `toHtml`, `version`) |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
