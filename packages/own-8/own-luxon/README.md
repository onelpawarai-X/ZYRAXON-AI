# @zyraxon-ai/own-luxon

Replacement for [`luxon`](https://www.npmjs.com/package/luxon).

**Date/time library.** Immutable date/time, duration and interval primitives on top of the platform `Intl` API.

## Highlights

- `DateTime` with immutable arithmetic (`plus`, `minus`, `set`, `startOf`, `endOf`), comparisons and zone-aware formatting.
- `Duration` with unit arithmetic, `shiftTo`, `toISO`, `toHuman` and `toFormat` token support.
- `Interval` with `splitBy`, `intersection`, `union`, `contains` and `length`.
- Zones: `IANAZone` (via `Intl`), `FixedOffsetZone`, `SystemZone`, `normalizeZone`.
- Formatting/parsing: `toFormat` tokens (`yyyy`, `LL`, `dd`, `HH`, `mm`, `ss`, `ZZ`, ...), `toISO`, `fromISO`, `parseISO`, `fromFormat`.
- `InvalidDateTimeError` for invalid input and `Settings` for global defaults.

## Usage

```ts
import { DateTime, Duration, Interval } from "@zyraxon-ai/own-luxon"

const dt = DateTime.fromISO("2024-03-01T10:00:00Z", { zone: "utc" })
dt.plus({ days: 2 }).toISO()
dt.setZone("America/New_York").toFormat("yyyy-LL-dd HH:mm")
Duration.fromObject({ hours: 2, minutes: 30 }).toHuman()
Interval.fromDateTimes(dt, dt.plus({ days: 1 })).length("hours")
```

## API

| Export | Purpose |
| --- | --- |
| `DateTime` | Date/time value object |
| `Duration` | Unit-based duration |
| `Interval` | Time ranges |
| `IANAZone` / `FixedOffsetZone` / `SystemZone` | Zones |
| `parseISO`, `tokenizeFormat`, `DateTimeHelpers` | Parsing and formatting |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
