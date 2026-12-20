# own-obs-progress

> Replaces `progress` · `@zyraxon-ai/own-obs-progress` · MIT · zero runtime dependencies

Progress bars for TUIs and streams: pure rendering, injected timing, EMA throughput, throttled writes and multi-bar aggregation.

## API

- `new ProgressBar(options)` — `total`, `format`, `width`, `stream`, `now`, `smoothing` and completion callbacks
- `bar.update(n)` / `bar.tick()` / `bar.render()` — advance and redraw; rendering is pure and snapshot-testable
- `new MultiBar()` — aggregate several bars into one snapshot with combined rate and ETA
- `ProgressStream` — throttled writer that only emits when the rendered line changes

## Usage

```ts
import { ProgressBar } from '@zyraxon-ai/own-obs-progress'

const bar = new ProgressBar({ total: 100, format: '{bar} {percent}% {rate}/s eta {eta}' })
for (const file of files) {
  await process(file)
  bar.tick()
}
bar.render()
```

## Notes

- `render()` returns the line plus a snapshot (`percent`, `elapsed`, `rate`, `eta`) so tests never depend on wall-clock time.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
