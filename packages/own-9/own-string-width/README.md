# @zyraxon-ai/own-string-width

> Own-stack replacement for `string-width` · zero runtime dependencies · MIT

Display width, truncation and wrapping that agree with real terminals.

## Highlights
- **Width** — `stringWidth()` accounts for East Asian wide/fullwidth code points, combining marks, variation selectors, emoji ZWJ sequences and regional-indicator flags.
- **ANSI-aware** — `stripAnsi()`, `scanAnsi()` and `hasAnsi()`; widths ignore escape sequences so styled text still aligns.
- **Layout helpers** — `truncate` (ellipsis aware), `sliceByWidth`, `prefixFitting`, `fitToWidth`, `padStartByWidth`, `padEndByWidth`, `centerByWidth`, `wrapByWidth`, `columnOf`.
- **Graphemes** — `graphemes()`, `graphemeCount()`, `analyzeGrapheme()` explain why a cluster has the width it does.
- **Metrics** — `getMetrics()` counts code point lookups and cache hits.

## Usage
```ts
import { stringWidth, truncate, wrapByWidth } from '@zyraxon-ai/own-string-width'

stringWidth('日本語')      // 6
truncate('hello world', 8) // 'hello w…'
wrapByWidth('a long sentence', 10)
```

## Testing

```bash
cd packages/own-9/own-string-width
bun test
tsc --noEmit -p tsconfig.json
```
