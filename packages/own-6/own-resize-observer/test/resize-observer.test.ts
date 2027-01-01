// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import {
  createElementSize,
  createResizeObserver,
  createWindowSize,
  disconnectSharedObserver,
  observedElementCount,
  resetResizeObserverStats,
  resizeObserverStats,
  setResizeObserverImpl,
  type ResizeObserverEntryLike,
} from '../src/index.ts'

/** Minimal platform implementation of the ResizeObserver contract. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  observed = new Set<unknown>()
  constructor(public callback: (entries: ResizeObserverEntryLike[], observer: any) => void) {
    FakeResizeObserver.instances.push(this)
  }
  observe(target: unknown) {
    this.observed.add(target)
  }
  unobserve(target: unknown) {
    this.observed.delete(target)
  }
  disconnect() {
    this.observed.clear()
  }
  emit(target: unknown, width: number, height: number) {
    this.callback([{ target, contentRect: { width, height } }], this)
  }
}

function reset() {
  disconnectSharedObserver()
  FakeResizeObserver.instances = []
  resetResizeObserverStats()
  setResizeObserverImpl(FakeResizeObserver as any)
}

describe('resize observer', () => {
  test('shares one observer across subscriptions', () => {
    reset()
    const elementA = { id: 'a' }
    const elementB = { id: 'b' }
    createRoot(() => {
      createResizeObserver(elementA, () => {})
      createResizeObserver(elementA, () => {})
      createResizeObserver(elementB, () => {})
    })
    expect(FakeResizeObserver.instances.length).toBe(1)
    expect(observedElementCount()).toBe(2)
    expect(resizeObserverStats().subscribers).toBe(3)
  })

  test('delivers entries to every subscriber of the element', () => {
    reset()
    const element = { id: 'a' }
    const seen: string[] = []
    createRoot(() => {
      createResizeObserver(element, (entry) => seen.push(`first:${entry.contentRect.width}`))
      createResizeObserver(element, (entry) => seen.push(`second:${entry.contentRect.width}`))
    })
    FakeResizeObserver.instances[0]!.emit(element, 120, 40)
    expect(seen).toEqual(['first:120', 'second:120'])
  })

  test('unsubscribes on dispose and stops observing the last consumer', () => {
    reset()
    const element = { id: 'a' }
    let dispose!: () => void
    createRoot((d) => {
      dispose = d
      createResizeObserver(element, () => {})
    })
    const instance = FakeResizeObserver.instances[0]!
    expect(instance.observed.has(element)).toBe(true)
    dispose()
    expect(instance.observed.has(element)).toBe(false)
    expect(observedElementCount()).toBe(0)
  })

  test('element size tracks contentRect', () => {
    reset()
    const element = { id: 'a' }
    const size = createRoot(() => createElementSize(element, { initialSize: { width: 10, height: 5 } }))
    expect(size()).toEqual({ width: 10, height: 5 })
    expect(size.width).toBe(10)
    FakeResizeObserver.instances[0]!.emit(element, 300, 150)
    expect(size()).toEqual({ width: 300, height: 150 })
    expect(size.entry?.contentRect.width).toBe(300)
  })

  test('element size follows a reactive target', () => {
    reset()
    const first = { id: 'a' }
    const second = { id: 'b' }
    const [target, setTarget] = createSignal<any>(first)
    const size = createRoot(() => createElementSize(target))
    const instance = FakeResizeObserver.instances[0]!
    setTarget(second)
    expect(instance.observed.has(first)).toBe(false)
    expect(instance.observed.has(second)).toBe(true)
    instance.emit(second, 42, 24)
    expect(size()).toEqual({ width: 42, height: 24 })
  })

  test('window size is SSR safe', () => {
    const size = createRoot(() => createWindowSize())
    expect(size.available).toBe(false)
    expect(size()).toEqual({ width: 0, height: 0 })
  })
})
