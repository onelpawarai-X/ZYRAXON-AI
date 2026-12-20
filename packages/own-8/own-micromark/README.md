# @zyraxon-ai/own-micromark

Replacement for [`micromark`](https://www.npmjs.com/package/micromark).

**Micromark-style tokenizer.** Micromark-style `enter`/`exit` event tokenizer with absolute source positions and a stack-based HTML compiler.

## Highlights

- `micromark(value, options)` returns events; enter and exit share the same token object.
- Token names follow micromark (`atxHeading`, `paragraph`, `blockQuote`, `list`, `listItem`, `codeFenced`, `codeFlowValue`, `emphasis`, `strong`, `codeText`, `link`, `image`, `htmlFlow`, `htmlText`, `data`, ...).
- Positions carry `line`, `column` and `offset`.
- `compile(events, options)` renders HTML with tight-list handling, tables and task checkboxes.
- `allowDangerousHtml: false` escapes raw HTML; `tagfilter: true` applies GFM tagfiltering; `postprocess` is the extension hook.

## Usage

```ts
import { micromark, compile, toHtml } from "@zyraxon-ai/own-micromark"

const events = micromark("# Hi\n\n- a\n- b")
compile(events)
toHtml("<script>x</script>", { allowDangerousHtml: false })
```

## API

| Export | Purpose |
| --- | --- |
| `micromark(value, options)` | Event stream |
| `compile(events, options)` | HTML output |
| `toHtml(value, options)` | Tokenize + compile |
| `postprocess(events)` | Extension hook |
| `tagfilter(html)` | GFM tag filtering |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
