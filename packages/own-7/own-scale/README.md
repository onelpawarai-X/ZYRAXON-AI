# @zyraxon-ai/own-scale

Replaces `d3-scale`. Scales and formatting: linear/log/pow/symlog/time, band/point/ordinal/quantize/threshold, ticks and SI formatting.

## Features

- **Continuous** — `linearScale` (clamp, nice, round, custom interpolator, invert, ticks, tickFormat, copy), `logScale` (configurable base), `powScale`/`sqrtScale` and `symlogScale` (handles 0 and negatives).
- **Time** — `timeScale` with calendar-aware `timeTicks` (millisecond→year) and `Intl`-based `tickFormat` chosen by domain span.
- **Discrete** — `bandScale` (padding/paddingInner/paddingOuter/align/round, bandwidth, step, invert), `pointScale`, `ordinalScale` (auto-extension, `unknown`), `quantizeScale`, `thresholdScale` with `invertExtent`.
- **Ticks** — `ticks`, `tickStep`, `tickIncrement`, `niceDomain` with 1/2/5×10ⁿ steps and -0 normalisation.
- **Formatting** — `formatNumber` (precision/trim/sign/grouping), `formatSI` (k/m/µ/n units), `formatPercent`, `applySpecifier` (`.2f`, `,.1%`, `s`, `e`, `d`, `r`) and `createTickFormatter`.

## API

| Area       | Exports                                                                              |
| ---------- | ------------------------------------------------------------------------------------ |
| Continuous | `linearScale`, `logScale`, `powScale`, `sqrtScale`, `symlogScale`                    |
| Time       | `timeScale`, `timeTicks`, `TimeInterval`                                             |
| Discrete   | `bandScale`, `pointScale`, `ordinalScale`, `quantizeScale`, `thresholdScale`         |
| Ticks      | `ticks`, `tickStep`, `tickIncrement`, `niceDomain`                                   |
| Formatting | `formatNumber`, `formatSI`, `formatPercent`, `applySpecifier`, `createTickFormatter` |

## Usage

```ts
import { linearScale, bandScale, formatSI } from "@zyraxon-ai/own-scale"

const y = linearScale([0, 1500], [300, 0], { nice: true })
y.ticks(5).forEach((value) => console.log(value, y(value)))
const x = bandScale(["Mon", "Tue", "Wed"], [0, 600], { padding: 0.2 })
console.log(x("Tue"), x.bandwidth, formatSI(1500))
```

## Design notes

- Tick generation matches d3's 1/2/5×10ⁿ heuristics, including reversed domains.
- Scales are callable objects: `scale(value)` plus chainable configuration.
- Numeric formatting avoids `Intl`; only time labels use it.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 17 tests / 104 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
