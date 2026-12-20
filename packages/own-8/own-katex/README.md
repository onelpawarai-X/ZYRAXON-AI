# @zyraxon-ai/own-katex

Replacement for [`katex`](https://www.npmjs.com/package/katex).

**TeX math renderer.** Parses a practical subset of LaTeX into a typed math AST and renders HTML (optionally MathML) without fonts or external assets.

## Highlights

- Parser for groups, fractions, roots, scripts, operators, delimiters, accents, environments, text mode, spacing and macros.
- Macro expansion with a shared budget, so recursive macros terminate; macro names are normalised.
- Output formats `html`, `mathml` and `htmlAndMathml`; `throwOnError: false` yields `katex-error` spans.
- `supportedCommands()` lists the implemented command surface; `MathMetrics` counts parses, nodes and render time.

## Usage

```ts
import { renderToString, parse, renderToResult } from "@zyraxon-ai/own-katex"

renderToString("\\frac{a}{b}", { displayMode: true })
parse("x^2 + y^2")          // MathNode[]
renderToResult("\\sqrt{2}") // { html, mathml, warnings }
```

## API

| Export | Purpose |
| --- | --- |
| `renderToString(tex, options)` | HTML/MathML string |
| `render(tex, element, options)` | Writes `innerHTML` |
| `parse(tex, options)` | Typed `MathNode[]` |
| `renderToResult(tex, options)` | Structured result |
| `supportedCommands()` | Implemented TeX commands |
| `MathMetrics`, `ParseError` | Instrumentation and errors |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
