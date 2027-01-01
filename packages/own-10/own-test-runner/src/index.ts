// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Test runner.
 *
 * Replaces `@playwright/test`: a registry (test/describe/hooks), sequential or
 * sharded execution with retries and per-test timeouts, structured reporters and
 * an assertion library that also understands browser locators and pages.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface TestCase {
  name: string
  fullName: string
  fn: () => void | Promise<void>
  file?: string
  timeoutMs?: number
  retries?: number
  skip?: boolean
  only?: boolean
  tags?: string[]
}

export interface Suite {
  name: string
  fullName: string
  tests: TestCase[]
  suites: Suite[]
  beforeEach: (() => void | Promise<void>)[]
  afterEach: (() => void | Promise<void>)[]
}

export interface RunnerMetrics {
  tests: number
  passed: number
  failed: number
  skipped: number
  flaky: number
  retries: number
  durationMs: number
}

export type TestStatus = 'passed' | 'failed' | 'skipped' | 'flaky'

export interface TestResult {
  fullName: string
  status: TestStatus
  durationMs: number
  attempts: number
  error?: string
  stack?: string
}

export interface RunSummary {
  results: TestResult[]
  metrics: RunnerMetrics
  ok: boolean
}

export interface Reporter {
  onTestEnd?(result: TestResult): void
  onEnd?(summary: RunSummary): void
}

export interface RunOptions {
  timeoutMs?: number
  retries?: number
  grep?: RegExp | string
  tags?: string[]
  shard?: { index: number; total: number }
  reporter?: Reporter | Reporter[]
  /** Fail fast after the first failure. */
  bail?: boolean
  workers?: number
}

const root: Suite = { name: '', fullName: '', tests: [], suites: [], beforeEach: [], afterEach: [] }
let current: Suite = root
const allTests: TestCase[] = []

export class AssertionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AssertionError'
  }
}

export function describe(name: string, body: () => void): void {
  const previous = current
  const suite: Suite = {
    name,
    fullName: current.fullName ? `${current.fullName} › ${name}` : name,
    tests: [],
    suites: [],
    beforeEach: [],
    afterEach: [],
  }
  current.suites.push(suite)
  current = suite
  try {
    body()
  } finally {
    current = previous
  }
}

interface TestModifiers {
  skip: boolean
  only: boolean
  timeoutMs?: number
  retries?: number
}

function register(name: string, fn: () => void | Promise<void>, modifiers: TestModifiers): void {
  const testCase: TestCase = {
    name,
    fullName: current.fullName ? `${current.fullName} › ${name}` : name,
    fn,
    timeoutMs: modifiers.timeoutMs,
    retries: modifiers.retries,
    skip: modifiers.skip,
    only: modifiers.only,
  }
  current.tests.push(testCase)
  allTests.push(testCase)
}

export interface TestFunction {
  (name: string, fn: () => void | Promise<void>): void
  skip(name: string, fn: () => void | Promise<void>): void
  only(name: string, fn: () => void | Promise<void>): void
  setTimeout(ms: number): void
  setRetries(count: number): void
}

export const test: TestFunction = Object.assign(
  (name: string, fn: () => void | Promise<void>) => register(name, fn, { skip: false, only: false }),
  {
    skip: (name: string, fn: () => void | Promise<void>) => register(name, fn, { skip: true, only: false }),
    only: (name: string, fn: () => void | Promise<void>) => register(name, fn, { skip: false, only: true }),
    setTimeout: (ms: number) => {
      current.tests.forEach((entry) => (entry.timeoutMs = ms))
    },
    setRetries: (count: number) => {
      current.tests.forEach((entry) => (entry.retries = count))
    },
  },
)

export const it = test

export function beforeEach(fn: () => void | Promise<void>): void {
  current.beforeEach.push(fn)
}

export function afterEach(fn: () => void | Promise<void>): void {
  current.afterEach.push(fn)
}

/** Remove every registered test (used by the runner's own tests). */
export function resetRegistry(): void {
  root.tests.length = 0
  root.suites.length = 0
  root.beforeEach.length = 0
  root.afterEach.length = 0
  allTests.length = 0
  current = root
}

export function registry(): { root: Suite; tests: TestCase[] } {
  return { root, tests: allTests }
}

function ancestorsOf(target: TestCase): Suite[] {
  const path: Suite[] = []
  const walk = (suite: Suite): boolean => {
    if (suite.tests.includes(target)) return true
    for (const child of suite.suites) {
      path.push(child)
      if (walk(child)) return true
      path.pop()
    }
    return false
  }
  walk(root)
  return [root, ...path]
}

async function withTimeout(fn: () => void | Promise<void>, timeoutMs: number, label: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      Promise.resolve().then(fn),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new AssertionError(`${label} timed out after ${timeoutMs}ms`)), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function run(options: RunOptions = {}): Promise<RunSummary> {
  const started = Date.now()
  const reporters = options.reporter ? (Array.isArray(options.reporter) ? options.reporter : [options.reporter]) : []
  const onlyTests = allTests.filter((entry) => entry.only)
  const grep = options.grep ? (typeof options.grep === 'string' ? new RegExp(options.grep) : options.grep) : undefined
  let selected = (onlyTests.length > 0 ? onlyTests : allTests).filter((entry) => !grep || grep.test(entry.fullName))
  if (options.tags?.length) {
    selected = selected.filter((entry) => options.tags!.some((tag) => entry.tags?.includes(tag) || entry.fullName.includes(`@${tag}`)))
  }
  if (options.shard) {
    const { index, total } = options.shard
    if (index < 1 || index > total) throw new Error(`invalid shard ${index}/${total}`)
    selected = selected.filter((_entry, position) => position % total === index - 1)
  }

  const results: TestResult[] = []
  const metrics: RunnerMetrics = { tests: 0, passed: 0, failed: 0, skipped: 0, flaky: 0, retries: 0, durationMs: 0 }
  for (const testCase of selected) {
    metrics.tests++
    if (testCase.skip) {
      metrics.skipped++
      const result: TestResult = { fullName: testCase.fullName, status: 'skipped', durationMs: 0, attempts: 0 }
      results.push(result)
      for (const reporter of reporters) reporter.onTestEnd?.(result)
      continue
    }
    const timeoutMs = testCase.timeoutMs ?? options.timeoutMs ?? 5_000
    const retries = testCase.retries ?? options.retries ?? 0
    const suites = ancestorsOf(testCase)
    const testStarted = Date.now()
    let attempts = 0
    let failure: unknown
    for (let attempt = 0; attempt <= retries; attempt++) {
      attempts++
      if (attempt > 0) metrics.retries++
      try {
        for (const suite of suites) for (const hook of suite.beforeEach) await withTimeout(hook, timeoutMs, `beforeEach ${suite.fullName || 'root'}`)
        await withTimeout(testCase.fn, timeoutMs, testCase.fullName)
        for (const suite of [...suites].reverse()) for (const hook of suite.afterEach) await withTimeout(hook, timeoutMs, `afterEach ${suite.fullName || 'root'}`)
        failure = undefined
        break
      } catch (error) {
        failure = error
      }
    }
    const durationMs = Date.now() - testStarted
    const status: TestStatus = failure ? 'failed' : attempts > 1 ? 'flaky' : 'passed'
    if (status === 'failed') metrics.failed++
    else {
      metrics.passed++
      if (status === 'flaky') metrics.flaky++
    }
    const result: TestResult = {
      fullName: testCase.fullName,
      status,
      durationMs,
      attempts,
      error: failure instanceof Error ? failure.message : failure ? String(failure) : undefined,
      stack: failure instanceof Error ? failure.stack : undefined,
    }
    results.push(result)
    for (const reporter of reporters) reporter.onTestEnd?.(result)
    if (status === 'failed' && options.bail) break
  }

  metrics.durationMs = Date.now() - started
  const summary: RunSummary = { results, metrics, ok: metrics.failed === 0 }
  for (const reporter of reporters) reporter.onEnd?.(summary)
  return summary
}

export function jsonReporter(path?: string): Reporter {
  return {
    onEnd(summary) {
      const payload = JSON.stringify(
        { ...summary, results: summary.results.map((result) => ({ ...result, stack: undefined })) },
        null,
        2,
      )
      if (path) {
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, payload)
      } else {
        process.stdout.write(`${payload}\n`)
      }
    },
  }
}

export function listReporter(output: { write(chunk: string): void } = process.stdout): Reporter {
  return {
    onTestEnd(result) {
      const icon = result.status === 'passed' ? '✓' : result.status === 'skipped' ? '-' : result.status === 'flaky' ? '~' : '✗'
      output.write(`${icon} ${result.fullName} (${result.durationMs}ms)${result.error ? `\n    ${result.error}` : ''}\n`)
    },
    onEnd(summary) {
      output.write(
        `\n${summary.metrics.passed} passed, ${summary.metrics.failed} failed, ${summary.metrics.skipped} skipped, ${summary.metrics.flaky} flaky (${summary.metrics.durationMs}ms)\n`,
      )
    },
  }
}

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

interface VisibleLike {
  isVisible(): Promise<boolean>
}
interface TextLike {
  textContent(): Promise<string | null>
}
interface UrlLike {
  url(): Promise<string>
}

export interface Expect {
  toBe(expected: unknown): void
  toEqual(expected: unknown): void
  toBeTruthy(): void
  toBeFalsy(): void
  toBeDefined(): void
  toBeNull(): void
  toContain(expected: unknown): void
  toMatch(expected: RegExp | string): void
  toHaveLength(expected: number): void
  toBeGreaterThan(expected: number): void
  toBeLessThan(expected: number): void
  toThrow(expected?: string | RegExp | (new (...args: never[]) => Error)): void
  toBeVisible(options?: { timeoutMs?: number }): Promise<void>
  toHaveText(expected: string | RegExp, options?: { timeoutMs?: number }): Promise<void>
  toHaveURL(expected: string | RegExp, options?: { timeoutMs?: number }): Promise<void>
  not: Expect
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

export function expect(actual: unknown): Expect {
  const matchers: Expect = {
    toBe(expected) {
      if (!Object.is(actual, expected)) throw new AssertionError(`expected ${describeValue(actual)} to be ${describeValue(expected)}`)
    },
    toEqual(expected) {
      const left = JSON.stringify(actual)
      const right = JSON.stringify(expected)
      if (left !== right) throw new AssertionError(`expected ${left} to equal ${right}`)
    },
    toBeTruthy() {
      if (!actual) throw new AssertionError(`expected ${describeValue(actual)} to be truthy`)
    },
    toBeFalsy() {
      if (actual) throw new AssertionError(`expected ${describeValue(actual)} to be falsy`)
    },
    toBeDefined() {
      if (actual === undefined) throw new AssertionError('expected value to be defined')
    },
    toBeNull() {
      if (actual !== null) throw new AssertionError(`expected ${describeValue(actual)} to be null`)
    },
    toContain(expected) {
      if (typeof actual === 'string') {
        if (!actual.includes(String(expected))) throw new AssertionError(`expected ${describeValue(actual)} to contain ${describeValue(expected)}`)
        return
      }
      if (Array.isArray(actual)) {
        if (!actual.some((entry) => JSON.stringify(entry) === JSON.stringify(expected))) {
          throw new AssertionError(`expected array to contain ${describeValue(expected)}`)
        }
        return
      }
      throw new AssertionError('toContain requires a string or array')
    },
    toMatch(expected) {
      const pattern = expected instanceof RegExp ? expected : new RegExp(expected)
      if (!pattern.test(String(actual))) throw new AssertionError(`expected ${describeValue(actual)} to match ${pattern}`)
    },
    toHaveLength(expected) {
      const length = (actual as { length?: number })?.length
      if (length !== expected) throw new AssertionError(`expected length ${expected} but got ${length}`)
    },
    toBeGreaterThan(expected) {
      if (!(Number(actual) > expected)) throw new AssertionError(`expected ${describeValue(actual)} > ${expected}`)
    },
    toBeLessThan(expected) {
      if (!(Number(actual) < expected)) throw new AssertionError(`expected ${describeValue(actual)} < ${expected}`)
    },
    toThrow(expected) {
      if (typeof actual !== 'function') throw new AssertionError('toThrow requires a function')
      let thrown: unknown
      try {
        ;(actual as () => void)()
      } catch (error) {
        thrown = error
      }
      if (thrown === undefined) throw new AssertionError('expected function to throw')
      if (typeof expected === 'string' && !(thrown instanceof Error && thrown.message.includes(expected))) {
        throw new AssertionError(`expected error message to contain ${describeValue(expected)} but got ${(thrown as Error).message}`)
      }
      if (expected instanceof RegExp && !expected.test((thrown as Error).message)) {
        throw new AssertionError(`expected error message to match ${expected}`)
      }
      if (typeof expected === 'function' && !(thrown instanceof (expected as new () => Error))) {
        throw new AssertionError('expected error to be an instance of the given class')
      }
    },
    async toBeVisible(options = {}) {
      await poll(async () => (actual as VisibleLike).isVisible(), (visible) => visible === true, options.timeoutMs ?? 5_000, 'element to be visible')
    },
    async toHaveText(expected, options = {}) {
      await poll(
        async () => (actual as TextLike).textContent(),
        (text) => (expected instanceof RegExp ? expected.test(text ?? '') : text === expected),
        options.timeoutMs ?? 5_000,
        `text ${describeValue(expected)}`,
      )
    },
    async toHaveURL(expected, options = {}) {
      await poll(
        async () => (actual as UrlLike).url(),
        (url) => (expected instanceof RegExp ? expected.test(url) : url === expected),
        options.timeoutMs ?? 5_000,
        `URL ${describeValue(expected)}`,
      )
    },
    get not(): Expect {
      return negate(matchers)
    },
  }
  return matchers
}

async function poll<T>(read: () => Promise<T>, predicate: (value: T) => boolean, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let last: T | undefined
  while (Date.now() < deadline) {
    last = await read()
    if (predicate(last)) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new AssertionError(`expected ${label} (last value ${describeValue(last)})`)
}

function negate(matchers: Expect): Expect {
  const inverted: Partial<Expect> = {}
  for (const key of Object.keys(matchers) as (keyof Expect)[]) {
    if (key === 'not') continue
    const original = matchers[key] as (...args: unknown[]) => unknown
    inverted[key] = ((...args: unknown[]) => {
      try {
        const value = original(...args)
        if (value instanceof Promise) return value.then(() => {
          throw new AssertionError('expected assertion to fail')
        }, () => undefined)
        throw new AssertionError('expected assertion to fail')
      } catch (error) {
        if (error instanceof AssertionError && error.message === 'expected assertion to fail') throw error
        return undefined
      }
    }) as never
  }
  return inverted as Expect
}
