# @zyraxon-ai/own-micromark-extension-gfm

Replacement for [`micromark-extension-gfm`](https://www.npmjs.com/package/micromark-extension-gfm).

**GFM constructs for micromark.** GFM constructs and output options for `@zyraxon-ai/own-micromark` and `@zyraxon-ai/own-marked`.

## Highlights

- `gfm()` bundles `table`, `strikethrough`, `taskList`, `autolinkLiteral` and `tagfilter` plus GitHub's `gfmHtml` options.
- `gfmOptions()` returns ready-to-use micromark options.
- `filterTags(html)` implements GFM's tagfilter (escapes the opening `<` of `script`, `iframe`, `style`, `textarea`, `title`, `xmp`, `plaintext`, ...).
- `gfmMarked()` filters raw HTML blocks in marked; `renderGfm(markdown)` renders GFM with tagfiltering enabled.

## Usage

```ts
import { gfmOptions, renderGfm, filterTags } from "@zyraxon-ai/own-micromark-extension-gfm"

renderGfm("| a |\n| - |\n| 1 |")
filterTags("<script>x</script>") // "&lt;script>x</script>"
```

## API

| Export | Purpose |
| --- | --- |
| `gfm(options)` | Construct bundle + HTML options |
| `gfmOptions(options)` | Micromark options |
| `table`, `strikethrough`, `taskList`, `autolinkLiteral`, `tagfilter` | Individual constructs |
| `filterTags(html)`, `gfmHtml` | Tagfiltering |
| `gfmMarked`, `renderGfm` | Marked / micromark integration |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
