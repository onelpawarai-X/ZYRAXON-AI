# own-obs-ms

> Replaces `ms` · `@zyraxon-ai/own-obs-ms` · MIT · zero runtime dependencies

Duration parsing and formatting with long/short units, `hh:mm:ss` clock output, humanized composition and safe fallbacks.

## API

- `parse(input)` — parse `"2h"`, `"1.5s"`, `"500"` or `"-3m"` into milliseconds; `undefined` for invalid input
- `format(ms, unit?)` — long (`"2 minutes"`) or short (`"2m"`) output
- `formatClock(ms)` — `"01:02:03"` clock strings, hours omitted when zero
- `humanize(ms)` — multi-unit composition (`"1d 2h 3m"`)

## Usage

```ts
import { parse, format, formatClock, humanize } from '@zyraxon-ai/own-obs-ms'

parse('2h')                 // 7_200_000
format(90_000, 'long')      // '2 minutes'
formatClock(3_723_000)      // '01:02:03'
humanize(90_061_000)        // '1d 1h 1m'
```

## Notes

- Accepts numbers as well as strings, clamps where it makes sense, and never throws on malformed input.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
