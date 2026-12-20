# @zyraxon-ai/own-shiki

Replacement for [`shiki`](https://www.npmjs.com/package/shiki).

**Syntax highlighter.** Self-contained TextMate-style syntax highlighter: grammar compiler, rule tokenizer, theme resolver and HTML renderer. No WASM, no oniguruma, no network.

## Highlights

- 14 bundled grammars (TypeScript, JavaScript, JSON, HTML, CSS, Markdown, Bash, Python, Rust, Go, YAML, SQL, Diff, plaintext) and 4 themes.
- `codeToTokens` returns themed tokens with scopes, offsets and font styles; `codeToHtml` renders `<pre class="shiki ...">` with inline styles.
- `IncrementalHighlighter` retokenizes only changed lines and reports the changed line numbers.
- Token cache with hit/miss metrics (`HighlightMetrics`) and token merging by scope + style.
- Grammar aliases (`ts`, `js`, `py`, ...) and HTML escaping for untrusted code.

## Usage

```ts
import { createHighlighterSync } from "@zyraxon-ai/own-shiki"

const highlighter = createHighlighterSync({ themes: ["zyraxon-dark"], langs: ["typescript"] })
const html = highlighter.codeToHtml("const answer = 42", { lang: "ts", theme: "zyraxon-dark" })
const tokens = highlighter.codeToTokens("const answer = 42", { lang: "ts", theme: "zyraxon-dark" })

const incremental = highlighter.createIncremental({ lang: "ts", theme: "zyraxon-dark" })
incremental.update(newSource) // { tokens, changedLines }
```

## API

| Export | Purpose |
| --- | --- |
| `createHighlighterSync` / `createHighlighter` | Build a highlighter (sync / promise) |
| `getSingletonHighlighter` | Process-wide cached instance |
| `HighlighterImpl` | `codeToTokens`, `codeToHtml`, `getGrammar`, `createIncremental`, `metrics` |
| `IncrementalHighlighter` | Line-stable retokenization |
| `tokensToHtml`, `escapeHtml` | Rendering utilities |
| `themes`, `grammars` | Bundled themes and grammars |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
