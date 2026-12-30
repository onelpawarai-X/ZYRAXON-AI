// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Structural equality used by the assertion helpers.
 *
 * Mirrors the semantics the bun/jest `toEqual` family relies on:
 * - `NaN` equals `NaN`, `+0` and `-0` differ;
 * - object keys holding `undefined` are ignored unless `strict` is set;
 * - `Date`, `RegExp`, typed arrays, `Map` and `Set` compare by content;
 * - with `strict`, two instances must share a prototype.
 */
export function deepEqual(a: unknown, b: unknown, strict = false): boolean {
  return compare(a, b, strict, new Set())
}

/** Marker for asymmetric matchers such as `expect.stringContaining("x")`. */
export const asymmetric = Symbol.for("own-testkit.asymmetric")

export interface AsymmetricMatcher {
  readonly [asymmetric]: true
  asymmetricMatch(value: unknown): boolean
  toString(): string
}

export function isAsymmetric(value: unknown): value is AsymmetricMatcher {
  return typeof value === "object" && value !== null && (value as Record<symbol, unknown>)[asymmetric] === true
}

function compare(a: unknown, b: unknown, strict: boolean, seen: Set<string>): boolean {
  if (isAsymmetric(b)) return b.asymmetricMatch(a)
  if (isAsymmetric(a)) return a.asymmetricMatch(b)
  if (Object.is(a, b)) return true
  if (typeof a !== typeof b) return false
  if (a === null || b === null) return false
  if (typeof a !== "object") return false

  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>

  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime()
  }
  if (left instanceof RegExp || right instanceof RegExp) {
    return left instanceof RegExp && right instanceof RegExp && left.source === right.source && left.flags === right.flags
  }
  if (ArrayBuffer.isView(left) || ArrayBuffer.isView(right)) {
    if (!ArrayBuffer.isView(left) || !ArrayBuffer.isView(right)) return false
    const l = new Uint8Array(left.buffer, left.byteOffset, left.byteLength)
    const r = new Uint8Array(right.buffer, right.byteOffset, right.byteLength)
    return l.length === r.length && l.every((byte, index) => byte === r[index])
  }
  if (left instanceof Map || right instanceof Map) {
    if (!(left instanceof Map) || !(right instanceof Map) || left.size !== right.size) return false
    for (const [key, value] of left) {
      if (!right.has(key) || !compare(value, right.get(key), strict, seen)) return false
    }
    return true
  }
  if (left instanceof Set || right instanceof Set) {
    if (!(left instanceof Set) || !(right instanceof Set) || left.size !== right.size) return false
    for (const value of left) {
      if (!right.has(value)) return false
    }
    return true
  }

  const isArray = Array.isArray(left)
  if (isArray !== Array.isArray(right)) return false

  if (strict) {
    const leftProto = Object.getPrototypeOf(left)
    const rightProto = Object.getPrototypeOf(right)
    if (leftProto !== rightProto) return false
  }

  // Cycle guard keyed on the pair identity.
  const marker = `${identity(left)}|${identity(right)}`
  if (seen.has(marker)) return true
  seen.add(marker)

  const leftKeys = keysOf(left, strict)
  const rightKeys = keysOf(right, strict)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!(key in right)) return false
    if (!compare(left[key], right[key], strict, seen)) return false
  }
  return true
}

const identities = new WeakMap<object, number>()
let nextIdentity = 1
function identity(value: object): number {
  let id = identities.get(value)
  if (id === undefined) {
    id = nextIdentity++
    identities.set(value, id)
  }
  return id
}

function keysOf(value: Record<string, unknown>, strict: boolean): string[] {
  const keys = Object.keys(value)
  if (strict) return keys
  return keys.filter((key) => value[key] !== undefined)
}

/** Human readable rendering used in assertion messages. */
export function format(value: unknown): string {
  if (isAsymmetric(value)) return value.toString()
  if (typeof value === "string") return JSON.stringify(value)
  if (typeof value === "bigint") return `${value}n`
  if (typeof value === "function") return `[Function ${value.name || "anonymous"}]`
  if (typeof value === "symbol") return String(value)
  if (value instanceof Error) return `${value.name}: ${value.message}`
  if (value instanceof Uint8Array) return `Uint8Array(${value.length})[${Array.from(value.slice(0, 16)).join(", ")}${value.length > 16 ? ", …" : ""}]`
  if (value && typeof value === "object") {
    const seen = new Set<unknown>()
    try {
      return JSON.stringify(
        value,
        (_key, inner) => {
          if (inner === undefined) return "__undefined__"
          if (typeof inner === "bigint") return `${inner}n`
          if (inner instanceof Error) return `${inner.name}: ${inner.message}`
          if (inner instanceof Map) return Object.fromEntries(inner)
          if (inner instanceof Set) return Array.from(inner)
          if (isAsymmetric(inner)) return inner.toString()
          if (typeof inner === "object" && inner !== null) {
            if (seen.has(inner)) return "__circular__"
            seen.add(inner)
          }
          return inner
        },
        2,
      )
    } catch {
      return String(value)
    }
  }
  return String(value)
}
