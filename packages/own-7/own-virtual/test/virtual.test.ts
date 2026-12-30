// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  FenwickTree,
  GridVirtualizer,
  LaneMeasurements,
  Virtualizer,
  assignMasonryLanes,
  createElementScrollHost,
  createStaticScrollHost,
  createVirtualizerAdapter,
  createWindowScrollHost,
  isBrowserEnvironment,
} from "../src/index.ts"

describe("FenwickTree", () => {
  test("prefix sums and point updates", () => {
    const tree = new FenwickTree(5)
    tree.rebuild([10, 20, 30, 40, 50])
    expect(tree.total()).toBe(150)
    expect(tree.prefixSum(0)).toBe(0)
    expect(tree.prefixSum(2)).toBe(30)
    expect(tree.prefixSum(5)).toBe(150)
    tree.set(1, 5)
    expect(tree.prefixSum(2)).toBe(15)
    expect(tree.total()).toBe(135)
    tree.add(4, 10)
    expect(tree.get(4)).toBe(60)
    expect(tree.toArray()).toEqual([10, 5, 30, 40, 60])
  })

  test("findIndex locates the item at an offset", () => {
    const tree = new FenwickTree(4)
    tree.rebuild([100, 100, 100, 100])
    expect(tree.findIndex(0)).toBe(0)
    expect(tree.findIndex(99)).toBe(0)
    expect(tree.findIndex(100)).toBe(1)
    expect(tree.findIndex(250)).toBe(2)
    expect(tree.findIndex(10_000)).toBe(3)
    expect(new FenwickTree(0).findIndex(0)).toBe(-1)
  })

  test("out of range writes are ignored", () => {
    const tree = new FenwickTree(2)
    tree.set(5, 10)
    tree.add(-1, 10)
    expect(tree.total()).toBe(0)
  })
})

describe("Virtualizer", () => {
  const make = (count = 100, size = 50) =>
    new Virtualizer({ count, estimateSize: () => size, viewportSize: 200, overscan: 1 })

  test("computes total size and visible range", () => {
    const virtualizer = make()
    expect(virtualizer.getTotalSize()).toBe(5000)
    virtualizer.setScrollOffset(500)
    const range = virtualizer.getRange()
    expect(range.startIndex).toBe(10)
    expect(range.endIndex).toBe(14)
    expect(range.overscanStartIndex).toBe(9)
    expect(range.overscanEndIndex).toBe(15)
  })

  test("produces virtual items with keys and offsets", () => {
    const virtualizer = new Virtualizer({
      count: 3,
      estimateSize: () => 100,
      viewportSize: 100,
      paddingStart: 20,
      getItemKey: (index) => `item-${index}`,
    })
    const items = virtualizer.getVirtualItems()
    expect(items[0]).toEqual({ index: 0, key: "item-0", start: 20, end: 120, size: 100, lane: 0 })
    expect(items[1]!.start).toBe(120)
  })

  test("clamps scroll offset to the scrollable range", () => {
    const virtualizer = make(10, 50)
    virtualizer.setScrollOffset(-100)
    expect(virtualizer.getScrollOffset()).toBe(0)
    virtualizer.setScrollOffset(10_000)
    expect(virtualizer.getScrollOffset()).toBe(300)
  })

  test("measures items and shifts later offsets", () => {
    const virtualizer = make(10, 50)
    expect(virtualizer.getTotalSize()).toBe(500)
    virtualizer.measureItem(0, 150)
    expect(virtualizer.getTotalSize()).toBe(600)
    expect(virtualizer.offsetOf(1)).toBe(150)
    expect(virtualizer.measureItem(0, 150)).toBe(0)
    expect(virtualizer.measureItem(99, 10)).toBe(0)
  })

  test("anchors scroll when earlier items are measured", () => {
    const virtualizer = new Virtualizer({ count: 100, estimateSize: () => 50, viewportSize: 200, anchorToStart: true })
    virtualizer.setScrollOffset(500)
    const adjustments: number[] = []
    virtualizer.onScrollAdjustment((delta) => adjustments.push(delta))
    virtualizer.measureItem(2, 100)
    expect(adjustments).toEqual([50])
    expect(virtualizer.getScrollOffset()).toBe(550)
  })

  test("does not anchor when the measured item is visible", () => {
    const virtualizer = new Virtualizer({ count: 100, estimateSize: () => 50, viewportSize: 200, anchorToStart: true })
    virtualizer.setScrollOffset(500)
    const adjustments: number[] = []
    virtualizer.onScrollAdjustment((delta) => adjustments.push(delta))
    virtualizer.measureItem(20, 80)
    expect(adjustments).toEqual([])
  })

  test("scrollToIndex supports alignments", () => {
    const virtualizer = new Virtualizer({ count: 100, estimateSize: () => 50, viewportSize: 200 })
    expect(virtualizer.scrollToIndex(10, "start")).toBe(500)
    expect(virtualizer.scrollToIndex(10, "end")).toBe(350)
    expect(virtualizer.scrollToIndex(10, "center")).toBe(425)
    virtualizer.setScrollOffset(0)
    expect(virtualizer.scrollToIndex(10, "auto")).toBe(350)
    expect(virtualizer.scrollToIndex(0, "auto")).toBe(0)
  })

  test("indexAtOffset and offsetOf agree", () => {
    const virtualizer = make(10, 50)
    expect(virtualizer.indexAtOffset(120)).toBe(2)
    expect(virtualizer.offsetOf(2)).toBe(100)
  })

  test("supports gaps and padding in offsets", () => {
    const virtualizer = new Virtualizer({
      count: 5,
      estimateSize: () => 10,
      viewportSize: 100,
      gap: 2,
      paddingStart: 5,
    })
    expect(virtualizer.offsetOf(1)).toBe(17)
    expect(virtualizer.getTotalSize()).toBe(5 + 50 + 8)
  })

  test("setOptions rebuilds when the count changes", () => {
    const virtualizer = make(10, 50)
    virtualizer.setOptions({ count: 20 })
    expect(virtualizer.getTotalSize()).toBe(1000)
    virtualizer.setOptions({ count: 0 })
    expect(virtualizer.getRange().endIndex).toBe(-1)
    expect(virtualizer.getVirtualItems()).toEqual([])
  })

  test("notifies subscribers with snapshots", () => {
    const virtualizer = make(10, 50)
    const sizes: number[] = []
    const off = virtualizer.subscribe((snapshot) => sizes.push(snapshot.virtualItems.length))
    virtualizer.setScrollOffset(100)
    expect(sizes.length).toBe(1)
    expect(sizes[0]).toBeGreaterThan(0)
    off()
    virtualizer.setScrollOffset(200)
    expect(sizes.length).toBe(1)
  })

  test("shiftOffset preserves relative position", () => {
    const virtualizer = make(10, 50)
    virtualizer.setScrollOffset(100)
    virtualizer.shiftOffset(50)
    expect(virtualizer.getScrollOffset()).toBe(150)
    virtualizer.reset()
    expect(virtualizer.getTotalSize()).toBe(500)
  })

  test("setViewportSize changes the visible range", () => {
    const virtualizer = make(100, 50)
    virtualizer.setScrollOffset(0)
    expect(virtualizer.getRange().endIndex).toBe(4)
    virtualizer.setViewportSize(400)
    expect(virtualizer.getRange().endIndex).toBe(8)
  })
})

describe("grid and masonry", () => {
  test("grid virtualizer maps rows to items", () => {
    const grid = new GridVirtualizer({ count: 100, columns: 4, estimateSize: () => 40, viewportSize: 120 })
    expect(grid.rowCount).toBe(25)
    expect(grid.getTotalSize()).toBe(1000)
    const items = grid.getVirtualItems()
    expect(items[0]).toMatchObject({ index: 0, row: 0, column: 0 })
    expect(items[4]).toMatchObject({ index: 4, row: 1, column: 0 })
    expect(grid.scrollToIndex(9, "start")).toBe(80)
  })

  test("masonry lane assignment balances heights", () => {
    const { lanes, heights } = assignMasonryLanes([100, 50, 50, 100], 2)
    expect(lanes).toEqual([0, 1, 1, 0])
    expect(heights).toEqual([200, 100])
  })

  test("lane measurements track per-lane totals", () => {
    const lanes = new LaneMeasurements(4, 2, () => 10)
    lanes.setSize(0, 100)
    lanes.setSize(2, 30)
    expect(lanes.laneOf(0)).toBe(0)
    expect(lanes.laneOf(2)).toBe(0)
    expect(lanes.total()).toBe(130)
    expect(lanes.startOf(2)).toBe(100)
  })
})

describe("dom adapters", () => {
  test("static host works without a DOM", () => {
    expect(isBrowserEnvironment()).toBe(false)
    const host = createStaticScrollHost({ offset: 40, viewport: 300 })
    expect(host.getScrollOffset()).toBe(40)
    expect(host.getViewportSize()).toBe(300)
    host.scrollTo(100)
    const off = host.subscribeScroll(() => undefined)
    off()
  })

  test("adapter syncs scroll and size from the host", () => {
    const scrollListeners: Array<(offset: number) => void> = []
    const resizeListeners: Array<(size: number) => void> = []
    let offset = 0
    let viewport = 200
    let scrolledTo = -1
    const host = {
      getScrollOffset: () => offset,
      getViewportSize: () => viewport,
      scrollTo: (next: number) => {
        scrolledTo = next
        offset = next
      },
      subscribeScroll: (listener: (value: number) => void) => {
        scrollListeners.push(listener)
        return () => {
          scrollListeners.splice(scrollListeners.indexOf(listener), 1)
        }
      },
      subscribeResize: (listener: (size: number) => void) => {
        resizeListeners.push(listener)
        return () => {
          resizeListeners.splice(resizeListeners.indexOf(listener), 1)
        }
      },
    }
    const adapter = createVirtualizerAdapter(host, { count: 100, estimateSize: () => 50, anchorToStart: true })
    adapter.start()
    expect(adapter.getSnapshot().range.endIndex).toBe(4)
    adapter.virtualizer.setScrollOffset(100)
    adapter.measure(0, 100)
    expect(scrolledTo).toBe(150)
    viewport = 400
    resizeListeners[0]?.(400)
    expect(adapter.getSnapshot().range.endIndex).toBe(10)
    offset = 200
    scrollListeners[0]?.(200)
    expect(adapter.getSnapshot().scrollOffset).toBe(200)
    adapter.stop()
    expect(scrollListeners.length).toBe(0)
    expect(resizeListeners.length).toBe(0)
  })

  test("element and window hosts read scroll state", () => {
    const listeners: Array<() => void> = []
    const element = {
      scrollTop: 120,
      clientHeight: 400,
      addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
      removeEventListener: () => undefined,
    }
    const elementHost = createElementScrollHost(element)
    expect(elementHost.getScrollOffset()).toBe(120)
    expect(elementHost.getViewportSize()).toBe(400)
    elementHost.scrollTo(300)
    expect(element.scrollTop).toBe(300)
    const off = elementHost.subscribeScroll(() => undefined)
    off()

    const win = {
      scrollY: 50,
      innerHeight: 800,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      scrollTo: () => undefined,
    }
    const windowHost = createWindowScrollHost(win)
    expect(windowHost.getScrollOffset()).toBe(50)
    expect(windowHost.getViewportSize()).toBe(800)
  })
})
