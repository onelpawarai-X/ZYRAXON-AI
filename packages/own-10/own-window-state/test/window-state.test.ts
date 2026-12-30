// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  WindowStateKeeper,
  clampToDisplay,
  createWindowState,
  isVisibleOn,
  nearestDisplay,
  type Bounds,
  type DisplayLike,
  type WindowLike,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'own-window-state-'))
  dirs.push(dir)
  return join(dir, 'window-state.json')
}

const laptop: DisplayLike = { id: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 25, width: 1440, height: 875 } }
const external: DisplayLike = { id: 2, bounds: { x: 1440, y: 0, width: 2560, height: 1440 }, workArea: { x: 1440, y: 0, width: 2560, height: 1400 } }

function fakeWindow(initial: Bounds = { x: 100, y: 100, width: 800, height: 600 }) {
  const listeners = new Map<string, Set<() => void>>()
  let bounds = { ...initial }
  let maximized = false
  let fullScreen = false
  const window: WindowLike & {
    emit(event: string): void
    current(): Bounds
    setMaximized(value: boolean): void
    setFullScreenState(value: boolean): void
    boundsUpdates: Bounds[]
  } = {
    boundsUpdates: [],
    getBounds: () => ({ ...bounds }),
    setBounds: (next) => {
      bounds = { ...next }
      window.boundsUpdates.push({ ...next })
    },
    isMaximized: () => maximized,
    isFullScreen: () => fullScreen,
    maximize: () => {
      maximized = true
    },
    setFullScreen: (value) => {
      fullScreen = value
    },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
    },
    removeListener(event, listener) {
      listeners.get(event)?.delete(listener)
    },
    emit(event) {
      for (const listener of listeners.get(event) ?? []) listener()
    },
    current: () => ({ ...bounds }),
    setMaximized: (value) => {
      maximized = value
    },
    setFullScreenState: (value) => {
      fullScreen = value
    },
  }
  return window
}

describe('geometry helpers', () => {
  test('isVisibleOn requires a 100x100 overlap', () => {
    expect(isVisibleOn({ x: 0, y: 0, width: 800, height: 600 }, laptop)).toBe(true)
    expect(isVisibleOn({ x: 1400, y: 0, width: 800, height: 600 }, laptop)).toBe(false)
    expect(isVisibleOn({ x: 1300, y: 0, width: 800, height: 600 }, laptop)).toBe(true)
    expect(isVisibleOn({ x: 1400, y: 0, width: 800, height: 600 }, laptop)).toBe(false)
  })

  test('nearestDisplay picks the closest centre', () => {
    expect(nearestDisplay({ x: 2000, y: 100, width: 400, height: 300 }, [laptop, external]).id).toBe(2)
    expect(nearestDisplay({ x: 0, y: 0, width: 400, height: 300 }, [laptop, external]).id).toBe(1)
  })

  test('clampToDisplay keeps the window inside the work area', () => {
    expect(clampToDisplay({ x: -500, y: -100, width: 5000, height: 4000 }, laptop, 400, 300)).toEqual({
      x: 0,
      y: 25,
      width: 1440,
      height: 875,
    })
    expect(clampToDisplay({ x: 2000, y: 2000, width: 400, height: 300 }, laptop)).toEqual({ x: 1040, y: 600, width: 400, height: 300 })
  })
})

describe('WindowStateKeeper', () => {
  test('uses defaults when no file exists', () => {
    const keeper = createWindowState({ defaultWidth: 900, defaultHeight: 700 })
    expect(keeper.state).toMatchObject({ width: 900, height: 700, isMaximized: false, isFullScreen: false })
  })

  test('persists and restores bounds, maximise and fullscreen', () => {
    const file = tempFile()
    const window = fakeWindow()
    const keeper = new WindowStateKeeper({ file, maximize: true, fullscreen: true })
    keeper.track(window)
    expect(window.boundsUpdates[0]).toMatchObject({ width: 1024, height: 768 })
    window.setBounds({ x: 20, y: 30, width: 1200, height: 900 })
    window.setMaximized(true)
    window.setFullScreenState(true)
    window.emit('resize')
    keeper.save(true)

    const restored = fakeWindow()
    new WindowStateKeeper({ file, maximize: true, fullscreen: true }).track(restored)
    expect(restored.current()).toEqual({ x: 20, y: 30, width: 1200, height: 900 })
    expect(restored.isMaximized()).toBe(true)
    expect(restored.isFullScreen()).toBe(true)
  })

  test('clamps off-screen bounds to a connected display', () => {
    const file = tempFile()
    writeFileSync(file, JSON.stringify({ x: 5000, y: 5000, width: 800, height: 600, displayId: 1 }))
    const keeper = new WindowStateKeeper({ file, displays: () => [laptop] })
    expect(keeper.state.x).toBeLessThanOrEqual(1440)
    expect(keeper.state.y).toBeLessThanOrEqual(900)
    expect(keeper.metrics.clamps).toBe(1)
  })

  test('revalidates after a display change', () => {
    const file = tempFile()
    writeFileSync(file, JSON.stringify({ x: 2000, y: 100, width: 800, height: 600, displayId: 2 }))
    const window = fakeWindow()
    const keeper = new WindowStateKeeper({ file, displays: () => [external] })
    keeper.track(window)
    const state = keeper.revalidate([laptop])
    expect(state.x).toBeLessThanOrEqual(1440)
    expect(window.current().width).toBeLessThanOrEqual(1440)
  })

  test('debounces geometry events into a single save', async () => {
    const file = tempFile()
    const timers: Array<() => void> = []
    const keeper = new WindowStateKeeper({
      file,
      setTimeout: (handler) => {
        timers.push(handler)
        return timers.length
      },
      clearTimeout: () => undefined,
    })
    const window = fakeWindow()
    keeper.track(window)
    window.emit('move')
    window.emit('resize')
    window.emit('move')
    expect(keeper.metrics.debounced).toBe(3)
    expect(timers).toHaveLength(3)
    timers[2]!()
    expect(keeper.metrics.saves).toBe(1)
    expect(JSON.parse(readFileSync(file, 'utf8')).width).toBe(1024)
  })

  test('saves on close and stops tracking when unmanaged', () => {
    const file = tempFile()
    const keeper = new WindowStateKeeper({ file })
    const window = fakeWindow()
    keeper.track(window)
    window.emit('close')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ width: 1024, height: 768 })
    keeper.unmanage()
    window.setBounds({ x: 1, y: 1, width: 10, height: 10 })
    window.emit('resize')
    expect(keeper.state.width).toBe(1024)
  })

  test('falls back to defaults for corrupt files', () => {
    const file = tempFile()
    writeFileSync(file, '{not json')
    const keeper = new WindowStateKeeper({ file, defaultWidth: 640, defaultHeight: 480 })
    expect(keeper.state).toMatchObject({ width: 640, height: 480 })
  })

  test('ignores maximise/fullscreen when disabled', () => {
    const file = tempFile()
    writeFileSync(file, JSON.stringify({ x: 0, y: 0, width: 800, height: 600, isMaximized: true, isFullScreen: true }))
    const keeper = new WindowStateKeeper({ file, maximize: false, fullscreen: false })
    expect(keeper.state.isMaximized).toBe(false)
    expect(keeper.state.isFullScreen).toBe(false)
  })
})
