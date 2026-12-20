# @zyraxon-ai/own-opentui-spinner

> Own-stack replacement for `opentui-spinner` · zero runtime dependencies · MIT

Spinner presets and animation state that are pure functions of time.

## Highlights
- 12 presets (`dots`, `line`, `arc`, `bounce`, `grow`, …) with per-frame intervals; `frameAt(preset, elapsedMs)` is deterministic, so tests and replays never drift.
- `Spinner` drives `start`/`stop`/`tick`/`render` with `SpinnerState` (`frame`, `elapsed`, `interval`) and an optional status suffix.
- `renderSpinner()` for one-shot frames; custom presets supported.

## Usage
```ts
import { createSpinner } from '@zyraxon-ai/own-opentui-spinner'

const spinner = createSpinner({ preset: 'dots', text: 'indexing' })
spinner.start()
setInterval(() => process.stdout.write(`\r${spinner.render()}`), 80)
```

## Testing

```bash
cd packages/own-9/own-opentui-spinner
bun test
tsc --noEmit -p tsconfig.json
```
