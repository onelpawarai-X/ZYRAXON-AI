// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createDndContext, dragOverlayState, reorderOnDrop } from "../src/index.ts"

const rect = (left: number, top: number, width = 100, height = 40) => ({ left, top, width, height })

describe("createDndContext", () => {
  test("draggable handles track drag state", () => {
    const context = createDndContext({ activationDistance: 0 })
    const card = context.draggable("card", { rect: rect(0, 0) })
    context.droppable("slot", { rect: rect(200, 0) })
    expect(card.attributes["data-dnd-id"]).toBe("card")
    expect(card.isDragging).toBe(false)
    card.begin({ x: 0, y: 0 })
    expect(card.isDragging).toBe(true)
    expect(card.style.transform).toContain("translate3d")
    context.engine.moveDrag({ x: 220, y: 0 })
    expect(card.transform.x).toBe(219)
    card.end({ x: 220, y: 0 })
    expect(card.isDragging).toBe(false)
    context.destroy()
  })

  test("droppable handles report hover state", () => {
    const context = createDndContext({ activationDistance: 0 })
    context.draggable("card", { rect: rect(0, 0) })
    const slot = context.droppable("slot", { rect: rect(100, 0) })
    context.engine.pointerDown("card", { x: 0, y: 0 })
    context.engine.pointerMove({ x: 110, y: 0 })
    expect(slot.isOver).toBe(true)
    expect(slot.attributes["data-over"]).toBe("true")
    slot.dispose()
    expect(context.registry.get("slot")).toBeUndefined()
    context.destroy()
  })

  test("sortable list exposes transforms and reorders", () => {
    const context = createDndContext({ activationDistance: 0, strategy: "vertical" })
    const sortable = context.sortable({ items: ["a", "b", "c"] })
    for (const [index, id] of sortable.items.entries()) {
      context.draggable(id, { rect: rect(0, index * 40) })
    }
    const rects = new Map([
      ["a", rect(0, 0)],
      ["b", rect(0, 40)],
      ["c", rect(0, 80)],
    ])
    sortable.setRects(rects)
    context.engine.pointerDown("a", { x: 0, y: 0 })
    context.engine.pointerMove({ x: 0, y: 50 })
    const transforms = sortable.transforms
    expect(transforms.get("b")).toMatchObject({ y: -40 })
    expect(sortable.styleFor("b").transform).toContain("-40")
    const reordered = sortable.move("a", "b")
    expect(reordered).toEqual(["b", "a", "c"])
    sortable.setItems(["x", "y"])
    expect(sortable.items).toEqual(["x", "y"])
    context.destroy()
  })

  test("reorderOnDrop and overlay state", () => {
    expect(reorderOnDrop(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"])
    expect(reorderOnDrop(["a"], null, "a")).toEqual(["a"])
    expect(reorderOnDrop(["a", "b"], "a", "a")).toEqual(["a", "b"])
    expect(reorderOnDrop(["a", "b"], "missing", "b")).toEqual(["a", "b"])
    const context = createDndContext({ activationDistance: 0 })
    context.draggable("a", { rect: rect(0, 0) })
    context.engine.pointerDown("a", { x: 0, y: 0 })
    context.engine.pointerMove({ x: 10, y: 10 })
    const overlay = dragOverlayState(context.snapshot())
    expect(overlay.visible).toBe(true)
    expect(overlay.activeId).toBe("a")
    expect(overlay.style["pointer-events"]).toBe("none")
    context.engine.pointerUp()
    expect(dragOverlayState(context.snapshot()).visible).toBe(false)
    context.destroy()
  })

  test("subscribe receives drag snapshots", () => {
    const context = createDndContext({ activationDistance: 0 })
    context.draggable("a", { rect: rect(0, 0) })
    const statuses: string[] = []
    const off = context.subscribe((snapshot) => statuses.push(snapshot.status))
    context.engine.pointerDown("a", { x: 0, y: 0 })
    context.engine.pointerMove({ x: 5, y: 5 })
    context.engine.pointerUp()
    expect(statuses).toContain("dragging")
    off()
    context.destroy()
  })
})
