// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createProgress, createStreamProgress, MultiBar, ProgressBar, StreamProgress } from '../src/index.ts'

function clocked(options: Record<string, unknown> = {}) {
  let now = 0
  const bar = new ProgressBar({ total: 100, now: () => now, ...options })
  return { bar, advance: (ms: number) => void (now += ms) }
}

function sink() {
  const chunks: string[] = []
  return { chunks, stream: { write: (chunk: string) => void chunks.push(chunk), isTTY: false } }
}

describe('ProgressBar', () => {
  test('tracks percent, clamping and completion', () => {
    const bar = createProgress({ total: 10 })
    bar.tick(5)
    expect(bar.percent).toBe(0.5)
    expect(bar.complete).toBe(false)
    bar.tick(5)
    expect(bar.complete).toBe(true)
    bar.update(99)
    expect(bar.current).toBe(10)
    bar.update(-5)
    expect(bar.current).toBe(0)
  })

  test('renders bar, percent and counters', () => {
    const bar = new ProgressBar({ total: 10, width: 10, format: ':bar :percent :current/:total' })
    bar.tick(5)
    expect(bar.render()).toBe('█████░░░░░  50% 5/10')
  })

  test('renders a head character at the edge', () => {
    const bar = new ProgressBar({ total: 4, width: 4, format: ':bar', head: '>' })
    bar.tick(2)
    expect(bar.render()).toBe('█>░░')
    bar.tick(2)
    expect(bar.render()).toBe('████')
  })

  test('computes smoothed rate and eta with an injected clock', () => {
    const { bar, advance } = clocked({ smoothing: 1 })
    advance(1000)
    bar.tick(10)
    expect(bar.currentRate).toBeCloseTo(0.01, 5)
    expect(bar.eta).toBeCloseTo(9000, 5)
    expect(bar.render()).toContain('00:09')
  })

  test('supports custom tokens, suffix and unknown tokens', () => {
    const bar = new ProgressBar({
      total: 4,
      format: ':current :custom :missing',
      suffix: 'files',
      tokens: { custom: (snapshot) => `(${Math.round(snapshot.percent * 100)})` },
    })
    bar.tick(1)
    expect(bar.render()).toBe('1 (25) :missing')
  })

  test('fires onComplete once and counts metrics', () => {
    const { bar, advance } = clocked({ onComplete: () => completions++ })
    let completions = 0
    advance(100)
    bar.tick(100)
    bar.tick(0)
    bar.render()
    expect(completions).toBe(1)
    expect(bar.metrics.completions).toBe(1)
    expect(bar.metrics.ticks).toBe(2)
    expect(bar.metrics.renders).toBeGreaterThan(0)
    bar.reset()
    expect(bar.current).toBe(0)
    expect(bar.complete).toBe(false)
  })

  test('elapsed and clock formatting', () => {
    const { bar, advance } = clocked({ format: ':elapsed :eta' })
    advance(65_000)
    expect(bar.elapsed).toBe(65_000)
    expect(bar.render()).toBe('01:05 --:--')
  })
})

describe('StreamProgress', () => {
  test('throttles writes and emits a final newline', () => {
    const out = sink()
    const progress = new StreamProgress({ total: 10, stream: out.stream, throttle: 1000 })
    progress.tick()
    progress.tick()
    expect(out.chunks).toHaveLength(1)
    expect(progress.metrics.skipped).toBe(1)
    progress.done()
    expect(out.chunks.at(-1)).toBe('\n')
    expect(progress.metrics.writes).toBe(2)
    expect(progress.metrics.bytes).toBeGreaterThan(0)
  })

  test('clears the line on TTY streams', () => {
    const chunks: string[] = []
    const progress = createStreamProgress({
      total: 4,
      stream: { write: (chunk: string) => void chunks.push(chunk), isTTY: true },
      throttle: 0,
    })
    progress.tick()
    progress.tick()
    expect(chunks[1]).toStartWith('\r\u001B[2K')
    progress.done()
  })
})

describe('MultiBar', () => {
  test('renders one line per bar and aggregates progress', () => {
    const multi = new MultiBar({ format: ':current/:total', width: 8 })
    const a = multi.add({ total: 10 })
    const b = multi.add({ total: 30 })
    a.update(5)
    b.update(5)
    expect(multi.render()).toBe('5/10\n5/30')
    const overall = multi.overall()
    expect(overall.current).toBe(10)
    expect(overall.total).toBe(40)
    expect(overall.percent).toBe(0.25)
    expect(overall.complete).toBe(false)
    multi.done()
    expect(multi.overall().complete).toBe(true)
    expect(multi.overall().percent).toBe(1)
  })
})
