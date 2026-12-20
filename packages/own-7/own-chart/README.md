# @zyraxon-ai/own-chart

Replaces `chart.js`. Chart engine: layout, scales, hit-testing, tooltips, animation interpolation and an accessible SVG renderer.

## Features

- **Model** — `Chart`/`createChart` with types `line`, `area`, `bar`, `scatter`, `bubble`, `pie`, `doughnut`, stacked and grouped bars, index-axis switching, per-dataset colours/dashes/fills and `resize`/`update`/`clone`.
- **Layout** — padding, title, legend (top/bottom/left/right with wrapping) and plot area; axes built on `@zyraxon-ai/own-scale` (linear/log/category, nice domains, tick labels, grid).
- **Geometry** — `linePath` (linear/monotone-cubic), `stepPath`, `areaPath`, `barRect` (grouping/stacking/thickness caps), `pieArcs`/`arcPath` (donut inner radius, pad angle) and `bubbleRadius` (sqrt scaling).
- **Interaction** — `hitTest` for bars, points and arcs (angle+radius test) and `tooltip` payloads; dataset toggling via `toggleDataset`/`setDatasetVisibility`.
- **Animation** — `update` captures the previous data, `setProgress`/`renderData` interpolate values with `easeOutCubic`/`easeInOutQuad` helpers.
- **Accessibility & SSR** — `describe()`/`ariaLabel` summarise series, ranges and totals; `renderChart` emits SVG with `role="img"`, `aria-label`, `<title>`, `<desc>`, legend and per-arc titles, XML-escaped.

## API

| Area        | Exports                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------- |
| Chart       | `Chart`, `createChart`, `ChartConfig`, `ChartData`, `ChartDataset`, `ChartOptions`            |
| Layout      | `ChartLayout`, `AxisLayout`, `LegendItem`, `ChartElement`, `buildAxis`                        |
| Geometry    | `linePath`, `monotoneCubicPath`, `stepPath`, `areaPath`, `barRect`, `pieArcs`, `bubbleRadius` |
| Interaction | `Chart.hitTest`, `Chart.tooltip`, `pointInRect`, `angleWithin`                                |
| Animation   | `interpolateData`, `easeOutCubic`, `easeInOutQuad`                                            |
| Rendering   | `renderChart`, `escapeXml`, `DEFAULT_COLORS`                                                  |

## Usage

```ts
import { Chart, renderChart } from "@zyraxon-ai/own-chart"

const chart = new Chart({
  type: "bar",
  data: { labels: ["Q1", "Q2", "Q3"], datasets: [{ label: "Revenue", data: [12, 19, 8] }] },
  options: { title: { text: "Quarterly revenue" }, legend: { position: "bottom" } },
})
const svg = renderChart(chart) // SSR-safe string
const hit = chart.hitTest({ x: 120, y: 200 }) // { datasetIndex, index, element }
chart.update({ labels: ["Q1", "Q2", "Q3"], datasets: [{ label: "Revenue", data: [15, 22, 11] }] })
chart.setProgress(0.5) // animated frame
```

## Design notes

- Layout and geometry are pure numbers, so charts render identically on server and client.
- Hit-testing reuses the rendering geometry — no duplicate math to drift.
- Generated SVG carries a text description for screen readers and no-JS clients.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 18 tests / 92 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
