// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  afterEach as afterEachHook,
  beforeEach as beforeEachHook,
  describe as defineSuite,
  expect as assert,
  it,
  jsonReporter,
  listReporter,
  registry,
  resetRegistry,
  run,
  test as defineTest,
  type RunSummary,
} from '../src/index.ts'

const dirs: string[] = []
afterEach(() => {
  resetRegistry()
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'own-runner-'))
  dirs.push(dir)
  return dir
}

describe('assertions', () => {
  test('supports the core matchers', () => {
    assert(2).toBe(2)
    assert({ a: 1 }).toEqual({ a: 1 })
    assert('abc').toContain('b')
    assert([1, 2]).toContain(2)
    assert('abc').toMatch(/b/)
    assert([1, 2, 3]).toHaveLength(3)
    assert(5).toBeGreaterThan(4)
    assert(3).toBeLessThan(4)
    assert(true).toBeTruthy()
    assert(null).toBeNull()
    assert(undefined).not.toBeDefined()
    assert(() => {
      throw new Error('kaboom')
    }).toThrow('kaboom')
    assert(() => {
      throw new TypeError('typed')
    }).toThrow(TypeError)
  })

  test('negation and failures', () => {
    assert(1).not.toBe(2)
    assert('abc').not.toContain('z')
    expect(() => assert(1).toBe(2)).toThrow('expected 1 to be 2')
    expect(() => assert({ a: 1 }).toEqual({ a: 2 })).toThrow('to equal')
    expect(() => assert('abc').not.toContain('b')).toThrow('expected assertion to fail')
  })

  test('locator and page matchers poll real objects', async () => {
    let visible = false
    const locator = {
      async isVisible() {
        return visible
      },
      async textContent() {
        return visible ? 'Loaded' : ''
      },
    }
    setTimeout(() => (visible = true), 40)
    await assert(locator).toBeVisible({ timeoutMs: 500 })
    await assert(locator).toHaveText('Loaded', { timeoutMs: 500 })
    const page = { async url() {
      return 'https://example.com/dashboard'
    } }
    await assert(page).toHaveURL(/dashboard/, { timeoutMs: 200 })
  })
})

describe('runner', () => {
  test('runs suites with hooks in order', async () => {
    const order: string[] = []
    defineSuite('math', () => {
      beforeEachHook(() => {
        order.push('before-each')
      })
      afterEachHook(() => {
        order.push('after-each')
      })
      defineTest('adds', () => {
        order.push('test')
        assert(1 + 1).toBe(2)
      })
    })
    const summary = await run()
    expect(summary.ok).toBe(true)
    expect(summary.metrics.passed).toBe(1)
    expect(summary.results[0]!.fullName).toBe('math › adds')
    expect(order).toEqual(['before-each', 'test', 'after-each'])
  })

  test('retries failing tests and reports flakiness', async () => {
    let attempts = 0
    defineTest('flaky', () => {
      attempts++
      if (attempts < 3) throw new Error('not yet')
    })
    const summary = await run({ retries: 2 })
    expect(summary.results[0]!.status).toBe('flaky')
    expect(summary.results[0]!.attempts).toBe(3)
    expect(summary.metrics.flaky).toBe(1)
    expect(summary.metrics.retries).toBe(2)
  })

  test('enforces per-test timeouts', async () => {
    defineTest('slow', async () => {
      await new Promise((resolve) => setTimeout(resolve, 200))
    })
    const summary = await run({ timeoutMs: 30 })
    expect(summary.ok).toBe(false)
    expect(summary.results[0]!.error).toContain('timed out')
  })

  test('skips, greps and shards', async () => {
    defineTest('alpha', () => undefined)
    defineTest('beta', () => undefined)
    defineTest('gamma', () => undefined)
    defineTest.skip('delta', () => undefined)

    const skipped = await run()
    expect(skipped.metrics.skipped).toBe(1)
    expect(skipped.metrics.passed).toBe(3)

    const grepped = await run({ grep: /beta/ })
    expect(grepped.results.map((result) => result.fullName)).toEqual(['beta'])

    const shard = await run({ shard: { index: 2, total: 2 } })
    expect(shard.results.map((result) => result.fullName)).toEqual(['beta', 'delta'])
    await expect(run({ shard: { index: 3, total: 2 } })).rejects.toThrow('invalid shard')
  })

  test('only() narrows the run', async () => {
    defineTest('ignored', () => undefined)
    defineTest.only('focused', () => undefined)
    const summary = await run()
    expect(summary.results.map((result) => result.fullName)).toEqual(['focused'])
  })

  test('bail stops after the first failure', async () => {
    defineTest('one', () => {
      throw new Error('fail')
    })
    defineTest('two', () => undefined)
    const summary = await run({ bail: true })
    expect(summary.results).toHaveLength(1)
    expect(summary.metrics.failed).toBe(1)
  })

  test('reporters receive results and summaries', async () => {
    const chunks: string[] = []
    defineTest('passes', () => undefined)
    defineTest('fails', () => {
      throw new Error('nope')
    })
    const output = { write: (chunk: string) => chunks.push(chunk) }
    const dir = tempDir()
    const jsonPath = join(dir, 'results.json')
    const summary = await run({ reporter: [listReporter(output), jsonReporter(jsonPath)] })
    expect(chunks.join('')).toContain('✓ passes')
    expect(chunks.join('')).toContain('1 passed, 1 failed')
    const parsed = JSON.parse(readFileSync(jsonPath, 'utf8')) as RunSummary
    expect(parsed.metrics.failed).toBe(1)
    expect(parsed.results).toHaveLength(2)
    expect(summary.metrics.tests).toBe(2)
  })

  test('exposes the registry for tooling', () => {
    defineSuite('group', () => {
      it('child', () => undefined)
    })
    const { root, tests } = registry()
    expect(root.suites[0]!.name).toBe('group')
    expect(tests[0]!.fullName).toBe('group › child')
  })

  test('hook failures fail the test', async () => {
    defineTest('hooked', () => undefined)
    beforeEachHook(() => {
      throw new Error('hook exploded')
    })
    const summary = await run({ retries: 0 })
    expect(summary.ok).toBe(false)
    expect(summary.results[0]!.error).toContain('hook exploded')
  })
})
