# @zyraxon-ai/own-shiki-transformers

Replacement for [`@shikijs/transformers`](https://www.npmjs.com/package/@shikijs/transformers).

**Highlighter transformers.** Line and token transformers for `@zyraxon-ai/own-shiki`: notation markers, meta highlights, whitespace rendering and token merging.

## Highlights

- Notation: `transformerNotationDiff`, `transformerNotationHighlight`, `transformerNotationFocus`, `transformerNotationErrorLevel`, `transformerNotationWordHighlight`.
- Meta: `transformerMetaHighlight` (`{1,3-5}`), `transformerMetaWordHighlight`, `parseRanges`.
- Rendering: `transformerRenderWhitespace` (`all` / `boundary` / `trailing`), `transformerMergeTokens`, `transformerTrimEmptyLines`.
- Utilities: `transformerRemoveLineBreak`, `transformerRemoveNotationEscape`, `transformerDefaultSet`.
- Notation comments can be stripped from the output (`removeNotation`, default `true`).

## Usage

```ts
import { createHighlighterSync } from "@zyraxon-ai/own-shiki"
import { transformerNotationDiff, transformerRenderWhitespace } from "@zyraxon-ai/own-shiki-transformers"

const highlighter = createHighlighterSync({ langs: ["typescript"] })
highlighter.codeToHtml(code, {
  lang: "ts",
  theme: "zyraxon-dark",
  transformers: [transformerNotationDiff(), transformerRenderWhitespace()],
})
```

## API

| Export | Purpose |
| --- | --- |
| `transformerNotation*` | `// [!code ++ | -- | highlight | focus | error | warning | word:x]` |
| `transformerMeta*` | Fence meta driven highlights |
| `transformerRenderWhitespace` | Visible spaces and tabs |
| `transformerMergeTokens` | Merge identically styled neighbours |
| `parseRanges` | Parse `1,3-5` range specs |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
