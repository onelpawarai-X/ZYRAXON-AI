# @zyraxon-ai/own-progress

> Own-stack replacement for `progress` · zero runtime dependencies · MIT

Progress bars with pure rendering and deterministic timing.

## Highlights
- **Tokens** — `:bar`, `:percent`, `:current`, `:total`, `:elapsed`, `:eta`, `:rate` and `:suffix` in any `format`.
- **Timing** — injectable clock, exponentially smoothed rate (`smoothing`), ETA and duration formatting (`mm:ss` / `h:mm:ss`).
- **Multi-bar** — `MultiBar` renders one line per task and aggregates `overall()` progress.
- **Streaming** — `StreamProgress` throttles writes and emits a final newline on completion.
- **Metrics** — `renders`, `ticks` and `resets`.

## Usage
```ts
import { createProgress } from '@zyraxon-ai/own-progress'

const bar = createProgress({ total: files.length, format: ':bar :percent :eta' })
for (const file of files) {
  await process(file)
  bar.tick()
}
console.log(bar.render())
```

## Testing

```bash
cd packages/own-9/own-progress
bun test
tsc --noEmit -p tsconfig.json
```
