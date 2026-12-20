# @zyraxon-ai/own-east-asian-width

> Own-stack replacement for `get-east-asian-width` · zero runtime dependencies · MIT

Unicode East Asian Width classification with binary-searched range tables.

## Highlights
- `eastAsianWidth(codePoint)` returns `'N' | 'A' | 'H' | 'W' | 'F'`; `widthOf()` maps to terminal cells (wide/fullwidth = 2).
- Predicates: `isWide`, `isNarrow`, `isAmbiguous`, `isFullwidth`, `isHalfwidth`, `isNeutral`.
- Range tables are sorted and validated (`validateTables()`, `tableSummary()`); lookups use binary search behind a memo cache (`clearCache`, `resetMetrics`, `getMetrics`).

## Usage
```ts
import { eastAsianWidth, widthOf } from '@zyraxon-ai/own-east-asian-width'

eastAsianWidth(0x4e00) // 'W'
widthOf(0x4e00)        // 2
```

## Testing

```bash
cd packages/own-9/own-east-asian-width
bun test
tsc --noEmit -p tsconfig.json
```
