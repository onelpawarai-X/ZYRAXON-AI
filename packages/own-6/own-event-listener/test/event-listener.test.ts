// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import {
  createDelegatedListener,
  createEventListener,
  createEventListenerMap,
  createEventSignal,
  preventDefault,
  supportsEvents,
} from '../src/index.ts'

function withTarget(event: Event, target: unknown): Event {
  Object.defineProperty(event, 'target', { value: target, configurable: true })
  return event
}

describe('createEventListener', () => {
  test('attaches and detaches with the owner', () => {
    const target = new EventTarget()
    const seen: string[] = []
    let dispose!: () => void
    createRoot((d) => {
      dispose = d
      createEventListener(target, 'ping', (event: CustomEvent) => seen.push(event.detail))
    })
    target.dispatchEvent(new CustomEvent('ping', { detail: 'a' }))
    expect(seen).toEqual(['a'])
    dispose()
    target.dispatchEvent(new CustomEvent('ping', { detail: 'b' }))
    expect(seen).toEqual(['a'])
  })

  test('manual disposer is idempotent', () => {
    const target = new EventTarget()
    let calls = 0
    const dispose = createEventListener(target, 'tick', () => calls++)
    target.dispatchEvent(new Event('tick'))
    dispose()
    dispose()
    target.dispatchEvent(new Event('tick'))
    expect(calls).toBe(1)
  })

  test('re-attaches when the target accessor changes', () => {
    const first = new EventTarget()
    const second = new EventTarget()
    const [target, setTarget] = createSignal<EventTarget>(first)
    const seen: string[] = []
    createRoot(() => {
      createEventListener(target, 'move', () => seen.push('move'))
    })
    first.dispatchEvent(new Event('move'))
    setTarget(second)
    first.dispatchEvent(new Event('move'))
    second.dispatchEvent(new Event('move'))
    expect(seen).toEqual(['move', 'move'])
  })

  test('null targets are inert', () => {
    expect(() => createEventListener(null, 'x', () => {})).not.toThrow()
  })

  test('honours an external AbortSignal', () => {
    const target = new EventTarget()
    const controller = new AbortController()
    let calls = 0
    createEventListener(target, 'x', () => calls++, { signal: controller.signal })
    target.dispatchEvent(new Event('x'))
    controller.abort()
    target.dispatchEvent(new Event('x'))
    expect(calls).toBe(1)
  })
})

describe('createEventSignal', () => {
  test('stores the latest event with a transform', () => {
    const target = new EventTarget()
    const latest = createRoot(() =>
      createEventSignal<CustomEvent, number>(target, 'value', {
        initialValue: 0,
        transform: (event: CustomEvent) => event.detail,
      }),
    )
    expect(latest()).toBe(0)
    target.dispatchEvent(new CustomEvent('value', { detail: 7 }))
    expect(latest()).toBe(7)
  })

  test('notifies reactive consumers', () => {
    const target = new EventTarget()
    const values: number[] = []
    createRoot(() => {
      const latest = createEventSignal<CustomEvent, number>(target, 'value', {
        transform: (event: CustomEvent) => event.detail,
      })
      createEffect(() => {
        const value = latest()
        if (value !== undefined) values.push(value)
      })
    })
    target.dispatchEvent(new CustomEvent('value', { detail: 1 }))
    target.dispatchEvent(new CustomEvent('value', { detail: 2 }))
    expect(values).toEqual([1, 2])
  })
})

describe('maps and delegation', () => {
  test('createEventListenerMap wires several types', () => {
    const target = new EventTarget()
    const seen: string[] = []
    const dispose = createEventListenerMap(target, {
      a: () => seen.push('a'),
      b: () => seen.push('b'),
    })
    target.dispatchEvent(new Event('a'))
    target.dispatchEvent(new Event('b'))
    dispose()
    target.dispatchEvent(new Event('a'))
    expect(seen).toEqual(['a', 'b'])
  })

  test('delegation matches selector or predicate', () => {
    const root = new EventTarget() as EventTarget & { dispatchFrom(node: unknown): void }
    const parent = { className: 'row', parentNode: null as unknown }
    const child = { className: 'cell', parentNode: parent }
    const seen: unknown[] = []
    const dispose = createEventListener(root, 'click', (event: any) => {
      if (event.target) seen.push(event.target)
    })
    root.dispatchEvent(withTarget(new Event('click'), child))
    dispose()
    expect(seen).toEqual([child])

    const matched: unknown[] = []
    createDelegatedListener(root, 'click', (node: any) => node.className === 'cell', (_event, node) => {
      matched.push(node)
    })
    root.dispatchEvent(withTarget(new Event('click'), child))
    expect(matched).toEqual([child])
  })

  test('delegation walks closest()', () => {
    const root = new EventTarget()
    const button = {
      closest: (selector: string) => (selector === '[data-action]' ? button : null),
    }
    const matched: unknown[] = []
    createDelegatedListener(root, 'click', '[data-action]', (_event, node) => matched.push(node))
    root.dispatchEvent(withTarget(new Event('click'), button))
    expect(matched).toEqual([button])
  })
})

describe('helpers', () => {
  test('preventDefault wraps a handler', () => {
    let prevented = false
    let stopped = false
    const handler = preventDefault((event: any) => {
      expect(event.defaultPrevented).toBe(true)
    }, true)
    const event = {
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true
        prevented = true
      },
      stopPropagation() {
        stopped = true
      },
    }
    handler(event)
    expect(prevented).toBe(true)
    expect(stopped).toBe(true)
  })

  test('supportsEvents reflects the runtime', () => {
    expect(supportsEvents()).toBe(true)
  })
})
