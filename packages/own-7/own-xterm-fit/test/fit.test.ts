// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  FitAddon,
  computeScrollbarWidth,
  createFitAddon,
  debounce,
  estimateCellFromFont,
  measureCell,
  normalizePadding,
  proposeDimensions,
} from "../src/index.ts"

const createPort = (container: { width: number; height: number }, cell = { width: 8, height: 16 }) => {
  const sizes: Array<{ cols: number; rows: number }> = []
  return {
    sizes,
    port: {
      getContainerSize: () => container,
      getCellSize: () => cell,
      resize: (cols: number, rows: number) => sizes.push({ cols, rows }),
    },
  }
}

describe("proposeDimensions", () => {
  test("fits whole cells", () => {
    expect(proposeDimensions({ container: { width: 800, height: 400 }, cell: { width: 8, height: 16 } })).toEqual({
      cols: 100,
      rows: 25,
    })
    expect(proposeDimensions({ container: { width: 803, height: 407 }, cell: { width: 8, height: 16 } })).toEqual({
      cols: 100,
      rows: 25,
    })
  })

  test("accounts for padding and scrollbar", () => {
    const result = proposeDimensions({
      container: { width: 800, height: 400 },
      cell: { width: 8, height: 16 },
      padding: { left: 8, right: 8, top: 16, bottom: 16 },
      scrollbarWidth: 12,
    })
    expect(result.cols).toBe(96)
    expect(result.rows).toBe(23)
    expect(normalizePadding(4)).toEqual({ top: 4, right: 4, bottom: 4, left: 4 })
  })

  test("respects minimum and maximum bounds", () => {
    expect(proposeDimensions({ container: { width: 4, height: 4 }, cell: { width: 8, height: 16 } })).toEqual({
      cols: 2,
      rows: 1,
    })
    expect(
      proposeDimensions({
        container: { width: 800, height: 400 },
        cell: { width: 8, height: 16 },
        maxCols: 40,
        maxRows: 10,
      }),
    ).toEqual({ cols: 40, rows: 10 })
    expect(
      proposeDimensions({ container: { width: 0, height: 0 }, cell: { width: 0, height: 0 }, minCols: 5, minRows: 3 }),
    ).toEqual({ cols: 5, rows: 3 })
  })
})

describe("cell measurement", () => {
  test("uses the measure port when available", () => {
    const cell = measureCell({ measureText: () => ({ width: 7.5, height: 15 }) }, { font: "13px mono" })
    expect(cell).toEqual({ width: 7.5, height: 15 })
  })

  test("falls back to estimates when measurement fails", () => {
    const cell = measureCell(
      { measureText: () => ({ width: 0 }) },
      { font: "16px mono", fallback: { width: 9, height: 20 } },
    )
    expect(cell).toEqual({ width: 9, height: 20 })
    const thrown = measureCell(
      {
        measureText: () => {
          throw new Error("no canvas")
        },
      },
      { font: "16px mono" },
    )
    expect(thrown.width).toBeCloseTo(9.6, 5)
    expect(thrown.height).toBe(22)
    expect(measureCell(null, { fallback: { width: 1, height: 2 } })).toEqual({ width: 1, height: 2 })
    expect(estimateCellFromFont({ fontSize: 10, charWidthRatio: 0.5, lineHeightRatio: 1.2 })).toEqual({
      width: 5,
      height: 12,
    })
  })

  test("scrollbar width", () => {
    expect(computeScrollbarWidth({ offsetWidth: 100, clientWidth: 88 })).toBe(12)
    expect(computeScrollbarWidth({ offsetWidth: 100, clientWidth: 100 })).toBe(0)
    expect(computeScrollbarWidth(null, 7)).toBe(7)
  })
})

describe("FitAddon", () => {
  test("fits and reports changes", () => {
    const { port, sizes } = createPort({ width: 800, height: 400 })
    const addon = new FitAddon()
    addon.attach(port)
    const first = addon.fit()
    expect(first).toMatchObject({ cols: 100, rows: 25, changed: true })
    expect(sizes).toEqual([{ cols: 100, rows: 25 }])
    const second = addon.fit()
    expect(second.changed).toBe(false)
    expect(sizes.length).toBe(1)
    expect(addon.lastDimensions).toEqual({ cols: 100, rows: 25 })
  })

  test("throws when unattached and reports null proposal", () => {
    const addon = new FitAddon()
    expect(addon.propose()).toBeNull()
    expect(() => addon.fit()).toThrow()
    addon.detach()
  })

  test("onlyWhenChanged false always resizes", () => {
    const { port, sizes } = createPort({ width: 80, height: 32 })
    const addon = createFitAddon({ onlyWhenChanged: false })
    addon.attach(port)
    addon.fit()
    addon.fit()
    expect(sizes.length).toBe(2)
  })

  test("observes resize events with debounce", async () => {
    const { port, sizes } = createPort({ width: 800, height: 400 })
    const addon = new FitAddon({ debounceMs: 5 })
    addon.attach(port)
    let callback: (() => void) | null = null
    let disconnected = false
    addon.observe({ observe: (cb) => (callback = cb), disconnect: () => (disconnected = true) })
    callback!()
    callback!()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(sizes.length).toBe(1)
    addon.disconnect()
    expect(disconnected).toBe(true)
    addon.dispose()
  })

  test("min and max bounds propagate", () => {
    const { port } = createPort({ width: 800, height: 400 })
    const addon = new FitAddon({ minCols: 120, maxRows: 20 })
    addon.attach(port)
    expect(addon.fit()).toMatchObject({ cols: 120, rows: 20 })
  })
})

describe("debounce", () => {
  test("coalesces calls and supports flush/cancel", async () => {
    let calls = 0
    const fn = debounce(() => calls++, 5)
    fn()
    fn()
    expect(calls).toBe(0)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls).toBe(1)
    fn()
    fn.flush()
    expect(calls).toBe(2)
    fn()
    fn.cancel()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls).toBe(2)
  })
})
