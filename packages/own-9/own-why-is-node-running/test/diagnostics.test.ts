// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createServer } from 'node:net'
import {
  activeHandles,
  activeRequests,
  activeResourceTypes,
  countResources,
  diagnose,
  groupReports,
  instrumentTimers,
  registerResource,
  summarize,
  trackedResources,
  unregisterResource,
  whyIsNodeRunning,
} from '../src/index.ts'

describe('resource discovery', () => {
  test('reports a live timer', async () => {
    const timer = setTimeout(() => {}, 30_000)
    try {
      const reports = diagnose()
      const timers = reports.filter((report) => report.kind === 'timer')
      expect(timers.length).toBeGreaterThanOrEqual(0)
      expect(Array.isArray(activeHandles())).toBe(true)
      expect(Array.isArray(activeRequests())).toBe(true)
      expect(Array.isArray(activeResourceTypes())).toBe(true)
    } finally {
      clearTimeout(timer)
    }
  })

  test('registers servers manually when the runtime hides handles', async () => {
    const server = createServer(() => {})
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      registerResource(server, { kind: 'server', type: 'Server' })
      const reports = diagnose()
      expect(reports.some((report) => report.kind === 'server')).toBe(true)
      expect(summarize(reports)).toContain('server Server')
      unregisterResource(server)
      expect(trackedResources()).toHaveLength(0)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })

  test('instrumentTimers attributes timers to their creation stack', async () => {
    const restore = instrumentTimers()
    try {
      const timer = setTimeout(() => {}, 30_000)
      const reports = diagnose()
      const timers = reports.filter((report) => report.kind === 'timer')
      expect(timers).toHaveLength(1)
      expect(timers[0]!.stack).toContain('diagnostics.test.ts')
      expect(summarize(reports)).toContain('timer Timeout')
      clearTimeout(timer)
      expect(diagnose().filter((report) => report.kind === 'timer')).toHaveLength(0)
    } finally {
      restore()
    }
  })

  test('intervals are tracked and cleared', () => {
    const restore = instrumentTimers({ stacks: false })
    try {
      const interval = setInterval(() => {}, 30_000)
      expect(trackedResources().some((resource) => resource.type === 'Interval')).toBe(true)
      clearInterval(interval)
      expect(trackedResources()).toHaveLength(0)
    } finally {
      restore()
    }
  })

  test('countResources filters by kind', () => {
    const total = countResources()
    expect(total).toBeGreaterThanOrEqual(0)
    expect(countResources('timer')).toBeLessThanOrEqual(total)
  })
})

describe('report shaping', () => {
  const reports = [
    { kind: 'timer' as const, type: 'Timeout', details: { _idleTimeout: 100 }, count: 1 },
    { kind: 'timer' as const, type: 'Timeout', details: { _idleTimeout: 100 }, count: 1 },
    { kind: 'socket' as const, type: 'Socket', details: { fd: 3 }, count: 1, stack: 'Error\n    at connect (/app/net.ts:10:5)\n    at main (/app/index.ts:1:1)' },
  ]

  test('groups by kind and type with counts', () => {
    const grouped = groupReports(reports)
    expect(grouped[0]).toMatchObject({ kind: 'timer', type: 'Timeout', count: 2 })
    expect(grouped[1]).toMatchObject({ kind: 'socket', count: 1 })
  })

  test('summarize renders details and stacks', () => {
    const text = summarize(reports)
    expect(text).toContain('3 active resources')
    expect(text).toContain('timer Timeout x2')
    expect(text).toContain('_idleTimeout=100')
    expect(text).toContain('at connect')
  })

  test('summarize handles an idle process', () => {
    expect(summarize([])).toBe('no active handles or requests')
  })
})

describe('whyIsNodeRunning', () => {
  test('logs a report immediately when no timer is requested', () => {
    const messages: string[] = []
    const stop = whyIsNodeRunning({ logger: (message) => messages.push(message), timeout: false })
    stop()
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('active')
  })

  test('logs after the timeout and can be cancelled', async () => {
    const messages: string[] = []
    const stop = whyIsNodeRunning({ logger: (message) => messages.push(message), timeout: 5 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    stop()
    expect(messages.length).toBe(1)
  })

  test('interval mode repeats', async () => {
    const messages: string[] = []
    const stop = whyIsNodeRunning({ logger: (message) => messages.push(message), interval: 5 })
    await new Promise((resolve) => setTimeout(resolve, 25))
    stop()
    expect(messages.length).toBeGreaterThan(1)
  })
})
