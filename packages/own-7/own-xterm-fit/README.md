# @zyraxon-ai/own-xterm-fit

Replaces `@xterm/addon-fit`. Terminal fit addon: cell measurement, grid proposal, debounced resize observation and scrollbar compensation.

## Features

- **Proposal math** — `proposeDimensions` floors whole cells, subtracts padding and scrollbar width, and clamps to min/max rows and columns.
- **Cell measurement** — `measureCell` over a `TextMeasurePort` with font-size parsing and `estimateCellFromFont` fallback (~0.6em glyph width).
- **Addon** — `FitAddon`/`createFitAddon` with `attach`, `propose`, `fit` (`FitResult` incl. `changed`/`previous`), `scheduleFit`, `observe` and `dispose`.
- **Helpers** — `computeScrollbarWidth`, `normalizePadding`, `debounce` with `cancel`/`flush`.
- **Determinism** — every browser dependency is a port, so fit logic is unit-testable and SSR-safe.

## API

| Area        | Exports                                                                    |
| ----------- | -------------------------------------------------------------------------- |
| Proposal    | `proposeDimensions`, `FitDimensions`, `ProposeOptions`, `normalizePadding` |
| Measurement | `measureCell`, `estimateCellFromFont`, `TextMeasurePort`                   |
| Addon       | `FitAddon`, `createFitAddon`, `FitResult`, `FitPort`, `ObserverPort`       |
| Utilities   | `computeScrollbarWidth`, `debounce`                                        |

## Usage

```ts
import { FitAddon } from "@zyraxon-ai/own-xterm-fit"

const addon = new FitAddon({ minCols: 20, padding: { top: 8, bottom: 8 }, debounceMs: 60 })
addon.attach({
  getContainerSize: () => ({ width: el.clientWidth, height: el.clientHeight }),
  getCellSize: () => measureCell(canvas.getContext("2d"), { font: "13px monospace" }),
  resize: (cols, rows) => terminal.resize(rows, cols),
})
addon.observe({ observe: (cb) => observer.observe(el, cb), disconnect: () => observer.disconnect() })
addon.fit()
```

## Design notes

- Only resizes when the grid actually changes (unless `onlyWhenChanged: false`).
- Debounced observation coalesces bursts from window drags.
- Scrollbar width is measured, not assumed, so overlay scrollbars do not cause off-by-one columns.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 12 tests / 32 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
