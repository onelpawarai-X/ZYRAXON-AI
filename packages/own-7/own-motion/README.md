# @zyraxon-ai/own-motion

Replaces `motion`. Declarative animation API: variants, orchestration, gestures, presence/exit, in-view and FLIP layout animations.

## Features

- **Variants** — `Variant`/`Variants`, label inheritance (`inheritVariant`), `planVariantAnimation`, `variantTargetValues`, `resolveVariant` and `VariantPlanStep` sequences so parent/child variants compose.
- **Orchestration** — `resolveOrchestration`, `stagger`, `scheduleChildren`, `delayChildren` and `animationDurationOf` derive sequence timing from the resolved transition graph.
- **Gestures** — `DragRecognizer` (axis lock, `DragBounds`, `constrainPoint`, `rubberband`, `projectInertia`, `snapPoint`, `snapToGrid`, `resolveDragBounds`) and `HoverPressRecognizer`, both fed by plain `PointerSample`s.
- **Presence** — `PresenceManager` with `PresenceMode` (`sync`/`wait`/`popLayout`), `planExit`, `ExitAnimationPlan` and `PresenceUpdate` so exit animations complete before unmount.
- **In-view** — `createInView` over an injectable `ObserverPort`/`IntersectionEntry` with root margin, threshold, `once` and `InViewHandle` lifecycle.
- **Layout animations** — `measureFlip`, `flipStyle`, `hasLayoutChanged`, `SharedLayoutTracker`/`SharedLayoutSnapshot`, `suggestLayoutDuration` for FLIP transitions.
- **Config** — `createMotionConfig`/`MotionConfig` with reduced-motion handling, `mergeTransitions`/`resolveTransition`, `KeyframeSet`/`KeyframeObject` and `animate` targets.

## API

| Area          | Exports                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Variants      | `resolveVariant`, `planVariantAnimation`, `inheritVariant`, `variantTargetValues`, `Variant`             |
| Orchestration | `resolveOrchestration`, `stagger`, `scheduleChildren`, `animationDurationOf`                             |
| Gestures      | `DragRecognizer`, `HoverPressRecognizer`, `constrainPoint`, `rubberband`, `projectInertia`, `snapToGrid` |
| Presence      | `PresenceManager`, `planExit`, `PresenceMode`, `PresenceUpdate`                                          |
| In-view       | `createInView`, `InViewOptions`, `InViewHandle`                                                          |
| Layout        | `measureFlip`, `flipStyle`, `SharedLayoutTracker`, `suggestLayoutDuration`                               |
| Config        | `createMotionConfig`, `resolveTransition`, `mergeTransitions`, `KeyframeSet`, `animate`                  |

## Usage

```ts
import { resolveVariant, planVariantAnimation, PresenceManager, createInView } from "@zyraxon-ai/own-motion"

const resolved = resolveVariant({ variants: { hidden: { opacity: 0 }, visible: { opacity: 1 } } }, "visible", "hidden")
const plan = planVariantAnimation({ from: "hidden", to: "visible", variants, transition: { duration: 0.3 } })

const presence = new PresenceManager({ mode: "wait", onExitComplete: () => unmount() })
presence.update({ present: false, elementKey: "dialog" })
```

## Design notes

- Gesture and presence logic are pure state machines — identical behaviour on DOM, canvas and native hosts.
- Reduced-motion preference short-circuits plans to zero duration.
- Exit plans are computed before unmount so no layout thrash occurs.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 32 tests / 100 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
