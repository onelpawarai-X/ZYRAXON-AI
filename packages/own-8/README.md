# own-8 — UI content

Self-owned replacements for the 20 UI-content packages used across the
workspace: syntax highlighting, Markdown, math, sanitization, search, date/time,
text diffing, ANSI handling and DOM patching.

Every package is TypeScript-first, has **zero third-party runtime dependencies**
(only Bun/Node built-ins and `@zyraxon-ai/*`), ships a `bun test` suite that
exercises real code paths, and typechecks standalone with
`tsc --noEmit -p tsconfig.json`.

## Mapping

| Original package | Replacement | Tests | Notes |
| --- | --- | --- | --- |
| `shiki` | [`@zyraxon-ai/own-shiki`](./own-shiki) | 37 | TextMate-style grammar engine, 14 grammars, 4 themes, token cache, incremental highlighting, metrics |
| `@shikijs/stream` | [`@zyraxon-ai/own-shiki-stream`](./own-shiki-stream) | 15 | Stable/unstable line streaming, async iterables, chunked mode |
| `@shikijs/transformers` | [`@zyraxon-ai/own-shiki-transformers`](./own-shiki-transformers) | 26 | Notation diff/highlight/focus/error/word, meta highlights, whitespace, merge |
| `marked` | [`@zyraxon-ai/own-marked`](./own-marked) | 46 | Block+inline lexer, GFM, extensions, streaming, metrics |
| `marked-katex-extension` | [`@zyraxon-ai/own-marked-katex`](./own-marked-katex) | 11 | `$…$`, `$$…$$`, `\(…\)`, `\[…\]`, currency-safe |
| `marked-shiki` | [`@zyraxon-ai/own-marked-shiki`](./own-marked-shiki) | 10 | Fenced-code highlighting with language fallback |
| `katex` | [`@zyraxon-ai/own-katex`](./own-katex) | 29 | Typed math AST, HTML/MathML output, macro budget, `katex-error` spans |
| `dompurify` | [`@zyraxon-ai/own-dompurify`](./own-dompurify) | 38 | Tree-based sanitizer, URI/CSS policy, hooks, `safeHtml` |
| `fuzzysort` | [`@zyraxon-ai/own-fuzzysort`](./own-fuzzysort) | 23 | Prepared targets, scored matches, highlight ranges, lazy results |
| `remeda` | [`@zyraxon-ai/own-remeda`](./own-remeda) | 21 | Data-first `pipe`/collection/object helpers |
| `luxon` | [`@zyraxon-ai/own-luxon`](./own-luxon) | 36 | `DateTime`, `Duration`, `Interval`, zones, format tokens |
| `diff` | [`@zyraxon-ai/own-diff`](./own-diff) | 23 | Myers edit scripts, char/word/line/sentence/array/JSON diffs, patches |
| `strip-ansi` | [`@zyraxon-ai/own-strip-ansi`](./own-strip-ansi) | 17 | ANSI scanner, width-aware truncation, stream stripper |
| `remend` | [`@zyraxon-ai/own-remend`](./own-remend) | 30 | Streaming Markdown completion, fence/flanking aware |
| `morphdom` | [`@zyraxon-ai/own-morphdom`](./own-morphdom) | 21 | Built-in DOM, keyed morphing, hooks, metrics |
| `turndown` | [`@zyraxon-ai/own-turndown`](./own-turndown) | 30 | Rule-driven HTML→Markdown, GFM tables/task lists |
| `commonmark` | [`@zyraxon-ai/own-commonmark`](./own-commonmark) | 24 | Typed AST with source positions, walker, CommonMark renderer |
| `commonmark-spec` | [`@zyraxon-ai/own-commonmark-spec`](./own-commonmark-spec) | 10 | 70-example CommonMark 0.31.2 corpus + runner (70/70) |
| `micromark` | [`@zyraxon-ai/own-micromark`](./own-micromark) | 25 | `enter`/`exit` events with offsets, stack-based compiler, tagfilter |
| `micromark-extension-gfm` | [`@zyraxon-ai/own-micromark-extension-gfm`](./own-micromark-extension-gfm) | 14 | GFM constructs, `gfmHtml`, `filterTags`, marked integration |

**Totals:** 20 packages, 493 tests, 0 failures.

## Dependency graph

```
own-shiki ──┬─> own-shiki-stream
            ├─> own-shiki-transformers
            └─> own-marked-shiki ──> own-marked

own-katex ──> own-marked-katex ──> own-marked

own-marked ──┬─> own-commonmark ──> own-commonmark-spec
             ├─> own-micromark ──> own-micromark-extension-gfm
             └─> own-marked-katex / own-marked-shiki

own-strip-ansi, own-diff, own-fuzzysort, own-remeda, own-luxon,
own-dompurify, own-morphdom, own-turndown, own-remend   (standalone)
```

All arrows are `workspace:*` dependencies between own packages; nothing points
outside the workspace.

## What exceeds the originals

- **Streaming everywhere it matters.** `own-shiki-stream`, `own-marked`'s
  `MarkdownStream` and `own-remend` are designed for token-by-token LLM output:
  stable prefixes, re-parsed tails, and delimiter completion so partial
  Markdown never flashes raw markup.
- **Incremental work.** `own-shiki` caches tokens per code block and retokenizes
  only changed lines; `own-shiki-stream` only retokenizes the unstable tail;
  `own-remend` re-completes per chunk.
- **Security defaults.** `own-dompurify` implements URI + CSS policy without a
  DOM, `own-commonmark` has `safe: true`, `own-micromark` has
  `allowDangerousHtml: false` and GFM `tagfilter`, and `own-marked-shiki` never
  emits unescaped code.
- **Typed ASTs.** `own-katex`, `own-commonmark` and `own-micromark` expose
  structural types (math nodes, AST nodes, events) rather than HTML strings
  only.
- **Metrics.** Every package that does non-trivial work exposes a metrics
  object (blocks, tokens, cache hits, edit distance, removals, morphs,
  completions) for observability in the console.
- **Zero dependencies.** No WASM, no oniguruma, no browser DOM, no `Intl`
  polyfills — just the platform.

## Verifying the group

```bash
cd packages/own-8
for pkg in */; do (cd "$pkg" && bun test && bun run typecheck) || echo "FAILED: $pkg"; done
```

Zero-dependency audit:

```bash
cd packages/own-8
for pkg in */; do
  python3 -c "import json;d=json.load(open('$pkg/package.json'));print('$pkg', d.get('dependencies',{}))"
done
```
