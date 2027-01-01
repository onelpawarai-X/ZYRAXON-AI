// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Typed, dependency-free functional utilities.
 *
 * Functions are data-first so they compose with `pipe`. Lazy variants return
 * iterables and never materialise intermediate arrays.
 */

export type Predicate<T> = (value: T, index: number, data: readonly T[]) => boolean
export type Mapper<T, U> = (value: T, index: number, data: readonly T[]) => U
export type Reducer<T, A> = (acc: A, value: T, index: number, data: readonly T[]) => A
export type Comparator<T> = (a: T, b: T) => number

/** A function that takes the piped value as its first argument. */
export type Unary<T, U> = (value: T) => U

export function pipe<A>(value: A): A
export function pipe<A, B>(value: A, ab: Unary<A, B>): B
export function pipe<A, B, C>(value: A, ab: Unary<A, B>, bc: Unary<B, C>): C
export function pipe<A, B, C, D>(value: A, ab: Unary<A, B>, bc: Unary<B, C>, cd: Unary<C, D>): D
export function pipe<A, B, C, D, E>(value: A, ab: Unary<A, B>, bc: Unary<B, C>, cd: Unary<C, D>, de: Unary<D, E>): E
export function pipe<A, B, C, D, E, F>(
  value: A,
  ab: Unary<A, B>,
  bc: Unary<B, C>,
  cd: Unary<C, D>,
  de: Unary<D, E>,
  ef: Unary<E, F>,
): F
export function pipe(value: unknown, ...fns: Array<(input: unknown) => unknown>): unknown {
  let result = value
  for (const fn of fns) result = fn(result)
  return result
}

export function identity<T>(value: T): T {
  return value
}

export function constant<T>(value: T): () => T {
  return () => value
}

export function noop(): void {}

/** Apply `fn` to `value` and return `value` (useful for logging inside a pipe). */
export function tap<T>(value: T, fn: (value: T) => void): T {
  fn(value)
  return value
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export function map<T, U>(data: readonly T[], fn: Mapper<T, U>): U[] {
  const out = new Array<U>(data.length)
  for (let i = 0; i < data.length; i++) out[i] = fn(data[i]!, i, data)
  return out
}

export function filter<T>(data: readonly T[], fn: Predicate<T>): T[] {
  const out: T[] = []
  for (let i = 0; i < data.length; i++) {
    const value = data[i]!
    if (fn(value, i, data)) out.push(value)
  }
  return out
}

export function reject<T>(data: readonly T[], fn: Predicate<T>): T[] {
  return filter(data, (value, index, all) => !fn(value, index, all))
}

export function reduce<T, A>(data: readonly T[], fn: Reducer<T, A>, initial: A): A {
  let acc = initial
  for (let i = 0; i < data.length; i++) acc = fn(acc, data[i]!, i, data)
  return acc
}

export function flatMap<T, U>(data: readonly T[], fn: Mapper<T, readonly U[]>): U[] {
  const out: U[] = []
  for (let i = 0; i < data.length; i++) {
    const chunk = fn(data[i]!, i, data)
    for (let j = 0; j < chunk.length; j++) out.push(chunk[j]!)
  }
  return out
}

export function forEach<T>(data: readonly T[], fn: (value: T, index: number) => void): void {
  for (let i = 0; i < data.length; i++) fn(data[i]!, i)
}

export function find<T>(data: readonly T[], fn: Predicate<T>): T | undefined {
  for (let i = 0; i < data.length; i++) if (fn(data[i]!, i, data)) return data[i]
  return undefined
}

export function findIndex<T>(data: readonly T[], fn: Predicate<T>): number {
  for (let i = 0; i < data.length; i++) if (fn(data[i]!, i, data)) return i
  return -1
}

export function some<T>(data: readonly T[], fn: Predicate<T>): boolean {
  return findIndex(data, fn) !== -1
}

export function every<T>(data: readonly T[], fn: Predicate<T>): boolean {
  for (let i = 0; i < data.length; i++) if (!fn(data[i]!, i, data)) return false
  return true
}

export function countBy<T, K extends PropertyKey>(data: readonly T[], fn: (value: T) => K): Record<K, number> {
  const out = {} as Record<K, number>
  for (const value of data) {
    const key = fn(value)
    out[key] = (out[key] ?? 0) + 1
  }
  return out
}

export function groupBy<T, K extends PropertyKey>(data: readonly T[], fn: (value: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>
  for (const value of data) {
    const key = fn(value)
    ;(out[key] ??= []).push(value)
  }
  return out
}

export function indexBy<T, K extends PropertyKey>(data: readonly T[], fn: (value: T) => K): Record<K, T> {
  const out = {} as Record<K, T>
  for (const value of data) out[fn(value)] = value
  return out
}

export function unique<T>(data: readonly T[]): T[] {
  return [...new Set(data)]
}

export function uniqueBy<T, K>(data: readonly T[], fn: (value: T) => K): T[] {
  const seen = new Set<K>()
  const out: T[] = []
  for (const value of data) {
    const key = fn(value)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(value)
  }
  return out
}

export function chunk<T>(data: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size <= 0) throw new RangeError("chunk size must be a positive integer")
  const out: T[][] = []
  for (let i = 0; i < data.length; i += size) out.push(data.slice(i, i + size))
  return out
}

export function partition<T>(data: readonly T[], fn: Predicate<T>): [T[], T[]] {
  const yes: T[] = []
  const no: T[] = []
  for (let i = 0; i < data.length; i++) (fn(data[i]!, i, data) ? yes : no).push(data[i]!)
  return [yes, no]
}

export function sortBy<T>(data: readonly T[], ...selectors: Array<(value: T) => number | string | boolean>): T[] {
  return [...data].sort((a, b) => {
    for (const selector of selectors) {
      const left = selector(a)
      const right = selector(b)
      if (left < right) return -1
      if (left > right) return 1
    }
    return 0
  })
}

export function sort<T>(data: readonly T[], compare: Comparator<T>): T[] {
  return [...data].sort(compare)
}

export function take<T>(data: readonly T[], count: number): T[] {
  return count <= 0 ? [] : data.slice(0, count)
}

export function drop<T>(data: readonly T[], count: number): T[] {
  return count <= 0 ? [...data] : data.slice(count)
}

export function takeWhile<T>(data: readonly T[], fn: Predicate<T>): T[] {
  const out: T[] = []
  for (let i = 0; i < data.length; i++) {
    if (!fn(data[i]!, i, data)) break
    out.push(data[i]!)
  }
  return out
}

export function dropWhile<T>(data: readonly T[], fn: Predicate<T>): T[] {
  let index = 0
  while (index < data.length && fn(data[index]!, index, data)) index++
  return data.slice(index)
}

export function first<T>(data: readonly T[]): T | undefined {
  return data[0]
}

export function last<T>(data: readonly T[]): T | undefined {
  return data[data.length - 1]
}

export function at<T>(data: readonly T[], index: number): T | undefined {
  return index < 0 ? data[data.length + index] : data[index]
}

export function reverse<T>(data: readonly T[]): T[] {
  return [...data].reverse()
}

export function range(start: number, end: number, step = 1): number[] {
  if (step === 0) throw new RangeError("range step must not be zero")
  const out: number[] = []
  if (step > 0) for (let value = start; value < end; value += step) out.push(value)
  else for (let value = start; value > end; value += step) out.push(value)
  return out
}

export function zip<A, B>(left: readonly A[], right: readonly B[]): Array<[A, B]> {
  const length = Math.min(left.length, right.length)
  const out = new Array<[A, B]>(length)
  for (let i = 0; i < length; i++) out[i] = [left[i]!, right[i]!]
  return out
}

export function unzip<A, B>(data: ReadonlyArray<readonly [A, B]>): [A[], B[]] {
  const left: A[] = []
  const right: B[] = []
  for (const [a, b] of data) {
    left.push(a)
    right.push(b)
  }
  return [left, right]
}

export function flatten<T>(data: ReadonlyArray<readonly T[]>): T[] {
  const out: T[] = []
  for (const chunk of data) for (const value of chunk) out.push(value)
  return out
}

export function flattenDeep<T>(data: ReadonlyArray<T | readonly T[]>): T[] {
  const out: T[] = []
  const walk = (value: T | readonly T[]) => {
    if (Array.isArray(value)) for (const item of value) walk(item as T | readonly T[])
    else out.push(value as T)
  }
  for (const value of data) walk(value)
  return out
}

export function sum(data: readonly number[]): number {
  let total = 0
  for (const value of data) total += value
  return total
}

export function sumBy<T>(data: readonly T[], fn: (value: T) => number): number {
  let total = 0
  for (const value of data) total += fn(value)
  return total
}

export function mean(data: readonly number[]): number {
  return data.length === 0 ? Number.NaN : sum(data) / data.length
}

export function meanBy<T>(data: readonly T[], fn: (value: T) => number): number {
  return data.length === 0 ? Number.NaN : sumBy(data, fn) / data.length
}

export function median(data: readonly number[]): number {
  if (data.length === 0) return Number.NaN
  const sorted = [...data].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
}

export function minBy<T>(data: readonly T[], fn: (value: T) => number): T | undefined {
  let best: T | undefined
  let bestScore = Number.POSITIVE_INFINITY
  for (const value of data) {
    const score = fn(value)
    if (score < bestScore) {
      best = value
      bestScore = score
    }
  }
  return best
}

export function maxBy<T>(data: readonly T[], fn: (value: T) => number): T | undefined {
  let best: T | undefined
  let bestScore = Number.NEGATIVE_INFINITY
  for (const value of data) {
    const score = fn(value)
    if (score > bestScore) {
      best = value
      bestScore = score
    }
  }
  return best
}

export function difference<T>(data: readonly T[], other: readonly T[]): T[] {
  const excluded = new Set(other)
  return data.filter((value) => !excluded.has(value))
}

export function intersection<T>(data: readonly T[], other: readonly T[]): T[] {
  const allowed = new Set(other)
  return unique(data.filter((value) => allowed.has(value)))
}

export function union<T>(left: readonly T[], right: readonly T[]): T[] {
  return unique([...left, ...right])
}

export function symmetricDifference<T>(left: readonly T[], right: readonly T[]): T[] {
  const leftSet = new Set(left)
  const rightSet = new Set(right)
  return unique([...left.filter((value) => !rightSet.has(value)), ...right.filter((value) => !leftSet.has(value))])
}

export function shuffle<T>(data: readonly T[], random: () => number = Math.random): T[] {
  const out = [...data]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const tmp = out[i]!
    out[i] = out[j]!
    out[j] = tmp
  }
  return out
}

export function sample<T>(data: readonly T[], count = 1, random: () => number = Math.random): T[] {
  return take(shuffle(data, random), count)
}

export function times<T>(count: number, fn: (index: number) => T): T[] {
  const out: T[] = []
  for (let i = 0; i < count; i++) out.push(fn(i))
  return out
}

// ---------------------------------------------------------------------------
// Objects
// ---------------------------------------------------------------------------

export function keys<T extends object>(data: T): Array<keyof T & string> {
  return Object.keys(data) as Array<keyof T & string>
}

export function values<T extends object>(data: T): Array<T[keyof T]> {
  return Object.values(data) as Array<T[keyof T]>
}

export function entries<T extends object>(data: T): Array<[keyof T & string, T[keyof T]]> {
  return Object.entries(data) as Array<[keyof T & string, T[keyof T]]>
}

export function fromEntries<K extends PropertyKey, V>(data: ReadonlyArray<readonly [K, V]>): Record<K, V> {
  const out = {} as Record<K, V>
  for (const [key, value] of data) out[key] = value
  return out
}

export function mapToObj<T, K extends PropertyKey, V>(
  data: readonly T[],
  fn: (value: T, index: number) => readonly [K, V],
): Record<K, V> {
  const out = {} as Record<K, V>
  for (let i = 0; i < data.length; i++) {
    const [key, value] = fn(data[i]!, i)
    out[key] = value
  }
  return out
}

export function pick<T extends object, K extends keyof T>(data: T, ...names: K[]): Pick<T, K> {
  const out = {} as Pick<T, K>
  for (const name of names) if (name in data) out[name] = data[name]
  return out
}

export function omit<T extends object, K extends keyof T>(data: T, ...names: K[]): Omit<T, K> {
  const excluded = new Set<PropertyKey>(names)
  const out = {} as Record<PropertyKey, unknown>
  for (const key of Object.keys(data)) if (!excluded.has(key)) out[key] = (data as Record<string, unknown>)[key]
  return out as Omit<T, K>
}

export function pickBy<T extends object>(data: T, fn: (value: T[keyof T], key: string) => boolean): Partial<T> {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(data)) {
    const value = (data as Record<string, unknown>)[key]
    if (fn(value as T[keyof T], key)) out[key] = value
  }
  return out as Partial<T>
}

export function omitBy<T extends object>(data: T, fn: (value: T[keyof T], key: string) => boolean): Partial<T> {
  return pickBy(data, (value, key) => !fn(value, key))
}

export function merge<A extends object, B extends object>(left: A, right: B): A & B {
  return { ...left, ...right }
}

/** Recursively merge plain objects; arrays and class instances are replaced. */
export function mergeDeep<T extends Record<string, unknown>>(left: T, right: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...left }
  for (const [key, value] of Object.entries(right)) {
    const current = out[key]
    out[key] = isPlainObject(current) && isPlainObject(value) ? mergeDeep(current, value) : value
  }
  return out as T
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => clone(item)) as unknown as T
  if (value instanceof Date) return new Date(value.getTime()) as unknown as T
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, clone(v)])) as unknown as T
  if (value instanceof Set) return new Set([...value].map((item) => clone(item))) as unknown as T
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) out[key] = clone(item)
    return out as T
  }
  return value
}

export function isDeepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (left instanceof Date && right instanceof Date) return left.getTime() === right.getTime()
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => isDeepEqual(item, right[index]))
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)
    return leftKeys.length === rightKeys.length && leftKeys.every((key) => key in right && isDeepEqual(left[key], right[key]))
  }
  return false
}

/** Read a nested property using a dot path. */
export function getPath(data: unknown, path: string): unknown {
  if (!path) return data
  let current: unknown = data
  for (const segment of path.split(".")) {
    if (current === null || current === undefined) return undefined
    current = (current as Record<string, unknown>)[segment]
  }
  return current
}

/** Immutably set a nested property using a dot path, creating objects as needed. */
export function setPath<T extends object>(data: T, path: string, value: unknown): T {
  const segments = path.split(".")
  const root: Record<string, unknown> = isPlainObject(data) ? { ...(data as Record<string, unknown>) } : {}
  let cursor = root
  for (let i = 0; i < segments.length - 1; i++) {
    const key = segments[i]!
    const next = cursor[key]
    cursor[key] = isPlainObject(next) ? { ...next } : {}
    cursor = cursor[key] as Record<string, unknown>
  }
  cursor[segments[segments.length - 1]!] = value
  return root as T
}

// ---------------------------------------------------------------------------
// Strings / numbers
// ---------------------------------------------------------------------------

function words(value: string): string[] {
  return value
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[\s_\-.]+/)
    .filter(Boolean)
}

export function camelCase(value: string): string {
  return words(value)
    .map((word, index) => (index === 0 ? word.toLowerCase() : capitalize(word.toLowerCase())))
    .join("")
}

export function pascalCase(value: string): string {
  return words(value)
    .map((word) => capitalize(word.toLowerCase()))
    .join("")
}

export function kebabCase(value: string): string {
  return words(value)
    .map((word) => word.toLowerCase())
    .join("-")
}

export function snakeCase(value: string): string {
  return words(value)
    .map((word) => word.toLowerCase())
    .join("_")
}

export function constantCase(value: string): string {
  return words(value)
    .map((word) => word.toUpperCase())
    .join("_")
}

export function capitalize(value: string): string {
  return value.length === 0 ? value : value[0]!.toUpperCase() + value.slice(1)
}

export function uncapitalize(value: string): string {
  return value.length === 0 ? value : value[0]!.toLowerCase() + value.slice(1)
}

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

export function truncate(value: string, maxLength: number, ellipsis = "…"): string {
  if (maxLength <= 0) return ""
  if (value.length <= maxLength) return value
  return value.slice(0, Math.max(0, maxLength - ellipsis.length)) + ellipsis
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function round(value: number, precision = 0): number {
  const factor = 10 ** precision
  return Math.round((value + Number.EPSILON) * factor) / factor
}

export function randomInt(min: number, max: number, random: () => number = Math.random): number {
  return Math.floor(random() * (max - min + 1)) + min
}

// ---------------------------------------------------------------------------
// Lazy iterables
// ---------------------------------------------------------------------------

export function* mapLazy<T, U>(data: Iterable<T>, fn: (value: T, index: number) => U): Generator<U> {
  let index = 0
  for (const value of data) yield fn(value, index++)
}

export function* filterLazy<T>(data: Iterable<T>, fn: (value: T, index: number) => boolean): Generator<T> {
  let index = 0
  for (const value of data) if (fn(value, index++)) yield value
}

export function* takeLazy<T>(data: Iterable<T>, count: number): Generator<T> {
  if (count <= 0) return
  let taken = 0
  for (const value of data) {
    yield value
    if (++taken >= count) return
  }
}

export function* chunkLazy<T>(data: Iterable<T>, size: number): Generator<T[]> {
  if (!Number.isInteger(size) || size <= 0) throw new RangeError("chunk size must be a positive integer")
  let buffer: T[] = []
  for (const value of data) {
    buffer.push(value)
    if (buffer.length === size) {
      yield buffer
      buffer = []
    }
  }
  if (buffer.length > 0) yield buffer
}

export function toArray<T>(data: Iterable<T>): T[] {
  return Array.isArray(data) ? [...(data as T[])] : [...data]
}

// ---------------------------------------------------------------------------
// Memoisation with statistics
// ---------------------------------------------------------------------------

export interface MemoStats {
  hits: number
  misses: number
  size: number
}

export interface Memoized<A extends unknown[], R> {
  (...args: A): R
  readonly stats: MemoStats
  clear(): void
}

/** Memoise a function keyed by its serialised arguments, bounded by `maxSize` (LRU). */
export function memoize<A extends unknown[], R>(
  fn: (...args: A) => R,
  options: { readonly maxSize?: number; readonly key?: (...args: A) => string } = {},
): Memoized<A, R> {
  const maxSize = options.maxSize ?? Number.POSITIVE_INFINITY
  const cache = new Map<string, R>()
  let hits = 0
  let misses = 0
  const memoized = ((...args: A): R => {
    const key = options.key ? options.key(...args) : JSON.stringify(args)
    if (cache.has(key)) {
      hits++
      const value = cache.get(key)!
      cache.delete(key)
      cache.set(key, value)
      return value
    }
    misses++
    const value = fn(...args)
    cache.set(key, value)
    if (cache.size > maxSize) cache.delete(cache.keys().next().value as string)
    return value
  }) as Memoized<A, R>
  Object.defineProperty(memoized, "stats", {
    get: () => ({ hits, misses, size: cache.size }),
  })
  memoized.clear = () => {
    cache.clear()
    hits = 0
    misses = 0
  }
  return memoized
}
