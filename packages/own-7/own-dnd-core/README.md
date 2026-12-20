# @zyraxon-ai/own-dnd-core

Replaces `@dnd-kit/abstract`. Headless drag-and-drop engine: sensors, collision detection, modifiers, auto-scroll, keyboard a11y and announcements.

## Features

- **Engine** — `createDragEngine`/`DragEngine` with `DragSnapshot`/`DragStatus` state machine, droppable registry and sensor lifecycle.
- **Sensors** — `PointerSensor` (activation distance/tolerance) and `KeyboardSensor` (`KeyboardCoordinates`, arrows/space/escape) with `SensorRegistry`/`SensorHost`.
- **Collision detection** — `closestCenter`, `closestCorners`, `closestEdge`, `closestRectEdge`, `pointerWithin`, `pointerProximity`, `rectIntersection`, `rectContainsPoint` plus geometry helpers (`rectFromPoint`, `expandRect`, `intersectionArea`, `unionRects`, `edgesOf`, `dominantAxis`).
- **Modifiers** — `restrictToWindowEdges`, `restrictToRect`, `restrictToHorizontalAxis`/`VerticalAxis`, `snapToGrid`, `createModifier`/`applyModifiers`.
- **Auto-scroll** — `AutoScrollController`/`AutoScrollLoop` with acceleration curves and per-container `ScrollPort` targets.
- **A11y** — `DragAnnouncer`/`DragAnnouncements`/`defaultAnnouncements` and `createMemoryLiveRegion` for pick-up, move and drop announcements.

## API

| Area        | Exports                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------- |
| Engine      | `createDragEngine`, `DragEngine`, `DragSnapshot`, `DroppableRegistry`, `DroppableEntry`  |
| Sensors     | `PointerSensor`, `KeyboardSensor`, `KeyboardCoordinates`, `SensorRegistry`               |
| Collision   | `closestCenter`, `closestCorners`, `closestEdge`, `rectIntersection`, `pointerWithin`    |
| Modifiers   | `restrictToRect`, `restrictToWindowEdges`, `snapToGrid`, `applyModifiers`                |
| Auto-scroll | `AutoScrollController`, `AutoScrollLoop`, `AutoScrollOptions`                            |
| A11y        | `DragAnnouncer`, `defaultAnnouncements`, `createMemoryLiveRegion`, `announcementContext` |

## Usage

```ts
import { createDragEngine, PointerSensor, closestCenter, createMemoryLiveRegion } from "@zyraxon-ai/own-dnd-core"

const liveRegion = createMemoryLiveRegion()
const engine = createDragEngine({
  sensors: [new PointerSensor({ activationDistance: 4 })],
  collision: closestCenter,
  announce: liveRegion.announce,
})
engine.registerDroppable({ id: "column-a", rect: () => ({ x: 0, y: 0, width: 240, height: 600 }) })
engine.start({ activeId: "card-1", pointer: { x: 10, y: 10 } })
```

## Design notes

- Rect and pointer geometry is pure math — the engine is fully testable headlessly.
- Announcements are debounced and coalesced so screen readers are not flooded.
- Auto-scroll runs on a single frame loop shared by all containers.

## Guarantees

- **Zero third-party runtime dependencies** — only Bun/Node built-ins and other `@zyraxon-ai/*` packages.
- **Strictly typed** — `tsgo --noEmit -p tsconfig.json` passes against the shared `@tsconfig/bun` base.
- **Real tests** — `bun test` exercises real code paths; the module under test is never mocked.
- **Behaviour coverage** — 24 tests / 78 assertions in this package.

## Commands

```bash
bun test
tsgo --noEmit -p tsconfig.json
```
