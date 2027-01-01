// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  SortableEngine,
  closestCenterStrategy,
  closestCornersStrategy,
  createSortableEngine,
  gridSortingStrategy,
  horizontalListSortingStrategy,
  rectIntersectionStrategy,
  resolveStrategy,
  sortableStyle,
  verticalListSortingStrategy,
} from "../src/index.ts"

const rect = (left: number, top: number, width = 100, height = 40) => ({ left, top, width, height })

const makeRects = (count: number, axis: "vertical" | "horizontal" = "vertical") => {
  const rects = new Map<string, ReturnType<typeof rect>>()
  for (let i = 0; i < count; i++) {
    rects.set(`item-${i}`, axis === "vertical" ? rect(0, i * 40) : rect(i * 100, 0))
  }
  return rects
}

describe("layout strategies", () => {
  const items = ["item-0", "item-1", "item-2", "item-3"]

  test("vertical strategy shifts the affected range", () => {
    const transforms = verticalListSortingStrategy({
      items,
      activeIndex: 0,
      overIndex: 2,
      rects: makeRects(4),
      axis: "vertical",
      gap: 0,
      columns: 1,
    })
    expect(transforms.get("item-1")).toMatchObject({ y: -40 })
    expect(transforms.get("item-2")).toMatchObject({ y: -40 })
    expect(transforms.get("item-3")).toMatchObject({ y: 0 })
  })

  test("horizontal strategy shifts on the x axis", () => {
    const transforms = horizontalListSortingStrategy({
      items,
      activeIndex: 3,
      overIndex: 1,
      rects: makeRects(4, "horizontal"),
      axis: "horizontal",
      gap: 0,
      columns: 1,
    })
    expect(transforms.get("item-1")).toMatchObject({ x: 100 })
    expect(transforms.get("item-2")).toMatchObject({ x: 100 })
    expect(transforms.get("item-0")).toMatchObject({ x: 0 })
  })

  test("gap is included in the step", () => {
    const transforms = verticalListSortingStrategy({
      items,
      activeIndex: 0,
      overIndex: 1,
      rects: makeRects(4),
      axis: "vertical",
      gap: 10,
      columns: 1,
    })
    expect(transforms.get("item-1")).toMatchObject({ y: -50 })
  })

  test("grid strategy uses cell deltas", () => {
    const rects = new Map([
      ["item-0", rect(0, 0)],
      ["item-1", rect(100, 0)],
      ["item-2", rect(0, 40)],
      ["item-3", rect(100, 40)],
    ])
    const transforms = gridSortingStrategy({
      items,
      activeIndex: 0,
      overIndex: 3,
      rects,
      axis: "vertical",
      gap: 0,
      columns: 2,
    })
    expect(transforms.get("item-1")).toMatchObject({ x: -100, y: -40 })
    expect(transforms.get("item-2")).toMatchObject({ x: -100, y: -40 })
  })

  test("collision based strategies pick the nearest target", () => {
    const rects = makeRects(4)
    const activeRect = rect(0, 0)
    const args = { items, activeIndex: 0, overIndex: 0, rects, axis: "vertical" as const, gap: 0, columns: 1 }
    expect(
      closestCenterStrategy()({ ...args, rects: new Map([...rects, ["item-0", activeRect]]) }).get("item-1"),
    ).toMatchObject({ y: -40 })
    expect(
      closestCornersStrategy()({ ...args, rects: new Map([...rects, ["item-0", activeRect]]) }).get("item-1"),
    ).toMatchObject({ y: -40 })
    const overlapping = new Map([...rects, ["item-0", rect(0, 30)]])
    expect(rectIntersectionStrategy()({ ...args, rects: overlapping }).get("item-1")).toMatchObject({ y: -40 })
    expect(closestCenterStrategy()({ ...args, rects: new Map() })).toEqual(new Map())
  })

  test("resolveStrategy maps names", () => {
    expect(resolveStrategy("vertical")).toBe(verticalListSortingStrategy)
    expect(resolveStrategy("horizontal")).toBe(horizontalListSortingStrategy)
    expect(resolveStrategy("grid")).toBe(gridSortingStrategy)
    expect(resolveStrategy("closestCenter")).toBeFunction()
  })
})

describe("SortableEngine", () => {
  const setup = () => {
    const engine = createSortableEngine({ items: ["a", "b", "c", "d"], strategy: "vertical" })
    engine.setRects(
      new Map([
        ["a", rect(0, 0)],
        ["b", rect(0, 40)],
        ["c", rect(0, 80)],
        ["d", rect(0, 120)],
      ]),
    )
    return engine
  }

  test("start and over compute transforms and projected order", () => {
    const engine = setup()
    const snapshots: string[] = []
    engine.subscribe((snapshot) => snapshots.push(snapshot.phase))
    engine.start("a")
    expect(engine.snapshot.phase).toBe("dragging")
    engine.over("c")
    expect(engine.snapshot.transforms.get("b")).toMatchObject({ y: -40 })
    expect(engine.projectedOrder()).toEqual(["b", "c", "a", "d"])
    expect(engine.snapshot.order).toEqual(["b", "c", "a", "d"])
    expect(snapshots.length).toBeGreaterThan(1)
  })

  test("end commits the new order", () => {
    const engine = setup()
    engine.start("a")
    engine.over("c")
    const result = engine.end()
    expect(result.moved).toBe(true)
    expect(result.order).toEqual(["b", "c", "a", "d"])
    expect(engine.itemIds).toEqual(["b", "c", "a", "d"])
    expect(engine.snapshot.phase).toBe("idle")
  })

  test("dropping on itself keeps the order", () => {
    const engine = setup()
    engine.start("b")
    engine.over("b")
    const result = engine.end()
    expect(result.moved).toBe(false)
    expect(result.order).toEqual(["a", "b", "c", "d"])
  })

  test("cancel restores idle without reordering", () => {
    const engine = setup()
    engine.start("a")
    engine.over("d")
    engine.cancel()
    expect(engine.itemIds).toEqual(["a", "b", "c", "d"])
    expect(engine.snapshot.activeId).toBeNull()
  })

  test("ignores unknown ids and inactive moves", () => {
    const engine = setup()
    engine.over("c")
    expect(engine.snapshot.overId).toBeNull()
    engine.start("missing")
    expect(engine.snapshot.phase).toBe("idle")
    engine.start("a")
    engine.over("missing")
    expect(engine.snapshot.overId).toBe("a")
  })

  test("neighbors and animation", () => {
    const engine = setup()
    expect(engine.neighbors("b")).toEqual({ previous: "a", next: "c", index: 1 })
    expect(engine.neighbors("missing")).toEqual({ previous: null, next: null, index: -1 })
    engine.start("a")
    engine.over("c")
    const animation = engine.animationFor("c")
    expect(animation.duration).toBeGreaterThanOrEqual(120)
    expect(animation.easing).toContain("cubic-bezier")
  })

  test("setItems and setStrategy recompute", () => {
    const engine = setup()
    engine.setItems(["x", "y"])
    expect(engine.itemIds).toEqual(["x", "y"])
    engine.setStrategy("grid")
    engine.setRects(
      new Map([
        ["x", rect(0, 0)],
        ["y", rect(0, 40)],
      ]),
    )
    engine.start("x")
    engine.over("y")
    expect(engine.snapshot.transforms.get("y")).toMatchObject({ y: -40 })
  })

  test("horizontal engine uses x offsets", () => {
    const engine = new SortableEngine({ items: ["a", "b", "c"], axis: "horizontal" })
    engine.setRects(
      new Map([
        ["a", rect(0, 0)],
        ["b", rect(100, 0)],
        ["c", rect(200, 0)],
      ]),
    )
    engine.start("a")
    engine.over("c")
    expect(engine.snapshot.transforms.get("b")).toMatchObject({ x: -100 })
    expect(sortableStyle(engine.snapshot.transforms.get("b")).transform).toContain("translate3d(-100px")
  })
})
