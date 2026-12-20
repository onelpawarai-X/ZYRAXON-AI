# @zyraxon-ai/own-window-state

**Window geometry persistence** — replaces `electron-window-state`.

Persists window bounds, maximised/fullscreen state and the owning display, revalidating against connected displays.

## Highlights

- Restores bounds, maximise and fullscreen state per window
- Clamps off-screen windows to the nearest work area
- Debounced saves that coalesce rapid move/resize events
- Revalidation after monitor or resolution changes

## Usage

```ts
import { createWindowState } from '@zyraxon-ai/own-window-state'

const state = createWindowState({
  file: join(app.getPath('userData'), 'window-state.json'),
  defaultWidth: 1280,
  defaultHeight: 800,
  displays: () => screen.getAllDisplays(),
})
state.track(window)
screen.on('display-removed', () => state.revalidate())
```

## API

`WindowStateKeeper` (`track`, `unmanage`, `schedule`, `capture`, `save`, `revalidate`), `createWindowState`, `clampToDisplay`, `nearestDisplay`, `isVisibleOn`.

## Design notes

- A window must overlap a work area by at least 100×100 to be considered visible.
- Corrupt state files fall back to defaults instead of failing startup.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
