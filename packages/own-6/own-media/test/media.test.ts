// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import {
  createBreakpoints,
  createColorScheme,
  createMediaQuery,
  createMediaQueryList,
  createOrientation,
  createReducedMotion,
  evaluateMediaQuery,
  mediaStats,
  parseMediaQuery,
  setMatchMediaImpl,
  type MediaQueryListLike,
} from '../src/index.ts'

class FakeMediaQueryList implements MediaQueryListLike {
  listeners = new Set<(event: { matches: boolean }) => void>()
  constructor(public media: string, public matches: boolean) {}
  addEventListener(_type: 'change', listener: (event: { matches: boolean }) => void) {
    this.listeners.add(listener)
  }
  removeEventListener(_type: 'change', listener: (event: { matches: boolean }) => void) {
    this.listeners.delete(listener)
  }
  update(matches: boolean) {
    this.matches = matches
    for (const listener of [...this.listeners]) listener({ matches })
  }
}

function install(initial: Record<string, boolean> = {}) {
  const lists = new Map<string, FakeMediaQueryList>()
  setMatchMediaImpl((query) => {
    let list = lists.get(query)
    if (!list) {
      list = new FakeMediaQueryList(query, initial[query] ?? false)
      lists.set(query, list)
    }
    return list
  })
  return lists
}

describe('media queries', () => {
  test('tracks matchMedia changes', () => {
    const lists = install({ '(min-width: 600px)': false })
    const isWide = createRoot(() => createMediaQuery('(min-width: 600px)'))
    expect(isWide()).toBe(false)
    lists.get('(min-width: 600px)')!.update(true)
    expect(isWide()).toBe(true)
  })

  test('reactive query strings re-subscribe', () => {
    const lists = install()
    const [query, setQuery] = createSignal('(min-width: 100px)')
    const matches = createRoot(() => createMediaQuery(query))
    lists.get('(min-width: 100px)')!.update(true)
    expect(matches()).toBe(true)
    setQuery('(min-width: 900px)')
    expect(matches()).toBe(false)
    lists.get('(min-width: 900px)')!.update(true)
    expect(matches()).toBe(true)
    expect(lists.get('(min-width: 100px)')!.listeners.size).toBe(0)
  })

  test('falls back when no matchMedia exists', () => {
    setMatchMediaImpl(null)
    const matches = createRoot(() => createMediaQuery('(prefers-color-scheme: dark)', { fallback: true }))
    expect(matches()).toBe(true)
  })

  test('createMediaQueryList exposes the media string', () => {
    install()
    const list = createRoot(() => createMediaQueryList('(min-width: 1px)'))
    expect(list.media()).toBe('(min-width: 1px)')
    expect(list.matches()).toBe(false)
  })

  test('unsubscribes on dispose', () => {
    const lists = install({ '(min-width: 600px)': false })
    let dispose!: () => void
    createRoot((d) => {
      dispose = d
      createMediaQuery('(min-width: 600px)')
    })
    const list = lists.get('(min-width: 600px)')!
    expect(list.listeners.size).toBe(1)
    dispose()
    expect(list.listeners.size).toBe(0)
    expect(mediaStats().queries).toBeGreaterThan(0)
  })
})

describe('breakpoints', () => {
  test('current resolves to the largest matching breakpoint', () => {
    const lists = install()
    const breakpoints = createRoot(() => createBreakpoints({ sm: 640, md: 768, lg: 1024 }))
    expect(breakpoints.names).toEqual(['sm', 'md', 'lg'])
    expect(breakpoints.current()).toBeNull()
    lists.get('(min-width: 640px)')!.update(true)
    expect(breakpoints.current()).toBe('sm')
    lists.get('(min-width: 768px)')!.update(true)
    expect(breakpoints.current()).toBe('md')
    expect(breakpoints.isAtLeast('sm')).toBe(true)
    expect(breakpoints.isBelow('lg')).toBe(true)
    lists.get('(min-width: 1024px)')!.update(true)
    expect(breakpoints.current()).toBe('lg')
  })

  test('string breakpoints are supported', () => {
    const lists = install({ '(min-width: 30em)': true })
    const breakpoints = createRoot(() => createBreakpoints({ small: '30em' }))
    expect(breakpoints.matches.small()).toBe(true)
    expect(lists.has('(min-width: 30em)')).toBe(true)
  })

  test('effects only re-run when the current breakpoint changes', () => {
    const lists = install()
    const breakpoints = createRoot(() => createBreakpoints({ sm: 640, md: 768 }))
    let runs = 0
    createRoot(() => createEffect(() => {
      breakpoints.current()
      runs++
    }))
    expect(runs).toBe(1)
    lists.get('(min-width: 640px)')!.update(true)
    expect(runs).toBe(2)
    lists.get('(min-width: 768px)')!.update(true)
    expect(runs).toBe(3)
  })
})

describe('preference helpers', () => {
  test('dark scheme, reduced motion and orientation', () => {
    const lists = install({ '(prefers-color-scheme: dark)': true, '(orientation: portrait)': true })
    const scheme = createRoot(() => createColorScheme())
    const reduced = createRoot(() => createReducedMotion())
    const orientation = createRoot(() => createOrientation())
    expect(scheme.prefersDark()).toBe(true)
    expect(scheme.scheme()).toBe('dark')
    expect(reduced()).toBe(false)
    expect(orientation()).toBe('portrait')
    lists.get('(orientation: portrait)')!.update(false)
    expect(orientation()).toBe('landscape')
  })
})

describe('query parsing', () => {
  test('parseMediaQuery extracts constraints', () => {
    const parsed = parseMediaQuery('screen and (min-width: 600px) and (max-width: 1200px) and (orientation: landscape)')
    expect(parsed.minWidth).toBe(600)
    expect(parsed.maxWidth).toBe(1200)
    expect(parsed.features.orientation).toBe('landscape')
  })

  test('evaluateMediaQuery answers without a DOM', () => {
    expect(evaluateMediaQuery('(min-width: 600px)', { width: 800, height: 600 })).toBe(true)
    expect(evaluateMediaQuery('(min-width: 600px)', { width: 400, height: 600 })).toBe(false)
    expect(evaluateMediaQuery('(orientation: portrait)', { width: 400, height: 800 })).toBe(true)
    expect(evaluateMediaQuery('(max-height: 500px)', { width: 400, height: 800 })).toBe(false)
  })
})
