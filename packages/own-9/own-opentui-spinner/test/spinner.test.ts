// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  createSpinner,
  frameAt,
  renderSpinner,
  resolvePreset,
  Spinner,
  spinnerNames,
  spinnerPresets,
} from '../src/index.ts'

describe('presets', () => {
  test('every preset has frames and a positive interval', () => {
    for (const name of spinnerNames) {
      const preset = spinnerPresets[name]
      expect(preset.frames.length).toBeGreaterThan(1)
      expect(preset.interval).toBeGreaterThan(0)
    }
  })

  test('resolvePreset defaults to dots', () => {
    expect(resolvePreset().name).toBe('dots')
    expect(resolvePreset({ preset: 'line' }).frames).toEqual(['-', '\\', '|', '/'])
  })

  test('custom frames and interval override the preset', () => {
    const preset = resolvePreset({ preset: 'dots', frames: ['a', 'b'], interval: 10 })
    expect(preset).toEqual({ name: 'dots', frames: ['a', 'b'], interval: 10 })
  })

  test('empty frames are rejected', () => {
    expect(() => resolvePreset({ frames: [] })).toThrow(RangeError)
  })

  test('frameAt advances with elapsed time', () => {
    const preset = resolvePreset({ preset: 'line' })
    expect(frameAt(0, preset)).toBe('-')
    expect(frameAt(preset.interval, preset)).toBe('\\')
    expect(frameAt(preset.interval * 4, preset)).toBe('-')
    expect(frameAt(-100, preset)).toBe('-')
  })
})

describe('Spinner', () => {
  test('ticks advance frames deterministically', () => {
    const spinner = new Spinner({ preset: 'line', interval: 100 })
    expect(spinner.frame).toBe('-')
    expect(spinner.tick(100)).toBe(true)
    expect(spinner.frame).toBe('\\')
    expect(spinner.tick(50)).toBe(false)
    expect(spinner.tick(50)).toBe(true)
    expect(spinner.frame).toBe('|')
  })

  test('paused spinners do not advance', () => {
    const spinner = createSpinner({ preset: 'line', paused: true })
    expect(spinner.tick(1000)).toBe(false)
    expect(spinner.elapsed).toBe(0)
    spinner.start()
    expect(spinner.tick(1000)).toBe(true)
  })

  test('pause, reset and setText', () => {
    const spinner = createSpinner({ preset: 'line', interval: 10, text: 'loading' })
    spinner.tick(30)
    spinner.pause()
    expect(spinner.state.running).toBe(false)
    spinner.reset()
    expect(spinner.elapsed).toBe(0)
    expect(spinner.setText('done').render()).toBe('- done')
  })

  test('render combines frame and text', () => {
    expect(createSpinner({ preset: 'ascii' }).render()).toBe('.')
    expect(createSpinner({ preset: 'ascii', text: 'sync' }).render()).toBe('. sync')
  })

  test('reduced motion pins the static frame', () => {
    const spinner = new Spinner({ preset: 'dots', reducedMotion: true, staticFrame: '*' })
    spinner.tick(1000)
    expect(spinner.frame).toBe('*')
  })

  test('state snapshot reflects progress', () => {
    const spinner = createSpinner({ preset: 'line', interval: 10 })
    spinner.tick(25)
    expect(spinner.state).toEqual({ frame: '|', index: 2, text: '', elapsed: 25, running: true })
  })

  test('index wraps around', () => {
    const spinner = createSpinner({ preset: 'line', interval: 10 })
    spinner.tick(10 * 9)
    expect(spinner.index).toBe(1)
  })
})

describe('renderSpinner', () => {
  test('plain rendering', () => {
    expect(renderSpinner('⠋', 'working')).toBe('⠋ working')
    expect(renderSpinner('⠋')).toBe('⠋')
  })

  test('coloured rendering wraps and resets', () => {
    expect(renderSpinner('⠋', 'x', { color: '\u001b[36m' })).toBe('\u001b[36m⠋ x\u001b[0m')
    expect(renderSpinner('⠋', '', { color: '\u001b[36m', reset: '\u001b[39m' })).toBe('\u001b[36m⠋\u001b[39m')
  })
})
