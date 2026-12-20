# @zyraxon-ai/own-marked-katex

Replacement for [`marked-katex-extension`](https://www.npmjs.com/package/marked-katex-extension).

**KaTeX extension for marked.** Renders `$inline$`, `$$display$$`, `\(inline\)` and `\[display\]` math inside `@zyraxon-ai/own-marked` using `@zyraxon-ai/own-katex`.

## Highlights

- Inline and display math with dollar and bracket delimiters, including `$$...$$` inside a paragraph.
- Currency-safe: `$5 and $10` stays text; inline matches never span lines.
- Errors render as `katex-error` spans instead of throwing (`throwOnError: false` default).
- Macros, `strict`, `className` and wrappers are configurable.

## Usage

```ts
import { Marked } from "@zyraxon-ai/own-marked"
import { katexExtension } from "@zyraxon-ai/own-marked-katex"

const marked = new Marked()
marked.use(katexExtension({ macros: { "\\R": "\\mathbb{R}" } }))
marked.parse("Euler: $e^{i\\pi} + 1 = 0$")
```

## API

| Export | Purpose |
| --- | --- |
| `katexExtension(options)` | Marked extension with `katexBlock` / `katexInline` |
| `renderMarkedKatex(tex, displayMode, options)` | Standalone rendering with the same wrappers |
| `MarkedKatexOptions` | `className`, `throwOnError`, `macros`, `strict`, wrappers |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
