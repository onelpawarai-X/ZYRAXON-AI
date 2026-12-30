// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import { setResizeObserverImpl } from '@zyraxon-ai/own-resize-observer'
import { createBounds, intersection, intersects, visibleRatio, type BoundsRect } from '../src/index.ts'

class ManualResizeObserver {
  static last: ManualResizeObserver | null = null
  targets = new Set<unknown>()
  constructor(public callback: (entries: any[]) => void) {
    ManualResizeObserver.last = this
  }
  observe(target: unknown) {
    this.targets.add(target)
  }
  unobserve(target: unknown) {
    this.targets.delete(target)
  }
  disconnect() {
    this.targets.clear()
  }
  emit(target: unknown, width: number, height: number) {
    this.callback([{ target, contentRect: { width, height } }])
  }
}

describe('createBounds', () => {
  test('measures the element and exposes derived values', () => {
    setResizeObserverImpl(null)
    const element = {
      getBoundingClientRect: () => ({ width: 200, height: 100, top: 50, left: 20, right: 220, bottom: 150 }),
    }
    const bounds = createRoot(() => createBounds(element, { watchResize: false }))
    expect(bounds()).toEqual({ width: 200, height: 100, top: 50, left: 20, right: 220, bottom: 150, x: 20, y: 50 })
    expect(bounds.width()).toBe(200)
    expect(bounds.height()).toBe(100)
    expect(bounds.centerX()).toBe(120)
    expect(bounds.centerY()).toBe(100)
    expect(bounds.area()).toBe(20000)
    expect(bounds.isVisible()).toBe(true)
  })

  test('re-measures on resize notifications', () => {
    const Manual = ManualResizeObserver
    setResizeObserverImpl(Manual as any)
    let rect = { width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10 }
    const element = { getBoundingClientRect: () => rect }
    const bounds = createRoot(() => createBounds(element))
    expect(bounds.width()).toBe(10)
    rect = { width: 40, height: 20, top: 5, left: 5, right: 45, bottom: 25 }
    ManualResizeObserver.last!.emit(element, 40, 20)
    expect(bounds.width()).toBe(40)
    expect(bounds.height()).toBe(20)
    expect(bounds.right()).toBe(45)
  })

  test('manual refresh and reactive targets', () => {
    setResizeObserverImpl(null)
    const [size, setSize] = createSignal({ width: 5, height: 5 })
    const element = { getBoundingClientRect: () => ({ ...size(), top: 0, left: 0, right: 5, bottom: 5 }) }
    const bounds = createRoot(() => createBounds(element, { watchResize: false }))
    expect(bounds.width()).toBe(5)
    setSize({ width: 8, height: 9 })
    const refreshed = bounds.refresh()
    expect(refreshed.width).toBe(8)
    expect(bounds.height()).toBe(9)
  })

  test('notifies effects only when the rect actually changes', () => {
    setResizeObserverImpl(null)
    let rect = { width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10 }
    const element = { getBoundingClientRect: () => rect }
    const bounds = createRoot(() => createBounds(element, { watchResize: false }))
    let runs = 0
    createRoot(() => createEffect(() => {
      bounds.width()
      runs++
    }))
    expect(runs).toBe(1)
    bounds.refresh()
    expect(runs).toBe(1)
    rect = { width: 12, height: 10, top: 0, left: 0, right: 12, bottom: 10 }
    bounds.refresh()
    expect(runs).toBe(2)
  })

  test('custom measure functions are honoured', () => {
    const bounds = createRoot(() =>
      createBounds({ id: 1 }, { measure: () => ({ width: 3, height: 4 }), watchResize: false }),
    )
    expect(bounds()).toEqual({ width: 3, height: 4, top: 0, left: 0, right: 3, bottom: 4, x: 0, y: 0 })
  })
})

describe('geometry helpers', () => {
  const a: BoundsRect = { width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10, x: 0, y: 0 }
  const b: BoundsRect = { width: 10, height: 10, top: 5, left: 5, right: 15, bottom: 15, x: 5, y: 5 }
  const c: BoundsRect = { width: 10, height: 10, top: 100, left: 100, right: 110, bottom: 110, x: 100, y: 100 }

  test('intersects', () => {
    expect(intersects(a, b)).toBe(true)
    expect(intersects(a, c)).toBe(false)
  })

  test('intersection', () => {
    expect(intersection(a, b)).toEqual({ width: 5, height: 5, top: 5, left: 5, right: 10, bottom: 10, x: 5, y: 5 })
    expect(intersection(a, c)).toBeNull()
  })

  test('visibleRatio', () => {
    expect(visibleRatio(a, b)).toBe(0.25)
    expect(visibleRatio(a, c)).toBe(0)
  })
})
