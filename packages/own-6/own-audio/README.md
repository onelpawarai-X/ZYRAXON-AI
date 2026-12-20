# @zyraxon-ai/own-audio

Replaces `@solid-primitives/audio`. Audio playback controller.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- State machine (`idle/loading/ready/playing/paused/ended/error`) over any `HTMLMediaElement`-like object.
- Reactive `currentTime`, `duration`, `progress`, `buffered`, `volume`, `muted`, `playbackRate` and `error`.
- `play/pause/toggle/stop/seek` with clamping, autoplay-rejection handling and an injectable element factory.
- Reactive sources reload the element; listeners detach on dispose.

## Usage

```ts
import { createAudio } from "@zyraxon-ai/own-audio"

const audio = createAudio("track.mp3")
await audio.play()
audio.seek(30)
audio.progress() // 0..1
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
