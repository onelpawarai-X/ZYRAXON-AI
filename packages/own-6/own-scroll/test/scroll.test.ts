// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import {
  createScrollBottom,
  createScrollDirection,
  createScrollPosition,
  createScrollProgress,
  scrollTo,
} from '../src/index.ts'

class ScrollContainer extends EventTarget {
  scrollTop = 0
  scrollLeft = 0
  scrollHeight = 1000
  clientHeight = 500
  scrollWidth = 800
  clientWidth = 400
  calls: Array<{ left?: number; top?: number; behavior?: string }> = []
  scrollTo(options: { left?: number; top?: number; behavior?: string }) {
    this.calls.push(options)
    if (options.top !== undefined) this.scrollTop = options.top
    if (options.left !== undefined) this.scrollLeft = options.left
    this.dispatchEvent(new Event('scroll'))
  }
  scrollToPosition(top: number, left = 0) {
    this.scrollTop = top
    this.scrollLeft = left
    this.dispatchEvent(new Event('scroll'))
  }
}

describe('createScrollPosition', () => {
  test('reports position, progress and boundaries', () => {
    const container = new ScrollContainer()
    const state = createRoot(() => createScrollPosition(container))
    expect(state()).toEqual({
      x: 0,
      y: 0,
      progressX: 0,
      progressY: 0,
      direction: null,
      atTop: true,
      atBottom: false,
      atLeft: true,
      atRight: false,
      scrolling: false,
    })
    container.scrollToPosition(250)
    expect(state.y()).toBe(250)
    expect(state.progressY()).toBeCloseTo(0.5, 5)
    expect(state.direction()).toBe('down')
    expect(state.scrolling()).toBe(true)
    expect(state.atTop()).toBe(false)
    container.scrollToPosition(500)
    expect(state.progressY()).toBe(1)
    expect(state.atBottom()).toBe(true)
    container.scrollToPosition(100)
    expect(state.direction()).toBe('up')
  })

  test('tracks horizontal scrolling', () => {
    const container = new ScrollContainer()
    const state = createRoot(() => createScrollPosition(container))
    container.scrollToPosition(0, 200)
    expect(state.x()).toBe(200)
    expect(state.progressX()).toBeCloseTo(0.5, 5)
    expect(state.direction()).toBe('right')
    container.scrollToPosition(0, 400)
    expect(state.atRight()).toBe(true)
  })

  test('clears the scrolling flag after the idle window', async () => {
    const container = new ScrollContainer()
    const state = createRoot(() => createScrollPosition(container, { idleMs: 10 }))
    container.scrollToPosition(100)
    expect(state.scrolling()).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(state.scrolling()).toBe(false)
  })

  test('follows a reactive target', () => {
    const first = new ScrollContainer()
    const second = new ScrollContainer()
    second.scrollHeight = 400
    second.clientHeight = 200
    second.scrollTop = 100
    const [target, setTarget] = createSignal<ScrollContainer | null>(first)
    const state = createRoot(() => createScrollPosition(target))
    expect(state.y()).toBe(0)
    setTarget(second)
    expect(state.y()).toBe(100)
    expect(state.progressY()).toBeCloseTo(0.5, 5)
  })

  test('notifies effects on movement', () => {
    const container = new ScrollContainer()
    const state = createRoot(() => createScrollPosition(container))
    const seen: number[] = []
    createRoot(() => createEffect(() => seen.push(state.y())))
    container.scrollToPosition(50)
    container.scrollToPosition(75)
    expect(seen).toEqual([0, 50, 75])
  })
})

describe('helpers', () => {
  test('direction, progress and bottom accessors', () => {
    const container = new ScrollContainer()
    const direction = createRoot(() => createScrollDirection(container))
    const progress = createRoot(() => createScrollProgress(container))
    const bottom = createRoot(() => createScrollBottom(container))
    container.scrollToPosition(500)
    expect(direction()).toBe('down')
    expect(progress()).toBe(1)
    expect(bottom()).toBe(true)
    container.scrollToPosition(0)
    expect(direction()).toBe('up')
    expect(bottom()).toBe(false)
  })

  test('scrollTo uses the target API', () => {
    const container = new ScrollContainer()
    scrollTo(container, { y: 120, x: 10, behavior: 'smooth' })
    expect(container.calls).toEqual([{ left: 10, top: 120, behavior: 'smooth' }])
    expect(container.scrollTop).toBe(120)
  })

  test('scrollTo falls back to direct assignment', () => {
    const target = {
      scrollTop: 0,
      scrollLeft: 0,
      addEventListener: () => {},
      removeEventListener: () => {},
    }
    scrollTo(target, { y: 42, x: 7 })
    expect(target.scrollTop).toBe(42)
    expect(target.scrollLeft).toBe(7)
  })

  test('SSR default target is inert', () => {
    const state = createRoot(() => createScrollPosition())
    expect(state()).toEqual({
      x: 0,
      y: 0,
      progressX: 0,
      progressY: 0,
      direction: null,
      atTop: true,
      atBottom: false,
      atLeft: true,
      atRight: false,
      scrolling: false,
    })
    expect(() => scrollTo(null, { y: 10 })).not.toThrow()
  })
})
