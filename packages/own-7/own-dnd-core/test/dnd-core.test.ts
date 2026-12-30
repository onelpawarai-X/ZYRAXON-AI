// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createManualClock } from "@zyraxon-ai/own-motion-utils"
import {
  AutoScrollController,
  DragAnnouncer,
  DragEngine,
  DroppableRegistry,
  KeyboardSensor,
  PointerSensor,
  applyModifiers,
  applyTransform,
  centerDistance,
  clampTransformToBounds,
  closestCenter,
  closestCorners,
  closestEdge,
  closestRectEdge,
  computeAutoScrollDelta,
  createDragEngine,
  createMemoryLiveRegion,
  detectCollisions,
  distanceToRect,
  dominantAxis,
  edgesOf,
  expandRect,
  intersectionArea,
  intersects,
  pointerProximity,
  pointerWithin,
  rectCenter,
  rectContainsPoint,
  rectIntersection,
  restrictToHorizontalAxis,
  restrictToVerticalAxis,
  restrictToWindowEdges,
  screenReaderInstructions,
  snapToGrid,
  translateRect,
  unionRects,
  withoutActive,
} from "../src/index.ts"

const rect = (left: number, top: number, width = 100, height = 50) => ({ left, top, width, height })

describe("geometry", () => {
  test("rect helpers", () => {
    const a = rect(0, 0)
    expect(rectCenter(a)).toEqual({ x: 50, y: 25 })
    expect(rectContainsPoint(a, { x: 10, y: 10 })).toBe(true)
    expect(rectContainsPoint(a, { x: 200, y: 10 })).toBe(false)
    expect(intersectionArea(a, rect(50, 25))).toBe(50 * 25)
    expect(intersects(a, rect(500, 500))).toBe(false)
    expect(distanceToRect({ x: 200, y: 25 }, a)).toBe(100)
    expect(centerDistance(a, rect(100, 0))).toBe(100)
    expect(translateRect(a, { x: 10, y: 5 })).toEqual(rect(10, 5))
    expect(edgesOf(a)).toEqual({ top: 0, right: 100, bottom: 50, left: 0 })
    expect(expandRect(a, 10)).toEqual({ left: -10, top: -10, width: 120, height: 70 })
  })

  test("closest edge and union", () => {
    expect(closestRectEdge(rect(0, 0), { x: 50, y: 60 }).edge).toBe("bottom")
    expect(closestRectEdge(rect(0, 0), { x: 95, y: 20 }).edge).toBe("right")
    expect(unionRects([rect(0, 0), rect(200, 100)])).toEqual({ left: 0, top: 0, width: 300, height: 150 })
    expect(dominantAxis({ x: 10, y: 2 })).toBe("x")
    expect(dominantAxis({ x: 0, y: 0 })).toBe("none")
  })

  test("applyTransform scales around the origin", () => {
    expect(applyTransform(rect(10, 10), { x: 5, y: -5, scaleX: 2, scaleY: 0.5 })).toEqual({
      left: 15,
      top: 5,
      width: 200,
      height: 25,
    })
  })
})

describe("collision detection", () => {
  const droppables = new Map([
    ["a", rect(0, 0)],
    ["b", rect(200, 0)],
    ["c", rect(400, 0)],
  ])

  test("rectIntersection ranks by overlap ratio", () => {
    const collisions = rectIntersection({ activeRect: rect(0, 0), droppableRects: droppables })
    expect(collisions.map((collision) => collision.id)).toEqual(["a"])
    const overlapping = rectIntersection({ activeRect: rect(50, 0), droppableRects: droppables })
    expect(overlapping[0]!.ratio).toBeCloseTo(0.5, 5)
  })

  test("closestCenter and closestCorners", () => {
    expect(closestCenter({ activeRect: rect(190, 0), droppableRects: droppables })[0]!.id).toBe("b")
    expect(closestCorners({ activeRect: rect(390, 0), droppableRects: droppables })[0]!.id).toBe("c")
  })

  test("pointer strategies", () => {
    expect(
      pointerWithin({ activeRect: rect(0, 0), droppableRects: droppables, pointer: { x: 210, y: 10 } })[0]!.id,
    ).toBe("b")
    expect(
      pointerWithin({ activeRect: rect(0, 0), droppableRects: droppables, pointer: { x: 1000, y: 1000 } }),
    ).toEqual([])
    const proximity = pointerProximity({
      activeRect: rect(0, 0),
      droppableRects: droppables,
      pointer: { x: 250, y: 25 },
    })
    expect(proximity[0]!.id).toBe("b")
  })

  test("closestEdge reports the nearest edge", () => {
    const collisions = closestEdge({ activeRect: rect(0, 0), droppableRects: droppables, pointer: { x: 250, y: 25 } })
    expect(collisions[0]!.edge).toBe("top")
  })

  test("detectCollisions dispatches and filters the active item", () => {
    const collisions = detectCollisions("closestCenter", { activeRect: rect(0, 0), droppableRects: droppables })
    expect(withoutActive(collisions, "a").map((collision) => collision.id)).toEqual(["b", "c"])
    const custom = detectCollisions(() => [{ id: "custom", rect: rect(0, 0), ratio: 1, distance: 0 }], {
      activeRect: rect(0, 0),
      droppableRects: droppables,
    })
    expect(custom[0]!.id).toBe("custom")
  })
})

describe("modifiers", () => {
  const activeRect = rect(10, 10)

  test("axis locks", () => {
    const transform = { x: 50, y: 30, scaleX: 1, scaleY: 1 }
    expect(restrictToVerticalAxis({ transform, activeRect }).x).toBe(0)
    expect(restrictToHorizontalAxis({ transform, activeRect }).y).toBe(0)
  })

  test("grid snapping", () => {
    expect(snapToGrid(10)({ transform: { x: 24, y: 26, scaleX: 1, scaleY: 1 }, activeRect })).toMatchObject({
      x: 20,
      y: 30,
    })
    expect(snapToGrid([20, 5])({ transform: { x: 24, y: 26, scaleX: 1, scaleY: 1 }, activeRect })).toMatchObject({
      x: 20,
      y: 25,
    })
  })

  test("window edges clamp the transformed rect", () => {
    const bounds = rect(0, 0, 200, 100)
    const clamped = restrictToWindowEdges(bounds)({ transform: { x: 500, y: -50, scaleX: 1, scaleY: 1 }, activeRect })
    expect(clamped.x).toBe(90)
    expect(clamped.y).toBe(-10)
    expect(clampTransformToBounds({ x: -100, y: 0, scaleX: 1, scaleY: 1 }, activeRect, bounds).x).toBe(-10)
  })

  test("applyModifiers chains in order", () => {
    const transform = applyModifiers({ x: 24, y: 26, scaleX: 1, scaleY: 1 }, [snapToGrid(10), restrictToVerticalAxis], {
      activeRect,
    })
    expect(transform).toEqual({ x: 0, y: 30, scaleX: 1, scaleY: 1 })
  })
})

describe("sensors", () => {
  test("pointer sensor activates after the distance threshold", () => {
    const clock = createManualClock()
    const calls: string[] = []
    const host = {
      startDrag: (id: string) => calls.push(`start:${id}`),
      moveDrag: (point: { x: number; y: number }) => calls.push(`move:${point.x}`),
      endDrag: () => calls.push("end"),
      cancelDrag: () => calls.push("cancel"),
      getActiveId: () => "card",
    }
    const sensor = new PointerSensor({ host, clock, activationDistance: 5 })
    sensor.pointerDown("card", { x: 0, y: 0 })
    sensor.pointerMove({ x: 2, y: 0 })
    expect(calls).toEqual([])
    sensor.pointerMove({ x: 10, y: 0 })
    expect(calls).toEqual(["start:card", "move:10"])
    sensor.pointerUp({ x: 20, y: 0 })
    expect(calls[calls.length - 1]).toBe("end")
  })

  test("long press activation uses the clock", () => {
    const clock = createManualClock()
    const calls: string[] = []
    const sensor = new PointerSensor({
      host: {
        startDrag: () => calls.push("start"),
        moveDrag: () => calls.push("move"),
        endDrag: () => calls.push("end"),
        cancelDrag: () => calls.push("cancel"),
        getActiveId: () => "x",
      },
      clock,
      activationDelay: 200,
      activationDistance: 0,
    })
    sensor.pointerDown("x", { x: 0, y: 0 })
    clock.advance(100)
    expect(calls).toEqual([])
    clock.advance(150)
    sensor.tick()
    expect(calls).toEqual(["start"])
    sensor.cancel()
    expect(calls[calls.length - 1]).toBe("cancel")
  })

  test("keyboard sensor moves in steps and cancels", () => {
    const moves: Array<{ x: number; y: number }> = []
    const events: string[] = []
    const sensor = new KeyboardSensor({
      host: {
        startDrag: () => events.push("start"),
        moveDrag: (point) => moves.push(point),
        endDrag: () => events.push("end"),
        cancelDrag: () => events.push("cancel"),
        getActiveId: () => "item",
      },
      step: 10,
    })
    expect(sensor.handleKey("ArrowDown", "item").type).toBe("none")
    expect(sensor.handleKey("Enter", "item").type).toBe("start")
    expect(sensor.handleKey("ArrowRight", "item")).toMatchObject({ type: "move", delta: { x: 10, y: 0 } })
    sensor.handleKey("ArrowDown", "item")
    expect(moves[1]).toEqual({ x: 10, y: 10 })
    expect(sensor.handleKey("Enter", "item").type).toBe("end")
    expect(events).toEqual(["start", "end"])
    sensor.handleKey(" ", "item")
    expect(sensor.handleKey("Escape", "item").type).toBe("cancel")
  })
})

describe("auto scroll", () => {
  test("scrolls near the top-left edge", () => {
    const delta = computeAutoScrollDelta({ x: 5, y: 5 }, rect(0, 0, 500, 500), { threshold: 50, maxSpeed: 20 })
    expect(delta.x).toBeLessThan(0)
    expect(delta.y).toBeLessThan(0)
    expect(computeAutoScrollDelta({ x: 250, y: 250 }, rect(0, 0, 500, 500), { threshold: 50 })).toEqual({ x: 0, y: 0 })
    expect(computeAutoScrollDelta({ x: 5, y: 5 }, rect(0, 0, 500, 500), { enabled: false })).toEqual({ x: 0, y: 0 })
  })

  test("controller applies deltas to a scroll port", () => {
    const scrolled: Array<{ x: number; y: number }> = []
    const controller = new AutoScrollController({ threshold: 50, maxSpeed: 10 })
    const delta = controller.apply(
      { scrollBy: (value) => scrolled.push(value) },
      { x: 495, y: 250 },
      rect(0, 0, 500, 500),
    )
    expect(delta.x).toBeGreaterThan(0)
    expect(scrolled.length).toBe(1)
    controller.stop()
    expect(controller.delta).toEqual({ x: 0, y: 0 })
  })
})

describe("announcements", () => {
  test("announcer de-duplicates messages", () => {
    const region = createMemoryLiveRegion()
    const announcer = new DragAnnouncer(region)
    announcer.announce("onDragStart", { activeId: "a", overId: null })
    announcer.announce("onDragStart", { activeId: "a", overId: null })
    expect(region.history.length).toBe(1)
    expect(region.lastMessage).toContain("Picked up")
    announcer.announce("onDragOver", { activeId: "a", overId: "b" })
    expect(region.lastMessage).toContain("droppable area b")
    announcer.announce("onDragCancel", { activeId: "a", overId: null })
    expect(region.lastMessage).toContain("cancelled")
    expect(screenReaderInstructions).toContain("arrow keys")
  })
})

describe("DragEngine", () => {
  const setup = () => {
    const registry = new DroppableRegistry()
    registry.register({ id: "a", rect: rect(0, 0) })
    registry.register({ id: "b", rect: rect(100, 0) })
    registry.register({ id: "c", rect: rect(200, 0) })
    const clock = createManualClock()
    const events: string[] = []
    const engine = createDragEngine({
      registry,
      clock,
      activationDistance: 0,
      collisionStrategy: "closestCenter",
      onDragStart: () => events.push("start"),
      onDragOver: (snapshot) => events.push(`over:${snapshot.overId}`),
      onDragEnd: (snapshot) => events.push(`end:${snapshot.overId}`),
      onDragCancel: () => events.push("cancel"),
    })
    return { registry, engine, events, clock }
  }

  test("runs a full drag with collision updates", () => {
    const { engine, events } = setup()
    engine.pointerDown("a", { x: 10, y: 10 })
    engine.pointerMove({ x: 12, y: 10 })
    expect(engine.snapshot.status).toBe("dragging")
    engine.pointerMove({ x: 110, y: 10 })
    expect(engine.snapshot.overId).toBe("b")
    expect(engine.snapshot.delta).toEqual({ x: 98, y: 0 })
    engine.pointerUp({ x: 210, y: 10 })
    expect(events).toEqual(["start", "over:b", "over:c", "end:c"])
    expect(engine.snapshot.status).toBe("idle")
  })

  test("cancel restores idle state", () => {
    const { engine, events } = setup()
    engine.pointerDown("a", { x: 10, y: 10 })
    engine.pointerMove({ x: 20, y: 10 })
    engine.cancelDrag()
    expect(events).toContain("cancel")
    expect(engine.snapshot.activeId).toBeNull()
  })

  test("programmatic start and modifiers", () => {
    const registry = new DroppableRegistry()
    registry.register({ id: "a", rect: rect(0, 0) })
    registry.register({ id: "b", rect: rect(0, 200) })
    const engine = new DragEngine({ registry, modifiers: [restrictToVerticalAxis], activationDistance: 0 })
    engine.startDrag("a", { x: 0, y: 0 })
    engine.moveDrag({ x: 100, y: 200 })
    expect(engine.snapshot.transform.x).toBe(0)
    expect(engine.snapshot.overId).toBe("b")
    engine.endDrag()
    expect(engine.snapshot.status).toBe("idle")
  })

  test("keyboard dragging through the engine", () => {
    const registry = new DroppableRegistry()
    registry.register({ id: "a", rect: rect(0, 0) })
    registry.register({ id: "b", rect: rect(0, 30) })
    const engine = new DragEngine({ registry, collisionStrategy: "closestCenter" })
    engine.keyboardKey("Enter")
    expect(engine.snapshot.status).toBe("dragging")
    engine.keyboardKey("ArrowDown")
    expect(engine.snapshot.transform.y).toBe(25)
    engine.keyboardKey("Enter")
    expect(engine.snapshot.status).toBe("idle")
  })

  test("auto scroll reports deltas", () => {
    const { engine } = setup()
    const scrolled: Array<{ x: number; y: number }> = []
    engine.pointerDown("a", { x: 5, y: 5 })
    engine.pointerMove({ x: 5, y: 5 })
    const delta = engine.updateAutoScroll(rect(0, 0, 200, 200), { scrollBy: (value) => scrolled.push(value) })
    expect(delta.x).toBeLessThan(0)
    expect(scrolled.length).toBe(1)
  })

  test("registry measure and cleanup", () => {
    const registry = new DroppableRegistry()
    registry.register({ id: "a", rect: rect(0, 0) })
    registry.register({ id: "hidden", rect: rect(0, 0), disabled: true })
    expect(registry.rects().size).toBe(1)
    registry.measure((id) => (id === "a" ? rect(5, 5) : undefined))
    expect(registry.get("a")!.rect.left).toBe(5)
    registry.unregister("a")
    expect(registry.size).toBe(1)
    registry.clear()
    expect(registry.size).toBe(0)
  })
})
