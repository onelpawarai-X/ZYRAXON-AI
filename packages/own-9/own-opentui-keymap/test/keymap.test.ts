// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { combosEqual, createKeymap, formatKeyCombo, Keymap, normalizeEvent, parseKeyCombo } from '../src/index.ts'

const key = (name: string, mods: Partial<{ ctrl: boolean; shift: boolean; alt: boolean; meta: boolean }> = {}) => ({
  name,
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
  ...mods,
})

describe('combo parsing', () => {
  test('parses modifiers and aliases', () => {
    expect(parseKeyCombo('ctrl+shift+a')).toEqual({ key: 'a', ctrl: true, shift: true, alt: false, meta: false })
    expect(parseKeyCombo('cmd+k')).toMatchObject({ key: 'k', meta: true })
    expect(parseKeyCombo('esc')).toMatchObject({ key: 'escape' })
    expect(parseKeyCombo('return')).toMatchObject({ key: 'enter' })
  })

  test('rejects empty combos', () => {
    expect(() => parseKeyCombo('ctrl+')).toThrow(TypeError)
  })

  test('formats canonically', () => {
    expect(formatKeyCombo(parseKeyCombo('shift+ctrl+b'))).toBe('ctrl+shift+b')
  })

  test('normalizes events', () => {
    expect(normalizeEvent({ name: 'A', ctrl: true })).toEqual({ key: 'a', ctrl: true, shift: false, alt: false, meta: false })
    expect(combosEqual(parseKeyCombo('alt+x'), normalizeEvent({ name: 'x', alt: true }))).toBe(true)
  })
})

describe('Keymap', () => {
  test('matches single keys and reports preventDefault', () => {
    const keymap = createKeymap()
    const seen: string[] = []
    keymap.bind('a', () => {
      seen.push('a')
    })
    const result = keymap.handle(key('a'))
    expect(result.matched).toBe(true)
    expect(result.preventDefault).toBe(true)
    expect(seen).toEqual(['a'])
  })

  test('handlers can opt out of preventDefault', () => {
    const keymap = createKeymap()
    keymap.bind('q', () => false)
    expect(keymap.handle(key('q')).preventDefault).toBe(false)
  })

  test('modifier combos match exactly', () => {
    const keymap = createKeymap()
    let hits = 0
    keymap.bind('ctrl+c', () => {
      hits++
    })
    expect(keymap.handle(key('c', { ctrl: true })).matched).toBe(true)
    expect(keymap.handle(key('c')).matched).toBe(false)
    expect(hits).toBe(1)
  })

  test('sequences require the full chord', () => {
    const keymap = createKeymap()
    const log: string[] = []
    keymap.bind('g g', () => {
      log.push('gg')
    })
    const first = keymap.handle(key('g'), 0)
    expect(first.pending).toBe(true)
    expect(first.sequence).toBe('g')
    const second = keymap.handle(key('g'), 10)
    expect(second.matched).toBe(true)
    expect(log).toEqual(['gg'])
  })

  test('sequences time out', () => {
    const keymap = createKeymap({ sequenceTimeout: 100 })
    keymap.bind('g g', () => {})
    keymap.handle(key('g'), 0)
    const late = keymap.handle(key('g'), 500)
    expect(late.matched).toBe(false)
    expect(keymap.metrics.timeouts).toBe(1)
  })

  test('unmatched keys are counted as misses', () => {
    const keymap = createKeymap()
    expect(keymap.handle(key('z')).matched).toBe(false)
    expect(keymap.metrics.missed).toBe(1)
  })

  test('modal layers override global bindings', () => {
    const keymap = createKeymap()
    const log: string[] = []
    keymap.bind('a', () => {
      log.push('global')
    })
    keymap.bind(
      'a',
      () => {
        log.push('modal')
      },
      { mode: 'modal' },
    )
    keymap.handle(key('a'))
    keymap.pushMode('modal')
    keymap.handle(key('a'))
    expect(log).toEqual(['global', 'modal'])
    expect(keymap.popMode()).toBe('modal')
    expect(keymap.mode).toBe('default')
  })

  test('setMode replaces the stack', () => {
    const keymap = createKeymap()
    keymap.pushMode('a')
    keymap.setMode('b')
    expect(keymap.mode).toBe('b')
    expect(keymap.popMode()).toBeUndefined()
  })

  test('conflicts are reported per mode', () => {
    const keymap = createKeymap()
    keymap.bind('x', () => {})
    keymap.bind('x', () => {})
    keymap.bind('x', () => {}, { mode: 'other' })
    expect(keymap.conflicts()).toEqual([{ combo: 'x', count: 2 }])
  })

  test('help lists described bindings sorted', () => {
    const keymap = createKeymap()
    keymap.bind('b', () => {}, { description: 'second' })
    keymap.bind('a', () => {}, { description: 'first' })
    keymap.bind('c', () => {})
    expect(keymap.help()).toEqual([
      { combo: 'a', description: 'first' },
      { combo: 'b', description: 'second' },
    ])
  })

  test('help filters by mode', () => {
    const keymap = createKeymap()
    keymap.bind('a', () => {}, { description: 'global' })
    keymap.bind('b', () => {}, { description: 'modal', mode: 'modal' })
    expect(keymap.help('modal').map((entry) => entry.combo)).toEqual(['a', 'b'])
    expect(keymap.help('default').map((entry) => entry.combo)).toEqual(['a'])
  })

  test('unbind removes bindings', () => {
    const keymap = createKeymap()
    keymap.bind('ctrl+x', () => {})
    keymap.unbind('ctrl+x')
    expect(keymap.list()).toHaveLength(0)
    expect(keymap.metrics.bindings).toBe(0)
  })

  test('leader prefixes sequences', () => {
    const keymap = createKeymap({ leader: 'ctrl+space' })
    expect(keymap.withLeader('p')).toBe('ctrl+space p')
    expect(createKeymap().withLeader('p')).toBe('p')
  })

  test('reset clears pending input', () => {
    const keymap = new Keymap()
    keymap.bind('g g', () => {})
    keymap.handle(key('g'), 0)
    expect(keymap.pendingSequence).toBe('g')
    keymap.reset()
    expect(keymap.pendingSequence).toBe('')
  })

  test('tracks handled counts', () => {
    const keymap = createKeymap()
    keymap.bind('a', () => {})
    keymap.handle(key('a'))
    keymap.handle(key('a'))
    expect(keymap.metrics.handled).toBe(2)
    expect(keymap.metrics.bindings).toBe(1)
  })
})
