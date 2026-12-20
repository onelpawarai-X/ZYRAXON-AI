# @zyraxon-ai/own-ms

Replaces [`ms`](https://npmjs.com/ms). Parse and format millisecond durations with no runtime dependencies.

## Features

- Short units (`1.5h`, `2d`, `-3m`) and long units (`2 seconds`, `1 year`).
- Compound durations — `1h30m`, `1d 2h 3m` (beyond the original single-unit parser).
- Structured decomposition (`toParts`) and re-serialisation (`fromParts`).
- Overflow protection: absurd durations saturate to `±Infinity` instead of silently losing precision.
- Strict validation: trailing garbage, unknown units and empty input return `undefined`.
- Dual-mode default export: `ms("1h")` parses, `ms(3_600_000)` formats.

## Usage

```ts
import ms, { parse, format, toParts } from "@zyraxon-ai/own-ms"

ms("1h")                       // 3600000
ms("1h30m")                    // 5400000
ms(90_000, { long: true })     // "2 minutes"
parse("-2m")                   // -120000
format(604_800_000)            // "1w"
toParts("1d2h")                // { days: 1, hours: 2, ... }
```

## API

| Export | Purpose |
|---|---|
| `default` / `ms` | Dual-mode parse/format helper |
| `parse(value)` | Duration → milliseconds (`undefined` when invalid) |
| `format(ms, { long })` | Milliseconds → duration string |
| `toParts(value)` | Decompose into years/weeks/days/hours/minutes/seconds/ms |
| `fromParts(parts)` | Compact string from a parts object |
| `toSeconds`, `toMinutes`, `isValid` | Convenience helpers |
| `UNITS` | Unit → millisecond table |

## Notes

`parse` accepts fractional values and scientific notation (`1e3`), and rejects partial matches such as
`1h junk`. `format` rounds to the largest whole unit, matching the original behaviour (`5400000 → "2h"`).
