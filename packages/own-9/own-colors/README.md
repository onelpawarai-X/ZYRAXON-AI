# @zyraxon-ai/own-colors

> Own-stack replacement for `colors` · zero runtime dependencies · MIT

ANSI colour engine with capability detection, themes and correct nesting.

## Highlights
- **Detection** — `detectColorSupport()` honours `NO_COLOR`, `FORCE_COLOR`, `TERM`, `COLORTERM`, `CI` and TTY state; levels 0–3 (none/16/256/truecolor).
- **Styles** — every named colour and modifier is typed (`NamedStyles`); `rgb()`, `bgRgb()`, `hex()`, `ansi256()` and chainable access (`colors.bold.red()`).
- **Correct nesting** — `paint()` re-opens outer styles after inner resets, so nested coloured strings never leak state.
- **Themes** — `setTheme()` / `theme()` for semantic names (`primary`, `danger`).
- **Downgrades** — truecolor → 256 → 16 via `rgbToAnsi256` / `rgbToAnsi16`.

## Usage
```ts
import { createColors, rgb } from '@zyraxon-ai/own-colors'

const c = createColors()
console.log(c.bold(rgb(0, 209, 255)('zyraxon')))
console.log(c.strip(c.red('plain'))) // 'plain'
```

## Testing

```bash
cd packages/own-9/own-colors
bun test
tsc --noEmit -p tsconfig.json
```
