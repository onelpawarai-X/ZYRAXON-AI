# @zyraxon-ai/own-virtual

Replaces `@tanstack/solid-virtual`. Virtualisation engine: fixed/dynamic row heights, grid and masonry lanes, smooth scroll anchoring.

## Features

- **Core virtualizer** — `Virtualizer` for vertical/horizontal lists with fixed, variable and measured sizes, overscan, `scrollToIndex` with `ScrollAlign`, `Range` queries and `VirtualItem` snapshots.
- **Measurements** — `FenwickTree` (binary indexed tree) for O(log n) offset updates and `LaneMeasurements` for multi-lane grids/masonry with `assignMasonryLanes`.
- **Grid virtualizer** — `GridVirtualizer` with column count, gaps and per-lane placement.
- **Adapters** — `createVirtualizerAdapter`, `ScrollElementLike`, `WindowLike`, `ElementRectPort`, `ResizeObserverPort`, `createElementScrollHost`, `createWindowScrollHost`, `createStaticScrollHost` (SSR/tests).
- **Resize observation** — re-measures only changed items and preserves scroll anchoring to avoid jumps.
- **SSR safety** — `isBrowserEnvironment()` plus the static host make server rendering deterministic.

## API

| Area         | Exports                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| List         | `Virtualizer`, `VirtualItem`, `VirtualizerOptions`, `Range`, `ScrollAlign`                                |
| Grid         | `GridVirtualizer`, `GridItem`, `GridVirtualizerOptions`                                                   |
| Measurements | `FenwickTree`, `LaneMeasurements`, `assignMasonryLanes`                                                   |
| Adapters     | `createVirtualizerAdapter`, `createElementScrollHost`, `createWindowScrollHost`, `createStaticScrollHost` |
| Ports        | `ScrollElementLike`, `WindowLike`, `ElementRectPort`, `ResizeObserverPort`                                |

## Usage

```ts
import { Virtualizer, createStaticScrollHost } from "@zyraxon-ai/own-virtual"

const host = createStaticScrollHost({ scrollTop: 0, viewportHeight: 600, scrollHeight: 20_000 })
const virtualizer = new Virtualizer({ count: 1000, estimateSize: (i) => 24, overscan: 6, host })
for (const item of virtualizer.getVirtualItems()) {
  renderRow(item.index, item.start) // item.size / item.end are exact
}
```

## Design notes

- Fenwick tree keeps measurement updates O(log n) instead of O(n) reflows.
- Scroll anchoring preserves the first visible item when heights above it change.
- Adapters isolate DOM globals, so the engine runs headless in tests and SSR.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 22 tests / 76 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
