# @zyraxon-ai/own-motion-utils

Replaces `motion-utils`. Framework-agnostic math, easing, colour, timing and structure utilities for the animation stack.

## Features

- **Easing library** — 30+ named easings (`easeOut`, `backIn`, `elasticOut`, `bounceIn`, `circInOut`, `expoIn`, `sineOut`, `quadInOut`, …) plus factories (`cubicBezier`, `steps`, `mirrorEasing`, `reverseEasing`, `createExpoIn`, `createBackIn`, `createAnticipate`), `resolveEasing` and `linearStops`.
- **Colour engine** — parsing of hex/rgb()/hsl() colours into `RGBA`, conversion to `HSLA`, mixing (`mixColors`, `mixColorsHsl`), alpha, lighten/darken, `luminance`, `contrastRatio`, `readableTextColor` (WCAG-aware) and string serialisers.
- **Numeric helpers** — `clamp`, `lerp`, `inverseLerp`, `remap`, `progress`, `snap`, `wrap`, precision-aware `round`, `sign`, `average`, `sum`, `safeMin`/`safeMax`, `bisectLeft`/`bisectRight`, `newtonRaphson`, `springCurve`, `interpolate`/`interpolateNumbers`/`interpolateColor`.
- **Time and scheduling** — injectable `Clock`, `createHostClock`, deterministic `createManualClock`, `FrameScheduler`, `Stopwatch`, `throttle`, `debounce`, `delay`, `createDeferred`, `once`, `memoize`.
- **Structure and values** — `shallowEqual`, `deepEqual`, `LRUCache`, `IdRegistry`/`createId`, `Emitter`/`BatchNotifier`, transform helpers (`parseTransform`, `buildTransform`, `parseValueKind`, `formatUnit`, `splitUnit`, `toPixels`, `degrees`/`seconds`/`percent`).
- `VelocityTracker` with time-window smoothing plus `delta`/`distance` helpers for gesture projections.

## API

| Area      | Exports                                                                                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------- |
| Easing    | `easeIn…easeInOutCubic`, `cubicBezier`, `steps`, `resolveEasing`, `springCurve`, `linearStops`                          |
| Colour    | `parseColor`, `toRgbString`, `toHslString`, `mixColors`, `withAlpha`, `luminance`, `contrastRatio`, `readableTextColor` |
| Math      | `clamp`, `lerp`, `remap`, `progress`, `snap`, `interpolate`, `bisectLeft`, `newtonRaphson`                              |
| Timing    | `Clock`, `createManualClock`, `FrameScheduler`, `Stopwatch`, `throttle`, `debounce`, `delay`                            |
| Structure | `shallowEqual`, `deepEqual`, `LRUCache`, `Emitter`, `BatchNotifier`, `createId`                                         |
| Values    | `parseValueKind`, `splitUnit`, `formatUnit`, `parseTransform`, `buildTransform`, `TRANSFORM_PROPS`                      |

## Usage

```ts
import { easeOutCubic, mixColors, createManualClock } from "@zyraxon-ai/own-motion-utils"

const eased = easeOutCubic(0.4) // 0.784
const blended = mixColors("#4f8ef7", "#f7784f", 0.5)
const clock = createManualClock() // deterministic time in tests
clock.advance(16.7)
```

## Design notes

- Pure functions with no DOM access — safe in workers, servers and Bun.
- The manual clock makes animation logic deterministically testable (no sleeps).
- Colour maths is based on WCAG 2.1 relative luminance.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 34 tests / 124 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
