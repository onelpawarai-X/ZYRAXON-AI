// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  SortableContext,
  bindKeyboardEvents,
  bindPointerEvents,
  buildTransform,
  computeSortableTransforms,
  createElementScrollPort,
  draggableAttributes,
  dropAnimation,
  droppableAttributes,
  findScrollableAncestors,
  sortableKeyboardCoordinates,
  sortableTransform,
  type EventLike,
  type EventTargetPort,
} from "../src/index.ts"

const rect = (left: number, top: number, width = 100, height = 40) => ({ left, top, width, height })

describe("attributes", () => {
  test("draggable attributes carry aria state", () => {
    const attributes = draggableAttributes({
      id: "card-1",
      active: true,
      descriptionId: "instructions",
      label: "Card 1",
    })
    expect(attributes.role).toBe("button")
    expect(attributes.tabindex).toBe("0")
    expect(attributes["aria-roledescription"]).toBe("draggable")
    expect(attributes["aria-pressed"]).toBe("true")
    expect(attributes["aria-describedby"]).toBe("instructions")
    expect(attributes["aria-label"]).toBe("Card 1")
    expect(attributes["data-dragging"]).toBe("true")
    expect(draggableAttributes({ id: "x", disabled: true })["aria-disabled"]).toBe("true")
  })

  test("droppable attributes", () => {
    const attributes = droppableAttributes({ id: "column", over: true, label: "Todo" })
    expect(attributes["data-dnd-droppable"]).toBe("column")
    expect(attributes["data-over"]).toBe("true")
    expect(attributes["aria-dropeffect"]).toBe("move")
    expect(attributes["aria-label"]).toBe("Todo")
    expect(droppableAttributes({ id: "x", disabled: true })["aria-dropeffect"]).toBe("none")
  })
})

describe("transforms", () => {
  test("buildTransform serialises translate and scale", () => {
    expect(buildTransform({ x: 10.0004, y: -5, scaleX: 1, scaleY: 1 })).toBe("translate3d(10px, -5px, 0)")
    expect(buildTransform({ x: 0, y: 0, scaleX: 1.5, scaleY: 0.5 })).toBe(
      "translate3d(0px, 0px, 0) scaleX(1.5) scaleY(0.5)",
    )
  })

  test("sortableTransform shifts items in both directions", () => {
    const base = { activeRect: { width: 100, height: 40 }, overRect: { width: 100, height: 40 } }
    expect(sortableTransform({ ...base, index: 2, activeIndex: 0, overIndex: 2 })).toMatchObject({ y: -40 })
    expect(sortableTransform({ ...base, index: 0, activeIndex: 2, overIndex: 0 })).toMatchObject({ y: 40 })
    expect(sortableTransform({ ...base, index: 1, activeIndex: 1, overIndex: 2 })).toMatchObject({ y: 0 })
    expect(sortableTransform({ ...base, index: 1, activeIndex: 0, overIndex: 2, axis: "horizontal" })).toMatchObject({
      x: -100,
      y: 0,
    })
  })

  test("computeSortableTransforms works from measured rects", () => {
    const items = [
      { id: "a", rect: rect(0, 0) },
      { id: "b", rect: rect(0, 40) },
      { id: "c", rect: rect(0, 80) },
    ]
    const transforms = computeSortableTransforms(items, 0, 2)
    expect(transforms.get("b")).toMatchObject({ y: -40 })
    expect(transforms.get("c")).toMatchObject({ y: -40 })
    expect(transforms.get("a")).toMatchObject({ y: 0 })
  })

  test("dropAnimation computes inverse scale", () => {
    const animation = dropAnimation({
      from: { x: 0, y: 0, width: 200, height: 100 },
      to: { x: 20, y: 10, width: 100, height: 50 },
      duration: 150,
    })
    expect(animation.scaleX).toBe(0.5)
    expect(animation.scaleY).toBe(0.5)
    expect(animation.duration).toBe(150)
    expect(animation.keyframes[0]!.transform).toContain("translate3d(20px, 10px, 0)")
    expect(animation.keyframes[1]!.transform).toContain("scaleX(1)")
  })
})

describe("event bindings", () => {
  const createTarget = () => {
    const listeners = new Map<string, Array<(event: EventLike) => void>>()
    const target: EventTargetPort = {
      addEventListener(type, listener) {
        const list = listeners.get(type) ?? []
        list.push(listener)
        listeners.set(type, list)
      },
      removeEventListener(type, listener) {
        const list = listeners.get(type) ?? []
        listeners.set(
          type,
          list.filter((entry) => entry !== listener),
        )
      },
      setPointerCapture() {},
      releasePointerCapture() {},
    }
    const emit = (type: string, event: Partial<EventLike>): void => {
      for (const listener of listeners.get(type) ?? []) listener({ clientX: 0, clientY: 0, ...event })
    }
    return { target, emit, listeners }
  }

  test("pointer binding tracks down/move/up and ignores secondary buttons", () => {
    const { target, emit } = createTarget()
    const events: string[] = []
    const dispose = bindPointerEvents({
      target,
      onDown: (point) => events.push(`down:${point.x}`),
      onMove: (point) => events.push(`move:${point.x}`),
      onUp: (point) => events.push(`up:${point.x}`),
      onCancel: () => events.push("cancel"),
    })
    emit("pointerdown", { clientX: 1, clientY: 2, pointerId: 7, button: 2 })
    expect(events).toEqual([])
    emit("pointerdown", { clientX: 1, clientY: 2, pointerId: 7 })
    emit("pointermove", { clientX: 10, clientY: 2, pointerId: 7 })
    emit("pointermove", { clientX: 20, clientY: 2, pointerId: 8 })
    emit("pointerup", { clientX: 30, clientY: 2, pointerId: 7 })
    emit("pointercancel", {})
    expect(events).toEqual(["down:1", "move:10", "up:30", "cancel"])
    dispose()
    expect(target).toBeDefined()
  })

  test("keyboard binding forwards keys", () => {
    const { target, emit } = createTarget()
    const keys: string[] = []
    const dispose = bindKeyboardEvents({ target, onKey: (key) => keys.push(key) })
    emit("keydown", { key: "ArrowDown" })
    emit("keydown", {})
    expect(keys).toEqual(["ArrowDown"])
    dispose()
  })
})

describe("sortable context", () => {
  test("computes transforms for a vertical list", () => {
    const context = new SortableContext({ items: ["a", "b", "c", "d"], strategy: "vertical" })
    for (const [index, id] of context.itemIds.entries()) context.measure(id, rect(0, index * 50, 100, 50))
    const transforms = context.getTransforms("a", "c")
    expect(transforms.get("b")).toMatchObject({ y: -50 })
    expect(transforms.get("c")).toMatchObject({ y: -50 })
    expect(transforms.get("d")).toMatchObject({ y: 0 })
  })

  test("reorders and reports ranges", () => {
    const context = new SortableContext({ items: ["a", "b", "c"] })
    expect(context.rangeBetween("a", "c")).toEqual(["a", "b", "c"])
    expect(context.move("c", "a")).toEqual(["c", "a", "b"])
    expect(context.indexOf("b")).toBe(2)
    expect(context.itemAt(0)).toBe("c")
  })

  test("grid transforms use both axes", () => {
    const context = new SortableContext({ items: ["a", "b", "c", "d"], strategy: "grid", columns: 2 })
    context.measure("a", rect(0, 0))
    context.measure("d", rect(100, 40))
    const transforms = context.getTransforms("a", "d")
    expect(transforms.get("b")).toMatchObject({ x: -100, y: -40 })
    expect(transforms.get("c")).toMatchObject({ x: -100, y: -40 })
  })

  test("keyboard navigation clamps to bounds", () => {
    const context = new SortableContext({ items: ["a", "b", "c", "d"], strategy: "grid", columns: 2 })
    expect(context.nextIndex(0, "ArrowRight")).toBe(1)
    expect(context.nextIndex(0, "ArrowDown")).toBe(2)
    expect(context.nextIndex(3, "ArrowDown")).toBe(3)
    expect(context.nextIndex(0, "ArrowUp")).toBe(0)
    expect(context.nextIndex(0, "Enter")).toBe(0)
    context.measure("a", rect(0, 0, 100, 40))
    expect(sortableKeyboardCoordinates(context, "a", "ArrowDown")).toEqual({ x: 0, y: 80 })
    expect(sortableKeyboardCoordinates(context, "missing", "ArrowDown")).toEqual({ x: 0, y: 0 })
  })
})

describe("scroll helpers", () => {
  test("finds scrollable ancestors", () => {
    const styles: Record<string, { overflowY: string; overflowX: string }> = {
      outer: { overflowY: "auto", overflowX: "visible" },
      inner: { overflowY: "visible", overflowX: "visible" },
    }
    const outer = { parentElement: null }
    const inner = { parentElement: outer }
    const leaf = { parentElement: inner }
    const ancestors = findScrollableAncestors(leaf, {
      getComputedStyle: (element) =>
        styles[(element as { id?: string }).id ?? ""] ?? { overflowY: "visible", overflowX: "visible" },
    })
    expect(ancestors.length).toBe(0)
    const named = { id: "inner", parentElement: { id: "outer", parentElement: null } }
    const found = findScrollableAncestors(named, {
      getComputedStyle: (element) =>
        styles[(element as { id?: string }).id ?? ""] ?? { overflowY: "visible", overflowX: "visible" },
    })
    expect(found.length).toBe(1)
  })

  test("element scroll port delegates to scrollBy", () => {
    const calls: Array<{ top?: number; left?: number }> = []
    const element = {
      scrollTop: 0,
      scrollLeft: 0,
      scrollBy: (options: { top?: number; left?: number }) => calls.push(options),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }
    createElementScrollPort(element).scrollBy({ x: 5, y: 10 })
    expect(calls).toEqual([{ top: 10, left: 5 }])
  })
})
