// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import { createPresence, createPresenceGroup } from '../src/index.ts'

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

describe('createPresence', () => {
  test('enters immediately with zero enter duration', () => {
    const [show] = createSignal(false)
    const presence = createRoot(() => createPresence({ show }))
    expect(presence.present()).toBe(false)
    expect(presence.state()).toBe('hidden')
    show()
    expect(presence.state()).toBe('hidden')
  })

  test('keeps content mounted during exit then unmounts', async () => {
    const [show, setShow] = createSignal(true)
    let exits = 0
    const presence = createRoot(() =>
      createPresence({ show, exitDuration: 20, onExitComplete: () => exits++ }),
    )
    expect(presence.present()).toBe(true)
    expect(presence.state()).toBe('entered')
    setShow(false)
    expect(presence.state()).toBe('exiting')
    expect(presence.present()).toBe(true)
    expect(presence.exiting()).toBe(true)
    expect(presence.dataState()).toBe('closed')
    await wait(40)
    expect(presence.present()).toBe(false)
    expect(presence.state()).toBe('hidden')
    expect(exits).toBe(1)
  })

  test('re-entering during exit cancels the unmount', async () => {
    const [show, setShow] = createSignal(true)
    let exits = 0
    const presence = createRoot(() =>
      createPresence({ show, exitDuration: 20, onExitComplete: () => exits++ }),
    )
    setShow(false)
    expect(presence.state()).toBe('exiting')
    setShow(true)
    expect(presence.state()).toBe('entered')
    await wait(40)
    expect(presence.present()).toBe(true)
    expect(exits).toBe(0)
  })

  test('enter duration delays the entered state', async () => {
    const [show, setShow] = createSignal(false)
    const states: string[] = []
    const presence = createRoot(() =>
      createPresence({ show, enterDuration: 15, exitDuration: 10, onStateChange: (state) => states.push(state) }),
    )
    setShow(true)
    expect(presence.state()).toBe('entering')
    expect(presence.entering()).toBe(true)
    await wait(30)
    expect(presence.state()).toBe('entered')
    expect(states).toEqual(['entering', 'entered'])
  })

  test('disabled mode follows show immediately', async () => {
    const [show, setShow] = createSignal(true)
    const presence = createRoot(() =>
      createPresence({ show, disabled: () => true, exitDuration: 100 }),
    )
    expect(presence.state()).toBe('entered')
    setShow(false)
    expect(presence.state()).toBe('hidden')
    expect(presence.present()).toBe(false)
  })

  test('complete() finishes the current phase early', () => {
    const [show, setShow] = createSignal(false)
    const presence = createRoot(() => createPresence({ show, enterDuration: 1000, exitDuration: 1000 }))
    setShow(true)
    expect(presence.state()).toBe('entering')
    presence.complete()
    expect(presence.state()).toBe('entered')
    setShow(false)
    expect(presence.state()).toBe('exiting')
    presence.complete()
    expect(presence.state()).toBe('hidden')
    expect(presence.present()).toBe(false)
  })

  test('animation props expose data attributes and completion', () => {
    const [show] = createSignal(true)
    const presence = createRoot(() => createPresence({ show, exitDuration: 50 }))
    const props = presence.getAnimationProps()
    expect(props['data-state']).toBe('open')
    expect(props['data-presence']).toBe('entered')
    presence.setRef({})
    props.onAnimationEnd()
    expect(presence.state()).toBe('entered')
  })

  test('notifies reactive consumers', () => {
    const [show, setShow] = createSignal(true)
    const presence = createRoot(() => createPresence({ show, exitDuration: 5 }))
    const seen: string[] = []
    createRoot(() => createEffect(() => seen.push(presence.state())))
    setShow(false)
    expect(seen).toEqual(['entered', 'exiting'])
  })
})

describe('createPresenceGroup', () => {
  test('tracks entries and keeps exiting ones until complete', async () => {
    const [items, setItems] = createSignal<string[]>(['a', 'b'])
    const entries = createRoot(() => createPresenceGroup({ items, exitDuration: 10 }))
    expect(entries().map((entry) => entry.id)).toEqual(['a', 'b'])
    setItems(['b'])
    expect(entries().map((entry) => entry.id)).toEqual(['b'])
    await wait(30)
    expect(entries().map((entry) => entry.id)).toEqual(['b'])
    setItems(['b', 'c'])
    expect(entries().map((entry) => entry.id)).toEqual(['b', 'c'])
  })
})
