// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import {
  blurElement,
  createActiveElement,
  createFocusHistory,
  createFocusWithin,
  focusElement,
  focusFirst,
  isEditableElement,
  setActiveElementImpl,
} from '../src/index.ts'

function withTarget(event: Event, target: unknown): Event {
  Object.defineProperty(event, 'target', { value: target, configurable: true })
  return event
}

class FakeDocument extends EventTarget {
  activeElement: any = null
  focus(node: any) {
    this.activeElement = node
    this.dispatchEvent(withTarget(new Event('focusin'), node))
  }
  blur() {
    const previous = this.activeElement
    this.activeElement = null
    this.dispatchEvent(withTarget(new Event('focusout'), previous))
  }
}

function install() {
  const doc = new FakeDocument()
  setActiveElementImpl({ get: () => doc.activeElement, target: doc })
  return doc
}

describe('createActiveElement', () => {
  test('tracks focus changes', () => {
    const doc = install()
    const active = createRoot(() => createActiveElement())
    expect(active()).toBeNull()
    const button = { id: 'button' }
    doc.focus(button)
    expect(active()).toBe(button)
    doc.blur()
    expect(active()).toBeNull()
  })

  test('notifies effects', () => {
    const doc = install()
    const active = createRoot(() => createActiveElement())
    const seen: unknown[] = []
    createRoot(() => createEffect(() => seen.push(active())))
    const input = { id: 'input' }
    doc.focus(input)
    expect(seen.length).toBe(2)
    expect(seen.at(-1)).toBe(input)
  })

  test('accepts an explicit implementation', () => {
    let current: any = { id: 'custom' }
    const target = new EventTarget()
    const active = createRoot(() => createActiveElement({ get: () => current, target }))
    expect(active()).toEqual({ id: 'custom' })
    current = null
    target.dispatchEvent(new Event('focusout'))
    expect(active()).toBeNull()
  })
})

describe('createFocusWithin', () => {
  test('detects focus inside a subtree', () => {
    const inner = { id: 'inner' }
    const outer = { id: 'outer' }
    const container = {
      id: 'container',
      contains: (node: any) => node === inner,
    }
    const [active, setActive] = createSignal<any>(null)
    const within = createRoot(() => createFocusWithin(container, { activeElement: active }))
    expect(within()).toBe(false)
    setActive(inner)
    expect(within()).toBe(true)
    setActive(outer)
    expect(within()).toBe(false)
  })

  test('follows a reactive element', () => {
    const container = { contains: () => true }
    const [element, setElement] = createSignal<any>(null)
    const within = createRoot(() => createFocusWithin(element, { get: () => ({}) }))
    expect(within()).toBe(false)
    setElement(container)
    expect(within()).toBe(true)
  })
})

describe('createFocusHistory', () => {
  test('records recent focus targets', () => {
    const doc = install()
    const history = createRoot(() => createFocusHistory({ limit: 3 }))
    const a = { id: 'a' }
    const b = { id: 'b' }
    const c = { id: 'c' }
    doc.focus(a)
    doc.focus(b)
    doc.focus(c)
    expect(history.current()).toBe(c)
    expect(history.previous()).toBe(b)
    expect(history.history().map((node) => node.id)).toEqual(['c', 'b', 'a'])
    history.clear()
    expect(history.history()).toEqual([])
  })
})

describe('focus helpers', () => {
  test('focusElement and blurElement call through', () => {
    const calls: string[] = []
    const element = {
      focus(options?: any) {
        calls.push(`focus:${options?.preventScroll}`)
      },
      blur() {
        calls.push('blur')
      },
      select() {
        calls.push('select')
      },
    }
    expect(focusElement(element, { preventScroll: true, select: true })).toBe(true)
    expect(blurElement(element)).toBe(true)
    expect(calls).toEqual(['focus:true', 'select', 'blur'])
    expect(focusElement(null)).toBe(false)
  })

  test('isEditableElement classifies inputs', () => {
    expect(isEditableElement({ tagName: 'INPUT', type: 'text' })).toBe(true)
    expect(isEditableElement({ tagName: 'INPUT', type: 'checkbox' })).toBe(false)
    expect(isEditableElement({ tagName: 'DIV', isContentEditable: true })).toBe(true)
    expect(isEditableElement({ tagName: 'DIV' })).toBe(false)
    expect(isEditableElement(null)).toBe(false)
  })

  test('focusFirst finds the first enabled candidate', () => {
    const disabled = { tabIndex: 0, disabled: true, focus: () => {} }
    const enabled = { tabIndex: 0, disabled: false, focus: () => {} }
    const container = { querySelectorAll: () => [disabled, enabled] }
    expect(focusFirst(container)).toBe(enabled)
    expect(focusFirst({ querySelectorAll: () => [] })).toBeNull()
  })
})
