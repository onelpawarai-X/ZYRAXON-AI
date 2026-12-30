// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Assertion library with the `bun:test`/`jest` matcher surface.
 *
 * The monorepo runs suites under `bun test` in CI and under `node --test` with
 * the `bun:test` shim locally, and the two do not expose the same matchers. This
 * implementation is runtime independent so a suite behaves identically on both.
 */
import { asymmetric, deepEqual, format, isAsymmetric, type AsymmetricMatcher } from "./equal.ts"

export class AssertionError extends Error {
  readonly expected: unknown
  readonly actual: unknown
  constructor(message: string, actual: unknown, expected: unknown) {
    super(message)
    this.name = "AssertionError"
    this.actual = actual
    this.expected = expected
  }
}

type Matcher = (...args: any[]) => void

export interface Matchers {
  toBe(expected: unknown): void
  toEqual(expected: unknown): void
  toStrictEqual(expected: unknown): void
  toBeTruthy(): void
  toBeFalsy(): void
  toBeNull(): void
  toBeUndefined(): void
  toBeDefined(): void
  toBeNaN(): void
  toBeFinite(): void
  toBeTypeOf(type: string): void
  toBeInstanceOf(constructor: abstract new (...args: any[]) => any): void
  toBeGreaterThan(expected: number | bigint): void
  toBeGreaterThanOrEqual(expected: number | bigint): void
  toBeLessThan(expected: number | bigint): void
  toBeLessThanOrEqual(expected: number | bigint): void
  toBeCloseTo(expected: number, precision?: number): void
  toContain(expected: unknown): void
  toContainEqual(expected: unknown): void
  toInclude(expected: unknown): void
  toHaveLength(expected: number): void
  toHaveProperty(path: string | string[], value?: unknown): void
  toMatch(expected: string | RegExp): void
  toMatchObject(expected: unknown): void
  toStartWith(expected: string): void
  toEndWith(expected: string): void
  toThrow(expected?: string | RegExp | (abstract new (...args: any[]) => any)): void
  toThrowError(expected?: string | RegExp): void
  toSatisfy(predicate: (value: any) => boolean, message?: string): void
  resolves: AsyncMatchers
  rejects: AsyncMatchers
  not: Matchers
}

/** Same matcher surface, awaited against the settled promise. */
export type AsyncMatchers = {
  [K in keyof Omit<Matchers, "not" | "resolves" | "rejects">]: Matchers[K] extends (...args: infer A) => void
    ? (...args: A) => Promise<void>
    : never
}

function fail(message: string, actual: unknown, expected: unknown): never {
  throw new AssertionError(message, actual, expected)
}

function describeValue(value: unknown): string {
  return format(value)
}

function hasOwnPath(value: unknown, path: string[]): boolean {
  let current: any = value
  for (const key of path) {
    if (current === null || current === undefined) return false
    if (typeof current !== "object" && typeof current !== "function") return false
    if (!(key in (current as object))) return false
    current = current[key]
  }
  return true
}

function readPath(value: unknown, path: string[]): unknown {
  let current: any = value
  for (const key of path) current = current?.[key]
  return current
}

function splitPath(path: string | string[]): string[] {
  if (Array.isArray(path)) return path
  return path.split(".").filter(Boolean)
}

function toMatcherRegExp(expected: string | RegExp): RegExp {
  return expected instanceof RegExp ? expected : new RegExp(expected)
}

function asFunction(value: unknown): () => unknown {
  if (typeof value !== "function") fail(`expected a function, received ${describeValue(value)}`, value, "function")
  return value as () => unknown
}

/**
 * Builds the matcher set for a value. `negated` flips every assertion, and
 * `from` describes where the value came from (used in failure messages).
 */
function buildMatchers(actual: unknown, negated: boolean, from = "value"): Matchers {
  const check = (pass: boolean, message: string, expected?: unknown) => {
    if (negated ? !pass : pass) return
    const prefix = negated ? `expected ${from} not to ` : `expected ${from} to `
    fail(`${prefix}${message}`, actual, expected)
  }

  const matchers: Matchers = {
    toBe(expected) {
      check(Object.is(actual, expected), `be ${describeValue(expected)} (received ${describeValue(actual)})`, expected)
    },
    toEqual(expected) {
      check(deepEqual(actual, expected), `equal ${describeValue(expected)} (received ${describeValue(actual)})`, expected)
    },
    toStrictEqual(expected) {
      check(
        deepEqual(actual, expected, true),
        `strictly equal ${describeValue(expected)} (received ${describeValue(actual)})`,
        expected,
      )
    },
    toBeTruthy() {
      check(Boolean(actual), `be truthy (received ${describeValue(actual)})`, true)
    },
    toBeFalsy() {
      check(!actual, `be falsy (received ${describeValue(actual)})`, false)
    },
    toBeNull() {
      check(actual === null, `be null (received ${describeValue(actual)})`, null)
    },
    toBeUndefined() {
      check(actual === undefined, `be undefined (received ${describeValue(actual)})`, undefined)
    },
    toBeDefined() {
      check(actual !== undefined, "be defined", "defined")
    },
    toBeNaN() {
      check(typeof actual === "number" && Number.isNaN(actual), `be NaN (received ${describeValue(actual)})`, NaN)
    },
    toBeFinite() {
      check(typeof actual === "number" && Number.isFinite(actual), `be finite (received ${describeValue(actual)})`, "finite")
    },
    toBeTypeOf(type) {
      check(typeof actual === type, `be of type ${type} (received ${typeof actual})`, type)
    },
    toBeInstanceOf(constructor) {
      check(actual instanceof constructor, `be an instance of ${constructor.name}`, constructor.name)
    },
    toBeGreaterThan(expected) {
      check((actual as number) > expected, `be greater than ${expected} (received ${describeValue(actual)})`, expected)
    },
    toBeGreaterThanOrEqual(expected) {
      check((actual as number) >= expected, `be >= ${expected} (received ${describeValue(actual)})`, expected)
    },
    toBeLessThan(expected) {
      check((actual as number) < expected, `be less than ${expected} (received ${describeValue(actual)})`, expected)
    },
    toBeLessThanOrEqual(expected) {
      check((actual as number) <= expected, `be <= ${expected} (received ${describeValue(actual)})`, expected)
    },
    toBeCloseTo(expected, precision = 2) {
      const tolerance = 10 ** -precision / 2
      const pass = typeof actual === "number" && Math.abs(actual - expected) < tolerance
      check(pass, `be close to ${expected} (received ${describeValue(actual)})`, expected)
    },
    toContain(expected) {
      const value = actual as any
      let pass: boolean
      if (typeof value === "string") pass = value.includes(String(expected))
      else if (value instanceof Set) pass = value.has(expected)
      else if (Array.isArray(value)) pass = value.includes(expected)
      else pass = false
      check(pass, `contain ${describeValue(expected)} (received ${describeValue(actual)})`, expected)
    },
    toContainEqual(expected) {
      const pass = Array.isArray(actual) && actual.some((item) => deepEqual(item, expected))
      check(pass, `contain an item equal to ${describeValue(expected)}`, expected)
    },
    toInclude(expected) {
      matchers.toContain(expected)
    },
    toHaveLength(expected) {
      const length = (actual as { length?: number } | null | undefined)?.length
      check(length === expected, `have length ${expected} (received ${describeValue(length)})`, expected)
    },
    toHaveProperty(path, value) {
      const segments = splitPath(path)
      const present = hasOwnPath(actual, segments)
      if (value === undefined) {
        check(present, `have property ${JSON.stringify(segments.join("."))}`, path)
        return
      }
      const found = readPath(actual, segments)
      check(present && deepEqual(found, value), `have property ${JSON.stringify(segments.join("."))} = ${describeValue(value)} (received ${describeValue(found)})`, value)
    },
    toMatch(expected) {
      const pattern = toMatcherRegExp(expected)
      check(typeof actual === "string" && pattern.test(actual), `match ${pattern} (received ${describeValue(actual)})`, expected)
    },
    toMatchObject(expected) {
      const matches = (value: unknown, wanted: unknown): boolean => {
        if (isAsymmetric(wanted)) return wanted.asymmetricMatch(value)
        if (wanted === null || typeof wanted !== "object") return Object.is(value, wanted)
        if (value === null || typeof value !== "object") return false
        if (Array.isArray(wanted)) {
          if (!Array.isArray(value) || value.length !== wanted.length) return false
          return wanted.every((item, index) => matches(value[index], item))
        }
        return Object.entries(wanted as Record<string, unknown>).every(([key, item]) =>
          matches((value as Record<string, unknown>)[key], item),
        )
      }
      check(matches(actual, expected), `match object ${describeValue(expected)} (received ${describeValue(actual)})`, expected)
    },
    toStartWith(expected) {
      check(
        typeof actual === "string" && actual.startsWith(expected),
        `start with ${describeValue(expected)} (received ${describeValue(actual)})`,
        expected,
      )
    },
    toEndWith(expected) {
      check(
        typeof actual === "string" && actual.endsWith(expected),
        `end with ${describeValue(expected)} (received ${describeValue(actual)})`,
        expected,
      )
    },
    toThrow(expected) {
      const fn = asFunction(actual)
      let threw = false
      let error: unknown
      try {
        fn()
      } catch (caught) {
        threw = true
        error = caught
      }
      if (negated) {
        if (threw) fail(`expected ${from} not to throw, received ${describeValue(error)}`, error, expected)
        return
      }
      if (!threw) fail(`expected ${from} to throw`, actual, expected)
      if (expected === undefined) return
      if (expected instanceof RegExp) {
        const message = error instanceof Error ? error.message : String(error)
        if (!expected.test(message)) fail(`expected error ${describeValue(message)} to match ${expected}`, message, expected)
        return
      }
      if (typeof expected === "function") {
        if (!(error instanceof expected)) {
          fail(`expected error ${describeValue(error)} to be an instance of ${expected.name}`, error, expected.name)
        }
        return
      }
      const message = error instanceof Error ? error.message : String(error)
      if (!message.includes(expected)) fail(`expected error ${describeValue(message)} to contain ${describeValue(expected)}`, message, expected)
    },
    toThrowError(expected) {
      matchers.toThrow(expected as string | RegExp | undefined)
    },
    toSatisfy(predicate, message) {
      const pass = predicate(actual)
      check(pass, message ?? `satisfy the predicate (received ${describeValue(actual)})`, "predicate")
    },
    not: undefined as unknown as Matchers,
    resolves: undefined as unknown as AsyncMatchers,
    rejects: undefined as unknown as AsyncMatchers,
  }

  let notMatchers: Matchers | undefined
  Object.defineProperty(matchers, "not", {
    get: () => (notMatchers ??= buildMatchers(actual, !negated, from)),
    enumerable: true,
  })

  const isThenable = actual !== null && typeof actual === "object" && typeof (actual as PromiseLike<unknown>).then === "function"
  const rejectNonPromise = async (): Promise<void> => {
    throw new AssertionError(`expected a promise, received ${describeValue(actual)}`, actual, "promise")
  }
  const unavailable = new Proxy({}, { get: () => rejectNonPromise }) as AsyncMatchers
  Object.defineProperty(matchers, "resolves", {
    value: isThenable ? buildAsyncMatchers(actual as Promise<unknown>, "resolves") : unavailable,
    enumerable: true,
  })
  Object.defineProperty(matchers, "rejects", {
    value: isThenable ? buildAsyncMatchers(actual as Promise<unknown>, "rejects") : unavailable,
    enumerable: true,
  })
  return matchers
}

async function settle(promise: Promise<unknown>): Promise<{ ok: boolean; value?: unknown; error?: unknown }> {
  try {
    return { ok: true, value: await promise }
  } catch (error) {
    return { ok: false, error }
  }
}

function buildAsyncMatchers(promise: Promise<unknown>, mode: "resolves" | "rejects"): Record<string, unknown> {
  const apply = (name: keyof Matchers) =>
    async (...args: any[]) => {
      const outcome = await settle(promise)
      if (mode === "resolves") {
        if (!outcome.ok) {
          throw new AssertionError(
            `expected promise to resolve, rejected with ${describeValue(outcome.error)}`,
            outcome.error,
            "resolve",
          )
        }
        const matchers = buildMatchers(outcome.value, false, "resolved value")
        ;(matchers[name] as Matcher)(...args)
        return
      }
      if (outcome.ok) {
        throw new AssertionError(
          `expected promise to reject, resolved with ${describeValue(outcome.value)}`,
          outcome.value,
          "reject",
        )
      }
      if (name === "toThrow" || name === "toThrowError") {
        buildMatchers(() => {
          throw outcome.error
        }, false, "rejection").toThrow(args[0])
        return
      }
      const matchers = buildMatchers(outcome.error, false, "rejection")
      ;(matchers[name] as Matcher)(...args)
    }

  const names: Array<keyof Matchers> = [
    "toBe",
    "toEqual",
    "toStrictEqual",
    "toBeTruthy",
    "toBeFalsy",
    "toBeNull",
    "toBeUndefined",
    "toBeDefined",
    "toBeNaN",
    "toBeFinite",
    "toBeTypeOf",
    "toBeInstanceOf",
    "toBeGreaterThan",
    "toBeGreaterThanOrEqual",
    "toBeLessThan",
    "toBeLessThanOrEqual",
    "toBeCloseTo",
    "toContain",
    "toContainEqual",
    "toInclude",
    "toHaveLength",
    "toHaveProperty",
    "toMatch",
    "toMatchObject",
    "toStartWith",
    "toEndWith",
    "toThrow",
    "toThrowError",
    "toSatisfy",
  ]

  const built: Record<string, unknown> = {}
  for (const name of names) built[name] = apply(name)
  built.not = built
  return built
}

function asymmetricMatcher(description: string, matches: (value: unknown) => boolean): AsymmetricMatcher {
  return {
    [asymmetric]: true,
    asymmetricMatch: matches,
    toString: () => description,
  }
}

export interface AsymmetricExpect {
  stringContaining(expected: string): AsymmetricMatcher
  stringMatching(expected: string | RegExp): AsymmetricMatcher
  any(constructor: abstract new (...args: any[]) => any): AsymmetricMatcher
  anything(): AsymmetricMatcher
  objectContaining(expected: Record<string, unknown>): AsymmetricMatcher
  arrayContaining(expected: unknown[]): AsymmetricMatcher
  closeTo(expected: number, precision?: number): AsymmetricMatcher
}

export function expect(actual: unknown): Matchers {
  return buildMatchers(actual, false)
}

expect.stringContaining = (expected: string) =>
  asymmetricMatcher(`StringContaining ${JSON.stringify(expected)}`, (value) => typeof value === "string" && value.includes(expected))
expect.stringMatching = (expected: string | RegExp) => {
  const pattern = toMatcherRegExp(expected)
  return asymmetricMatcher(`StringMatching ${pattern}`, (value) => typeof value === "string" && pattern.test(value))
}
expect.any = (constructor: abstract new (...args: any[]) => any) =>
  asymmetricMatcher(`Any<${constructor.name}>`, (value) => value instanceof constructor)
expect.anything = () => asymmetricMatcher("Anything", (value) => value !== null && value !== undefined)
expect.objectContaining = (expected: Record<string, unknown>) =>
  asymmetricMatcher(`ObjectContaining ${describeValue(expected)}`, (value) => {
    if (value === null || typeof value !== "object") return false
    return Object.entries(expected).every(([key, item]) => deepEqual((value as Record<string, unknown>)[key], item))
  })
expect.arrayContaining = (expected: unknown[]) =>
  asymmetricMatcher(`ArrayContaining ${describeValue(expected)}`, (value) =>
    Array.isArray(value) && expected.every((item) => value.some((candidate) => deepEqual(candidate, item))),
  )
expect.closeTo = (expected: number, precision = 2) => {
  const tolerance = 10 ** -precision / 2
  return asymmetricMatcher(`CloseTo ${expected}`, (value) => typeof value === "number" && Math.abs(value - expected) < tolerance)
}

export default expect
