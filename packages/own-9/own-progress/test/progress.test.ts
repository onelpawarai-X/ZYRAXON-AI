// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createProgress, formatDurationSeconds, MultiBar, ProgressBar, StreamProgress } from '../src/index.ts'

function clocked(total = 100, options: Record<string, unknown> = {}) {
  let now = 0
  const bar = new ProgressBar({ total, now: () => now, ...options })
  return {
    bar,
    advance(ms: number) {
      now += ms
    },
  }
}

describe('ProgressBar', () => {
  test('tracks percent and completion', () => {
    const bar = new ProgressBar({ total: 10 })
    bar.tick(5)
    expect(bar.percent).toBe(0.5)
    expect(bar.complete).toBe(false)
    bar.tick(5)
    expect(bar.complete).toBe(true)
    expect(bar.isComplete).toBe(true)
  })

  test('clamps values to the total', () => {
    const bar = new ProgressBar({ total: 10 })
    bar.update(99)
    expect(bar.current).toBe(10)
    bar.update(-5)
    expect(bar.current).toBe(0)
  })

  test('renders the bar with complete and incomplete cells', () => {
    const bar = new ProgressBar({ total: 10, width: 10, format: ':bar' })
    bar.tick(5)
    expect(bar.render()).toBe('█████░░░░░')
  })

  test('head character marks the progress edge', () => {
    const bar = new ProgressBar({ total: 10, width: 5, head: '>' })
    bar.tick(5)
    expect(bar.bar()).toBe('██>░░')
  })

  test('percent token rounds down', () => {
    const bar = new ProgressBar({ total: 3, format: ':percent' })
    bar.tick(2)
    expect(bar.render()).toBe('66%')
  })

  test('format tokens expand', () => {
    const { bar, advance } = clocked(100, { format: ':current/:total :percent :elapsed :eta :rate' })
    advance(1000)
    bar.tick(10)
    const rendered = bar.render()
    expect(rendered).toContain('10/100')
    expect(rendered).toContain('10%')
    expect(rendered).toContain('00:01')
  })

  test('rate and eta are computed from ticks', () => {
    const { bar, advance } = clocked(100, { smoothing: 1 })
    advance(1000)
    bar.tick(10)
    expect(bar.rate).toBeCloseTo(10, 5)
    expect(bar.eta).toBeCloseTo(9, 5)
    expect(bar.snapshot().complete).toBe(false)
  })

  test('eta is infinite before the first tick', () => {
    const bar = new ProgressBar({ total: 10 })
    expect(bar.eta).toBe(Number.POSITIVE_INFINITY)
  })

  test('eta is zero when complete', () => {
    const { bar, advance } = clocked(5)
    advance(100)
    bar.tick(5)
    expect(bar.eta).toBe(0)
  })

  test('smoothing blends rates', () => {
    const { bar, advance } = clocked(100, { smoothing: 0.5 })
    advance(1000)
    bar.tick(10)
    const first = bar.rate
    advance(1000)
    bar.tick(20)
    expect(bar.rate).toBeGreaterThan(first)
    expect(bar.rate).toBeLessThan(20)
  })

  test('reset restarts the run', () => {
    const bar = new ProgressBar({ total: 10 })
    bar.tick(10)
    bar.reset(20)
    expect(bar.current).toBe(0)
    expect(bar.total).toBe(20)
    expect(bar.isComplete).toBe(false)
    expect(bar.metrics.resets).toBe(1)
  })

  test('invalid totals are rejected', () => {
    expect(() => new ProgressBar({ total: 0 })).toThrow(RangeError)
  })

  test('unknown tokens are left untouched', () => {
    const bar = new ProgressBar({ total: 1, format: ':nope :percent' })
    expect(bar.render()).toBe(':nope 0%')
  })

  test('suffix token renders', () => {
    const bar = new ProgressBar({ total: 1, format: ':suffix', suffix: 'done' })
    expect(bar.render()).toBe('done')
  })

  test('metrics count renders and ticks', () => {
    const bar = createProgress({ total: 2 })
    bar.tick()
    bar.render()
    expect(bar.metrics.ticks).toBe(1)
    expect(bar.metrics.renders).toBe(1)
  })
})

describe('MultiBar', () => {
  test('renders one line per bar', () => {
    const multi = new MultiBar()
    const a = multi.add('download', { total: 10, width: 5, format: ':percent' })
    const b = multi.add('install', { total: 10, width: 5, format: ':percent' })
    a.tick(5)
    b.tick(10)
    expect(multi.render()).toBe('download 50%\ninstall 100%')
  })

  test('overall progress aggregates bars', () => {
    const multi = new MultiBar()
    multi.add('a', { total: 10 }).tick(10)
    multi.add('b', { total: 10 }).tick(5)
    const overall = multi.overall()
    expect(overall.current).toBe(15)
    expect(overall.total).toBe(20)
    expect(overall.percent).toBe(0.75)
    expect(multi.complete).toBe(false)
  })

  test('tick by name', () => {
    const multi = new MultiBar()
    multi.add('job', { total: 2 })
    multi.tick('job')
    multi.tick('job')
    expect(multi.get('job')!.complete).toBe(true)
    expect(multi.complete).toBe(true)
  })
})

describe('StreamProgress', () => {
  test('throttles writes', () => {
    let now = 0
    const writes: string[] = []
    const stream = new StreamProgress({
      total: 100,
      write: (text) => writes.push(text),
      intervalMs: 100,
      now: () => now,
    })
    stream.tick()
    now = 50
    stream.tick()
    now = 150
    stream.tick()
    expect(writes.length).toBe(2)
  })

  test('completion forces a newline', () => {
    const writes: string[] = []
    const stream = new StreamProgress({ total: 1, write: (text) => writes.push(text) })
    stream.tick()
    expect(writes.at(-1)).toBe('\n')
  })
})

describe('duration formatting', () => {
  test('formats mm:ss and h:mm:ss', () => {
    expect(formatDurationSeconds(65)).toBe('01:05')
    expect(formatDurationSeconds(3725)).toBe('1:02:05')
    expect(formatDurationSeconds(Number.POSITIVE_INFINITY)).toBe('--:--')
    expect(formatDurationSeconds(-1)).toBe('--:--')
  })
})
