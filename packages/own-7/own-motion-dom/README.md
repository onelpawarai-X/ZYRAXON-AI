# @zyraxon-ai/own-motion-dom

Replaces `motion-dom`. DOM animation engine: motion values, tween/spring/inertia tracks, sequencing, style batching and scroll timelines.

## Features

- **Motion values** — `motionValue` with dependency graph, per-frame batching, `MotionValueListener` subscriptions, `isMotionValue` guards and unit-aware transforms (`px`, `%`, `deg`, `s`).
- **Tracks** — `TweenTrack` (duration/easing/delay, `RepeatType` mirror/reverse/loop), `SpringTrack` (mass/stiffness/damping/velocity), `InertiaTrack` (power/decay/timeConstant with boundary clamping) and `BoundTrack`.
- **Runner** — `createRunner`/`AnimationRunner` with `play`/`pause`/`stop`/`finish`, playback rate, `PlaybackControls` and `AnimationSequence`/`SequenceStep` staged animations.
- **Style engine** — `applyStyle`, `buildStyle`, `styleString`, `parseStyleString`, `classifyProp`, `UNITLESS_PROPS`, `kebabCase`; many per-frame writes collapse into one batched `transform` string.
- **Scroll timeline** — `scrollProgress`, `ScrollTimeline`, `ScrollRange`/`ScrollEdge`, `parallax`, `elementProgress`, `scrollableDistance`, `isAtBottom`, `isAtTop`.
- Injectable `StyleHost`/`ElementGeometry` ports keep the engine headless and SSR-safe.

## API

| Area   | Exports                                                                                    |
| ------ | ------------------------------------------------------------------------------------------ |
| Values | `motionValue`, `MotionValue`, `isMotionValue`, `MotionValueOptions`                        |
| Tracks | `createTrack`, `TweenTrack`, `SpringTrack`, `InertiaTrack`, `BoundTrack`, `RepeatType`     |
| Runner | `createRunner`, `AnimationRunner`, `AnimationSequence`, `PlaybackControls`, `SequenceStep` |
| Style  | `applyStyle`, `buildStyle`, `styleString`, `parseStyleString`, `classifyProp`, `kebabCase` |
| Scroll | `scrollProgress`, `ScrollTimeline`, `resolveScrollRange`, `parallax`, `elementProgress`    |

## Usage

```ts
import { createRunner, createTrack, motionValue } from "@zyraxon-ai/own-motion-dom"

const x = motionValue(0)
const runner = createRunner({
  tracks: [createTrack({ type: "spring", value: x, to: 240, stiffness: 320, damping: 28 })],
  onUpdate: () => render(x.get()),
})
runner.play()
```

## Design notes

- Style writes are batched per frame; transform composition happens once per element.
- Spring integration is analytic, so large dt steps stay stable.
- Scroll listeners are passive and share a single scheduler.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 33 tests / 81 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
